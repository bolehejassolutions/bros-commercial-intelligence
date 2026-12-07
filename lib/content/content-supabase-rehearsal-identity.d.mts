export function createContentSupabaseRehearsalIdentity(
 config:{enabled:boolean;target?:string;ownerRelease?:boolean;authOrigin?:string;allowedAuthId?:string;allowedEmail?:string},
 createServerAuth:(origin:string,request:Request)=>Promise<{getUser:()=>Promise<unknown>}>,
): (request:Request)=>Promise<Readonly<{id:string;email:string}>|null>;
