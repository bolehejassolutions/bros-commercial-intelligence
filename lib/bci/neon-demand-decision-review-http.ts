/** GET-only, exact Preview route, no tenant selector or client-supplied evidence. */
import {isNeonPreviewEnabled,type NeonPreviewEnvironment} from "./neon-preview-handler.ts";
import {parseDemandDecisionReview,type DemandDecisionReview} from "./demand-decision-review-contract.ts";
const path="/api/internal/neon-lineage-receipt";
const headers={"Cache-Control":"private, no-store, max-age=0",Pragma:"no-cache",Vary:"Authorization","X-Content-Type-Options":"nosniff"};
const deny=(status:number)=>Response.json({error:"BCI private decision review denied."},{status,headers});
export function createDemandDecisionReviewHttpHandler(deps:{env:()=>NeonPreviewEnvironment;review:(jwt:string)=>Promise<DemandDecisionReview>}){
  return async (request:Request):Promise<Response>=>{
    if(!isNeonPreviewEnabled(deps.env()))return deny(404);
    if(request.method!=="GET")return Response.json({error:"Method not allowed."},{status:405,headers:{...headers,Allow:"GET"}});
    let url:URL;try{url=new URL(request.url);}catch{return deny(400);}
    if(url.pathname!==path || url.search!=="?operation=demand-meta-review-v1"||url.hash||
       request.url.length>4096 || request.body!==null || request.headers.has("content-type") ||
       request.headers.has("transfer-encoding")||Number(request.headers.get("content-length")||0)!==0 ||
       ["x-tenant-id","x-user-id","x-principal-id","x-bci-tenant-id","x-admin","x-role","x-product",
         "x-operator-id","x-receipt-id"].some(k=>request.headers.has(k)))return deny(400);
    if((request.headers.has("origin")&&request.headers.get("origin")!==url.origin)||
       (request.headers.has("sec-fetch-site")&&request.headers.get("sec-fetch-site")!=="same-origin"))return deny(403);
    const a=request.headers.get("authorization");
    if(!a || a.length>16007 || !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(a))return deny(401);
    try{return Response.json(parseDemandDecisionReview(await deps.review(a.slice(7))),{status:200,headers});}
    catch{return deny(403);}
  };
}