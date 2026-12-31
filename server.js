'use strict';
// Standalone private-room host. No accounts, public room browser, recordings or database.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {WebSocketServer,WebSocket}=require('ws');
const PUB=fs.existsSync(path.join(__dirname,'index.html'))?__dirname:path.join(__dirname,'public');
const MAX_PLAYERS=6, MAX_ROOMS=256, VOICE_RADIUS=18;
const CODE_ALPHABET='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const STATIC={
 '/':'index.html','/index.html':'index.html','/mango.js':'mango.js','/more.js':'more.js','/lasers.js':'lasers.js',
 '/net-client.js':'net-client.js','/rooms.css':'rooms.css','/three.min.js':'three.min.js',
 '/manifest.webmanifest':'manifest.webmanifest','/icon-512.png':'icon-512.png','/multiplayer-config.json':'multiplayer-config.json'
};
const bounded=(v,a,b)=>typeof v==='number'&&Number.isFinite(v)?Math.max(a,Math.min(b,v)):a;
const int=(v,a,b)=>Math.trunc(bounded(v,a,b));
const flag=v=>v===1?1:0;
const text=(v,n=80)=>typeof v==='string'&&v.length<=n?v:null;
const list=(v,n,min,max)=>Array.isArray(v)&&v.length===n&&v.every(x=>typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max)?v:null;
const idok=x=>typeof x==='string'&&/^[0-9a-f]{24}$/.test(x);
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
function newCode(rooms){let s;do{s=Array.from(crypto.randomBytes(8),b=>CODE_ALPHABET[b&31]).join('');}while(rooms.has(s));return s;}
function eRoomError(reason){return {type:'error',message:reason};}
function createServer(options={}){
 // The static GitHub Pages game may connect to this separate HTTPS room server.
 const allowedOrigins=new Set(options.allowedOrigins||[
  'https://couchkitty00-create.github.io',
  ...(process.env.BBT_WEB_ORIGIN||'').split(',').filter(Boolean)
 ]);
 const rooms=new Map(),connections=new Set();
 const server=http.createServer((req,res)=>{
  const pathname=new URL(req.url,'http://local').pathname;
  if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405);return res.end();}
  if(pathname==='/health'){res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});return res.end(JSON.stringify({ok:true}));}
  const file=STATIC[pathname];if(!file){res.writeHead(404);return res.end('Not found');}
  const fp=path.join(PUB,file),type=file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':file.endsWith('.json')?'application/json; charset=utf-8':file.endsWith('.webmanifest')?'application/manifest+json':file.endsWith('.png')?'image/png':'text/javascript; charset=utf-8';
  fs.stat(fp,(err,st)=>{if(err||!st.isFile()){res.writeHead(404);return res.end('Not found');}
   res.writeHead(200,{'content-type':type,'content-length':st.size,'cache-control':file.endsWith('.html')||file.endsWith('.json')?'no-store':'public, max-age=300','x-content-type-options':'nosniff','referrer-policy':'no-referrer','permissions-policy':'microphone=(self), camera=(), geolocation=(), xr-spatial-tracking=(self)'});
   if(req.method==='HEAD')return res.end();const stream=fs.createReadStream(fp);stream.on('error',()=>res.destroy());stream.pipe(res);
  });
 });
 const wss=new WebSocketServer({noServer:true,maxPayload:16384,perMessageDeflate:false});
 function send(c,msg){if(c.ws.readyState===WebSocket.OPEN&&c.ws.bufferedAmount<1024*1024)c.ws.send(JSON.stringify(msg));}
 function pub(c){return {peer:c.id,label:c.label,host:c.room?.host===c.id,moderator:c.moderator===true,presence:c.presence};}
 function roster(r){return Array.from(r.members.values(),pub);}
 function broadcast(r,msg,except){for(const c of r.members.values())if(c!==except)send(c,msg);}
 function sendRoster(r){broadcast(r,{type:'roster',players:roster(r),locked:r.locked,host:r.host});}
 function leave(c,closeRoom=true){
  const r=c.room;if(!r)return;c.room=null;c.moderator=false;c.presence={};c.sendVoice=false;c.hearVoice=false;c.muted.clear();c.blocked.clear();r.members.delete(c.id);
  if(r.host===c.id&&closeRoom){
   rooms.delete(r.code);
   for(const p of [...r.members.values()]){p.room=null;p.moderator=false;p.presence={};p.sendVoice=false;p.hearVoice=false;p.muted.clear();p.blocked.clear();send(p,{type:'left',reason:'Room host left. The room is closed.'});}
   r.members.clear();
  }else if(!r.members.size)rooms.delete(r.code);else{broadcast(r,{type:'peer-left',peer:c.id});sendRoster(r);}
 }
 function join(c,r){
  if(c.room)leave(c);c.room=r;c.moderator=false;c.label='Player '+r.next++;c.presence={};c.sendVoice=false;c.hearVoice=false;c.muted.clear();c.blocked.clear();r.members.set(c.id,c);
  send(c,{type:'joined',code:r.code,id:c.id,host:r.host,locked:r.locked,players:roster(r)});
  sendRoster(r);
 }
 // No client-supplied user identity, role, room membership, or arbitrary property forwarding.
 function sanitizeGame(v,c){
  if(!v||typeof v!=='object'||Array.isArray(v))return null;
  const p=list(v.p,3,-10000,10000),q=list(v.q,4,-1.05,1.05);
  if(!p||!q||Math.hypot(...q)<.1)return null;
  const r=c.room,host=r.host===c.id&&v.k===1,out={p,q,c:typeof v.c==='string'&&/^[0-9a-f]{6}$/i.test(v.c)?v.c.toLowerCase():'',d:int(v.d,0,2147483647),s:flag(v.s),k:host?1:0};
  if(Array.isArray(v.t)&&v.t.length===2&&idok(v.t[0])&&r.members.has(v.t[0])&&Number.isInteger(v.t[1]))out.t=[v.t[0],int(v.t[1],0,1e9)];else out.t=['',0];
  for(const k of ['l','r'])if(Array.isArray(v[k])&&v[k].length===10){const z=v[k];if(list(z.slice(0,3),3,-10000,10000)&&list(z.slice(3,7),4,-1.05,1.05)&&Math.hypot(...z.slice(3,7))>.1&&list(z.slice(7),3,0,1))out[k]=z;}
  if(host){
   for(const k of ['pm','hd','tg','iv','gm','dc','fz','bh'])out[k]=flag(v[k]);
   for(const [k,lim] of [['om',30],['sk',20],['we',20],['ht',30],['fw',1e9],['fx',1e9],['mo',32]])out[k]=int(v[k],0,lim);
   out.ms=bounded(v.ms,.1,5);out.bs=[.5,2.5].includes(v.bs)?v.bs:1;
   out.sm=Array.isArray(v.sm)?v.sm.filter(x=>Number.isInteger(x)&&x>=0&&x<32).slice(0,10):[];
  }else Object.assign(out,{pm:0,hd:0,tg:0,iv:0,gm:0,dc:0,fz:0,bh:0,om:0,sk:0,we:0,ht:0,fw:0,fx:0,mo:0,ms:1,bs:1,sm:[]});
  return out;
 }
 function sanitizePatch(v,c){
  if(!v||typeof v!=='object'||Array.isArray(v))return {};
  const r=c.room,out={};
  if(own(v,'g')){const g=sanitizeGame(v.g,c);if(g)out.g=g;}
  if(own(v,'pk')){const d=v.pk;if(d&&idok(d.to)&&r.members.has(d.to)&&Number.isFinite(d.at))out.pk={to:d.to,at:int(d.at,0,Date.now()+60000)};else if(d&&d.to==='')out.pk={to:'',at:Date.now()};}
  if(own(v,'r')){const d=v.r;if(d&&text(d.id,80)&&text(d.map,40)&&idok(d.it)&&Array.isArray(d.in)&&d.in.length<=MAX_PLAYERS&&d.in.every(id=>idok(id)&&r.members.has(id))&&d.in.includes(d.it)&&d.in.includes(c.id))out.r={id:d.id,map:d.map,it:d.it,in:[...new Set(d.in)]};}
  for(const k of ['x','o'])if(own(v,k)&&text(v[k],80))out[k]=v[k];
  if(r.host===c.id){
   for(const k of ['gift','bring','boing'])if(own(v,k)){
    const d=v[k];if(d===null){out[k]=null;continue;}
    if(!d||!(d.to==='all'||(idok(d.to)&&r.members.has(d.to)))||!Number.isFinite(d.n))continue;
    const val={to:d.to,n:int(d.n,0,Date.now()+60000)};
    if(k==='gift'){if(![1,10,100,1000,10000].includes(d.amt))continue;val.amt=d.amt;}
    if(k==='bring'){const p=list(d.p,3,-10000,10000);if(!p)continue;val.p=p;val.d=int(d.d,0,2147483647);}
    out[k]=val;
   }
  }
  return out;
 }
 function idsFor(c,v){return new Set(Array.isArray(v)?v.filter(id=>idok(id)&&id!==c.id&&c.room.members.has(id)).slice(0,MAX_PLAYERS):[]);}
 function allowance(c,k,limit,windowMs){
  let b=c.rates[k];const now=Date.now();if(!b||now-b.at>=windowMs)b=c.rates[k]={at:now,n:0};return ++b.n<=limit;
 }
 server.on('upgrade',(req,socket,head)=>{
  if(new URL(req.url,'http://local').pathname!=='/room'||connections.size>=1024){socket.destroy();return;}
  // Allow this server's own origin and the game's exact configured site origin.
  // A Codespaces reverse proxy may change the Host header, so also recognize its own forwarded port.
  if(req.headers.origin){try{
   const origin=new URL(req.headers.origin);
   const codespaceHost=process.env.CODESPACE_NAME&&process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN?
    process.env.CODESPACE_NAME+'-'+(Number(process.env.PORT)||3000)+'.'+process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:null;
   if(!allowedOrigins.has(origin.origin)&&origin.host!==req.headers.host&&!(codespaceHost&&origin.protocol==='https:'&&origin.host===codespaceHost)){socket.destroy();return;}
  }catch{socket.destroy();return;}}
  wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws,req));
 });
 wss.on('connection',ws=>{
  const c={ws,id:crypto.randomBytes(12).toString('hex'),room:null,moderator:false,label:'',presence:{},sendVoice:false,hearVoice:false,muted:new Set(),blocked:new Set(),rates:{},alive:true};connections.add(c);
  ws.on('pong',()=>c.alive=true);
  ws.on('error',()=>{});
  ws.on('message',(raw,binary)=>{
   if(binary||!allowance(c,'total',80,1000))return;
   let m;try{m=JSON.parse(raw.toString());}catch{return;}if(!m||typeof m!=='object'||Array.isArray(m))return;
   if(m.type==='create' || m.type==='join'){
    if(!allowance(c,'joins',6,60000))return send(c,eRoomError('Please wait before trying another room.'));
    if(c.room)return send(c,eRoomError('Leave your current room first.'));
    if(m.type==='create'){
     if(rooms.size>=MAX_ROOMS)return send(c,eRoomError('The server is busy. Try again later.'));
     const code=newCode(rooms),r={code,host:c.id,locked:false,members:new Map(),next:1};rooms.set(code,r);return join(c,r);
    }
    const code=text(m.code,8)?.toUpperCase(),r=code&&rooms.get(code);
    if(!r||r.locked||r.members.size>=MAX_PLAYERS)return send(c,eRoomError('Room unavailable. Check the code with your friend.'));
    return join(c,r);
   }
   if(!c.room)return;
   const r=c.room;
   if(m.type==='leave'){leave(c);return send(c,{type:'left',reason:'You left the room.'});}
   if(m.type==='lock'&&r.host===c.id){r.locked=m.locked===true;return sendRoster(r);}
   if(m.type==='remove'&&r.host===c.id&&idok(m.peer)&&m.peer!==c.id){
    const peer=r.members.get(m.peer);if(peer){leave(peer);send(peer,{type:'left',reason:'The room host removed you.'});}return;
   }
   // Only the server's room host can grant or revoke a room-scoped moderator role.
   if(m.type==='set-moderator'){
    if(r.host!==c.id||!allowance(c,'mod-role',12,10000)||typeof m.enabled!=='boolean'||!idok(m.peer)||m.peer===c.id)return;
    const target=r.members.get(m.peer);if(!target)return;
    target.moderator=m.enabled;return sendRoster(r);
   }
   // Separate ephemeral action; no client can forge a role or inject a bring into presence.
   if(m.type==='moderator-bring'){
    if(!c.moderator||!c.presence.g||!allowance(c,'mod-bring',2,5000))return;
    if(m.to!=='all'&&(!idok(m.to)||!r.members.has(m.to)))return;
    const p=c.presence.g.p,d=c.presence.g.d;
    for(const target of r.members.values()){
     if(target===c||target.id===r.host||(m.to!=='all'&&m.to!==target.id)||target.blocked.has(c.id)||c.blocked.has(target.id))continue;
     send(target,{type:'moderator-bring',peer:c.id,p,d});
    }
    return;
   }
   if(m.type==='presence'){
    if(!allowance(c,'presence',30,1000))return;
    const patch=sanitizePatch(m.patch,c);if(!Object.keys(patch).length)return;
    Object.assign(c.presence,patch);return broadcast(r,{type:'peer',player:pub(c)},c);
   }
   if(m.type==='voice-policy'){
    c.sendVoice=m.send===true;c.hearVoice=m.listen===true;c.muted=idsFor(c,m.muted);c.blocked=idsFor(c,m.blocked);return;
   }
   if(m.type==='voice'){
    if(!c.sendVoice||!c.presence.g||!allowance(c,'voice',18,1000)||typeof m.clip!=='string'||m.clip.length!==960||! /^[A-Za-z0-9+/]{960}$/.test(m.clip))return;
    // A 720-byte companded audio packet is forwarded immediately, never stored in presence or on disk.
    for(const p of r.members.values()){
     if(p===c||!p.hearVoice||!p.presence.g||c.blocked.has(p.id)||p.blocked.has(c.id)||p.muted.has(c.id))continue;
     const a=c.presence.g.p,b=p.presence.g.p;if(Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])<=VOICE_RADIUS)send(p,{type:'voice',peer:c.id,clip:m.clip});
    }return;
   }
  });
  ws.on('close',()=>{leave(c);connections.delete(c);});
 });
 const heartbeat=setInterval(()=>{for(const c of connections){if(!c.alive){c.ws.terminate();continue;}c.alive=false;c.ws.ping();}},30000);heartbeat.unref();
 server.on('close',()=>{clearInterval(heartbeat);for(const c of connections)c.ws.terminate();wss.close();});
 return {server,wss,rooms};
}
if(require.main===module){const port=Number(process.env.PORT)||3000;const {server}=createServer();server.listen(port,'0.0.0.0',()=>console.log('Banana Bot Tag room server is ready at http://localhost:'+port));}
module.exports={createServer,MAX_PLAYERS,VOICE_RADIUS};
