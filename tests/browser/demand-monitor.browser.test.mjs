import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join, relative, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { chromium } from 'playwright';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const routePath = '/api/internal/demand-meta';
const until = '2025-03-09';

async function freePort() {
  const socket = createServer();
  const port = await new Promise((resolve, reject) => {
    socket.once('error', reject);
    socket.listen(0, 'localhost', () => resolve(socket.address().port));
  });
  await new Promise((resolve, reject) => socket.close(error => error ? reject(error) : resolve()));
  return port;
}

async function prepareFixture(root) {
  const source = './' + relative(root, repo).split(sep).join('/');
  const app = join(root, 'app');
  const api = join(app, 'api/internal/demand-meta');
  const campaigns = join(app, 'api/internal/demand-meta-campaigns');
  const dashboard = join(app, 'internal/demand');
  const standalone = join(dashboard, 'standalone');
  await Promise.all([mkdir(api,{recursive:true}), mkdir(campaigns,{recursive:true}), mkdir(standalone,{recursive:true})]);
  await Promise.all([
    writeFile(join(root, 'tsconfig.json'), JSON.stringify({
      extends: join(repo, 'tsconfig.json'),
      compilerOptions: { baseUrl: '.', paths: {
        '@/lib/demand/meta-paused-campaign-runtime': [source + '/tests/browser/demand-monitor-fixture.ts'],
        '@/lib/demand/meta-direct-runtime': [source + '/tests/browser/demand-monitor-fixture.ts'],
        '@/lib/bci/neon-preview-client-token': ['./fixture-preview-auth.ts'],
        '@neondatabase/auth': ['./fixture-preview-auth.ts'],
        '@neondatabase/auth/vanilla/adapters': ['./fixture-preview-auth.ts'],
        '@/*': [source + '/*'],
      } },
      include: ['app/**/*.tsx', 'app/**/*.ts'],
    })),
    writeFile(join(app, 'layout.tsx'), 'export default function Layout({children}: {children: React.ReactNode}) { return <html lang="en"><body>{children}</body></html>; }'),
    writeFile(join(app, 'page.tsx'), [
      '"use client";',
      'import MetaMonitor from "@/app/internal/demand-meta-test/meta-monitor";',
      'import AcqMonitor from "@/app/internal/demand-meta-test/acq-monitor";',
      'import AcqChangeReview from "@/app/internal/demand-meta-test/acq-change-review";',
      'const token = async () => "demand.browser.fixture";',
      'export default function Page() { return <><MetaMonitor getToken={token} /><AcqMonitor getToken={token} renderChangeReview={report => <AcqChangeReview report={report} getToken={token} />} /></>; }',
    ].join('\n')),
    writeFile(join(dashboard, 'page.tsx'), [
      '"use client";',
      'import AcqMonitor from "@/app/internal/demand-meta-test/acq-monitor";',
      'export default function Page() { return <AcqMonitor dashboard getToken={async () => "demand.browser.fixture"} />; }',
    ].join('\n')),
    writeFile(join(root, 'fixture-preview-auth.ts'), [
      'export function createAuthClient() { return {}; }',
      'export function BetterAuthVanillaAdapter() { return {}; }',
      'export async function requestNeonPreviewSession() { return true; }',
      'export async function requestNeonPreviewToken() { return "demand.browser.fixture"; }',
    ].join('\n')),
    writeFile(join(standalone, 'page.tsx'), [
      'import Workspace from "@/apps/demand/app/workspace";',
      'export default function Page() { return <Workspace enabled ga4Enabled authEndpoint="http://localhost/api/auth" release={false} pausedCreatorEnabled={true} />; }',
    ].join('\n')),
    cp(join(repo, 'app/api/internal/demand-meta/route.ts'), join(api, 'route.ts')),
    cp(join(repo, 'app/api/internal/demand-meta-campaigns/route.ts'), join(campaigns, 'route.ts')),
  ]);
}

async function waitForApp(origin, child) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (child.exitCode !== null || child.signalCode !== null) throw Error('DEMAND fixture app stopped');
    const response = await fetch(origin, { signal: AbortSignal.timeout(5000) }).catch(() => null);
    if (response) {
      assert.equal(response.status, 200);
      assert.match(await response.text(), /Meta Ads monitor/);
      return;
    }
    await delay(400);
  }
  throw Error('DEMAND fixture app did not start');
}

test('DEMAND browser displays and copies validated reports and withholds invalid figures', { timeout: 120000 }, async t => {
  const scratch = join(repo, '.next');
  await mkdir(scratch, { recursive: true });
  const root = await mkdtemp(join(scratch, 'demand-monitor-browser-'));
  let stopApp;
  let browser;
  t.after(async () => {
    await browser?.close();
    await stopApp?.();
    await rm(root, { recursive: true, force: true, maxRetries: 5 });
  });
  await prepareFixture(root);
  const port = await freePort();
  // NextRequest canonicalizes loopback IPs to localhost; match the browser Origin.
  const origin = `http://localhost:${port}`;
  const campaignRouteUrl = `${origin}/api/internal/demand-meta-campaigns`;
  const campaignPost = response => response.url() === campaignRouteUrl && response.request().method() === 'POST';
  const child = spawn(process.execPath, [
    join(repo, 'node_modules/next/dist/bin/next'), 'dev', '--webpack', '--hostname', 'localhost', '--port', String(port),
  ], { cwd: root, env: { PATH: process.env.PATH, NEXT_TELEMETRY_DISABLED: '1', DEMAND_MONITOR_FIXTURE: 'isolated_browser' } });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { output = (output + data).slice(-10000); });
  const stopped = new Promise(resolve => { child.once('exit', resolve); child.once('error', resolve); });
  stopApp = async () => { child.kill(); await stopped; };

  try {
    await waitForApp(origin, child);
    const requestUrl = since => `${origin}${routePath}?view=status&since=${since}&until=${until}`;
    assert.equal((await fetch(requestUrl('2025-03-03'))).status, 401);
    browser = await chromium.launch({ executablePath: process.env.DEMAND_BROWSER_CHROMIUM });
    const context = await browser.newContext();
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const page = await context.newPage();
    page.on('pageerror', error => t.diagnostic(error.message));
    await page.goto(origin);
    const acq = page.getByRole('region', {name: 'ACQ-V3 campaign monitor'});
    await acq.locator('button[type="submit"]:enabled').waitFor();
    const from = acq.getByLabel('From (MYT)');
    const through = acq.getByLabel('Through (MYT)');
    await from.fill('2025-03-09');
    await through.fill('2025-03-09');
    assert.equal(await from.inputValue(), '2025-03-09');
    assert.equal(await through.inputValue(), '2025-03-09');
    const invalidDates = await acq.locator('input:invalid').evaluateAll(inputs => inputs.map(input => input.validationMessage));
    assert.deepEqual(invalidDates, []);
    const [acqResponse] = await Promise.all([
      page.waitForResponse(response => response.url() === `${origin}${routePath}?view=acq-v3&since=2025-03-09&until=2025-03-09`),
      acq.getByRole('button', {name: 'Read ACQ-V3'}).click(),
    ]);
    assert.equal(acqResponse.status(), 200, await acqResponse.text());
    await acq.getByRole('heading', {name: 'Current delivery settings'}).waitFor();
    assert.equal(await acq.locator('tbody tr').count(), 6);
    assert.match(await acq.locator('tbody tr').last().innerText(), /No rows/);
    const deliverySettings = acq.locator('dl.acq-settings').filter({ has: page.getByText('Ad set targeting', { exact: true }) });
    assert.match(await deliverySettings.innerText(), /350\.00/);
    assert.match(await acq.getByRole('link', {name:'Download dated report'}).getAttribute('download'), /2025-03-09/);
    await acq.getByRole('heading',{name:'Landing-page performance'}).waitFor();
    assert.match(await acq.getByText(/Approved flight comparison/).innerText(), /0 differences, 0 unknown/);
    await acq.getByText('Rehearse a campaign change',{exact:true}).click();
    const [operationReview] = await Promise.all([
      page.waitForResponse(campaignPost),
      acq.getByRole('button',{name:'Review operation'}).click(),
    ]);
    assert.equal(operationReview.status(), 200, await operationReview.text());
    const confirmation = acq.getByRole('button',{name:'Run approved simulation'});
    await confirmation.waitFor();
    assert.equal(await confirmation.isEnabled(), false);
    await acq.getByRole('checkbox',{name:'Approve this simulation'}).check();
    const [operationSimulation] = await Promise.all([page.waitForResponse(campaignPost), confirmation.click()]);
    assert.equal(operationSimulation.status(), 200, await operationSimulation.text());
    await acq.getByText('Simulation completed with zero Meta writes.').waitFor();
    // Native pickers may commit a valid field value without a React change event.
    await from.evaluate(input=>{input.value='2025-03-08';});
    const [changedWindow]=await Promise.all([
      page.waitForResponse(response=>response.url()===`${origin}${routePath}?view=acq-v3&since=2025-03-08&until=2025-03-09`),
      acq.getByRole('button',{name:'Read ACQ-V3'}).click(),
    ]);
    assert.equal(changedWindow.status(),200);
    await acq.getByRole('link',{name:'Download dated report'}).waitFor();
    assert.match(await acq.getByRole('link',{name:'Download dated report'}).getAttribute('download'), /2025-03-08/);
    const monitor = page.getByRole('region', { name: 'Meta Ads monitor' });
    const copy = monitor.getByRole('button', { name: 'Copy report for comparison' });
    assert.equal(await copy.count(), 0);
    const start = monitor.getByLabel('Insights start date');
    await start.fill('2025-03-03');
    await monitor.getByLabel('Insights end date').fill(until);

    const read = async since => {
      await start.fill(since);
      const [response] = await Promise.all([
        page.waitForResponse(result => result.url() === requestUrl(since)),
        monitor.getByRole('button', { name: 'Read Meta status and Insights' }).click(),
      ]);
      assert.equal(response.status(), 200);
      return response.json();
    };
    const first = await read('2025-03-03');
    assert.equal(first.insights.spend, 25.67);
    assert.equal(first.campaignInsights.spend, 12.34);
    await monitor.getByRole('heading', { name: 'Account Insights', exact: true }).waitFor();
    await monitor.getByRole('heading', { name: 'Campaign Insights', exact: true }).waitFor();
    await monitor.getByText(/^RM\s*25\.67$/).waitFor();
    await monitor.getByText(/^RM\s*12\.34$/).waitFor();

    const copiedReport = async () => {
      await copy.click();
      await monitor.getByText('Report copied.', { exact: true }).waitFor();
      return page.evaluate(() => navigator.clipboard.readText());
    };
    assert.equal(await copiedReport(), [
      'BROS DEMAND Meta Ads report',
      'Source: Meta Graph API',
      'Account: act_10000000001',
      'Campaign: 20000000001',
      'Window: 2025-03-03 to 2025-03-09 inclusive (Asia/Kuala_Lumpur)',
      'Currency: MYR',
      `Collected: ${first.collectedAt}`,
      'Account Insights: Spend MYR 25.67 | Impressions 900 | Clicks 30',
      'Campaign Insights: Spend MYR 12.34 | Impressions 315 | Clicks 9',
      'Meta-attributed purchases: 2',
      'Omni purchases: Unknown',
      'Pixel purchase events: 2',
      'Settled HitPay orders: Unknown (requires merchant reconciliation)',
      'Meta purchase labels can overlap. Attribution depends on the Meta reporting settings.',
      'Operator follow-up: Reconcile the reported purchase signals against HitPay order and settlement records.',
    ].join('\n'));

    const followUp = monitor.getByLabel('Next action for this report');
    assert.equal(await followUp.inputValue(), 'reconcileOrders');
    await followUp.selectOption('verifyTracking');
    const [download] = await Promise.all([
      page.waitForEvent('download'), monitor.getByRole('link', { name: 'Download report and next action' }).click(),
    ]);
    assert.equal(download.suggestedFilename(), 'demand-20000000001-2025-03-03-2025-03-09.txt');
    const saved = join(root, 'operator-report.txt');
    await download.saveAs(saved);
    const downloaded = await readFile(saved, 'utf8');
    assert.equal(downloaded, await copiedReport());
    assert.match(downloaded, /Operator follow-up: Check campaign event tracking and reporting coverage/);

    await read('2025-03-07');
    assert.equal(await followUp.inputValue(), 'reviewAliases');
    assert.match(await copiedReport(), /Pixel purchase events: Withheld \(conflicting purchase labels\)/);
    const empty = await read('2025-03-04');
    assert.equal(await followUp.inputValue(), 'verifyDelivery');
    assert.equal(empty.campaignInsights.state, 'NO_ROWS_NOT_ZERO');
    await monitor.getByText('Meta returned no rows. Spend, impressions and clicks are unknown.').waitFor();
    assert.equal(await monitor.getByText(/^RM\s*12\.34$/).count(), 0);
    await monitor.getByText(/^RM\s*25\.67$/).waitFor();
    assert.match(await copiedReport(), /Campaign Insights: Spend unknown \| Impressions unknown \| Clicks unknown \(Meta returned no rows\)/);

    const zero = await read('2025-03-05');
    assert.equal(zero.campaignInsights.spend, 0);
    await monitor.getByText(/^RM\s*0\.00$/).waitFor();
    assert.equal(await followUp.inputValue(), 'verifyTracking');
    const zeroReport = await copiedReport();
    assert.match(zeroReport, /Pixel purchase events: 0/);
    assert.match(zeroReport, /Campaign Insights: Spend MYR 0\.00 \| Impressions 0 \| Clicks 0/);
    await page.evaluate(() => {
      navigator.clipboard.writeText = async () => { throw new DOMException('Fixture denial', 'NotAllowedError'); };
    });
    await copy.click();
    const manual = monitor.getByRole('textbox', { name: 'Meta report for manual copy' });
    await manual.waitFor();
    assert.equal(await manual.inputValue(), zeroReport);

    await page.route(requestUrl('2025-03-06'), async route => {
      const response = await route.fetch();
      const report = await response.json();
      report.campaignInsights.campaignId = '99999999999';
      await route.fulfill({ response, json: report });
    });
    await read('2025-03-06');
    await monitor.getByText('The Meta report was incomplete or did not match the requested scope.').waitFor();
    assert.equal(await monitor.getByRole('heading', { name: 'Account Insights', exact: true }).count(), 0);
    assert.equal(await monitor.getByRole('heading', { name: 'Campaign Insights', exact: true }).count(), 0);
    assert.equal(await copy.count(), 0);
    assert.equal(await manual.count(), 0);
    assert.equal(await followUp.count(), 0);
    assert.equal(await monitor.getByRole('link', { name: 'Download report and next action' }).count(), 0);
    await page.setViewportSize({width: 390, height: 844});
    await page.goto(origin + '/internal/demand');
    const dashboard = page.getByRole('region', {name: 'BROS SELL · ACQ-V3'});
    const load = dashboard.getByRole('button', {name: 'Load report'});
    await dashboard.locator('button[type="submit"]:enabled').waitFor();
    const queryDashboard = async day => {
      const date = dashboard.getByLabel('From (MYT)');
      const end = dashboard.getByLabel('Through (MYT)');
      // End date may be changed first, including with a native picker commit.
      await end.evaluate((input, value) => { input.value = value; }, day);
      await date.evaluate((input, value) => { input.value = value; }, day);
      const [response] = await Promise.all([
        page.waitForResponse(r => r.url() === `${origin}${routePath}?view=acq-v3&since=${day}&until=${day}`),
        load.click(),
      ]);
      assert.equal(response.status(), 200, await response.text());
      assert.equal(response.request().method(), 'GET');
    };
    await queryDashboard('2025-03-09');
    await dashboard.getByRole('heading', {name: 'What needs attention'}).waitFor();
    await dashboard.getByText(/^RM\s*12\.34$/).first().waitFor();
    assert.equal(await dashboard.getByText('Rehearse a campaign change', {exact:true}).count(), 0);
    assert.equal(await dashboard.getByRole('heading', {name:'Current delivery settings'}).isVisible(), false);
    await dashboard.getByText('Delivery details and reconciliation', {exact:true}).click();
    await dashboard.getByRole('heading', {name:'Current delivery settings'}).waitFor();
    await queryDashboard('2025-03-02');
    await dashboard.getByText(/Meta returned no data for these dates/).waitFor();
    assert.equal(await dashboard.locator('.acq-metrics').first().getByText('Unknown', {exact:true}).count(), 6);
    assert.equal(await dashboard.locator('.acq-metrics').first().getByText(/^RM\s*0\.00$/).count(), 0);

    // Use the real standalone workspace. Meta remains on its isolated fixture and no GA4 provider is called.
    await page.route(url => url.pathname === routePath && url.searchParams.get('view') === 'acq-v4',
      route => route.fulfill({ status: 503, headers: { 'cache-control': 'private, no-store', vary: 'Authorization' },
        json: { error: 'PROVIDER_UNAVAILABLE' } }));
    let ga4Reads = 0;
    await page.route(url => url.pathname === '/api/internal/demand-ga4', async route => {
      const params = new URL(route.request().url()).searchParams;
      assert.equal(params.get('view'), 'acq-v3');
      ga4Reads += 1;
      if (ga4Reads === 1) return route.fulfill({ status: 503, json: {} });
      return route.fulfill({ status: 200, headers: { 'cache-control': 'private, no-store', vary: 'Authorization' },
        json: { source:'GA4_DATA_API', view:'acq-v3', since:params.get('since'), until:params.get('until'),
          state:'reported', sessions:18, engagedSessions:11 } });
    });
    const workspaceErrors = [];
    page.on('pageerror', error => workspaceErrors.push(error.message));
    await page.goto(origin + '/internal/demand/standalone');
    const jpgGate=page.getByRole('group',{name:'Read-only acceptance for a fresh JPG plan'});
    const submitJpg=jpgGate.getByRole('button',{name:'Verify JPG and Neon journal'});
    const draftJson=jpgGate.getByLabel('Exact plan draft JSON');
    await submitJpg.waitFor();
    assert.equal(await submitJpg.isEnabled(),false);
    await draftJson.fill(JSON.stringify({receipt:'must not be sent'}));
    await submitJpg.click();
    await jpgGate.getByText('Use the exact plan draft JSON, without a receipt or approval.').waitFor();
    const draft={name:'Browser fixture draft',budgetMinor:100,durationDays:1,startTime:'2027-01-02T02:00:00.000Z',
      landingUrl:'https://bros.bolehejas.com/',primaryText:'Review only',headline:'Synthetic draft',description:'',imageHash:'a'.repeat(32)};
    const status={source:'BROS_DEMAND_SINGLE_PLAN_ACCEPTANCE_REVIEW',planSha256:'b'.repeat(64),status:'READ_ONLY_GATES_VERIFIED',
      creativeVerified:true,journalPreflightVerified:true,canCreate:false,creationAuthorized:false,activationAuthorized:false,
      spendAuthorized:false,durableAppendVerified:false,providerExecutionVerified:false};
    let requests=0,unexpected=false,configured=false,simulatedWrites=0;
    const intercept=async route=>{
      ++requests;
      assert.equal(route.request().method(),'POST');
      const body=route.request().postDataJSON();
      if(body.action==='create_paused'){
        simulatedWrites++;
        assert.deepEqual(body,{action:'create_paused',authorization:'CREATE_PAUSED_ONLY',draft,planSha256:status.planSha256});
        await route.fulfill({status:200,headers:{'cache-control':'private,no-store'},json:{source:'BROS_DEMAND_PAUSED_CREATOR',
          planSha256:status.planSha256,status:'CREATING_PAUSED',spendAuthorized:false,activationAvailable:false,
          committedReadback:true,providerReadbackVerified:true}});
      }else{
        assert.deepEqual(body,{action:'review_single_plan_acceptance',draft});
        await route.fulfill({status:200,headers:{'cache-control':'private,no-store'},json:{...status,
          canCreate:unexpected,pausedExecutionConfigured:configured}});
      }
    };
    await context.route(campaignRouteUrl,intercept);
    await draftJson.fill(JSON.stringify(draft));
    await submitJpg.click();
    await jpgGate.getByText('Plan bbbbbbbb: JPG verified; journal verified. Campaign creation stays locked.').waitFor();
    unexpected=true;
    await submitJpg.click();
    await jpgGate.getByText('Unexpected Preview response. No write was requested.').waitFor();
    assert.equal(requests,2);
    assert.equal(await jpgGate.getByRole('button',{name:'Run one PAUSED step'}).count(),0);
    configured=true;unexpected=false;
    await submitJpg.click();
    const stageStep=jpgGate.getByRole('button',{name:'Run one PAUSED step'});
    await stageStep.waitFor();
    assert.equal(await stageStep.isEnabled(),false);
    await jpgGate.getByRole('checkbox',{name:'Confirm one PAUSED step for this exact plan'}).check();
    await stageStep.click();
    await jpgGate.getByText('The last step was verified. Confirm again only to run the next PAUSED step.').waitFor();
    assert.equal(simulatedWrites,1);
    assert.equal(await stageStep.isEnabled(),false);
    assert.equal(requests,4);
    await context.unroute(campaignRouteUrl,intercept);
    await draftJson.fill('');
    assert.equal(await submitJpg.isEnabled(),false);
    const campaignPicker = page.getByRole('navigation', {name:'DEMAND workspace'}).getByRole('combobox');
    try { await campaignPicker.selectOption('acq-v3', {timeout:15_000}); }
    catch (error) {
      t.diagnostic(JSON.stringify({ errors:workspaceErrors, body:(await page.locator('body').innerText()).slice(0,1200) }));
      throw error;
    }
    const siteTraffic = page.getByRole('region', {name:'Website traffic · GA4'});
    await siteTraffic.getByText(/GA4 report couldn’t be loaded/).waitFor();
    assert.equal(ga4Reads, 1);
    await page.getByRole('button', {name:'Load report',exact:true}).click();
    await siteTraffic.getByText('GA4 sessions', {exact:true}).waitFor();
    assert.equal(ga4Reads, 2);
    assert.equal(await siteTraffic.getByText('18', {exact:true}).count(), 1);

  } catch (error) {
    t.diagnostic(output);
    throw error;
  }
});
