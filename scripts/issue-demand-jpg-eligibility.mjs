// Offline operator tool. No network, deployment, provider or database access.
import {createPrivateKey} from 'node:crypto';
import {open,readFile,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {createInterface} from 'node:readline/promises';
import {stdin,stdout,stderr} from 'node:process';
import {issuePausedJpgEligibilityReceipt,eligibilityConfirmationPurpose,jpgReuseChecks} from '../lib/demand/paused-jpg-eligibility-issuer.ts';
import {preparePausedCampaignPlan} from '../lib/demand/meta-paused-campaign-plan.ts';

async function limited(path,max){
  const info=await stat(path);if(!info.isFile()||info.size<1||info.size>max)throw Error('invalid file');
  const fd=await open(path,'r');try{
    const data=Buffer.alloc(max+1);let count=0;
    while(count<data.length){const r=await fd.read(data,count,data.length-count,null);if(!r.bytesRead)break;count+=r.bytesRead;}
    if(count>max||!count)throw Error('invalid size');return data.subarray(0,count);
  }finally{await fd.close();}
}
async function main(){
  if(process.argv.length!==3||!stdin.isTTY||!stdout.isTTY)throw Error('interactive local session required');
  const dir=process.argv[2];
  const registration=JSON.parse((await limited(join(dir,'registration.json'),1024)).toString('utf8'));
  const draft=JSON.parse((await limited(join(dir,'draft.json'),16384)).toString('utf8'));
  const scope={tenantId:registration.tenantId,reviewerId:registration.reviewerId};
  const plan=preparePausedCampaignPlan({tenantId:scope.tenantId,principalId:scope.reviewerId},draft,14000,Date.now());
  if(plan.planSha256!==registration.planSha256)throw Error('registration mismatch');
  stdout.write(JSON.stringify(plan,null,2)+'\n');
  stdout.write('Review the original JPG and Meta rendition locally, including copy, logo/claims and AI disclosure. This is eligibility ONLY; no creation, activation or spend.\n');
  const rl=createInterface({input:stdin,output:stdout});
  try{
    for(const check of jpgReuseChecks){
      if((await rl.question('Confirm '+check+' (type YES): '))!=='YES')throw Error('not confirmed');
    }
    if((await rl.question('Type the exact plan SHA-256 to approve eligibility only: '))!==plan.planSha256)throw Error('not confirmed');
    const confirmedAt=new Date().toISOString();
    const keyPath=join(dir,'eligibility-private.pem'),keyInfo=await stat(keyPath);
    if(process.platform!=='win32'&&(keyInfo.mode&0o077)!==0)throw Error('private key permissions');
    const keyBytes=await limited(keyPath,4096);let privateKey;
    try{privateKey=createPrivateKey(keyBytes);}finally{keyBytes.fill(0);}
    const result=await issuePausedJpgEligibilityReceipt({scope,registration,draft,
      confirmation:{purpose:eligibilityConfirmationPurpose,planSha256:plan.planSha256,checks:[...jpgReuseChecks],confirmedAt},
      privateKey,approvalPublicKey:(await limited(join(dir,'eligibility-public.pem'),1024)).toString('utf8'),
      reviewPublicKey:(await limited(join(dir,'review-public.pem'),1024)).toString('utf8'),
      source:await limited(join(dir,'original.jpg'),12*1024*1024),
      rendition:await limited(join(dir,'meta-rendition.jpg'),12*1024*1024),now:Date.now});
    if(!result)throw Error('eligibility denied');
    const output=await open(join(dir,'eligibility-receipt.json'),'wx',0o600);
    try{await output.writeFile(result.receipt+'\n');}finally{await output.close();}
    stdout.write('Eligibility-only receipt written. Expires: '+result.expiresAt+'\n');
  }finally{rl.close();}
}
main().catch(()=>{stderr.write('Eligibility issuance refused. No approval was installed; check local inputs and review.\n');process.exitCode=1;});
