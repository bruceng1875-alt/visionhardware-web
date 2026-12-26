import {createRemoteJWKSet,jwtVerify} from 'jose';
const keysets=new Map();
export class MediaError extends Error {constructor(status,message){super(message);this.status=status;}}
export function localMedia(request,env){return env.ENVIRONMENT==='local'&&['127.0.0.1','localhost','[::1]'].includes(new URL(request.url).hostname);}
export async function requireMediaAdmin(request,env){
 if(localMedia(request,env))return 'local-preview';
 const issuer=env.MEDIA_ACCESS_ISSUER,audience=env.MEDIA_ACCESS_AUD;
 const emails=(env.MEDIA_ADMIN_EMAILS||'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
 if(!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer||'')||!audience||!emails.length)throw new MediaError(503,'素材后台尚未配置登录保护。');
 const token=request.headers.get('cf-access-jwt-assertion');
 if(!token)throw new MediaError(401,'请先通过管理员邮箱登录。');
 try{
  if(!keysets.has(issuer))keysets.set(issuer,createRemoteJWKSet(new URL(issuer+'/cdn-cgi/access/certs')));
  const {payload}=await jwtVerify(token,keysets.get(issuer),{issuer,audience,algorithms:['RS256'],requiredClaims:['exp','iat','email']});
  if(typeof payload.email!=='string'||!emails.includes(payload.email.toLowerCase()))throw Error('Not an administrator');
  return payload.email;
 }catch{throw new MediaError(403,'无权访问素材后台。');}
}
export function sameOriginMutation(request){
 if(!['GET','HEAD'].includes(request.method)&&request.headers.get('origin')!==new URL(request.url).origin)throw new MediaError(403,'请求来源不正确。');
}
