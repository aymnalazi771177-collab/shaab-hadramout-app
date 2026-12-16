// Local loopback harness only. Use the release Worker unchanged with in-memory D1 and photo storage.
import {createServer} from 'node:http';
import {env} from './fixture.mjs';
import service from '../worker.mjs';
createServer(async (input,output)=>{
 try{
  const data=[];
  for await(const chunk of input)data.push(chunk);
  const req=new Request('https://stand.invalid'+input.url,{method:input.method,headers:{
   'origin':'https://aymnalazi771177-collab.github.io',
   ...Object.fromEntries(['authorization','content-type','x-madraj-role'].filter(x=>input.headers[x]).map(k=>[k,input.headers[k]]))
  },body:data.length?Buffer.concat(data):undefined});
  const res=await service.fetch(req,env),headers=Object.fromEntries(res.headers);
  headers['access-control-allow-origin']='http://127.0.0.1:8057';
  output.writeHead(res.status,headers);
  output.end(Buffer.from(await res.arrayBuffer()));
 }catch{output.writeHead(500);output.end()}
}).listen(8058,'127.0.0.1');
