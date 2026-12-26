import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {openMediaDB} from '../scripts/media-local.mjs';
import worker from '../src/index.js';
const origin='http://127.0.0.1:8792';
const picture=readFileSync(new URL('../public/images/supplied/d26.webp',import.meta.url));
const second=readFileSync(new URL('../public/images/supplied/f26.webp',import.meta.url));
function fixture(){const objects=new Map();return {MEDIA_ENABLED:'true',ENVIRONMENT:'local',MEDIA_DB:openMediaDB(),MEDIA_BUCKET:{async put(key,bytes){objects.set(key,new Uint8Array(bytes));},async get(key,options){const value=objects.get(key);if(!value)return null;const match=options?.range?.get('range')?.match(/^bytes=(\d+)-(\d+)$/);return match?{body:value.slice(+match[1],+match[2]+1),size:value.length,range:{offset:+match[1],length:+match[2]-match[1]+1}}:{body:value,size:value.length};},async delete(key){objects.delete(key);}},objects};}
const req=(env,path='',method='GET',body,headers={})=>worker.fetch(new Request(origin+(path.startsWith('/studio')||path.startsWith('/media/')||path==='/updates/'||path==='/'?path:'/api/media'+path),{method,body,headers:{Origin:origin,...headers}}),env);
async function uploaded(env){const response=await req(env,'?filename=product.webp','POST',picture,{'Content-Type':'image/webp'});assert.equal(response.status,201);return response.json();}
async function mutate(env,row,action){const response=await req(env,'/'+row.id+'/'+action,'POST',null,{'If-Match':String(row.revision)});assert.equal(response.status,200,await response.clone().text());return response.json();}
test('upload, edit, publish snapshot, replace, republish, withdraw and archive',async()=>{
 const env=fixture();try{
  let row=await uploaded(env);assert.equal(row.workflow,'draft');assert.equal(row.public_snapshot,null);
  assert.equal((await req(env,'/media/public/'+row.id)).status,404);
  const patch={title:'Test <script>not executable</script>',caption:'A private draft',category:'metal-labels',platforms:['facebook','youtube'],workflow:'ready'};
  let response=await req(env,'/'+row.id,'PATCH',JSON.stringify(patch),{'If-Match':String(row.revision),'Content-Type':'application/json'});assert.equal(response.status,200);row=await response.json();
  assert.ok(!(await (await req(env,'/updates/')).text()).includes('A private draft'));
  row=await mutate(env,row,'publish');assert.equal(row.public_snapshot.caption,patch.caption);
  const publicHTML=await (await req(env,'/updates/')).text();assert.ok(publicHTML.includes('&lt;script&gt;'));assert.ok(!publicHTML.includes('<script>not executable'));
  assert.ok((await (await worker.fetch(new Request(origin+'/products/metal-labels/'),env)).text()).includes('A private draft'));
  assert.ok(!(await (await worker.fetch(new Request(origin+'/products/chains/'),env)).text()).includes('A private draft'));
  const oldKey=row.public_snapshot.object_key;
  response=await req(env,'/'+row.id+'/file?filename=replacement.webp','PUT',second,{'If-Match':String(row.revision),'Content-Type':'image/webp'});assert.equal(response.status,200);row=await response.json();assert.notEqual(row.object_key,oldKey);assert.equal(row.public_snapshot.object_key,oldKey);
  assert.deepEqual(new Uint8Array(await (await req(env,'/media/public/'+row.id)).arrayBuffer()),new Uint8Array(picture));
  row=await mutate(env,row,'publish');assert.equal(row.public_snapshot.object_key,row.object_key);
  assert.deepEqual(new Uint8Array(await (await req(env,'/media/public/'+row.id)).arrayBuffer()),new Uint8Array(second));
  assert.ok((await (await req(env,'/')).text()).includes('FROM OUR STUDIO'));
  row=await mutate(env,row,'unpublish');assert.equal((await req(env,'/media/public/'+row.id)).status,404);
  row=await mutate(env,row,'archive');assert.equal(row.workflow,'archived');assert.equal(env.objects.size,2);
  const download=await req(env,'/'+row.id+'/file?download=1');assert.equal(download.status,200);assert.match(download.headers.get('Content-Disposition'),/attachment/);
 }finally{env.MEDIA_DB.close();}
});
test('stale updates, invalid metadata, executable files and cross-origin uploads are rejected',async()=>{
 const env=fixture();try{
  const row=await uploaded(env);
  assert.equal((await req(env,'/'+row.id+'/publish','POST',null,{'If-Match':'0'})).status,409);
  assert.equal((await req(env,'/'+row.id,'PATCH','{}',{'If-Match':String(row.revision),'Content-Type':'application/json'})).status,400);
  assert.equal((await req(env,'?filename=bad.webp','POST','<svg onload="alert(1)">',{'Content-Type':'image/webp'})).status,415);
  assert.equal((await req(env,'?filename=bad.svg','POST','<svg/>',{'Content-Type':'image/svg+xml'})).status,415);
  assert.equal((await req(env,'?filename=large.webp','POST',picture,{'Content-Type':'image/webp','Content-Length':String(21*1024*1024)})).status,413);
  assert.equal((await req(env,'?filename=product.webp','POST',picture,{'Content-Type':'image/webp',Origin:'https://other.invalid'})).status,403);
  const {items}=await (await req(env)).json();assert.equal(items.length,1);assert.equal(env.objects.size,1);
 }finally{env.MEDIA_DB.close();}
});
test('production admin routes fail closed and never trust forged identity headers',async()=>{
 const env=fixture();try{
  env.ENVIRONMENT='production';assert.equal((await req(env,'/studio/')).status,503);
  env.MEDIA_ACCESS_ISSUER='https://example.cloudflareaccess.com';env.MEDIA_ACCESS_AUD='configured-audience';env.MEDIA_ADMIN_EMAILS='admin@example.invalid';
  assert.equal((await req(env,'/studio/')).status,401);
  assert.equal((await req(env,'','GET',null,{'Cf-Access-Authenticated-User-Email':'admin@example.invalid'})).status,401);
  assert.equal((await req(env,'','GET',null,{'Cf-Access-Jwt-Assertion':'not-a-valid-jwt'})).status,403);
  const disabled=await worker.fetch(new Request('https://visionhardware.net/studio/'),{});assert.equal(disabled.status,503);assert.match(disabled.headers.get('X-Robots-Tag'),/noindex/);
 }finally{env.MEDIA_DB.close();}
});
test('private and public video downloads support byte ranges and no-store',async()=>{
 const env=fixture();try{
  const bytes=new Uint8Array([0,0,0,24,102,116,121,112,105,115,111,109,0,0,0,0]);
  const response=await req(env,'?filename=sample.mp4','POST',bytes,{'Content-Type':'video/mp4'});assert.equal(response.status,201);let row=await response.json();
  const ranged=await req(env,'/'+row.id+'/file','GET',null,{Range:'bytes=4-7'});assert.equal(ranged.status,206);assert.equal(ranged.headers.get('Content-Range'),'bytes 4-7/16');assert.equal(await ranged.text(),'ftyp');assert.match(ranged.headers.get('Cache-Control'),/no-store/);
  row=await mutate(env,row,'publish');const publicFile=await req(env,'/media/public/'+row.id,'GET',null,{Range:'bytes=4-7'});assert.equal(publicFile.status,206);assert.equal(await publicFile.text(),'ftyp');
 }finally{env.MEDIA_DB.close();}
});
