import {reportButton} from './content-review-ui.js';
import {createChatScroll} from './chat-scroll.js';
import {showChatTime,chatTimeLabel,fullChatTime} from './chat-presentation.js';
import {windowIsActive,onWindowAttention,refreshWindowAttention} from './window-attention.js';
import {roomUnread} from './chat-room-unread.js';
import {chatRoomStore} from './chat-room-store.js';
import {authStore} from './auth-store.js';
import {socialStore} from './social-store.js';
import {captureUiState,restoreUiState,deferWhileComposing,handleMessageEnter,messageShortcutHint,insertComposerText} from './ui-state.js';
const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let helpers={},state=chatRoomStore.state,mode='chat',myFilter='mine',pickerTab='emoji',editor=null,lastUser='',lastRoom='',active=false;
const drafts=new Map();
const icons={
 list:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
 members:'<path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M16 15a4 4 0 0 1 4 4v2"/><circle cx="10" cy="8" r="4"/><path d="M16 4a4 4 0 0 1 0 8"/>',
 manage:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2"/><circle cx="12" cy="12" r="8"/>',
 leave:'<path d="M10 17l5-5-5-5m5 5H3m9-8h6a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6"/>',
 emoji:'<circle cx="12" cy="12" r="9"/><path d="M8 14a4 4 0 0 0 8 0M9 9h.01M15 9h.01"/>',
 image:'<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="9" r="1.5"/><path d="m4 17 5-5 4 4 3-3 5 5"/>',
 more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'
};
function icon(key){return `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[key]}</svg>`;}
let preferCollapsed=false,menuTrigger=null;
let roomScroll=null,scrollNode=null,scrollRoom='',latestRequested='',earlierRoom='',lastTimelineHtml='';
try{preferCollapsed=localStorage.getItem('fw:desktop:v11:room-list-collapsed')==='true';}catch{}
function updateLayout(){
 const page=$('.chat-rooms-page'),list=$('#chat-room-list-column'),toggle=$('[data-room-list-toggle]');
 const collapsed=preferCollapsed&&!!state.detail?.room.joined;
 if(page)page.classList.toggle('room-list-collapsed',collapsed);
 if(list)list.hidden=collapsed;
 if(toggle){toggle.setAttribute('aria-expanded',String(!collapsed));toggle.title=collapsed?'展开房间列表':'收起房间列表';toggle.setAttribute('aria-label',toggle.title);}
 updateUnread();
}
function updateUnread(){
 const dot=$('[data-dot="chatrooms"]');if(dot)dot.hidden=!roomUnread.any();
 document.querySelectorAll('[data-room-open]').forEach(card=>{const badge=card.querySelector('[data-room-unread]');if(badge)badge.hidden=!roomUnread.unread(card.dataset.roomOpen);});
 const toggle=$('[data-room-toggle-unread]');if(toggle)toggle.hidden=!roomUnread.any(state.selectedId);
}
function markVisibleRead(){
 const scroll=scrollNode,id=state.selectedId;
 if(!active||!windowIsActive({preferNative:true})||mode!=='chat'||!state.detail?.room.joined||state.detailLoading||!scroll?.isConnected||scrollRoom!==id||!scroll.clientHeight||scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight>=70)return;
 // The room RPC returns messages in ID order. Read only through the last
 // message in the rendered timeline, never a newer notification arriving meanwhile.
 const last=state.detail.messages.at(-1);
 if(last&&scroll.querySelector(`[data-room-message="${CSS.escape(String(last.id))}"]`))roomUnread.read(id,last.id);
}
function disposeRoomScroll(){
 roomScroll?.destroy();roomScroll=null;scrollNode=null;scrollRoom='';lastTimelineHtml='';
}
function requestLatest(id){
 latestRequested=String(id||'');earlierRoom='';
 if(latestRequested)refreshWindowAttention();
 if(latestRequested===scrollRoom)roomScroll?.follow();
}
function toggleList(){
 const scroll=scrollNode,following=roomScroll?.following,top=scroll?.scrollTop;
 preferCollapsed=!$('.chat-rooms-page').classList.contains('room-list-collapsed');
 try{localStorage.setItem('fw:desktop:v11:room-list-collapsed',String(preferCollapsed));}catch{}
 updateLayout();if(scroll){if(following)roomScroll.follow();else scroll.scrollTop=top;roomScroll.afterRender();}
 markVisibleRead();
}
function draft(){const id=state.selectedId;if(!drafts.has(id))drafts.set(id,{text:'',file:null,preview:'',stickerUrl:'',picker:false});return drafts.get(id);}
function release(d){if(d?.preview)URL.revokeObjectURL(d.preview);}
function date(value){return new Date(value).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});}
function lifetime(r){if(!r.expires_at)return '永久保存';const ms=new Date(r.expires_at).getTime()-Date.now()-state.serverOffset;if(ms<=0)return '已到期';const days=Math.ceil(ms/86400000);return days<=1?'不足 1 天':`剩余 ${days} 天`;}
function expiryNotice(r){return r.expires_at?`到期 ${date(r.expires_at)} · 到期自动解散`:'永久保存 · 房主可主动解散';}
function avatar(p,cls='social-avatar mini'){return helpers.avatarHtml?.(p,cls,{userId:p?.id||p?.user_id})||'';}
function name(p){return helpers.memberName?.(p?.nickname||'研究员',p?.id||p?.user_id)||esc(p?.nickname||'研究员');}
function empty(title,copy=''){return `<div class="room-empty"><img src="/mascot-fufu.webp" alt="伏伏"><b>${esc(title)}</b><span>${esc(copy)}</span></div>`;}
function renderList(){
 const host=$('[data-room-list]');if(!host)return;
 const mine=state.filter!=='all';$('[data-room-mine-toggle]')?.classList.toggle('active',mine);$('[data-room-mine-toggle]')?.setAttribute('aria-pressed',String(mine));
 const filters=$('[data-room-mine-filters]');if(filters){filters.hidden=!mine;filters.querySelectorAll('button').forEach(b=>{b.classList.toggle('active',b.dataset.roomFilter===state.filter);b.setAttribute('aria-pressed',String(b.dataset.roomFilter===state.filter));});}
 if(state.loading&&!state.rooms.length){host.innerHTML=empty('正在读取房间','伏伏正在看看大家聊什么。');return;}
 const before=host.scrollTop;
 const cards=state.rooms.map(r=>`<button class="room-card ${String(r.id)===state.selectedId?'selected':''}" type="button" data-room-open="${esc(r.id)}" aria-current="${String(r.id)===state.selectedId}"><span class="room-card-top"><b>${esc(r.name)}</b>${r.has_password?'<span class="room-lock" aria-label="有密码">🔒</span>':''}<i class="room-message-dot" data-room-unread aria-label="有未读消息" ${roomUnread.unread(r.id)?'':'hidden'}></i>${r.pending_count?`<small class="room-pending-label">待审批 ${Number(r.pending_count)}</small>`:''}</span><span class="room-card-copy">${esc(r.description||'进来坐坐，聊点轻松的。')}</span><span class="room-card-owner">${avatar(r.owner)}<span>${name(r.owner)}</span><small>${Number(r.member_count)} 人</small></span><span class="room-card-tags"><small>${r.is_owner?'我创建的':r.joined?'已加入':r.request_status==='pending'?'申请中':r.join_mode==='approval'?'申请加入':'直接加入'}</small><small class="${r.expires_at&&new Date(r.expires_at).getTime()-Date.now()-state.serverOffset<86400000?'soon':''}">${esc(lifetime(r))}</small></span></button>`).join('');
 const error=state.error?`<div class="room-inline-error" role="alert">${esc(state.error)}<button class="secondary compact" type="button" data-room-refresh>重试</button></div>`:'';
 host.innerHTML=cards||(!state.error?empty(mine?'这里还没有你的房间':'还没有闲聊房间',mine?'可以创建一个，或先加入大家的房间。':'点击创建房间，开始第一段闲聊。'):'');host.insertAdjacentHTML('beforeend',error+(state.hasMore?`<button class="secondary compact room-more" type="button" data-room-list-more ${state.loading?'disabled':''}>${state.loading?'正在加载…':'加载更多房间'}</button>`:''));host.scrollTop=before;
}
function editorHtml(){
 const editing=mode==='manage',r=editing?state.detail?.room:null,e=editor||{},permanent=editing&&!r?.expires_at;
 return `<section class="room-editor"><header><div><h2>${editing?'房间设置':'创建闲聊房间'}</h2><p>${editing?'设置密码、加入方式和保存期限。':'起个名字，邀请大家进来聊聊。'}</p></div><button class="secondary compact" type="button" data-room-editor-close>返回</button></header><form data-room-editor-form>
 <label>房间名称<input name="name" minlength="2" maxlength="40" value="${esc(e.name||'')}" placeholder="2–40 字" required></label><label>房间简介<textarea name="description" maxlength="200" placeholder="大家可以聊什么，最多 200 字">${esc(e.description||'')}</textarea></label>
 <label class="room-check"><input type="checkbox" name="use_password" ${e.use_password?'checked':''}>设置房间密码</label><label data-room-password-label ${e.use_password?'':'hidden'}>${editing&&r?.has_password?'新密码（留空保留现有密码）':'房间密码'}<input type="password" name="password" minlength="4" maxlength="24" autocomplete="new-password" value="${esc(e.password||'')}" placeholder="4–24 位" ${e.use_password&&!r?.has_password?'required':''}></label>
 <div class="room-form-grid"><label>加入方式<select name="join_mode"><option value="direct" ${e.join_mode==='direct'?'selected':''}>直接加入</option><option value="approval" ${e.join_mode==='approval'?'selected':''}>申请加入 · 房主审核</option></select></label><label>${editing?'延长保存期限':'保存期限'}<select name="${editing?'extend_days':'retention_days'}">${(editing?[['keep','保持当前期限'],...(permanent?[]:[['3','再保存 3 天'],['7','再保存 7 天'],['30','再保存 30 天']]),['0','永久保存']]:[['3','3 天'],['7','7 天'],['30','30 天'],['0','永久保存']]).map(([v,t])=>`<option value="${v}" ${String(editing?e.extend_days:e.retention_days)===v?'selected':''}>${t}</option>`).join('')}</select></label></div>
 <div class="room-expiry-preview" data-room-expiry-preview>${editorExpiry()}</div><p class="room-help">有密码且需要申请时，先验证密码，再由房主审核。${editing?'延长期限从当前到期时间顺延。':'保存期限从创建成功时起算。'}</p>
 <p class="room-form-error" role="alert" data-room-form-error></p><button class="primary" type="submit" ${state.busy?'disabled':''}>${state.busy?'正在保存…':editing?'保存设置':'创建房间'}</button></form>
 ${editing?'<div class="room-danger-zone"><div><b>解散房间</b><p>解散后聊天记录无法恢复。</p></div><button class="secondary compact danger" type="button" data-room-dissolve>解散房间</button></div>':''}</section>`;
}
function editorExpiry(){const e=editor||{},r=state.detail?.room;if(mode==='manage'&&e.extend_days==='keep')return esc(expiryNotice(r));const days=Number(mode==='manage'?e.extend_days:e.retention_days);if(!days)return '永久保存 · 可随时主动解散';const base=mode==='manage'&&r?.expires_at?Math.max(Date.now()+state.serverOffset,new Date(r.expires_at).getTime()):Date.now()+state.serverOffset;return `预计 ${esc(date(new Date(base+days*86400000).toISOString()))} 到期，自动解散并清理记录。`;}
function joinHtml(r){
 const pending=r.request_status==='pending';return `<section class="room-join-card">${empty(pending?'等待房主同意':'加入房间后开始聊天',r.description||'和大家聊点轻松的。')}<div class="room-join-meta"><span>${Number(r.member_count)} 位成员 · 房主 ${name(r.owner)}</span><span>${esc(expiryNotice(r))}</span></div>${pending?'<p class="room-join-pending">申请已提交，房主同意后即可进入。</p><button class="secondary" type="button" data-room-cancel-request>取消申请</button>':`<form data-room-join-form>${r.has_password?'<label>房间密码<input type="password" name="password" autocomplete="off" maxlength="24" required placeholder="请输入房间密码"></label>':''}${r.request_status==='rejected'?'<p class="room-help">上次申请未通过，可以重新申请。</p>':''}<p class="room-form-error" role="alert" data-room-join-error></p><button class="primary" type="submit" ${state.busy?'disabled':''}>${state.busy?'正在处理…':r.join_mode==='approval'?'申请加入':'加入房间'}</button></form>`}</section>`;
}
function memberHtml(detail){
 const r=detail.room;return `<div class="room-members"><p class="room-member-expiry">${esc(expiryNotice(r))}</p>${r.is_owner?`<section><header><h3>加入申请</h3><span>${detail.requests.length} 个待处理</span></header>${detail.requests.length?detail.requests.map(p=>`<article class="room-person">${avatar(p)}<div><b>${name(p)}</b><small>${date(p.created_at)}</small></div><button class="primary compact" type="button" data-room-accept="${esc(p.user_id)}" ${state.busy?'disabled':''}>同意</button><button class="secondary compact" type="button" data-room-reject="${esc(p.user_id)}" ${state.busy?'disabled':''}>拒绝</button></article>`).join(''):'<p class="room-help">暂无待处理申请。</p>'}</section>`:''}<section><header><h3>房间成员</h3><span>${detail.members.length} 人</span></header>${detail.members.map(p=>`<article class="room-person">${avatar(p)}<div><b>${name(p)}</b><small>${p.is_owner?'房主':'加入于 '+date(p.joined_at)}</small></div>${r.is_owner&&!p.is_owner?`<button class="secondary compact danger" type="button" data-room-kick="${esc(p.user_id)}" ${state.busy?'disabled':''}>移出</button>`:''}</article>`).join('')}</section></div>`;
}
function messagesHtml(detail){
 const history=detail.has_more?`<button class="secondary compact room-history" type="button" data-room-history ${state.detailLoading?'disabled':''}>${state.detailLoading?'正在加载…':'查看更早的消息'}</button>`:'';
 if(!detail.messages.length)return history+empty('还没有聊天记录','可以先发一句，大家慢慢聊。');
 const userId=String(authStore.state.user?.id);
 return history+detail.messages.map((message,index)=>{
  const previous=detail.messages[index-1];
  const timeBreak=showChatTime(message.created_at,previous?.created_at);
  const own=String(message.user_id)===userId;
  const consecutive=!!previous&&!timeBreak&&String(previous.user_id)===String(message.user_id);
  const mediaOnly=!message.content&&(message.media_url||message.sticker_url);
  const label=fullChatTime(message.created_at);
  const timestamp=timeBreak?`<div class="room-chat-time"><time datetime="${esc(message.created_at)}" title="${esc(label)}">${esc(chatTimeLabel(message.created_at))}</time></div>`:'';
  return `${timestamp}<article class="room-message ${own?'own':''} ${consecutive?'consecutive':''}" data-room-message="${esc(message.id)}" title="${esc(label)}">
   ${consecutive?'':avatar(message.author)}
   <div class="room-message-content">
    ${consecutive?'':`<div class="room-message-author"><b>${name(message.author)}</b></div>`}
    <div class="room-message-line">
     <div class="room-message-bubble ${mediaOnly?'room-media-only':''}">${message.content?`<div class="room-message-text">${helpers.emojiText?.(message.content)||esc(message.content)}</div>`:''}${message.media_url?`<img class="room-message-image" src="${esc(message.media_url)}" alt="房间图片，点击查看原图" loading="lazy" data-lightbox-src="${esc(message.media_url)}">`:message.media_path?'<span class="room-help">图片暂未加载，请刷新。</span>':''}${message.sticker_url?`<img class="room-message-sticker" src="${esc(message.sticker_url)}" alt="我的表情">`:''}</div>
     <button class="room-message-more" type="button" data-room-message-more aria-label="消息操作" title="消息操作" aria-haspopup="menu" aria-expanded="false">${icon('more')}</button>
    </div>
   </div>
  </article>`;
 }).join('');
}
function closeRoomMenu(restoreFocus=false){
 const menu=$('[data-room-message-menu]');if(!menu)return;
 menu.remove();if(menuTrigger?.isConnected){menuTrigger.setAttribute('aria-expanded','false');if(restoreFocus)menuTrigger.focus({preventScroll:true});}menuTrigger=null;
}
function openRoomMenu(row,x,y){
 const message=state.detail?.messages.find(item=>String(item.id)===row.dataset.roomMessage);if(!message)return;
 closeRoomMenu();const own=String(message.user_id)===String(authStore.state.user?.id);
 const menu=document.createElement('div');menu.className='room-message-menu';menu.dataset.roomMessageMenu='';menu.setAttribute('role','menu');menu.setAttribute('aria-label','消息操作');
 menu.innerHTML=`${message.content||message.media_url||message.sticker_url?`<button type="button" data-room-copy-message="${esc(message.id)}">复制</button>`:''}${own?'':reportButton('room_message',message.id)}${own||state.detail.room.is_owner?`<button type="button" class="room-menu-danger" data-room-delete-message="${esc(message.id)}">删除</button>`:''}`;
 const items=[...menu.querySelectorAll('button')];if(!items.length)return;
 items.forEach(item=>item.setAttribute('role','menuitem'));
 $('[data-room-detail]').append(menu);
 const bounds=menu.getBoundingClientRect();menu.style.left=`${Math.max(8,Math.min(x,innerWidth-bounds.width-8))}px`;menu.style.top=`${Math.max(8,Math.min(y,innerHeight-bounds.height-8))}px`;
 menuTrigger=row.querySelector('[data-room-message-more]');menuTrigger?.setAttribute('aria-expanded','true');items[0].focus({preventScroll:true});
}
function pickerHtml(d){const tabs=[['emoji','小表情'],['stickers','我的表情'],['fufu1','伏伏1']];let grid='';if(pickerTab==='emoji')grid=(helpers.emojis||[]).map(item=>`<button type="button" data-room-emoji="${esc(item[0])}">${helpers.emojiImage(item)}</button>`).join('');else if(pickerTab==='fufu1')grid=(helpers.fufu||[]).map(item=>`<button type="button" data-room-emoji="${esc(item[0])}" title="${esc(item[2])}">${helpers.fufuImage(item)}</button>`).join('');else grid=`<button class="room-sticker-add" type="button" data-upload-sticker>＋<small>添加表情</small></button>`+(socialStore.state.stickers.rows||[]).map(row=>`<button type="button" data-room-sticker="${esc(row.image_url)}"><img src="${esc(row.image_url)}" alt="我的表情"></button>`).join('');return `<div class="room-picker" ${d.picker?'':'hidden'}><div class="room-picker-tabs">${tabs.map(([v,t])=>`<button class="${pickerTab===v?'active':''}" type="button" data-room-picker-tab="${v}">${t}</button>`).join('')}<button type="button" data-room-picker-toggle aria-label="关闭表情">×</button></div><div class="room-picker-grid ${pickerTab==='emoji'?'small':''}">${grid}</div></div>`;}
function composeHtml(){
 const d=draft();return `<form class="room-compose" data-room-send-form>${pickerHtml(d)}${d.preview||d.stickerUrl?`<div class="room-attachment-preview"><img src="${esc(d.preview||d.stickerUrl)}" alt="待发送附件"><button class="secondary compact" type="button" data-room-attachment-remove>移除</button></div>`:''}
  <div class="room-compose-actions">
   <div class="room-compose-tools">
    <button class="room-icon-button" type="button" data-room-picker-toggle aria-label="表情" title="表情" aria-expanded="${d.picker}">${icon('emoji')}</button>
    <button class="room-icon-button" type="button" data-room-image-trigger aria-label="图片" title="图片">${icon('image')}</button>
    <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" data-room-image hidden>
   </div>
   <textarea name="message" rows="1" maxlength="1000" placeholder="输入消息…" aria-label="输入消息" title="${messageShortcutHint}" ${state.busy?'disabled':''}>${esc(d.text)}</textarea>
   <button class="primary compact room-send-button" type="submit" title="${messageShortcutHint}" ${state.busy?'disabled':''}>${state.busy?'发送中…':'发送'}</button>
  </div>
  <span class="room-character-count" ${d.text.length<800?'hidden':''}>${d.text.length}/1000</span>
 </form>`;
}
function resizeComposer(input){
 if(!input)return;
 const scroll=$('[data-room-messages]'),atBottom=scroll&&scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight<70;
 input.style.height='auto';input.style.height=`${Math.min(126,Math.max(38,input.scrollHeight+2))}px`;
 if(atBottom)scroll.scrollTop=scroll.scrollHeight;
}
function roomHeader(r){
 const toggle=r.joined?`<button class="room-icon-button room-list-toggle" data-room-list-toggle type="button" aria-controls="chat-room-list-column" aria-expanded="true" aria-label="收起房间列表" title="收起房间列表">${icon('list')}<i class="room-message-dot" data-room-toggle-unread hidden aria-label="其他房间有未读消息"></i></button>`:'';
 const actions=r.joined?`<button class="room-icon-button ${mode==='members'?'active':''}" type="button" data-room-members-toggle aria-label="成员" title="成员" aria-pressed="${mode==='members'}">${icon('members')}${r.pending_count?'<i class="room-request-dot" aria-label="有待处理申请"></i>':''}</button>${r.is_owner?`<button class="room-icon-button" type="button" data-room-manage aria-label="管理房间" title="管理房间">${icon('manage')}</button>`:`<button class="room-icon-button" type="button" data-room-leave aria-label="退出房间" title="退出房间">${icon('leave')}</button>`}`:'';
 return `<header class="room-detail-head"><div class="room-title-group">${toggle}<div><h2>${esc(r.name)}</h2><p>${Number(r.member_count)} 位成员</p></div></div><div class="room-detail-actions">${actions}</div></header>`;
}
function renderDetail(){
 const host=$('[data-room-detail]');if(!host)return;
 const sameContext=host.dataset.mode===mode&&lastRoom===state.selectedId;if(sameContext&&deferWhileComposing(host,renderDetail))return;
 closeRoomMenu();
 const ui=captureUiState(host,['.room-editor','.room-members']);
 const focused=host.contains(document.activeElement)?document.activeElement:null;const focusedName=focused?.name,selection=focused?.selectionStart,focusedValue=focused?.value;
 const oldScroll=scrollNode,oldTop=oldScroll?.scrollTop||0,id=state.selectedId;
 const keepScroll=mode==='chat'&&!!state.detail?.room.joined&&scrollRoom===id&&oldScroll?.isConnected;
 const shouldFollow=earlierRoom!==id&&(latestRequested===id||!keepScroll||roomScroll?.following);
 if(mode==='create'||mode==='manage'){host.innerHTML=editorHtml();}
 else if(state.detailLoading&&!state.detail){host.innerHTML=empty('正在进入房间','稍等，伏伏正在整理聊天记录。');}
 else if(!state.detail){host.innerHTML=empty(state.detailError||'选一个房间，坐下来聊聊',state.detailError?'可以刷新房间列表，或看看其他房间。':'加入或创建一个房间，和大家聊点轻松的。');}
 else{
  const d=state.detail,r=d.room;host.innerHTML=roomHeader(r)+`${state.connection?`<div class="room-connection" role="status">${esc(state.connection)}</div>`:''}${!r.joined?joinHtml(r):mode==='members'?memberHtml(d):`<div class="room-messages" data-room-messages><div class="room-timeline" data-chat-timeline></div></div>${composeHtml()}`}`;
 }
 let scroll=host.querySelector('[data-room-messages]');
 if(scroll){
  if(keepScroll){scroll.replaceWith(oldScroll);scroll=oldScroll;}
  else{disposeRoomScroll();scrollNode=scroll;scrollRoom=id;scroll.dataset.target=id;roomScroll=createChatScroll(scroll,markVisibleRead);roomScroll.setTarget(id);}
  const timeline=scroll.querySelector('[data-chat-timeline]'),html=messagesHtml(state.detail);
  if(lastTimelineHtml!==html){timeline.innerHTML=html;lastTimelineHtml=html;}
  if(shouldFollow)roomScroll.follow(false);else roomScroll.pause();
 }else disposeRoomScroll();
 if(focusedName){const next=host.querySelector(`[name="${focusedName}"]`);if(next&&!next.disabled){if(focusedName==='password'&&mode==='chat')next.value=focusedValue||'';next.focus({preventScroll:true});try{next.setSelectionRange(selection,selection);}catch{}}}
 if(sameContext)restoreUiState(host,ui);host.dataset.mode=mode;lastRoom=id;
 updateLayout();resizeComposer(host.querySelector('[data-room-send-form] textarea'));
 if(scroll){
  if(!shouldFollow)scroll.scrollTop=oldTop;
  roomScroll.afterRender();
  if(latestRequested===id&&!state.detailLoading)latestRequested='';
 }
 requestAnimationFrame(markVisibleRead);
}
function render(next=state){state=next;if(mode==='manage'&&!state.detail?.room.is_owner){mode='chat';editor=null;}renderList();renderDetail();}
function showCreate(){mode='create';editor={name:'',description:'',use_password:false,password:'',join_mode:'direct',retention_days:'7'};renderDetail();requestAnimationFrame(()=>$('[data-room-editor-form] [name="name"]')?.focus());}
function showManage(){const r=state.detail?.room;if(!r?.is_owner)return;mode='manage';editor={name:r.name,description:r.description,use_password:r.has_password,password:'',join_mode:r.join_mode,extend_days:'keep'};renderDetail();}
function formError(selector,e){const node=$(selector);if(node)node.textContent=e.message||'操作失败，请重试。';else helpers.toast?.(e.message||'操作失败。');}
function selectFile(file){if(!file)return;const d=draft();release(d);d.file=file;d.preview=URL.createObjectURL(file);d.stickerUrl='';renderDetail();}
async function action(op,payload={},notice=''){try{await chatRoomStore.mutate(op,state.selectedId,payload);if(notice)helpers.toast?.(notice);}catch(e){helpers.toast?.(e.message);}}
function bind(){
 document.addEventListener('scroll',event=>{if(event.target.matches?.('[data-room-messages]')){closeRoomMenu();markVisibleRead();}},true);
 window.addEventListener('resize',()=>{closeRoomMenu();resizeComposer($('[data-room-send-form] textarea'));});
 document.addEventListener('contextmenu',event=>{
  const row=event.target.closest?.('[data-room-message]');if(!row||!active)return;
  event.preventDefault();const bounds=row.getBoundingClientRect();openRoomMenu(row,event.clientX||bounds.left,event.clientY||bounds.top);
 });
 document.addEventListener('click',event=>{
  const menu=$('[data-room-message-menu]');if(!menu)return;
  if(menu.contains(event.target)){if(event.target.closest('[data-review-report]'))setTimeout(()=>closeRoomMenu(),0);}
  else if(!event.target.closest('[data-room-message-more]'))closeRoomMenu();
 },true);
 onWindowAttention(markVisibleRead);
 document.addEventListener('click',async event=>{
  const target=event.target;if(!target.closest?.('[data-view-panel="chatrooms"]'))return;
  const more=target.closest('[data-room-message-more]');if(more){if(more.getAttribute('aria-expanded')==='true'){closeRoomMenu(true);return;}const rect=more.getBoundingClientRect();openRoomMenu(more.closest('[data-room-message]'),rect.left,rect.bottom+5);return;}
  const copy=target.closest('[data-room-copy-message]');if(copy){const message=state.detail?.messages.find(item=>String(item.id)===copy.dataset.roomCopyMessage);closeRoomMenu(true);if(!message)return;try{await navigator.clipboard.writeText(message.content||message.sticker_url||message.media_url);helpers.toast('已复制。');}catch{helpers.toast('复制失败，请选中文字后复制。');}return;}
  if(target.closest('[data-room-image-trigger]')){$('[data-room-image]')?.click();return;}
  if(target.closest('[data-room-list-toggle]')){toggleList();return;}
  if(target.closest('[data-room-create]')){showCreate();return;}
  if(target.closest('[data-room-editor-close]')){mode='chat';editor=null;renderDetail();return;}
  if(target.closest('[data-room-refresh]')){chatRoomStore.loadRooms().catch(e=>helpers.toast(e.message));if(state.selectedId)chatRoomStore.readRoom().catch(e=>helpers.toast(e.message));return;}
  if(target.closest('[data-room-mine-toggle]')){chatRoomStore.loadRooms(state.filter==='all'?myFilter:'all').catch(e=>helpers.toast(e.message));return;}
  const filter=target.closest('[data-room-filter]');if(filter){myFilter=filter.dataset.roomFilter;chatRoomStore.loadRooms(myFilter).catch(e=>helpers.toast(e.message));return;}
  if(target.closest('[data-room-list-more]')){chatRoomStore.loadRooms(state.filter,true).catch(e=>helpers.toast(e.message));return;}
  const open=target.closest('[data-room-open]');if(open){mode='chat';editor=null;requestLatest(open.dataset.roomOpen);chatRoomStore.readRoom(open.dataset.roomOpen).catch(e=>helpers.toast(e.message));return;}
  if(target.closest('[data-room-manage]')){showManage();return;}
  if(target.closest('[data-room-members-toggle]')){mode=mode==='members'?'chat':'members';renderDetail();return;}
  if(target.closest('[data-room-cancel-request]')){await action('cancel_request',{},'申请已取消。');return;}
  if(target.closest('[data-room-leave]')){if(confirm('确定退出这个房间吗？'))await action('leave',{},'已退出房间。');return;}
  if(target.closest('[data-room-dissolve]')){if(!confirm('确定解散房间吗？解散后聊天记录无法恢复。'))return;mode='chat';await action('dissolve',{},'房间已解散。');return;}
  for(const op of ['accept','reject','kick']){const button=target.closest(`[data-room-${op}]`);if(button){if(op==='kick'&&!confirm('确定将这位成员移出房间吗？'))return;await action(op,{user_id:button.dataset['room'+op[0].toUpperCase()+op.slice(1)]},op==='accept'?'已同意加入。':op==='reject'?'申请已拒绝。':'成员已移出。');return;}}
  const del=target.closest('[data-room-delete-message]');if(del){closeRoomMenu(true);if(confirm('确定删除这条消息吗？'))await action('delete_message',{message_id:del.dataset.roomDeleteMessage},'消息已删除。');return;}
  if(target.closest('[data-room-history]')){const old=scrollNode,height=old?.scrollHeight||0,top=old?.scrollTop||0,id=state.selectedId;earlierRoom=id;latestRequested='';roomScroll?.pause();try{await chatRoomStore.readRoom(id,true);if(scrollNode&&scrollNode===old){scrollNode.scrollTop=top+scrollNode.scrollHeight-height;roomScroll.afterRender();}}catch(e){helpers.toast(e.message);}finally{if(earlierRoom===id)earlierRoom='';}return;}
  if(target.closest('[data-room-picker-toggle]')){const d=draft();d.picker=!d.picker;if(d.picker)socialStore.loadStickers().catch(()=>{});renderDetail();return;}
  const tab=target.closest('[data-room-picker-tab]');if(tab){pickerTab=tab.dataset.roomPickerTab;renderDetail();return;}
  const emoji=target.closest('[data-room-emoji]');if(emoji){const d=draft();if(!insertComposerText($('[data-room-send-form] textarea'),emoji.dataset.roomEmoji)){helpers.toast('消息最多 1000 字。');return;}d.picker=false;renderDetail();$('[data-room-send-form] textarea')?.focus();return;}
  const sticker=target.closest('[data-room-sticker]');if(sticker){const d=draft();release(d);d.file=null;d.preview='';d.stickerUrl=sticker.dataset.roomSticker;d.picker=false;renderDetail();return;}
  if(target.closest('[data-room-attachment-remove]')){const d=draft();release(d);d.file=null;d.preview='';d.stickerUrl='';renderDetail();return;}
 });
 document.addEventListener('input',event=>{if(event.target.matches?.('[data-room-send-form] textarea')){draft().text=event.target.value;const count=$('.room-character-count');if(count){count.textContent=`${draft().text.length}/1000`;count.hidden=draft().text.length<800;}resizeComposer(event.target);return;}const form=event.target.closest?.('[data-room-editor-form]');if(form&&editor){editor[event.target.name]=event.target.type==='checkbox'?event.target.checked:event.target.value;const preview=$('[data-room-expiry-preview]');if(preview)preview.innerHTML=editorExpiry();}});
 document.addEventListener('change',event=>{if(event.target.matches?.('[data-room-image]')){selectFile(event.target.files?.[0]);return;}if(event.target.matches?.('[data-room-editor-form] [name="use_password"]')){editor.use_password=event.target.checked;const label=$('[data-room-password-label]');if(label)label.hidden=!editor.use_password;const input=label?.querySelector('input');if(input)input.required=editor.use_password&&!(mode==='manage'&&state.detail?.room.has_password);return;}if(event.target.closest?.('[data-room-editor-form]')&&editor){editor[event.target.name]=event.target.value;const preview=$('[data-room-expiry-preview]');if(preview)preview.innerHTML=editorExpiry();}});
 document.addEventListener('fw:clipboard-files',event=>{if(!event.target.matches?.('[data-room-image]'))return;const file=Array.from(event.detail?.files||[]).find(f=>f.type.startsWith('image/'));if(file){event.preventDefault();selectFile(file);}});
 document.addEventListener('keydown',event=>{
  const menu=$('[data-room-message-menu]');if(menu){
   if(event.key==='Escape'){event.preventDefault();closeRoomMenu(true);return;}
   const items=[...menu.querySelectorAll('button')],at=items.indexOf(document.activeElement);
   if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();items[(at+(event.key==='ArrowDown'?1:items.length-1))%items.length]?.focus();return;}
   if(event.key==='Tab')closeRoomMenu(true);
  }
  if(event.target.matches?.('[data-room-send-form] textarea'))handleMessageEnter(event,{allowWebMeta:true});
 });
 document.addEventListener('submit',async event=>{
  const form=event.target;
  if(form.matches?.('[data-room-editor-form]')){event.preventDefault();try{const e={...editor},editing=mode==='manage';if(e.use_password&&!e.password&&!(editing&&state.detail?.room.has_password))throw new Error('请填写 4–24 位房间密码。');const payload={name:e.name,description:e.description,join_mode:e.join_mode,...(editing?{password_mode:!e.use_password?'clear':e.password?'set':'keep',password:e.password||'',extend_days:e.extend_days}:{password:e.use_password?e.password:'',retention_days:Number(e.retention_days)})};await chatRoomStore.mutate(editing?'settings':'create',editing?state.selectedId:null,payload);mode='chat';editor=null;renderDetail();helpers.toast(editing?'房间设置已保存。':'房间已创建。');}catch(e){formError('[data-room-form-error]',e);}return;}
  if(form.matches?.('[data-room-join-form]')){event.preventDefault();try{const data=await chatRoomStore.mutate('join',state.selectedId,{password:new FormData(form).get('password')||''});helpers.toast(data.status==='pending'?'申请已提交，等待房主同意。':'已加入房间。');}catch(e){formError('[data-room-join-error]',e);}return;}
  if(form.matches?.('[data-room-send-form]')){event.preventDefault();const id=state.selectedId,d=draft();try{await chatRoomStore.send({text:d.text,file:d.file,stickerUrl:d.stickerUrl});release(d);drafts.delete(id);if(state.selectedId===id){requestLatest(id);renderDetail();$('[data-room-send-form] textarea')?.focus();}}catch(e){helpers.toast(e.message);}return;}
 });
}
function init(options){helpers=options;bind();chatRoomStore.subscribe(render);roomUnread.subscribe(()=>{updateUnread();requestAnimationFrame(markVisibleRead);});socialStore.subscribe(()=>{if(active&&state.detail?.room.joined&&draft().picker)renderDetail();});authStore.subscribe(auth=>{const id=String(auth.user?.id||'');if(id!==lastUser){lastUser=id;drafts.forEach(release);drafts.clear();mode='chat';editor=null;lastRoom='';latestRequested='';disposeRoomScroll();render();}});}
export const chatRoomUi={init,activate(){active=true;requestLatest(state.selectedId);roomUnread.sync();return chatRoomStore.activate();},deactivate(){active=false;latestRequested='';roomScroll?.pause();closeRoomMenu();chatRoomStore.deactivate();},render};
