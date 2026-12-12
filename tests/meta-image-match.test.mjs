import assert from "node:assert/strict";
import test from "node:test";
import {createHash} from "node:crypto";
import {compareMetaImageBytes} from "../lib/demand/meta-image-match.ts";
import {createPausedCampaignProvider} from "../lib/demand/meta-paused-campaign-provider.ts";

const original=Buffer.from("fake image bytes fixture");
const sha=createHash("sha256").update(original).digest("hex");
const cdn="https://scontent-kul1-1.xx.fbcdn.net/v/mock.png?_ref=fixture";
const imageHash="a".repeat(32);
const png=body=>new Response(body,{headers:{"content-type":"image/png"}});

test("ad account image is selected by exact hash; only credential-free GET reaches the CDN",async()=>{
  const calls=[];
  const p=createPausedCampaignProvider("fixture-token","fixture-secret",async(input,init)=>{
    const u=new URL(input);calls.push(u.origin);
    assert.equal(init.method,"GET");
    if(u.hostname==="graph.facebook.com"){
      assert.match(u.pathname,/\/act_\d+\/adimages$/);
      assert.equal(u.searchParams.get("hashes"),JSON.stringify([imageHash]));
      assert.equal(new Headers(init.headers).get("authorization"),"Bearer fixture-token");
      return Response.json({data:[{hash:imageHash,url:cdn}]});
    }
    assert.equal(u.href,cdn);
    assert.equal(init.redirect,"error");
    assert.equal(init.credentials,"omit");
    assert.equal(new Headers(init.headers).get("authorization"),null);
    assert.equal(u.searchParams.has("appsecret_proof"),false);
    return png(original);
  });
  assert.equal(await p.matchImage(imageHash,sha),"EXACT_BYTES");
  assert.equal(calls.length,2);
});

test("missing, ambiguous or unrelated Meta references do not fetch any image",async()=>{
  for(const data of [[],[{hash:"b".repeat(32),url:cdn}],[{hash:imageHash,url:cdn},{hash:imageHash,url:cdn}]]){
    let count=0;
    const p=createPausedCampaignProvider("fixture-token","fixture-secret",async()=>{count++;return Response.json({data});});
    assert.equal(await p.matchImage(imageHash,sha),"UNVERIFIED");
    assert.equal(count,1);
  }
});

test("exact SHA is required and unverifiable downloads do not become approvals",async()=>{
  assert.equal(await compareMetaImageBytes(cdn,sha,async()=>png("transcoded variant")),"DIFFERENT_BYTES");
  assert.equal(await compareMetaImageBytes(cdn,sha,async()=>new Response(original,{headers:{"content-type":"text/html"}})),"UNVERIFIED");
  assert.equal(await compareMetaImageBytes(cdn,sha,async()=>Response.redirect(cdn)),"UNVERIFIED");
  assert.equal(await compareMetaImageBytes(cdn,sha,async()=>new Response(original,{headers:{"content-type":"image/png","content-length":String(12*1024*1024+1)}})),"UNVERIFIED");
  for(const u of ["http://x.fbcdn.net/x","https://fbcdn.net.example.com/x","https://a:b@x.fbcdn.net/x"]){
    let called=false;
    assert.equal(await compareMetaImageBytes(u,sha,async()=>{called=true;return png(original);}),"UNVERIFIED");
    assert.equal(called,false);
  }
});

test("JPEG readback is bounded, exact-reference GET only and rejects other MIME types",async()=>{
  const calls=[];
  const build=(mime)=>createPausedCampaignProvider("fixture-token","fixture-secret",async(input,init)=>{
    const u=new URL(input);calls.push(u.origin);assert.equal(init.method,"GET");
    if(u.hostname==="graph.facebook.com")return Response.json({data:[{hash:imageHash,url:cdn}]});
    assert.equal(init.credentials,"omit");assert.equal(new Headers(init.headers).get("authorization"),null);
    return new Response(original,{headers:{"content-type":mime}});
  });
  assert.deepEqual(await build("image/jpeg").readJpgRendition(imageHash),original);
  assert.equal(await build("image/png").readJpgRendition(imageHash),null);
  assert.equal(calls.length,4);
});
