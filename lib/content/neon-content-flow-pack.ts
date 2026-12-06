import type {ContentHandoffCampaign,ContentHandoffItem,ContentHandoffScene} from './neon-content-campaign-handoff';

const clean=(value:unknown)=>typeof value==='string'?value.trim():'';
const asDuration=(value:unknown)=>{
 const seconds=typeof value==='number'?value:/^\d+(\.\d+)?$/.test(clean(value))?Number(value):NaN;
 return Number.isFinite(seconds)&&seconds>0?seconds:null;
};

export type ContentFlowPackDraft=Readonly<{text:string;clips:readonly Readonly<{number:number;duration:number;text:string}>[]}>;

/** Formats already loaded, authorized campaign content; never sends it to a provider. */
export function buildContentFlowPackDraft(
 workspaceId:string,campaign:ContentHandoffCampaign,
 items:readonly ContentHandoffItem[],scenes:readonly ContentHandoffScene[],
):ContentFlowPackDraft|null{
 if(!workspaceId||campaign.workspace_id!==workspaceId)return null;
 const parents=items.filter(item=>item.campaign_id===campaign.id&&item.type==='video_scenes');
 if(parents.length!==1||!parents[0].id)return null;
 const selected=scenes.filter(scene=>scene.content_item_id===parents[0].id);
 if(!selected.length||new Set(selected.map(scene=>scene.id)).size!==selected.length)return null;
 const clips=selected.map(scene=>({
  number:typeof scene.scene_number==='number'?scene.scene_number:NaN,
  duration:asDuration(scene.duration_seconds),
  visual:clean(scene.visual_prompt),motion:clean(scene.motion_prompt),
  narration:clean(scene.narration),dialogue:clean(scene.dialogue),continuity:clean(scene.continuity_lock),
 })).sort((a,b)=>a.number-b.number);
 if(clips.some((clip,index)=>clip.number!==index+1||clip.duration===null||!clip.visual))return null;
 const common=[
  'DRAF PEK GOOGLE FLOW | BROS CONTENT',
  ...(clean(campaign.product_service)?['Kempen: '+clean(campaign.product_service)]:[]),
  ...(clean(campaign.audience)?['Sasaran: '+clean(campaign.audience)]:[]),
  'ARAHAN UMUM',
  'Jana satu klip pada satu masa. Kekalkan watak, pakaian dan prop antara babak kecuali arahan asal menyatakan perubahan.',
  'Masa di bawah ialah sasaran suntingan. Semak tempoh yang disokong dalam Flow sebelum jana.',
  'Kekalkan dialog dan naratif yang disimpan. Jika kedua-duanya kosong, jangan tambah pertuturan.',
  'Jangan jana logo. Jika perlu, tindih fail logo rasmi tanpa mengubahnya semasa penyuntingan.',
  'Teks draf untuk semakan manusia. Tiada media, kelulusan atau penerbitan disertakan.',
 ];
 const sections=clips.map(clip=>({number:clip.number,duration:clip.duration!,lines:[
   `BABAK ${clip.number} | ${clip.duration}s sasaran`,
   'Visual: '+clip.visual,
   ...(clip.motion?['Gerakan: '+clip.motion]:[]),
   ...(clip.narration?['Naratif: '+clip.narration]:[]),
   ...(clip.dialogue?['Dialog: '+clip.dialogue]:[]),
   ...(clip.continuity?['Kesinambungan: '+clip.continuity]:[]),
  ]}));
 const format=(lines:string[][])=>[...common,...lines.flatMap(section=>['',...section])].join('\n');
 return {text:format(sections.map(section=>section.lines)),clips:sections.map(({number,duration,lines})=>({number,duration,text:format([lines])}))};
}

export function buildContentFlowPack(
 workspaceId:string,campaign:ContentHandoffCampaign,
 items:readonly ContentHandoffItem[],scenes:readonly ContentHandoffScene[],
):string|null{
 return buildContentFlowPackDraft(workspaceId,campaign,items,scenes)?.text??null;
}
