import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker from '../worker.mjs';
const sql=new DatabaseSync(':memory:');
sql.exec(fs.readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));
const objects=new Map();
export const env={
 DB:{prepare(q){let args=[];const s=sql.prepare(q);return{bind(...a){args=a;return this},first(){return s.get(...args)},all(){return{results:s.all(...args),meta:{size_after:65536}}},run(){return s.run(...args)}}},
 batch(jobs){sql.exec('BEGIN');try{const out=jobs.map(j=>j.all());sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}},
 PHOTOS:{async put(k,b){objects.set(k,b)},async get(k){return objects.has(k)?{body:objects.get(k)}:null},async delete(keys){for(const k of [keys].flat())objects.delete(k)},
 async list({prefix,cursor}){
  const matching=Array.from(objects,([key,b])=>({key,size:b.length})).filter(o=>o.key.startsWith(prefix));
  const start=Number(cursor||0),end=start+4;
  return {objects:matching.slice(start,end),truncated:end<matching.length,cursor:String(end)}
 }}
};
globalThis.fetch=async (url,opts)=>{
 assert.equal(opts.redirect,'manual','Cloudflare must not follow account redirects');
 assert.equal(opts.cache,'no-store');
 const token=opts.headers.Authorization.slice(7);
 if(token==='moved')return Response.redirect('https://example.invalid/',302);
 if(token==='offline')throw Error('network');
 if(token==='invalid-json')return new Response('unavailable');
 if(url.endsWith('/api/auth')&&['manager','reader','storage','owner'].includes(token))return Response.json({success:true,admin:{id:11,owner:token==='owner',permissions:token==='manager'?['media']:token==='storage'?['admins']:['news']}});
 if(url.endsWith('/api/fans')&&['a','b'].includes(token))return Response.json({success:true,user:{id:token}});
 return new Response(null,{status:401});
};
