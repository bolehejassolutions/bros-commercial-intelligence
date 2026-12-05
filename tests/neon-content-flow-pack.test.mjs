import test from 'node:test';
import assert from 'node:assert/strict';
import {buildContentFlowPack,buildContentFlowPackDraft} from '../lib/content/neon-content-flow-pack.ts';

const workspace='workspace';
const campaign={id:'campaign',workspace_id:workspace,product_service:'Servis basikal',private_note:'NO_PRIVATE_FIELDS'};
const item={id:'own-video',campaign_id:campaign.id,type:'video_scenes'};
const one={id:'one',content_item_id:item.id,scene_number:1,duration_seconds:'5.50',
 visual_prompt:'Besarkan buku servis',dialogue:'Dah semak?',continuity_lock:'Apron hitam'};
const two={id:'two',content_item_id:item.id,scene_number:2,duration_seconds:3,
 visual_prompt:'Tunjuk tarikh servis',motion_prompt:'Tolak kamera perlahan',narration:'Ini tarikhnya.'};

test('formats only the chosen campaign’s saved scenes, in order, as a draft',()=>{
 const outside={id:'outside',campaign_id:'other',type:'video_scenes'};
 const wrongType={id:'script',campaign_id:campaign.id,type:'script'};
 const pack=buildContentFlowPack(workspace,campaign,[item,outside,wrongType],[
  two,one,{...one,id:'out',content_item_id:outside.id,visual_prompt:'FOREIGN_SCENE'},
  {...one,id:'another',content_item_id:wrongType.id,visual_prompt:'NON_VIDEO_SCENE'},
 ]);
 assert.match(pack,/DRAF PEK GOOGLE FLOW/);
 assert.match(pack,/BABAK 1 \| 5\.5s sasaran[\s\S]*BABAK 2 \| 3s sasaran/);
 for(const part of ['Dah semak?','Apron hitam','Tolak kamera perlahan','Ini tarikhnya.','logo rasmi'])assert.ok(pack.includes(part));
 for(const excluded of ['FOREIGN_SCENE','NON_VIDEO_SCENE','NO_PRIVATE_FIELDS'])assert.ok(!pack.includes(excluded));
});

test('does not export incomplete or ambiguous video packs',()=>{
 for(const [items,scenes] of [
  [[],[one]],[[item],[]],[[item],[two]],[[item],[one,{...two,scene_number:1}]],
  [[item],[one,{...two,id:one.id}]],[[item],[{...one,duration_seconds:' 0 '}]],
  [[item],[{...one,visual_prompt:' '}]],[[item,{...item,id:'second-video'}],[one]],
 ])assert.equal(buildContentFlowPack(workspace,campaign,items,scenes),null);
 assert.equal(buildContentFlowPack('other-workspace',campaign,[item],[one]),null);
});

test('builds one selected scene prompt with shared context and no neighboring scenes',()=>{
 const draft=buildContentFlowPackDraft(workspace,campaign,[item],[two,one]);
 assert.deepEqual(draft.clips.map(({number,duration})=>[number,duration]),[[1,5.5],[2,3]]);
 assert.match(draft.clips[0].text,/Servis basikal[\s\S]*logo rasmi[\s\S]*BABAK 1[\s\S]*Apron hitam/);
 assert.doesNotMatch(draft.clips[0].text,/BABAK 2|Ini tarikhnya/);
 assert.match(draft.clips[1].text,/BABAK 2[\s\S]*Ini tarikhnya/);
 assert.doesNotMatch(draft.clips[1].text,/BABAK 1|Dah semak/);
 assert.equal(draft.text,buildContentFlowPack(workspace,campaign,[item],[two,one]));
 assert.equal(buildContentFlowPackDraft(workspace,campaign,[item],[two]),null);
});
