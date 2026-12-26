import {MediaError,requireMediaAdmin,sameOriginMutation,localMedia} from './auth.js';
import {studioPage,studioScript,publicMediaPage,publicSection} from './views.js';
import {supplied} from '../content/supplied.js';
export const mediaPlatforms=['youtube','facebook','instagram','linkedin','whatsapp'];
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const categories=new Set(['general','workshop','applications',...supplied.categories.map(c=>c.slug)]);
const secureHeaders={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'};
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{...secureHeaders,'Content-Type':'application/json; charset=utf-8'}});
const available=env=>env.MEDIA_ENABLED==='true'&&env.MEDIA_DB&&env.MEDIA_BUCKET;
const getRow=(env,id)=>env.MEDIA_DB.prepare('SELECT * FROM media_items WHERE id=?').bind(id).first();
const item=row=>({...row,platforms:JSON.parse(row.platforms),public_snapshot:row.public_snapshot?JSON.parse(row.public_snapshot):null});
const changes=result=>result.meta?.changes??result.changes??0;
function revision(request,row){if(request.headers.get('if-match')!==String(row.revision))throw new MediaError(409,'素材已被更新，请刷新后再试。');}
function metadata(data){
 if(typeof data.title!=='string'||!data.title.trim()||data.title.trim().length>160)throw new MediaError(400,'标题需要填写，最长160字。');
 if(typeof data.caption!=='string'||data.caption.length>5000)throw new MediaError(400,'文案最长5000字。');
 if(!categories.has(data.category)||!['draft','ready','archived'].includes(data.workflow)||!Array.isArray(data.platforms)||data.platforms.length>mediaPlatforms.length||data.platforms.some(p=>!mediaPlatforms.includes(p)))throw new MediaError(400,'分类或平台不正确。');
 return {...data,title:data.title.trim(),platforms:[...new Set(data.platforms)]};
}
async function boundedBody(request,limit){
 const declared=Number(request.headers.get('content-length'));
 if(declared>limit)throw new MediaError(413,'文件太大。图片上限20MB，视频上限40MB。');
 if(!request.body)return new Uint8Array();
 const reader=request.body.getReader(),chunks=[],allocated=Number.isSafeInteger(declared)&&declared>0?new Uint8Array(declared):null;let size=0;
 try{while(true){const {value,done}=await reader.read();if(done)break;const previous=size;size+=value.byteLength;if(size>limit){await reader.cancel();throw new MediaError(413,'文件太大。图片上限20MB，视频上限40MB。');}if(allocated){if(size>allocated.length){await reader.cancel();throw new MediaError(400,'文件大小不正确。');}allocated.set(value,previous);}else chunks.push(value);}}finally{reader.releaseLock();}
 if(allocated){if(size!==declared)throw new MediaError(400,'文件大小不正确。');return allocated;}
 const bytes=new Uint8Array(size);let offset=0;for(const part of chunks){bytes.set(part,offset);offset+=part.length;}return bytes;
}
function detectedType(bytes){
 const text=(a,b)=>String.fromCharCode(...bytes.slice(a,b));
 if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
 if(bytes.length>=8&&[137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n))return 'image/png';
 if(text(0,4)==='RIFF'&&text(8,12)==='WEBP')return 'image/webp';
 if(['GIF87a','GIF89a'].includes(text(0,6)))return 'image/gif';
 if(text(4,8)==='ftyp')return 'video/mp4';
 if([26,69,223,163].every((n,i)=>bytes[i]===n))return 'video/webm';
 throw new MediaError(415,'仅支持 JPG、PNG、WebP、GIF、MP4、WebM。');
}
async function upload(request,env,id){
 const filename=(new URL(request.url).searchParams.get('filename')||'').replace(/[\x00-\x1f\x7f/\\]/g,'').slice(0,200);
 if(!filename)throw new MediaError(400,'缺少文件名。');
 if(env.ENVIRONMENT!=='local'&&!request.headers.has('content-length'))throw new MediaError(411,'上传需要文件大小，请使用后台的文件选择器。');
 const contentType=(request.headers.get('content-type')||'').split(';')[0];
 const limit=contentType.startsWith('video/')?40*1024*1024:20*1024*1024;
 const bytes=await boundedBody(request,limit);if(!bytes.length)throw new MediaError(400,'不能上传空文件。');
 const detected=detectedType(bytes);if(contentType!==detected)throw new MediaError(415,'文件类型与内容不一致。');
 const key='originals/'+id+'/'+crypto.randomUUID();
 await env.MEDIA_BUCKET.put(key,bytes,{httpMetadata:{contentType:detected}});
 return {key,filename,contentType:detected,size:bytes.length};
}
function fileResponse(request,object,row,download){
 if(!object)return new Response('Not found',{status:404,headers:secureHeaders});
 const headers={...secureHeaders,'Content-Type':row.content_type,'Content-Disposition':(download?'attachment':'inline')+`; filename*=UTF-8''${encodeURIComponent(row.filename)}`,'Accept-Ranges':'bytes'};
 let status=200;
 if(object.range){status=206;headers['Content-Range']=`bytes ${object.range.offset}-${object.range.offset+object.range.length-1}/${object.size}`;headers['Content-Length']=String(object.range.length);}
 else headers['Content-Length']=String(object.size);
 return new Response(request.method==='HEAD'?null:object.body,{status,headers});
}
async function getObject(request,env,key){
 const range=request.headers.get('range');
 if(range&&!/^bytes=(?:\d+-\d*|-\d+)$/.test(range))throw new MediaError(416,'不支持的范围请求。');
 return env.MEDIA_BUCKET.get(key,range?{range:request.headers}:undefined);
}
export async function publishedMedia(env,limit=12,category=null){
 if(!available(env))return [];
 const sql='SELECT id,public_snapshot FROM media_items WHERE public_snapshot IS NOT NULL AND workflow != ?'+(category?" AND json_extract(public_snapshot, '$.category') = ?":'')+' ORDER BY updated_at DESC LIMIT ?';
 const query=env.MEDIA_DB.prepare(sql);
 const {results}=await (category?query.bind('archived',category,limit):query.bind('archived',limit)).all();
 return results.map(row=>({id:row.id,...JSON.parse(row.public_snapshot)}));
}
export async function homepageMedia(env,category=null){try{return publicSection(await publishedMedia(env,category?60:3,category));}catch{console.error('Published media temporarily unavailable');return '';}}
export async function handleMedia(request,env){
 const url=new URL(request.url),path=url.pathname;
 if(!path.startsWith('/studio')&&!path.startsWith('/api/media')&&!path.startsWith('/media/public/')&&path!=='/updates/')return null;
 try{
  if(!available(env))throw new MediaError(503,'素材库尚未启用。');
  if(path.startsWith('/media/public/')){
   if(!['GET','HEAD'].includes(request.method))throw new MediaError(405,'Method not allowed');
   const id=path.slice('/media/public/'.length);if(!uuid.test(id))throw new MediaError(404,'Not found');
   const row=await getRow(env,id);if(!row?.public_snapshot||row.workflow==='archived')throw new MediaError(404,'Not found');
   const snapshot=JSON.parse(row.public_snapshot);return fileResponse(request,await getObject(request,env,snapshot.object_key),snapshot,false);
  }
  if(path==='/updates/'){
   if(!['GET','HEAD'].includes(request.method))throw new MediaError(405,'Method not allowed');
   return new Response(request.method==='HEAD'?null:publicMediaPage(await publishedMedia(env,60)),{headers:{...secureHeaders,'Content-Type':'text/html; charset=utf-8'}});
  }
  await requireMediaAdmin(request,env);sameOriginMutation(request);
  if(path==='/studio/'||path==='/studio'){
   if(!['GET','HEAD'].includes(request.method))throw new MediaError(405,'Method not allowed');
   return new Response(request.method==='HEAD'?null:studioPage(localMedia(request,env)),{headers:{...secureHeaders,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"}});
  }
  if(path==='/studio/app.js'&&['GET','HEAD'].includes(request.method))return new Response(request.method==='HEAD'?null:studioScript,{headers:{...secureHeaders,'Content-Type':'application/javascript; charset=utf-8'}});
  if(path==='/api/media'&&request.method==='GET'){
   const {results}=await env.MEDIA_DB.prepare('SELECT * FROM media_items ORDER BY updated_at DESC LIMIT 1000').all();return json({items:results.map(item),categories:[{slug:'general',name:'其他素材'},{slug:'workshop',name:'工厂 / 团队'},{slug:'applications',name:'应用场景'},...supplied.categories.map(c=>({slug:c.slug,name:c.zh}))],platforms:mediaPlatforms});
  }
  if(path==='/api/media'&&request.method==='POST'){
   const id=crypto.randomUUID(),file=await upload(request,env,id),now=new Date().toISOString();
   try{await env.MEDIA_DB.prepare('INSERT INTO media_items (id,title,filename,object_key,content_type,size,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)').bind(id,file.filename,file.filename,file.key,file.contentType,file.size,now,now).run();}catch(e){await env.MEDIA_BUCKET.delete(file.key);throw e;}
   return json(item(await getRow(env,id)),201);
  }
  const match=path.match(/^\/api\/media\/([0-9a-f-]+)(?:\/(file|publish|unpublish|archive))?$/);
  if(!match||!uuid.test(match[1]))throw new MediaError(404,'Not found');
  const [,id,action]=match,row=await getRow(env,id);if(!row)throw new MediaError(404,'找不到素材。');
  if(action==='file'&&['GET','HEAD'].includes(request.method))return fileResponse(request,await getObject(request,env,row.object_key),row,url.searchParams.get('download')==='1');
  revision(request,row);const now=new Date().toISOString();let result;
  if(!action&&request.method==='PATCH'){
   let data;try{data=JSON.parse(new TextDecoder().decode(await boundedBody(request,20000)));}catch(e){if(e instanceof MediaError)throw e;throw new MediaError(400,'数据格式不正确。');}
   const m=metadata(data);
   result=await env.MEDIA_DB.prepare("UPDATE media_items SET title=?,caption=?,category=?,platforms=?,workflow=?,public_snapshot=CASE WHEN ?='archived' THEN NULL ELSE public_snapshot END,updated_at=?,revision=revision+1 WHERE id=? AND revision=?").bind(m.title,m.caption,m.category,JSON.stringify(m.platforms),m.workflow,m.workflow,now,id,row.revision).run();
  }else if(action==='file'&&request.method==='PUT'){
   const file=await upload(request,env,id);
   try{result=await env.MEDIA_DB.prepare('UPDATE media_items SET filename=?,object_key=?,content_type=?,size=?,updated_at=?,revision=revision+1 WHERE id=? AND revision=?').bind(file.filename,file.key,file.contentType,file.size,now,id,row.revision).run();if(!changes(result))await env.MEDIA_BUCKET.delete(file.key);}catch(e){await env.MEDIA_BUCKET.delete(file.key);throw e;}
   // Previous objects stay private and keep the published snapshot intact.
  }else if(action==='publish'&&request.method==='POST'){
   if(row.workflow==='archived')throw new MediaError(400,'请先恢复为草稿或待发布。');
   const snapshot=JSON.stringify({title:row.title,caption:row.caption,category:row.category,filename:row.filename,object_key:row.object_key,content_type:row.content_type,size:row.size,published_at:now,source_revision:row.revision});
   result=await env.MEDIA_DB.prepare('UPDATE media_items SET public_snapshot=?,updated_at=?,revision=revision+1 WHERE id=? AND revision=?').bind(snapshot,now,id,row.revision).run();
  }else if(['unpublish','archive'].includes(action)&&request.method==='POST'){
   result=await env.MEDIA_DB.prepare('UPDATE media_items SET public_snapshot=NULL,workflow=?,updated_at=?,revision=revision+1 WHERE id=? AND revision=?').bind(action==='archive'?'archived':row.workflow,now,id,row.revision).run();
  }else throw new MediaError(405,'Method not allowed');
  if(!changes(result))throw new MediaError(409,'素材已被更新，请刷新后重试。');
  return json(item(await getRow(env,id)));
 }catch(error){if(!(error instanceof MediaError))console.error('Media operation failed');return json({error:error instanceof MediaError?error.message:'操作失败，请稍后重试。'},error instanceof MediaError?error.status:500);}
}
