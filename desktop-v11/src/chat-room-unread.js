import {authStore} from './auth-store.js';

// Room messages are protected by the existing membership SELECT policy. Only
// message IDs are used for unread state; chatting history is loaded on demand.
const client=authStore.client;
const listeners=new Set();
let user='',channel=null,records={},latest=new Map(),pendingRead=new Map(),sessionStart=0;
let revision=0,syncing=false,rerun=false,expiryTimer=null;
const storageKey=()=>`fw:desktop:v11:room-read:${user}`;
function persist(){try{localStorage.setItem(storageKey(),JSON.stringify(records));}catch{}}
function notify(){listeners.forEach(fn=>fn());}
function unread(id){id=String(id);return (latest.get(id)||0)>Math.max(records[id]?.read||0,pendingRead.get(id)||0);}
function any(except=''){return [...latest.keys()].some(id=>id!==String(except)&&unread(id));}
function read(id,lastId){
 id=String(id);const record=records[id],cursor=Number(lastId);
 if(!Number.isFinite(cursor)||cursor<=Math.max(record?.read||0,pendingRead.get(id)||0))return;
 if(!record)pendingRead.set(id,cursor);
 else{record.read=cursor;persist();}
 notify();
}
function forget(id){
 id=String(id);latest.delete(id);pendingRead.delete(id);delete records[id];
 persist();notify();
}
function memberRecord(row){
 const id=String(row.room_id),joined=String(row.joined_at||'');
 if(records[id]?.joined!==joined)records[id]={joined,since:new Date(Math.max(sessionStart,Date.parse(joined)||0)).toISOString(),read:0};
 // Existing clients have no previous read cursor on first use. Start recording
 // from their first check, or retain their saved cursor on subsequent launches.
 if(pendingRead.has(id)){records[id].read=Math.max(records[id].read,pendingRead.get(id));pendingRead.delete(id);}
 return records[id];
}
async function sync(){
 if(!user)return;
 if(syncing){rerun=true;return;}
 syncing=true;const g=revision,uid=user;
 try{
  const response=await client.from('chat_room_members').select('room_id,joined_at,chat_rooms(expires_at)').eq('user_id',uid);
  if(g!==revision||response.error)return;
  const rows=(response.data||[]).filter(row=>row.room_id&&row.joined_at);
  const next=new Map(rows.map(row=>[String(row.room_id),row]));
  for(const id of Object.keys(records))if(!next.has(id)){delete records[id];latest.delete(id);}
  for(const id of pendingRead.keys())if(!next.has(id))pendingRead.delete(id);
  clearTimeout(expiryTimer);
  const expires=Math.min(...rows.map(row=>row.chat_rooms?.expires_at?Date.parse(row.chat_rooms.expires_at):Infinity));
  if(Number.isFinite(expires))expiryTimer=setTimeout(sync,Math.min(2147483647,Math.max(100,expires-Date.now()+250)));
  rows.forEach(memberRecord);persist();notify();
  // Fetch only one peer-message ID per room. Batches avoid flooding the API
  // when a member has joined many rooms, and reconnect fills any missed events.
  for(let start=0;start<rows.length;start+=8){
   await Promise.all(rows.slice(start,start+8).map(async row=>{
    const id=String(row.room_id),record=records[id],before=latest.get(id)||0;
    if(!record)return;
    const result=await client.from('chat_room_messages').select('id').eq('room_id',id).neq('user_id',uid)
     .gte('created_at',record.since).order('id',{ascending:false}).limit(1);
    if(g!==revision||result.error||records[id]!==record)return;
    const found=Number(result.data?.[0]?.id||0),live=latest.get(id)||0;
    latest.set(id,live!==before?Math.max(live,found):found);
   }));
  }
  if(g===revision)notify();
 }catch{}finally{
  syncing=false;
  if(rerun){rerun=false;sync();}
 }
}
function start(next){
 if(next===user)return;
 revision++;clearTimeout(expiryTimer);
 if(channel)client.removeChannel(channel);
 channel=null;user=next;records={};latest=new Map();pendingRead=new Map();sessionStart=Date.now();
 if(user){
  try{records=JSON.parse(localStorage.getItem(storageKey())||'{}')||{};}catch{}
  const g=revision;
  channel=client.channel(`desktop-room-unread-${user}-${g}`)
   .on('postgres_changes',{event:'INSERT',schema:'public',table:'chat_room_messages'},({new:message})=>{
    if(g!==revision||!message?.room_id||String(message.user_id)===user)return;
    const id=String(message.room_id);
    if(!records[id]){sync();return;}
    latest.set(id,Math.max(latest.get(id)||0,Number(message.id)||0));notify();
   })
   .on('postgres_changes',{event:'INSERT',schema:'public',table:'chat_room_events',filter:`user_id=eq.${user}`},({new:event})=>{
    if(g!==revision)return;
    if(['closed','removed'].includes(event?.kind))forget(event.room_id);
    sync();
   })
   .subscribe(status=>{if(g===revision&&status==='SUBSCRIBED')sync();});
  sync();
 }
 notify();
}
authStore.subscribe(auth=>start(auth.user&&!auth.user.cached&&!auth.user.disabled?String(auth.user.id):''));
window.addEventListener('focus',sync);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync();});
export const roomUnread={unread,any,read,sync,forget,subscribe(fn){listeners.add(fn);fn();return()=>listeners.delete(fn);}};
