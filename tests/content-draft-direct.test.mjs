import {test} from 'node:test';
import assert from 'node:assert/strict';
import {approvedOrigin,draftFromWorkspace,selectDirectDraft,directEvent,directMessage} from '../lib/bci/content-draft-direct.ts';
const ws='22222222-2222-4222-8222-222222222222';
const cid='bf54f02f-1a42-4de8-b0e9-08a698096e96';
const nonce='83485742-6873-4beb-9c82-2d26ecdb8aec';
const source='https://content-preview.example.test';
const client={};const wrong={};
const sample={workspace_id:ws,id:cid,product_service:'Kempen ujian',objective:'Uji serahan',status:'draft',description:'DO_NOT_COPY',notes:'PRIVATE'};
test('same existing draft ID and only four allowlisted values cross the boundary',()=>{
 const payload=draftFromWorkspace(sample,ws);
 assert.deepEqual(payload,{campaignId:cid,product:'Kempen ujian',objective:'Uji serahan',status:'draft'});
 assert.equal(draftFromWorkspace(sample,cid),null);
 assert.equal(draftFromWorkspace({...sample,status:'completed'},ws),null);
 assert.equal(selectDirectDraft({...payload,objective:'x'.repeat(2001)}),null);
 assert.equal(JSON.stringify(directMessage('draft',nonce,payload)).includes('PRIVATE'),false);
});
test('origin, window and nonce must all match',()=>{
 const event={origin:source,source:client,data:directMessage('ready',nonce)};
 assert.ok(directEvent(event,client,source,nonce,'ready'));
 assert.equal(directEvent({...event,origin:'https://elsewhere.example.test'},client,source,nonce,'ready'),false);
 assert.equal(directEvent({...event,source:wrong},client,source,nonce,'ready'),false);
 assert.equal(directEvent(event,client,source,cid,'ready'),false);
 assert.equal(directEvent(event,client,source,nonce,'received'),false);
});
test('only exact HTTPS origins can be supplied',()=>{
 assert.equal(approvedOrigin(source),source);
 for(const u of ['https://content-preview.example.test/elsewhere','http://content-preview.example.test','https://foo@content-preview.example.test','*',undefined]) assert.equal(approvedOrigin(u),null);
});
