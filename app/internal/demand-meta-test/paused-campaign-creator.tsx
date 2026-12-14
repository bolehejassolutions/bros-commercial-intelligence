'use client';
import {useState} from 'react';
import { REGISTERED_JPG_PLAN_SHA256 } from '@/lib/demand/registered-jpg-plan-ref';
import type {PreviewJournalReview} from '@/lib/demand/preview-journal-policy-review';
import type {PausedCampaignPlan} from '@/lib/demand/meta-paused-campaign-plan';
import {serializePausedPlanReviewPacket,PAUSED_PLAN_TARGET} from '@/lib/demand/paused-plan-review-packet';
type Draft={name:string;budgetMinor:number;durationDays:number;startTime:string;landingUrl:string;
  primaryText:string;headline:string;description:string;imageHash:string};
type Preview={plan:PausedCampaignPlan;blockers:string[];providerVerified:boolean;canCreate:boolean;existingSteps:number;journalReview?:PreviewJournalReview};
type CreativeReview={source:string;state:string;assetId:string;creativeVersion:string;
  planSha256:string;reviewDigest:string;mediaSha256:string;approvalEvidenceId:string;
  metaUploadAllowed:boolean;campaignExecutionAllowed:boolean;metaImageMatch?:'EXACT_BYTES'|'DIFFERENT_BYTES'|'UNVERIFIED'};
const endpoint='/api/internal/demand-meta-campaigns';
const blockers:Record<string,string>={PAUSED_CREATION_NOT_ENABLED:'Paused campaign creation has not been enabled for this Preview.',
  CREATOR_LEDGER_NOT_REVIEWED:'The scoped campaign journal needs its development setup review.',
  PAUSED_PLAN_OWNER_APPROVAL_REQUIRED:'The owner must approve this exact campaign plan before any new Meta creation.',
  PAUSED_CREATIVE_EVIDENCE_REQUIRED:'The plan needs approved CONTENT copy and original media linked to the selected Meta image.',
  META_MANAGEMENT_OR_IMAGE_LIBRARY_UNVERIFIED:'The current Meta connection or image library could not be verified.',
  META_ACCOUNT_IMAGE_OR_IDENTITIES_UNVERIFIED:'Meta could not confirm the account, selected image or Malaysia identity mapping.',
  LIVE_ACCEPTANCE_LOCKED:'Meta actions are locked in this Preview.',
  DURABLE_JOURNAL_NOT_ENABLED:'The journal passed a rollback test only. Recording real campaign actions is not enabled.',
  LEDGER_UNAVAILABLE_OR_RECONCILIATION_REQUIRED:'The campaign journal is unavailable or an earlier operation needs reconciliation.'};
export default function PausedCampaignCreator({getToken,signedIn,onSessionExpired,registeredRenditionReview=false}:{registeredRenditionReview?:boolean;getToken:()=>Promise<string>;signedIn:boolean;onSessionExpired:()=>void}){
  const [name,setName]=useState(''),[budget,setBudget]=useState('140.00'),[days,setDays]=useState(7);
  const [start,setStart]=useState(new Date(Date.now()+9*3600000).toISOString().slice(0,16));
  const [url,setUrl]=useState('https://bros.bolehejas.com/'),[text,setText]=useState(''),[headline,setHeadline]=useState(''),[description,setDescription]=useState('');
  const [image,setImage]=useState(''),[images,setImages]=useState<{hash:string;name:string}[]>([]);
  const [busy,setBusy]=useState(false),[approved,setApproved]=useState(false),[preview,setPreview]=useState<Preview|null>(null);
  const [notice,setNotice]=useState('Review a campaign plan or reconcile previously recorded PAUSED objects.');
  const [setup,setSetup]=useState<string[]>([]),[result,setResult]=useState<Record<string,string>|null>(null),[uncertain,setUncertain]=useState(false);
  const [recovery,setRecovery]=useState<unknown>(null);
  const [retryReceipt,setRetryReceipt]=useState<string|null>(null),[retryApproved,setRetryApproved]=useState(false);
  const [assetId,setAssetId]=useState(''),[creativeVersion,setCreativeVersion]=useState('');
  const [reviewImageHash,setReviewImageHash]=useState('');
  const [creativeReview,setCreativeReview]=useState<CreativeReview|null>(null);
  const [creativeNotice,setCreativeNotice]=useState('');
  const [packetNotice,setPacketNotice]=useState(''),[renditionNotice,setRenditionNotice]=useState('');
  const [jpgNotice,setJpgNotice]=useState(''),[jpgPacket,setJpgPacket]=useState('');
  const [jpgReceipt,setJpgReceipt]=useState(''),[jpgReceiptNotice,setJpgReceiptNotice]=useState('');
  const [freshPlanJson,setFreshPlanJson]=useState(''),[freshReviewNotice,setFreshReviewNotice]=useState('');
  const [freshExecution,setFreshExecution]=useState<{draft:unknown;hash:string}|null>(null);
  const [freshConfirmed,setFreshConfirmed]=useState(false),[freshHold,setFreshHold]=useState(false),[freshActionNotice,setFreshActionNotice]=useState('');
  const packetJson=preview?serializePausedPlanReviewPacket(preview.plan,preview.blockers):'';
  async function request(payload?:unknown){
    const jwt=await getToken();const r=await fetch(endpoint,{method:payload?'POST':'GET',cache:'no-store',credentials:'same-origin',redirect:'error',
      headers:{Authorization:'Bearer '+jwt,...(payload?{'Content-Type':'application/json'}:{})},
      body:payload?JSON.stringify(payload):undefined,signal:AbortSignal.timeout(55000)});
    if(!r.headers.get('cache-control')?.includes('no-store'))throw Error('Response could not be verified.');
    const data=await r.json();
    if(data.code==='JPG_REVIEW_DRAFT_EXPIRED')throw Error('This JPG review window ended. No date or approval was changed.');
    if(data.code==='CONTENT_CREATIVE_REVIEW_UNAVAILABLE')throw Error('The approved CONTENT source is unavailable in this Preview.');
    if(data.code==='CONTENT_CREATIVE_REVIEW_UNVERIFIED')throw Error('The original or its DEMAND reuse approval could not be verified.');
    if(r.status===401||r.status===403){onSessionExpired();throw Error('Sign in again to continue.');}
    if(!r.ok){if(data.reconcileRequired)setUncertain(true);throw Error(data.reconcileRequired?
      'An operation may have committed. Reconcile the saved plan reference before retrying.':'Action blocked. Check the form, connection and setup.');}return data;
  }
  function clearCreativeReview(){setCreativeReview(null);setCreativeNotice('');}
  const [draftEdited,setDraftEdited]=useState(false);
  function changed(){setDraftEdited(true);setJpgNotice('');setJpgPacket('');setJpgReceipt('');setJpgReceiptNotice('');setPacketNotice('');setPreview(null);setApproved(false);setResult(null);setUncertain(false);setRetryReceipt(null);setRetryApproved(false);clearCreativeReview();}
  function draft(imageHash=image):Draft{
    const m=budget.trim().match(/^(\d+)(?:\.(\d{1,2}))?$/);if(!m)throw Error('Enter a MYR amount with up to two decimal places.');
    const minor=Number(m[1])*100+Number((m[2]||'').padEnd(2,'0'));
    return {name:name.trim(),budgetMinor:minor,durationDays:days,startTime:new Date(start+':00+08:00').toISOString(),
      landingUrl:url.trim(),primaryText:text.trim(),headline:headline.trim(),description:description.trim(),imageHash};
  }
  async function connect(){if(busy)return;setBusy(true);try{const data=await request();
    if(data.source!=='BROS_DEMAND_PAUSED_CREATOR'||data.activationAvailable!==false)throw Error('Unexpected creator response.');
    setImages(data.images?.items||[]);setSetup(data.missing);
    if(!data.connectionVerified){
      const code=typeof data.connectionReason==='string'&&/^[A-Z_]+$/.test(data.connectionReason)?data.connectionReason:'UNVERIFIED';
      const phase=['token','app','app_ownership','account'].includes(data.connectionPhase)?' / '+data.connectionPhase:'';
      setNotice('Meta connection not verified ('+code+phase+'). No campaign changed.');return;
    }
    if(data.missing.includes('CREATOR_LEDGER_NOT_REVIEWED')){
      setNotice('Meta connection verified. '+(data.images?'Image library verified. ':'Image library unverified. ')+'Campaign creation is locked.');return;
    }
    const ledger=await request({action:'verify_ledger'});
    setNotice(data.images&&ledger.status==='VERIFIED_PASS'&&ledger.probeRolledBack===true?
      'Meta connection and image library verified. Campaign journal verified; test record rolled back.':'Setup could not be fully confirmed.');}
    catch(e){setNotice(e instanceof Error?e.message:'Connection unavailable.');}finally{setBusy(false);}}
  async function checkRegisteredRendition(){
    if(busy||!signedIn||!registeredRenditionReview)return;
    setBusy(true);setRenditionNotice('Checking the saved Meta image…');
    try {
      const r=await request({action:'review_registered_rendition'});
      if(r.source!=='BROS_DEMAND_REGISTERED_RENDITION_READ_ONLY'||r.contentApprovalVerified!==false||
         r.metaUploadAllowed!==false||r.campaignExecutionAllowed!==false||r.spendAuthorized!==false)
        throw Error();
      setRenditionNotice(r.state==='REVIEWED_META_RENDITION_MATCH'?
        'Meta image matches the reviewed “Saya fikir dulu” copy with the added colour profile. Review only; no campaign permission.':
        r.state==='PROVIDER_RENDITION_CHANGED'?'Meta returned a different file. Image verification is blocked.':
        'The saved Meta image could not be verified.');
    }catch{setRenditionNotice('The saved Meta image could not be verified.');}finally{setBusy(false);}
  }
  const blankDraft=!draftEdited&&!name&&!text&&!headline&&!description&&!image;
  async function loadOriginalReview(){
    if(busy||!signedIn||!registeredRenditionReview||!blankDraft)return;
    setBusy(true);setNotice('Loading the exact original JPG review draft.');
    try {
      const saved=await request({action:'load_registered_jpg_review_draft'});
      if(saved.source!=='BROS_REGISTERED_JPG_REVIEW_DRAFT'||saved.planSha256!==REGISTERED_JPG_PLAN_SHA256||
        saved.reviewOnly!==true||saved.campaignExecutionAllowed!==false||saved.spendAuthorized!==false)throw Error('Review draft could not be verified.');
      const frozen:Draft=saved.draft;
      const data=await request({action:'preview',draft:frozen});
      if(data.source!=='BROS_DEMAND_PAUSED_CREATOR'||data.plan?.planSha256!==REGISTERED_JPG_PLAN_SHA256||
         data.canCreate!==false||data.activationAvailable!==false)throw Error('The exact review-only plan could not be confirmed.');
      changed();
      setName(frozen.name);setBudget((frozen.budgetMinor/100).toFixed(2));setDays(frozen.durationDays);
      setStart(new Date(Date.parse(frozen.startTime)+8*3600000).toISOString().slice(0,16));
      setUrl(frozen.landingUrl);setText(frozen.primaryText);setHeadline(frozen.headline);setDescription(frozen.description);
      setImages(xs=>xs.some(x=>x.hash===frozen.imageHash)?xs:[...xs,{hash:frozen.imageHash,name:'Saya fikir dulu v01 (saved review reference)'}]);
      setImage(frozen.imageHash);setPreview(data);setUncertain(!!localStorage.getItem('bros-demand-paused:'+data.plan.planSha256));
      setNotice('Original JPG plan loaded for review only. No campaign can be created from this shortcut.');
    }catch(e){setNotice(e instanceof Error?e.message:'The original review plan could not be loaded.');}
    finally{setBusy(false);}
  }
  async function review(){if(busy)return;setJpgNotice('');setJpgPacket('');setJpgReceipt('');setJpgReceiptNotice('');setPacketNotice('');setBusy(true);setApproved(false);setResult(null);
    try{const data=await request({action:'preview',draft:draft()});
      if(data.source!=='BROS_DEMAND_PAUSED_CREATOR'||data.activationAvailable!==false)throw Error('Unexpected review response.');
      setPreview(data);setUncertain(!!localStorage.getItem('bros-demand-paused:'+data.plan.planSha256));
      setNotice(data.canCreate?'Exact campaign plan checked. Review the details before creating it.':'Review prepared; resolve the requirements shown below.');}
    catch(e){setPreview(null);setNotice(e instanceof Error?e.message:'Review unavailable.');}finally{setBusy(false);}}
  function downloadReview(){
    if(!preview||busy)return;
    const url=URL.createObjectURL(new Blob([packetJson],{type:'application/json'}));
    const anchor=document.createElement('a');anchor.href=url;
    anchor.download='bros-demand-review-'+preview.plan.planSha256.slice(0,12)+'.json';
    document.body.appendChild(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);
  }
  async function copyReview(){
    if(!packetJson||busy)return;
    try{await navigator.clipboard.writeText(packetJson);setPacketNotice('Review JSON copied. No campaign was changed.');}
    catch{setPacketNotice('Clipboard unavailable. Select and copy the JSON below.');}
  }
  async function verifyFreshPlan(){
    if(busy||!signedIn||!registeredRenditionReview||!freshPlanJson.trim())return;
    setBusy(true);setFreshReviewNotice('');setFreshExecution(null);setFreshConfirmed(false);setFreshHold(false);setFreshActionNotice('');
    try{
      const fields=['name','budgetMinor','durationDays','startTime','landingUrl','primaryText','headline','description','imageHash'];
      const value:unknown=JSON.parse(freshPlanJson);
      if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==fields.length||
        !fields.every(k=>Object.hasOwn(value,k)))throw Error('Use the exact plan draft JSON, without a receipt or approval.');
      const r=await request({action:'review_single_plan_acceptance',draft:value});
      if(r.source!=='BROS_DEMAND_SINGLE_PLAN_ACCEPTANCE_REVIEW'||typeof r.planSha256!=='string'||!(/^[a-f0-9]{64}$/).test(r.planSha256)||
         r.canCreate!==false||r.creationAuthorized!==false||r.activationAuthorized!==false||r.spendAuthorized!==false||
         r.durableAppendVerified!==false||r.providerExecutionVerified!==false||typeof r.creativeVerified!=='boolean'||
         typeof r.journalPreflightVerified!=='boolean'||
         r.status!==(r.creativeVerified&&r.journalPreflightVerified?'READ_ONLY_GATES_VERIFIED':'READ_ONLY_GATES_INCOMPLETE'))
        throw Error('Unexpected Preview response. No write was requested.');
      const configured=r.pausedExecutionConfigured===true;
      if(configured&&!(r.creativeVerified&&r.journalPreflightVerified))throw Error('Unexpected Preview response. No write was requested.');
      if(configured)setFreshExecution({draft:value,hash:r.planSha256});
      setFreshReviewNotice('Plan '+r.planSha256.slice(0,8)+': JPG '+(r.creativeVerified?'verified':'unverified')+
        '; journal '+(r.journalPreflightVerified?'verified':'unverified')+
        (configured?'. Read-only review complete. Any write is a separate operator action.':'. Campaign creation stays locked.'));
    }catch(e){setFreshReviewNotice(e instanceof SyntaxError?'The plan draft is not valid JSON.':e instanceof Error?e.message:'Read-only review unavailable.');}
    finally{setBusy(false);}
  }
  async function runFreshOperation(reconcile:boolean){
    if(!freshExecution||busy||!signedIn||(!reconcile&&(!freshConfirmed||freshHold)))return;
    const {draft,hash}=freshExecution;
    setBusy(true);setFreshConfirmed(false);setFreshActionNotice('');
    try{
      const r=await request({action:reconcile?'reconcile':'create_paused',draft,planSha256:hash,
        authorization:reconcile?'RECONCILE_PAUSED_ONLY':'CREATE_PAUSED_ONLY'});
      if(r.source!=='BROS_DEMAND_PAUSED_CREATOR'||r.planSha256!==hash||r.activationAvailable!==false||r.spendAuthorized!==false||
        !['CREATING_PAUSED','CREATED_PAUSED_VERIFIED','RECOVERED_PAUSED','RECOVERY_HELD'].includes(r.status)||
        (r.status!=='RECOVERY_HELD'&&(r.committedReadback!==true||r.providerReadbackVerified!==true)))
        throw Error('Write or readback unconfirmed. Reconcile this exact plan before trying another step.');
      if(r.status==='CREATED_PAUSED_VERIFIED'){
        setFreshExecution(null);setFreshHold(false);setFreshActionNotice('All PAUSED objects verified. Activation and spending remain unavailable.');
      }else{
        const held=r.status==='RECOVERY_HELD'||(reconcile&&r.canContinue!==true);
        setFreshHold(held);
        setFreshActionNotice(held?'Reconciliation is on hold. No automatic retry will be sent.':
          'The last step was verified. Confirm again only to run the next PAUSED step.');
      }
    }catch{
      setFreshHold(true);setFreshActionNotice('Operation not confirmed. Reconcile the exact plan before attempting another step.');
    }finally{setBusy(false);}
  }
  async function reviewOriginalJpg(){
    if(!preview||busy||!signedIn||!registeredRenditionReview||preview.plan.planSha256!==REGISTERED_JPG_PLAN_SHA256)return;
    setBusy(true);setJpgPacket('');setJpgNotice('Checking the original JPG reference and Meta rendition.');
    try {
      const r=await request({action:'review_registered_jpg_plan',draft:draft()});
      if(r.format!=='BROS_DEMAND_ORIGINAL_JPG_REVIEW_V1'||r.version!==1||r.planSha256!==preview.plan.planSha256||
         r.image?.imageHash!==preview.plan.imageHash||r.image?.mime!=='image/jpeg'||r.reviewOnly!==true||
         !['contentApprovalVerified','metaUploadAllowed','campaignExecutionAllowed','activationAuthorized','spendAuthorized'].every(k=>r[k]===false))throw Error();
      if(r.state!=='REVIEWED_META_RENDITION_MATCH')throw Error();
      setJpgNotice('Original JPG v01 and Meta rendition verified for this exact plan. CONTENT reuse is not approved.');
      setJpgPacket(JSON.stringify(r,null,2));
    } catch {setJpgNotice('The exact JPG could not be verified. CONTENT reuse remains unapproved.');}
    finally {setBusy(false);}
  }
  async function verifyJpgReceipt(){
    if(!preview||busy||!signedIn||preview.plan.planSha256!==REGISTERED_JPG_PLAN_SHA256||!jpgReceipt.trim())return;
    setBusy(true);setJpgReceiptNotice('Verifying the CONTENT signature and current Meta rendition.');
    try{
      const data=await request({action:'verify_signed_original_jpg',draft:draft(),receipt:jpgReceipt.trim()});
      if(data.status!=='SIGNED_JPG_REVIEW_ONLY'||data.planSha256!==preview.plan.planSha256||data.reviewOnly!==true||
         data.creativeEvidenceOnly!==true||!['metaUploadAllowed','campaignExecutionAllowed','activationAuthorized','spendAuthorized']
           .every(k=>data[k]===false))throw Error();
      setJpgReceiptNotice('CONTENT signature verified for this JPG and this plan. Campaign creation and spending stay locked.');
    }catch{setJpgReceiptNotice('The CONTENT receipt could not be verified. Check the original plan, signer or expiry.');}
    finally{setBusy(false);}
  }
  async function reviewCreative(){
    if(busy||!signedIn)return;
    setBusy(true);setCreativeReview(null);setCreativeNotice('Checking the original and its reuse approval…');
    try {
      const frozenAsset=assetId.trim(), frozenVersion=creativeVersion.trim();
      const override=reviewImageHash.trim();
      const data:CreativeReview=await request({action:'review_creative',draft:draft(override||image),assetId:frozenAsset,creativeVersion:frozenVersion});
      if(data.source!=='BROS_DEMAND_CONTENT_CREATIVE_REVIEW'||data.state!=='REVIEW_ONLY_NOT_AUTHORIZED'||
         data.assetId!==frozenAsset||data.creativeVersion!==frozenVersion||
         (preview&&(!override||override===image)&&data.planSha256!==preview.plan.planSha256)||
         ![data.planSha256,data.reviewDigest,data.mediaSha256].every(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x))||
         typeof data.approvalEvidenceId!=='string'||data.metaUploadAllowed!==false||data.campaignExecutionAllowed!==false)
        throw Error('Creative review response could not be verified.');
      setCreativeReview(data);setCreativeNotice(data.metaImageMatch==='EXACT_BYTES' ?
        'The Meta image matches the approved CONTENT original byte for byte. This does not approve campaign creation.' :
        data.metaImageMatch==='DIFFERENT_BYTES' ?
        'The Meta image file differs from the approved original. Meta may have re-encoded it; no match was certified.' :
        'Original and reuse approval verified. The selected Meta image has not been confirmed as an exact match.');
    } catch(e){setCreativeNotice(e instanceof Error?e.message:'Creative review is unavailable.');}
    finally{setBusy(false);}
  }
  async function create(){if(!preview?.canCreate||!approved||busy||uncertain)return;
    const frozen=draft(),hash=preview.plan.planSha256;setBusy(true);setNotice('Creating reviewed campaign objects in PAUSED status…');
    try{
      localStorage.setItem('bros-demand-paused:'+hash,JSON.stringify({planSha256:hash,state:'submitted'}));
      for(let i=0;i<4;i++){
        const data=await request({action:'create_paused',draft:frozen,planSha256:hash,authorization:'CREATE_PAUSED_ONLY'});
        if(data.source!=='BROS_DEMAND_PAUSED_CREATOR'||data.planSha256!==hash||data.providerReadbackVerified!==true||
           data.committedReadback!==true||data.activationAvailable!==false||data.spendAuthorized!==false)throw Error('Result unconfirmed; reconcile the saved plan.');
        setResult(data.objects);localStorage.setItem('bros-demand-paused:'+hash,JSON.stringify(data));
        if(data.status==='CREATED_PAUSED_VERIFIED'){setNotice('All four objects verified. The campaign, ad set and ad are PAUSED.');setUncertain(true);return;}
        if(data.status!=='CREATING_PAUSED')throw Error('Unexpected state; reconcile before retrying.');
        setNotice('PAUSED creation: '+data.completedSteps+' of 4 steps confirmed.');
      }
      throw Error('Creation did not complete. Reconcile the saved plan before retrying.');
    }catch(e){setUncertain(true);setNotice(e instanceof Error?e.message:'Result unconfirmed. Reconcile before retrying.');}
    finally{setBusy(false);}
  }
  async function reconcile(){if(!preview||busy)return;setBusy(true);setRecovery(null);
    try{const data=await request({action:'reconcile',draft:draft(),planSha256:preview.plan.planSha256,authorization:'RECONCILE_PAUSED_ONLY'});
      if(data.source!=='BROS_DEMAND_PAUSED_CREATOR'||data.planSha256!==preview.plan.planSha256||data.activationAvailable!==false||data.spendAuthorized!==false)throw Error('Recovery response unverified.');
      setRecovery(data.discovery||null);
      setRetryReceipt(data.recoveryReceipt||null);setRetryApproved(false);
      if(data.status==='RECOVERY_HELD'){setUncertain(true);setNotice(data.discovery.validation?.userTitle||('Recovery held: '+data.discovery.status+'. No creation or confirmation was performed.'));return;}
      if(!data.providerReadbackVerified||!data.committedReadback||
         !['CREATED_PAUSED_VERIFIED','RECOVERED_PAUSED'].includes(data.status))throw Error('Recovery readback unverified.');
      const complete=data.status==='CREATED_PAUSED_VERIFIED';
      const canContinue=!complete&&data.canContinue===true;
      const continuationBlocked=!complete&&!canContinue;
      setResult(data.objects);setUncertain(complete);
      setPreview({...preview,canCreate:canContinue,blockers:continuationBlocked?preview.blockers:[]});
      setApproved(false);
      localStorage.setItem('bros-demand-paused:'+preview.plan.planSha256,JSON.stringify(data));
      setNotice(complete?'All four recorded objects verified. The campaign, ad set and ad are PAUSED.':
        continuationBlocked?'Recorded steps checked. Any remaining creation requires exact owner approval and verified creative evidence.':
        'Recorded steps checked. Review the same plan to continue the remaining stages.');
    }catch(e){setUncertain(true);setNotice(e instanceof Error?e.message:'Recovery unverified.');}finally{setBusy(false);}}
  async function retryCreative(){if(!preview||!retryReceipt||!retryApproved||busy)return;setBusy(true);
    try{const data=await request({action:'retry_creative',draft:draft(),planSha256:preview.plan.planSha256,
      recoveryReceipt:retryReceipt,authorization:'RETRY_RECONCILED_PAUSED_CREATIVE'});
      if(data.source!=='BROS_DEMAND_PAUSED_CREATOR'||data.planSha256!==preview.plan.planSha256||data.activationAvailable!==false||data.spendAuthorized!==false)throw Error('Retry result unverified.');
      setRecovery(data.discovery||null);
      if(data.status==='RECOVERY_HELD'){setNotice(data.discovery.validation?.userTitle||'Retry held. Meta validation must pass and no matching creative may exist.');return;}
      if(!data.providerReadbackVerified||!data.committedReadback)throw Error('Retry readback unverified.');
      setResult(data.objects);setUncertain(!data.canContinue);setPreview({...preview,canCreate:data.canContinue,blockers:[]});
      setRetryReceipt(null);setRetryApproved(false);setApproved(false);setNotice('Recovery creative verified. Continue the same reviewed plan to finish the remaining ad.');
    }catch(e){setUncertain(true);setNotice(e instanceof Error?e.message:'Retry outcome unverified; reconcile before continuing.');}finally{setBusy(false);}}
  return <section className='auth-form' aria-labelledby='paused-creator-title' style={{border:'1px solid #52647a',padding:'1.2rem',borderRadius:12,marginBottom:'2rem'}}>
    <h3 id='paused-creator-title'>Review a PAUSED campaign plan</h3><p>Malaysia · ages 21–45 · Facebook and Instagram feeds · Website Purchase · RM140 lifetime plan ceiling.</p>
    <p role='status'>{notice}</p><button type='button' disabled={!signedIn||busy} onClick={connect}>Check connection and load images</button>
    {registeredRenditionReview&&<div>
      <button type='button' disabled={!signedIn||busy} onClick={checkRegisteredRendition}>Check “Saya fikir dulu” Meta image</button>
      <button type='button' disabled={!signedIn||busy||!blankDraft} onClick={loadOriginalReview}>Load exact JPG v01 review plan</button>
      {!blankDraft&&<p>The shortcut does not overwrite the current draft. Open a fresh tab to use it again.</p>}
      {renditionNotice&&<p role='status'>{renditionNotice}</p>}
    </div>}
    {registeredRenditionReview&&signedIn&&<fieldset>
      <legend>Read-only acceptance for a fresh JPG plan</legend>
      <p>Use only the exact plan draft JSON, not the signed receipt or any credentials.</p>
      <label>Exact plan draft JSON<textarea rows={4} maxLength={8192} disabled={busy} value={freshPlanJson}
        onChange={e=>{setFreshPlanJson(e.target.value);setFreshReviewNotice('');setFreshActionNotice('');
          setFreshExecution(null);setFreshConfirmed(false);setFreshHold(false);}} /></label>
      <button type='button' disabled={busy||!freshPlanJson.trim()} onClick={verifyFreshPlan}>Verify JPG and Neon journal</button>
      {freshReviewNotice&&<p role='status'>{freshReviewNotice}</p>}
      {freshExecution&&<div>
        <p>Exact plan <code>{freshExecution.hash.slice(0,8)}</code>. One explicit PAUSED step per submission. No activation or spend.</p>
        <label><input type='checkbox' checked={freshConfirmed} disabled={busy||freshHold}
          onChange={e=>setFreshConfirmed(e.target.checked)}/> Confirm one PAUSED step for this exact plan</label>
        <button type='button' disabled={busy||freshHold||!freshConfirmed} onClick={()=>void runFreshOperation(false)}>Run one PAUSED step</button>
        <button type='button' disabled={busy} onClick={()=>void runFreshOperation(true)}>Reconcile this exact plan</button>
      </div>}
      {freshActionNotice&&<p role='status'>{freshActionNotice}</p>}
    </fieldset>}
    {setup.length>0&&<ul>{setup.map(x=><li key={x}>{blockers[x]||'A setup requirement remains unverified.'}</li>)}</ul>}
    <label>Campaign name<input value={name} maxLength={100} disabled={busy} onChange={e=>{changed();setName(e.target.value);}}/></label>
    <label>Lifetime budget (MYR)<input value={budget} inputMode='decimal' disabled={busy} onChange={e=>{changed();setBudget(e.target.value);}}/></label>
    <label>Start time (Malaysia)<input type='datetime-local' value={start} disabled={busy} onChange={e=>{changed();setStart(e.target.value);}}/></label>
    <label>Duration<select value={days} disabled={busy} onChange={e=>{changed();setDays(Number(e.target.value));}}>{[1,2,3,4,5,6,7].map(d=><option key={d} value={d}>{d} days</option>)}</select></label>
    <label>Landing page<input type='url' value={url} disabled={busy} onChange={e=>{changed();setUrl(e.target.value);}}/></label>
    <label>Existing Meta image<select value={image} disabled={busy} onChange={e=>{changed();setImage(e.target.value);}}><option value=''>Choose an image from this ad account</option>
      {images.map(x=><option key={x.hash} value={x.hash}>{x.name}</option>)}</select></label>
    <label>Primary text<textarea value={text} maxLength={4000} rows={6} disabled={busy} onChange={e=>{changed();setText(e.target.value);}}/></label>
    <label>Headline<input value={headline} maxLength={120} disabled={busy} onChange={e=>{changed();setHeadline(e.target.value);}}/></label>
    <label>Description<input value={description} maxLength={200} disabled={busy} onChange={e=>{changed();setDescription(e.target.value);}}/></label>
    <button type='button' disabled={!signedIn||busy||!image||!name||!text||!headline} onClick={review}>Review exact campaign plan</button>
    {signedIn&&<fieldset>
      <legend>Verify an approved CONTENT original</legend>
      <label>CONTENT asset ID<input value={assetId} maxLength={128} disabled={busy}
        onChange={e=>{clearCreativeReview();setAssetId(e.target.value);}}/></label>
      <label>CONTENT asset version<input value={creativeVersion} maxLength={128} disabled={busy}
        onChange={e=>{clearCreativeReview();setCreativeVersion(e.target.value);}}/></label>
      <label>Meta image reference for review<input value={reviewImageHash} maxLength={32} disabled={busy}
        placeholder={image?'Use the selected account image':'Enter an existing Meta image hash'}
        onChange={e=>{clearCreativeReview();setReviewImageHash(e.target.value);}}/></label>
      <button type='button' disabled={busy||!assetId.trim()||!creativeVersion.trim()||
        !/^[a-f0-9]{32}$/.test(reviewImageHash.trim()||image)||!name||!text||!headline}
        onClick={reviewCreative}>Verify original for this plan</button>
      {creativeNotice&&<p role='status'>{creativeNotice}</p>}
      {creativeReview&&<details><summary>Creative review references</summary>
        <p>Original SHA-256 <code>{creativeReview.mediaSha256}</code></p>
        <p>Approval <code>{creativeReview.approvalEvidenceId}</code></p>
        <p>Plan <code>{creativeReview.planSha256}</code></p>
        <p>Review <code>{creativeReview.reviewDigest}</code></p>
      </details>}
    </fieldset>}
    {preview&&<div><h4>Reviewed plan</h4><p>{preview.plan.name} · RM{(preview.plan.budgetMinor/100).toFixed(2)} lifetime · {preview.plan.durationDays} days</p>
      <p>Start: {new Date(preview.plan.startTime).toLocaleString('en-MY',{timeZone:'Asia/Kuala_Lumpur'})} MYT</p><p>Destination: {preview.plan.landingUrl}</p>
      <p>End: {new Date(preview.plan.endTime).toLocaleString('en-MY',{timeZone:'Asia/Kuala_Lumpur'})} MYT</p>
      <p>{PAUSED_PLAN_TARGET.country} · ages {PAUSED_PLAN_TARGET.ageMin}–{PAUSED_PLAN_TARGET.ageMax} · {PAUSED_PLAN_TARGET.placements.join(' & ')} · {PAUSED_PLAN_TARGET.objective}</p>
      <details open><summary>Exact creative and copy</summary>
        <dl><dt>Image reference</dt><dd><code>{preview.plan.imageHash}</code></dd>
          <dt>Primary text</dt><dd style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{preview.plan.primaryText}</dd>
          <dt>Headline</dt><dd>{preview.plan.headline}</dd>
          <dt>Description</dt><dd>{preview.plan.description||'None'}</dd>
          <dt>Call to action</dt><dd>{PAUSED_PLAN_TARGET.cta}</dd></dl>
      </details>
      <button type='button' disabled={busy} onClick={downloadReview}>Download review only (JSON)</button>
      <details><summary>View or copy review JSON</summary>
        <label>Review JSON<textarea readOnly value={packetJson} rows={8} onFocus={e=>e.currentTarget.select()} /></label>
        <button type='button' disabled={busy} onClick={copyReview}>Copy review JSON</button>
        {packetNotice&&<p role='status'>{packetNotice}</p>}
      </details>
      <p>This file is for review only. It does not approve or create a campaign.</p>
      {registeredRenditionReview&&preview.plan.planSha256===REGISTERED_JPG_PLAN_SHA256&&<div>
        <button type='button' disabled={busy||!signedIn} onClick={reviewOriginalJpg}>Review original JPG v01 for this plan</button>
        {jpgNotice&&<p role='status'>{jpgNotice}</p>}
        {jpgPacket&&<details><summary>View JPG review evidence</summary>
          <label>JPG review evidence<textarea readOnly rows={8} value={jpgPacket} onFocus={e=>e.currentTarget.select()}/></label>
        </details>}
      </div>}
      {registeredRenditionReview&&preview.plan.planSha256===REGISTERED_JPG_PLAN_SHA256&&<div>
        <a href="https://bros-commercial-intelligence-git-e0a70b-bolehejassolutions-8492.vercel.app/internal/neon-preview/content-review#original-jpg-v01">Open CONTENT Preview to sign</a>
        <label>Signed CONTENT JPG receipt<textarea rows={4} maxLength={4096} disabled={busy} value={jpgReceipt}
          onChange={e=>{setJpgReceipt(e.target.value);setJpgReceiptNotice('');}}/></label>
        <button type="button" disabled={busy||!signedIn||!jpgReceipt.trim()} onClick={verifyJpgReceipt}>Verify signed CONTENT JPG receipt</button>
        {jpgReceiptNotice&&<p role="status">{jpgReceiptNotice}</p>}
      </div>}
      {preview.journalReview&&<p role='status'>{preview.journalReview.status==='SCOPED_POLICY_VERIFIED'?
        'Neon DEV journal policy verified for this exact plan. Journal write access and Meta actions remain locked.':
        preview.journalReview.status==='EXPIRED'?'The DEV journal review window for this plan expired. No writes are enabled.':
        'The DEV journal policy could not be verified. No writes are enabled.'}</p>}
      {preview.blockers.length>0&&<ul>{preview.blockers.map(x=><li key={x}>{blockers[x]||'A setup requirement remains unverified.'}</li>)}</ul>}
      {uncertain&&<p>A submission already exists for this plan. Reconcile its recorded objects before submitting another operation.</p>}
      <button type='button' disabled={busy||!signedIn} onClick={reconcile}>Reconcile existing PAUSED objects</button>
      {recovery!==null&&<details open><summary>Recovery readback checks</summary><pre>{JSON.stringify(recovery,null,2)}</pre></details>}
      {retryReceipt&&<div><p>No exact matching creative was found. One guarded retry is available only after fresh Meta validation passes. It reuses this campaign and ad set and remains PAUSED.</p>
        <label><input type='checkbox' checked={retryApproved} disabled={busy} onChange={e=>setRetryApproved(e.target.checked)}/>I approve one reconciled creative retry in PAUSED status.</label>
        <button type='button' disabled={busy||!retryApproved||!signedIn} onClick={retryCreative}>Retry reconciled creative — PAUSED</button></div>}
      <label><input type='checkbox' checked={approved} disabled={!preview.canCreate||busy||uncertain} onChange={e=>setApproved(e.target.checked)}/>I approve creating this reviewed campaign in PAUSED status.</label>
      <button type='button' disabled={!preview.canCreate||!approved||busy||uncertain} onClick={create}>Create reviewed campaign — PAUSED</button>
      <details><summary>Plan and operation references</summary><p>Plan: <code>{preview.plan.planSha256}</code></p>{result&&Object.entries(result).map(([kind,id])=><p key={kind}>{kind}: {id}</p>)}</details>
    </div>}
  </section>;
}
