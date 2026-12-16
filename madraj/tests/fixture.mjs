import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker from '../worker.mjs';
const sql=new DatabaseSync(':memory:');
sql.exec(fs.readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));
const objects=new Map();
export const env={
 DB:{prepare(q){let args=[];const s=sql.prepare(q);return{bind(...a){args=a;return this},first(){return s.get(...args)},all(){return{results:s.all(...args)}},run(){return s.run(...args)}}},
 batch(jobs){sql.exec('BEGIN');try{jobs.forEach(j=>j.run());sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}}},
 PHOTOS:{async put(k,b){objects.set(k,b)},async get(k){return objects.has(k)?{body:objects.get(k)}:null},async delete(k){objects.delete(k)}}
};
globalThis.fetch=async (url,opts)=>{
 const token=opts.headers.Authorization.slice(7);
 if(url.endsWith('/api/auth')&&['manager','reader'].includes(token))return Response.json({success:true,admin:{id:11,permissions:token==='manager'?['media']:['news']}});
 if(url.endsWith('/api/fans')&&['a','b'].includes(token))return Response.json({success:true,user:{id:token}});
 return new Response(null,{status:401});
};
