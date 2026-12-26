import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,readFileSync} from 'node:fs';
import {readFile,writeFile,unlink,stat,mkdir} from 'node:fs/promises';
import {MediaError} from '../src/media/auth.js';
export function openMediaDB(filename=':memory:'){
 const sqlite=new DatabaseSync(filename);sqlite.exec(readFileSync(new URL('../media-migrations/0001_library.sql',import.meta.url),'utf8'));
 return {prepare(sql){return {args:[],bind(...args){this.args=args;return this;},async first(){return sqlite.prepare(sql).get(...this.args)||null;},async all(){return {results:sqlite.prepare(sql).all(...this.args)};},async run(){return sqlite.prepare(sql).run(...this.args);}};},close(){sqlite.close();}};
}
export function localMediaBucket(directory){
 mkdirSync(directory,{recursive:true});
 const location=key=>{if(!/^originals\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/.test(key))throw Error('Invalid object key');return new URL(key,directory);};
 return {
  async put(key,bytes){const file=location(key);await mkdir(new URL('./',file),{recursive:true});await writeFile(file,bytes);},
  async delete(key){await unlink(location(key)).catch(error=>{if(error.code!=='ENOENT')throw error;});},
  async get(key,options){
   let bytes;try{bytes=await readFile(location(key));}catch(e){if(e.code==='ENOENT')return null;throw e;}
   const range=options?.range?.get('range');
   if(!range)return {body:bytes,size:bytes.length};
   const match=range.match(/^bytes=(\d*)-(\d*)$/);let start,end;
   if(match[1]){start=Number(match[1]);end=match[2]?Number(match[2]):bytes.length-1;}else{start=Math.max(0,bytes.length-Number(match[2]));end=bytes.length-1;}
   if(start>=bytes.length||end<start||!match[1]&&Number(match[2])===0)throw new MediaError(416,'Invalid range');
   end=Math.min(end,bytes.length-1);return {body:bytes.subarray(start,end+1),size:bytes.length,range:{offset:start,length:end-start+1}};
  }
 };
}
