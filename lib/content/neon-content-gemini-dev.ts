/** Structured Gemini transport for guarded DEV planners only. */
import {ContentGenerationRejected} from './neon-content-generation-contract.ts';
import {campaignPlanSchema,qualityReviewSchema} from './neon-content-structured-provider.ts';

export const geminiDevModel='gemini-3.1-flash-lite';
const endpoint='https://generativelanguage.googleapis.com/v1beta/models/'+geminiDevModel+':generateContent';
const record=(value:unknown):Record<string,unknown>|null=>
 value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null;

function parseOutput(value:unknown):unknown{
 const result=record(value);
 if(!result||record(result.promptFeedback)?.blockReason||!Array.isArray(result.candidates)||result.candidates.length!==1)
  throw new ContentGenerationRejected('Gemini did not return one completed answer');
 const candidate=record(result.candidates[0]);
 const parts=record(candidate?.content)?.parts;
 if(candidate?.finishReason!=='STOP'||!Array.isArray(parts))
  throw new ContentGenerationRejected('Gemini did not complete');
 let text='';
 for(const raw of parts){
  const part=record(raw);
  if(part?.thought===true)continue;
  if(typeof part?.text!=='string'||Object.keys(part).some(key=>!['text','thought','thoughtSignature'].includes(key)))
   throw new ContentGenerationRejected('Unexpected Gemini response part');
  if(text.length+part.text.length>150000)throw new ContentGenerationRejected('Gemini output too large');
  text+=part.text;
 }
 try{return JSON.parse(text);}catch{throw new ContentGenerationRejected('Invalid Gemini JSON');}
}

/** Only guarded synthetic or fixed public-preset callers. No fallback or retry. */
export function createContentGeminiDevGenerator(config:Readonly<{
 enabled:boolean;dataMode:'synthetic-only'|'reviewed-public-preset';apiKey:string;
}>,transport:typeof fetch){
 if(config?.enabled!==true||!['synthetic-only','reviewed-public-preset'].includes(config.dataMode)||typeof transport!=='function')
  throw new Error('Gemini synthetic DEV mode is not enabled');
 const key=config.apiKey;
 if(typeof key!=='string'||!/^(?:[A-Za-z0-9_-]{20,120}|AQ\.[A-Za-z0-9_-]{20,220})$/.test(key))throw new Error('Gemini DEV credential missing or invalid');
 return async function generate(prompt:string,schema:Readonly<Record<string,unknown>>,name:string):Promise<unknown>{
  if(typeof prompt!=='string'||prompt.length<30||prompt.length>80000||
     !((name==='bros_campaign'&&schema===campaignPlanSchema)||(name==='bros_qc'&&schema===qualityReviewSchema)))
   throw new ContentGenerationRejected('Invalid Gemini structured request');
  let response:Response;
  try{
   response=await transport(endpoint,{
    method:'POST',headers:{'x-goog-api-key':key,'content-type':'application/json'},
    body:JSON.stringify({contents:[{role:'user',parts:[{text:prompt}]}],
     generationConfig:{candidateCount:1,maxOutputTokens:12000,responseMimeType:'application/json',responseJsonSchema:schema}}),
    cache:'no-store',redirect:'error',signal:AbortSignal.timeout(name==='bros_qc'?90000:45000)
   });
  }catch{throw new ContentGenerationRejected('Gemini request unavailable');}
  if(!response.ok)throw new ContentGenerationRejected('Gemini request unsuccessful');
  let body:unknown;
  try{body=await response.json();}catch{throw new ContentGenerationRejected('Invalid Gemini response envelope');}
  return parseOutput(body);
 };
}
