const KEY='fw:desktop:v11:appearance';
const defaults={mode:'light',light:{accent:'#ff969e',background:'#f7f7f6',text:''},dark:{accent:'#ff969e',background:'#17191c',text:''}};
const schemes=matchMedia('(prefers-color-scheme: dark)');
const root=document.documentElement;
const cloneDefaults=()=>JSON.parse(JSON.stringify(defaults));
const validColor=value=>typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value);
let settings=cloneDefaults();
try{
 const saved=JSON.parse(localStorage.getItem(KEY)||'null');
 if(['light','dark','system'].includes(saved?.mode))settings.mode=saved.mode;
 for(const mode of ['light','dark'])for(const key of ['accent','background','text'])if(validColor(saved?.[mode]?.[key]))settings[mode][key]=saved[mode][key];
}catch{}
const selectedMode=()=>settings.mode==='system'?(schemes.matches?'dark':'light'):settings.mode;
function channels(color){return [1,3,5].map(i=>parseInt(color.slice(i,i+2),16));}
function hex(rgb){return '#'+rgb.map(value=>Math.round(Math.max(0,Math.min(255,value))).toString(16).padStart(2,'0')).join('');}
function mix(a,b,amount){return hex(channels(a).map((value,i)=>value+(channels(b)[i]-value)*amount));}
function luminance(color){return channels(color).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);}
const contrast=(a,b)=>(Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05);
const readable=color=>contrast(color,'#ffffff')>contrast(color,'#16191b')?'#ffffff':'#16191b';
function palette(){
 const mode=selectedMode(),value=settings[mode],bg=value.background,dark=luminance(bg)<.25;
 const paper=mix(bg,'#ffffff',dark ? .055 : .90),surface=mix(bg,dark?'#ffffff':'#16191b',dark ? .10 : .035);
 const text=value.text||readable(paper),muted=mix(text,paper,.32),accent=value.accent;
 let accentText=accent;
 if(contrast(accentText,paper)<4.5)accentText=mix(accent,text,.65);
 const tint=mix(paper,accent,dark ? .22 : .15),line=mix(paper,text,dark ? .20 : .15),solid=dark?'#343b42':'#263a34';
 return {bg,paper,surface,text,muted,accent,accentText,tint,line,solid,onAccent:readable(accent),onSolid:'#ffffff',dark};
}
// Legacy styles use many literal colors. Map their color declarations onto the
// shared palette once, using the original declaration as the variable fallback.
// This keeps existing visual details exactly as before in the default theme.
const colorPattern=/#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{4}|[\da-f]{3})\b|rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+(?:\s*,\s*[\d.]+)?\s*\)|\b(?:white|black)\b/gi;
function parseColor(value){
 if(value==='white')return [255,255,255,1];if(value==='black')return [0,0,0,1];
 if(value.startsWith('#')){let h=value.slice(1);if(h.length===3||h.length===4)h=[...h].map(c=>c+c).join('');return [0,2,4].map(i=>parseInt(h.slice(i,i+2),16)).concat(h.length===8?parseInt(h.slice(6),16)/255:1);}
 const parts=value.match(/[\d.]+/g)?.map(Number)||[];return [parts[0],parts[1],parts[2],parts[3]??1];
}
function semanticColor(value,property,selector,style){
 const [r,g,b,alpha]=parseColor(value.toLowerCase());if(alpha===0)return value;
 const light=(r*.2126+g*.7152+b*.0722)/255,saturation=Math.max(r,g,b)-Math.min(r,g,b);
 const pink=r>g+13&&r>b+2&&b>=g-12;
 const semantic=/\b(?:danger|error|success|warning|invalid|notification-dot|room-message-dot|room-request-dot|announcement-unread|badge|status-(?:offline|online))\b/i.test(selector);
 const text=property==='color'||property.endsWith('text-decoration-color')||property==='fill'||property==='stroke'||property==='caret-color';
 const border=/^(?:border|outline)/.test(property),shadow=property.includes('shadow');
 let token;
 if(shadow){if(pink&&!semantic)token='accent';else if(light>.82)token='paper';else if(saturation<45||light<.32)token='solid';}
 else if(border){if(pink&&!semantic)token='accent';else if(!semantic&&light>.37&&saturation<75)token='line';}
 else if(text){
  if(light>.91){
   const bg=style.getPropertyValue('background-color')||style.getPropertyValue('background');
   const isAccent=bg.includes('--accent')||/primary|compose-button|nav-item\.active|send-button|\.badge\b/.test(selector);
   token=isAccent?'onAccent':'onSolid';
  }else if(pink&&!semantic)token='accentText';else if(!semantic&&(light<.43||saturation<55))token=light<.40?'text':'muted';
 }else if(property.startsWith('background')){
  if(pink&&!semantic)token=light>.85?'tint':'accent';
  else if(light>.91)token=light>.985?'paper':'surface';
  else if(light>.73&&saturation<65)token='line';
  else if(light<.34&&saturation<80)token='solid';
 }
 if(!token)return value;
 const variable=`--fw-appearance-${token}`;
 return `var(${variable}${alpha<1?'-'+Math.round(alpha*1000):''},${value})`;
}
let mapped=false;
const alphaVariables=new Map();
function mapDeclarations(){
 if(mapped)return;mapped=true;
 function visit(rules){
  for(const rule of rules){
   if(rule.cssRules){visit(rule.cssRules);continue;}
   const selector=rule.selectorText,style=rule.style;
   if(!selector||!style||/vip-|membership-|\.hero-|\.game-card|\.mascot|\.appearance-/.test(selector))continue;
   for(const property of Array.from(style)){
    if(!/^(?:background(?:-color|-image)?|color|border(?:-.*)?|outline(?:-.*)?|box-shadow|text-shadow|text-decoration-color|fill|stroke|caret-color)$/.test(property))continue;
    const value=style.getPropertyValue(property);if(!value||/url\(/i.test(value))continue;
    let next=value.replace(colorPattern,match=>semanticColor(match,property,selector,style));
    if(property.startsWith('background'))next=next.replace(/var\(--deep\)/g,'var(--fw-appearance-solid,var(--deep))');
    if(next===value)continue;
    for(const match of next.matchAll(/--fw-appearance-([a-zA-Z]+)-(\d+)\b/g))alphaVariables.set(match[0],[match[1],Number(match[2])/1000]);
    style.setProperty(property,next,style.getPropertyPriority(property));
   }
  }
 }
 for(const sheet of document.styleSheets){try{visit(sheet.cssRules);}catch{}}
}
function apply(){
 const v=palette(),mode=selectedMode(),value=settings[mode];
 const isDefault=mode==='light'&&value.accent===defaults.light.accent&&value.background===defaults.light.background&&!value.text;
 if(!isDefault)mapDeclarations();
 root.dataset.appearanceMode=mode;root.toggleAttribute('data-custom-appearance',!isDefault);
 for(const [name,color] of Object.entries(v)){
  if(name==='dark')continue;
  if(isDefault)root.style.removeProperty('--fw-appearance-'+name);else root.style.setProperty('--fw-appearance-'+name,color);
 }
 for(const [name,[token,alpha]] of alphaVariables){if(isDefault)root.style.removeProperty(name);else root.style.setProperty(name,`rgba(${channels(v[token]).join(',')},${alpha})`);}
 root.style.colorScheme=isDefault?'light':v.dark?'dark':'light';
 const form=document.querySelector('[data-appearance-form]');if(!form)return;
 form.elements.appearanceMode.value=settings.mode;
 for(const name of ['accent','background'])form.elements[name].value=value[name];
 form.elements.autoText.checked=!value.text;form.elements.text.value=value.text||v.text;form.elements.text.disabled=!value.text;
 form.style.setProperty('--preview-paper',v.paper);form.style.setProperty('--preview-surface',v.surface);form.style.setProperty('--preview-accent',v.accent);form.style.setProperty('--preview-text',v.text);form.style.setProperty('--preview-tint',v.tint);form.style.setProperty('--preview-on-accent',v.onAccent);
}
function save(){try{localStorage.setItem(KEY,JSON.stringify(settings));}catch{}apply();}
export function initAppearance(){
 const form=document.querySelector('[data-appearance-form]');if(!form)return;
 form.addEventListener('input',event=>{
  const target=event.target,mode=selectedMode();
  if(target.name==='appearanceMode')settings.mode=target.value;
  else if(target.name==='autoText')settings[mode].text=target.checked?'':palette().text;
  else if(['accent','background','text'].includes(target.name)&&validColor(target.value))settings[mode][target.name]=target.value;
  else return;
  save();
 });
 form.addEventListener('click',event=>{
  const swatch=event.target.closest('[data-appearance-accent]');
  if(swatch){settings[selectedMode()].accent=swatch.dataset.appearanceAccent;save();}
  if(event.target.closest('[data-appearance-reset]')){settings=cloneDefaults();save();}
 });
 schemes.addEventListener('change',()=>{if(settings.mode==='system')apply();});
 apply();
}
