// Receipts are allowed only while the visible, focused window is being read.
let nativeActive=null,attentionRevision=0;
const listeners=new Set();
const invoke=window.__TAURI__?.core?.invoke;
export function windowIsActive({preferNative=false}={}){
  if(document.visibilityState!=='visible'||nativeActive===false)return false;
  // The native Windows window may be focused while the WebView's document
  // focus is on its scrollbar or title bar. Its focus is authoritative there.
  return (preferNative&&nativeActive===true&&typeof invoke==='function')||document.hasFocus();
}
function changed(){listeners.forEach(listener=>listener(windowIsActive()));}
window.addEventListener('focus',changed);
window.addEventListener('blur',changed);
document.addEventListener('visibilitychange',changed);
window.addEventListener('fw:window-attention',event=>{attentionRevision++;nativeActive=Boolean(event.detail?.active);changed();});
export function onWindowAttention(listener){listeners.add(listener);return()=>listeners.delete(listener);}
export async function refreshWindowAttention(){
  if(typeof invoke!=='function')return;
  const revision=++attentionRevision;
  try{const value=await invoke('desktop_window_is_active');if(revision===attentionRevision&&typeof value==='boolean'){nativeActive=value;changed();}}catch{}
}
refreshWindowAttention();
