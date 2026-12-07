import {readFile} from 'node:fs/promises';
import {isDeepStrictEqual} from 'node:util';
import {pathToFileURL} from 'node:url';
import pg from 'pg';
import {
  evaluateQualityGate, validateCampaignInput, validateCampaignPlan, validateQualityReview,
} from '../lib/content/neon-content-generation-contract.ts';
import {createContentCampaignPlanner} from '../lib/content/neon-content-generation-orchestrator.ts';
import {restrictedContentJobTransaction} from '../lib/content/neon-content-generation-job-restricted-db.ts';
import {createHostedContentGeminiPilot} from '../lib/content/neon-content-hosted-gemini-pilot.mjs';
import {createHostedPublicGeminiPlanner} from '../lib/content/neon-content-hosted-public-gemini.mjs';
import {processReviewedContentJob} from '../lib/content/neon-content-reviewed-job.ts';

import {parseContentHostedPlanConnection} from '../lib/content/neon-content-hosted-plan-connection.ts';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const usage = 'npm run content:hosted-dev-job -- <tenant-uuid> <job-uuid> <reviewed-job.json>\n' +
  'npm run content:hosted-dev-job -- --check <tenant-uuid>\n' +
  'npm run content:hosted-dev-job -- --gemini-pilot <tenant-uuid> <job-uuid>\n' +
  'npm run content:hosted-dev-job -- --gemini-public <tenant-uuid> <job-uuid>';

class InputError extends Error {}

function connection(env) {
  try { if(env.VERCEL_ENV==='production')throw new Error(); return parseContentHostedPlanConnection(env); }
  catch { throw new InputError('Expected an enabled hosted DEV worker and its direct, restricted TLS login.'); }
}

async function reviewedPlanner(file, tenantId, jobId) {
  try {
    const packet = JSON.parse(await readFile(file, 'utf8'));
    if (packet.tenantId !== tenantId || packet.jobId !== jobId || !Object.hasOwn(packet, 'businessDna'))
      throw new Error();
    const brief = validateCampaignInput(packet.brief);
    const plan = validateCampaignPlan(packet.plan);
    const review = validateQualityReview(packet.review);
    if (!evaluateQualityGate(review).accepted) throw new Error();
    const prepare = createContentCampaignPlanner(async (_prompt, _schema, name) =>
      name === 'bros_campaign' ? plan : review);
    return async (savedBrief, savedDna) => {
      if (!isDeepStrictEqual(savedBrief, brief) || !isDeepStrictEqual(savedDna, packet.businessDna))
        throw new Error('The reviewed inputs have changed.');
      return prepare(savedBrief, savedDna);
    };
  } catch {
    throw new InputError('Expected an accepted review and saved inputs for the specified tenant and job.');
  }
}

export async function runHostedContentJob(args, env, openPool = config => new pg.Pool(config)) {
  const check = args[0] === '--check';
  const publicOnly = args[0] === '--gemini-public';
  const gemini = publicOnly || args[0] === '--gemini-pilot';
  const tenantId = check || gemini ? args[1] : args[0];
  const jobId = gemini ? args[2] : args[1];
  if (!uuid.test(tenantId) || (check ? args.length !== 2 : args.length !== 3 || !uuid.test(jobId)))
    throw new InputError(usage);
  const config = connection(env);
  let planCampaign = null;
  if (gemini) {
    try { planCampaign = (publicOnly ? createHostedPublicGeminiPlanner : createHostedContentGeminiPilot)(env,tenantId); }
    catch { throw new InputError('Gemini mode disabled or its restricted credential is missing.'); }
  } else if (!check) planCampaign = await reviewedPlanner(args[2], tenantId, jobId);
  const pool = openPool(config);
  try {
    if (check) {
      const transaction = restrictedContentJobTransaction({pool, tenantId, purpose:'planWorker'});
      await transaction(async () => {});
      return {state:'restricted_login_verified'};
    }
    const {state} = await processReviewedContentJob({pool, tenantId, jobId, planCampaign});
    return {jobId, state};
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--help') {
    console.log(usage);
  } else {
    try {
      const receipt = await runHostedContentJob(args, process.env);
      console.log(JSON.stringify(receipt));
      if (receipt.state === 'failed' || receipt.state === 'lost_lease') process.exitCode = 1;
    } catch (error) {
      console.error(error instanceof InputError ? error.message : 'Hosted DEV worker failed. Check the restricted login and job history.');
      process.exitCode = error instanceof InputError ? 2 : 1;
    }
  }
}
