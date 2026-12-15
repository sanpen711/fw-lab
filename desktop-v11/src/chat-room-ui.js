import {reportButton} from './content-review-ui.js';
import {windowIsActive,onWindowAttention} from './window-attention.js';
import {roomUnread} from './chat-room-unread.js';
import {chatRoomStore} from './chat-room-store.js';
import {authStore} from './auth-store.js';
import {socialStore} from './social-store.js';
import {captureUiState,restoreUiState,deferWhileComposing,handleMessageEnter,messageShortcutHint,insertComposerText} from './ui-state.js';
const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let helpers={},state=chatRoomStore.state,mode='chat',myFilter='mine',pickerTab='emoji',editor=null,lastUser='',lastRoom='',active=false;
const drafts=new Map();
let preferCollapsed=false;
try{preferCollapsed=localStorage.getItem('fw:desktop:v11:room-list-collapsed')==='true';}catch{}
function updateLayout(){
 const page=$('.chat-rooms-page'),list=$('#chat-room-list-column'),toggle=$('[data-room-list-toggle]');
 const collapsed=preferCollapsed&&!!state.detail?.room.joined;
 if(page)page.classList.toggle('room-list-collapsed',collapsed);
 if(list)list.hidden=collapsed;
 if(toggle){toggle.setAttribute('aria-expanded',String(!collapsed));toggle.title=collapsed?'展开房间列表':'收起房间列表';toggle.setAttribute('aria-label',toggle.title);toggle.querySelector('span').textContent=collapsed?'房间列表':'收起列表';}
 updateUnread();
}
function updateUnread(){
 const dot=$('[data-dot="chatrooms"]');if(dot)dot.hidden=!roomUnread.any();
 document.querySelectorAll('[data-room-open]').forEach(card=>{const badge=card.querySelector('[data-room-unread]');if(badge)badge.hidden=!roomUnread.unread(card.dataset.roomOpen);});
 const toggle=$('[data-room-toggle-unread]');if(toggle)toggle.hidden=!roomUnread.any(state.selectedId);
}
function markVisibleRead(){
 const scroll=$('[data-room-messages]');
 if(!active||!windowIsActive()||mode!=='chat'||!state.detail?.room.joined||state.detailLoading||!scroll||scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight>=70)return;
 const last=scroll.querySelector('.room-message:last-child');
 if(last)roomUnread.read(state.selectedId,last.dataset.roomMessage);
}
function toggleList(){
 const scroll=$('[data-room-messages]'),atBottom=scroll&&scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight<70,top=scroll?.scrollTop;
 preferCollapsed=!$('.chat-rooms-page').classList.contains('room-list-collapsed');
 try{localStorage.setItem('fw:desktop:v11:room-list-collapsed',String(preferCollapsed));}catch{}
 updateLayout();if(scroll)scroll.scrollTop=atBottom?scroll.scrollHeight:top;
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
 const r=detail.room;return `<div class="room-members">${r.is_owner?`<section><header><h3>加入申请</h3><span>${detail.requests.length} 个待处理</span></header>${detail.requests.length?detail.requests.map(p=>`<article class="room-person">${avatar(p)}<div><b>${name(p)}</b><small>${date(p.created_at)}</small></div><button class="primary compact" type="button" data-room-accept="${esc(p.user_id)}" ${state.busy?'disabled':''}>同意</button><button class="secondary compact" type="button" data-room-reject="${esc(p.user_id)}" ${state.busy?'disabled':''}>拒绝</button></article>`).join(''):'<p class="room-help">暂无待处理申请。</p>'}</section>`:''}<section><header><h3>房间成员</h3><span>${detail.members.length} 人</span></header>${detail.members.map(p=>`<article class="room-person">${avatar(p)}<div><b>${name(p)}</b><small>${p.is_owner?'房主':'加入于 '+date(p.joined_at)}</small></div>${r.is_owner&&!p.is_owner?`<button class="secondary compact danger" type="button" data-room-kick="${esc(p.user_id)}" ${state.busy?'disabled':''}>移出</button>`:''}</article>`).join('')}</section></div>`;
}
function messagesHtml(detail){return `${detail.has_more?`<button class="secondary compact room-history" type="button" data-room-history ${state.detailLoading?'disabled':''}>${state.detailLoading?'正在加载…':'查看更早的消息'}</button>`:''}${detail.messages.length?detail.messages.map(m=>{const own=String(m.user_id)===String(authStore.state.user?.id);return `<article class="room-message ${own?'own':''}" data-room-message="${esc(m.id)}">${avatar(m.author)}<div class="room-message-content"><div class="room-message-author"><b>${name(m.author)}</b><time>${date(m.created_at)}</time>${own?'':reportButton('room_message',m.id)}${own||detail.room.is_owner?`<button type="button" data-room-delete-message="${esc(m.id)}">删除</button>`:''}</div><div class="room-message-bubble">${m.content?`<div>${helpers.emojiText?.(m.content)||esc(m.content)}</div>`:''}${m.media_url?`<img class="room-message-image" src="${esc(m.media_url)}" alt="房间图片，点击查看原图" loading="lazy" data-lightbox-src="${esc(m.media_url)}">`:m.media_path?'<span class="room-help">图片暂未加载，请刷新。</span>':''}${m.sticker_url?`<img class="room-message-sticker" src="${esc(m.sticker_url)}" alt="我的表情">`:''}</div></div></article>`;}).join(''):empty('还没有聊天记录','可以先发一句，大家慢慢聊。')}`;}
function pickerHtml(d){const tabs=[['emoji','小表情'],['stickers','我的表情'],['fufu1','伏伏1']];let grid='';if(pickerTab==='emoji')grid=(helpers.emojis||[]).map(item=>`<button type="button" data-room-emoji="${esc(item[0])}">${helpers.emojiImage(item)}</button>`).join('');else if(pickerTab==='fufu1')grid=(helpers.fufu||[]).map(item=>`<button type="button" data-room-emoji="${esc(item[0])}" title="${esc(item[2])}">${helpers.fufuImage(item)}</button>`).join('');else grid=`<button class="room-sticker-add" type="button" data-upload-sticker>＋<small>添加表情</small></button>`+(socialStore.state.stickers.rows||[]).map(row=>`<button type="button" data-room-sticker="${esc(row.image_url)}"><img src="${esc(row.image_url)}" alt="我的表情"></button>`).join('');return `<div class="room-picker" ${d.picker?'':'hidden'}><div class="room-picker-tabs">${tabs.map(([v,t])=>`<button class="${pickerTab===v?'active':''}" type="button" data-room-picker-tab="${v}">${t}</button>`).join('')}<button type="button" data-room-picker-toggle aria-label="关闭表情">×</button></div><div class="room-picker-grid ${pickerTab==='emoji'?'small':''}">${grid}</div></div>`;}
function composeHtml(){const d=draft();return `<form class="room-compose" data-room-send-form>${pickerHtml(d)}${d.preview||d.stickerUrl?`<div class="room-attachment-preview"><img src="${esc(d.preview||d.stickerUrl)}" alt="待发送附件"><button class="secondary compact" type="button" data-room-attachment-remove>移除</button></div>`:''}<textarea name="message" rows="2" maxlength="1000" placeholder="发一条消息，最多 1000 字" ${state.busy?'disabled':''}>${esc(d.text)}</textarea><div class="room-compose-actions"><div><button class="secondary compact" type="button" data-room-picker-toggle>表情</button><label class="secondary compact file-button">图片<input type="file" accept="image/jpeg,image/png,image/webp,image/gif" data-room-image hidden></label><span class="room-character-count">${d.text.length}/1000</span></div><button class="primary compact" type="submit" ${state.busy?'disabled':''}>${state.busy?'发送中…':'发送'}</button></div><small>${messageShortcutHint}</small></form>`;}
function renderDetail(){
 const host=$('[data-room-detail]');if(!host)return;
 const sameContext=host.dataset.mode===mode&&lastRoom===state.selectedId;if(sameContext&&deferWhileComposing(host,renderDetail))return;
 const ui=captureUiState(host,['.room-editor','.room-members']);
 const focused=host.contains(document.activeElement)?document.activeElement:null;const focusedName=focused?.name,selection=focused?.selectionStart,focusedValue=focused?.value;
 const oldScroll=host.querySelector('[data-room-messages]'),oldTop=oldScroll?.scrollTop||0,oldHeight=oldScroll?.scrollHeight||0,nearBottom=!oldScroll||oldHeight-oldTop-oldScroll.clientHeight<70,same=lastRoom===state.selectedId;
 if(mode==='create'||mode==='manage'){host.innerHTML=editorHtml();}
 else if(state.detailLoading&&!state.detail){host.innerHTML=empty('正在进入房间','稍等，伏伏正在整理聊天记录。');}
 else if(!state.detail){host.innerHTML=empty(state.detailError||'选一个房间，坐下来聊聊',state.detailError?'可以刷新房间列表，或看看其他房间。':'加入或创建一个房间，和大家聊点轻松的。');}
 else{
  const d=state.detail,r=d.room;host.innerHTML=`<header class="room-detail-head"><div class="room-title-group">${r.joined?'<button class="secondary compact room-list-toggle" data-room-list-toggle type="button" aria-controls="chat-room-list-column" aria-expanded="true"><svg width="15" height="15" viewBox="0 0 20 20" fill="none" aria-hidden="true"><rect x="2.5" y="3.5" width="15" height="13" rx="2" stroke="currentColor" stroke-width="1.5"/><path d="M7.5 4v12" stroke="currentColor" stroke-width="1.5"/></svg><span>收起列表</span><i class="room-message-dot" data-room-toggle-unread hidden aria-label="其他房间有未读消息"></i></button>':''}<div><h2>${esc(r.name)}</h2><p>${Number(r.member_count)} 人 · ${esc(expiryNotice(r))}</p></div></div><div class="room-detail-actions">${r.joined?`<button class="secondary compact ${mode==='members'?'active':''}" type="button" data-room-members-toggle>成员${r.pending_count?`<i class="room-request-dot" aria-label="有待处理申请"></i>`:''}</button>${r.is_owner?'<button class="secondary compact" type="button" data-room-manage>管理</button>':'<button class="secondary compact" type="button" data-room-leave>退出</button>'}`:''}</div></header>${state.connection?`<div class="room-connection" role="status">${esc(state.connection)}</div>`:''}${!r.joined?joinHtml(r):mode==='members'?memberHtml(d):`<div class="room-messages" data-room-messages>${messagesHtml(d)}</div>${composeHtml()}`}`;
 }
 const scroll=host.querySelector('[data-room-messages]');if(scroll){if(!same||nearBottom)scroll.scrollTop=scroll.scrollHeight;else scroll.scrollTop=oldTop;}
 if(focusedName){const next=host.querySelector(`[name="${focusedName}"]`);if(next&&!next.disabled){if(focusedName==='password'&&mode==='chat')next.value=focusedValue||'';next.focus({preventScroll:true});try{next.setSelectionRange(selection,selection);}catch{}}}
 if(sameContext)restoreUiState(host,ui);host.dataset.mode=mode;
 lastRoom=state.selectedId;
 updateLayout();requestAnimationFrame(markVisibleRead);
}
function render(next=state){state=next;if(mode==='manage'&&!state.detail?.room.is_owner){mode='chat';editor=null;}renderList();renderDetail();}
function showCreate(){mode='create';editor={name:'',description:'',use_password:false,password:'',join_mode:'direct',retention_days:'7'};renderDetail();requestAnimationFrame(()=>$('[data-room-editor-form] [name="name"]')?.focus());}
function showManage(){const r=state.detail?.room;if(!r?.is_owner)return;mode='manage';editor={name:r.name,description:r.description,use_password:r.has_password,password:'',join_mode:r.join_mode,extend_days:'keep'};renderDetail();}
function formError(selector,e){const node=$(selector);if(node)node.textContent=e.message||'操作失败，请重试。';else helpers.toast?.(e.message||'操作失败。');}
function selectFile(file){if(!file)return;const d=draft();release(d);d.file=file;d.preview=URL.createObjectURL(file);d.stickerUrl='';renderDetail();}
async function action(op,payload={},notice=''){try{await chatRoomStore.mutate(op,state.selectedId,payload);if(notice)helpers.toast?.(notice);}catch(e){helpers.toast?.(e.message);}}
function bind(){
 document.addEventListener('scroll',event=>{if(event.target.matches?.('[data-room-messages]'))markVisibleRead();},true);
 onWindowAttention(focused=>{if(focused)markVisibleRead();});
 document.addEventListener('click',async event=>{
  const target=event.target;if(!target.closest?.('[data-view-panel="chatrooms"]'))return;
  if(target.closest('[data-room-list-toggle]')){toggleList();return;}
  if(target.closest('[data-room-create]')){showCreate();return;}
  if(target.closest('[data-room-editor-close]')){mode='chat';editor=null;renderDetail();return;}
  if(target.closest('[data-room-refresh]')){chatRoomStore.loadRooms().catch(e=>helpers.toast(e.message));if(state.selectedId)chatRoomStore.readRoom().catch(e=>helpers.toast(e.message));return;}
  if(target.closest('[data-room-mine-toggle]')){chatRoomStore.loadRooms(state.filter==='all'?myFilter:'all').catch(e=>helpers.toast(e.message));return;}
  const filter=target.closest('[data-room-filter]');if(filter){myFilter=filter.dataset.roomFilter;chatRoomStore.loadRooms(myFilter).catch(e=>helpers.toast(e.message));return;}
  if(target.closest('[data-room-list-more]')){chatRoomStore.loadRooms(state.filter,true).catch(e=>helpers.toast(e.message));return;}
  const open=target.closest('[data-room-open]');if(open){mode='chat';editor=null;chatRoomStore.readRoom(open.dataset.roomOpen).catch(e=>helpers.toast(e.message));return;}
  if(target.closest('[data-room-manage]')){showManage();return;}
  if(target.closest('[data-room-members-toggle]')){mode=mode==='members'?'chat':'members';renderDetail();return;}
  if(target.closest('[data-room-cancel-request]')){await action('cancel_request',{},'申请已取消。');return;}
  if(target.closest('[data-room-leave]')){if(confirm('确定退出这个房间吗？'))await action('leave',{},'已退出房间。');return;}
  if(target.closest('[data-room-dissolve]')){if(!confirm('确定解散房间吗？解散后聊天记录无法恢复。'))return;mode='chat';await action('dissolve',{},'房间已解散。');return;}
  for(const op of ['accept','reject','kick']){const button=target.closest(`[data-room-${op}]`);if(button){if(op==='kick'&&!confirm('确定将这位成员移出房间吗？'))return;await action(op,{user_id:button.dataset['room'+op[0].toUpperCase()+op.slice(1)]},op==='accept'?'已同意加入。':op==='reject'?'申请已拒绝。':'成员已移出。');return;}}
  const del=target.closest('[data-room-delete-message]');if(del){if(confirm('确定删除这条消息吗？'))await action('delete_message',{message_id:del.dataset.roomDeleteMessage},'消息已删除。');return;}
  if(target.closest('[data-room-history]')){const old=$('[data-room-messages]'),height=old?.scrollHeight||0,top=old?.scrollTop||0;try{await chatRoomStore.readRoom(state.selectedId,true);const now=$('[data-room-messages]');if(now)now.scrollTop=top+now.scrollHeight-height;}catch(e){helpers.toast(e.message);}return;}
  if(target.closest('[data-room-picker-toggle]')){const d=draft();d.picker=!d.picker;if(d.picker)socialStore.loadStickers().catch(()=>{});renderDetail();return;}
  const tab=target.closest('[data-room-picker-tab]');if(tab){pickerTab=tab.dataset.roomPickerTab;renderDetail();return;}
  const emoji=target.closest('[data-room-emoji]');if(emoji){const d=draft();if(!insertComposerText($('[data-room-send-form] textarea'),emoji.dataset.roomEmoji)){helpers.toast('消息最多 1000 字。');return;}d.picker=false;renderDetail();$('[data-room-send-form] textarea')?.focus();return;}
  const sticker=target.closest('[data-room-sticker]');if(sticker){const d=draft();release(d);d.file=null;d.preview='';d.stickerUrl=sticker.dataset.roomSticker;d.picker=false;renderDetail();return;}
  if(target.closest('[data-room-attachment-remove]')){const d=draft();release(d);d.file=null;d.preview='';d.stickerUrl='';renderDetail();return;}
 });
 document.addEventListener('input',event=>{if(event.target.matches?.('[data-room-send-form] textarea')){draft().text=event.target.value;const count=$('.room-character-count');if(count)count.textContent=`${draft().text.length}/1000`;return;}const form=event.target.closest?.('[data-room-editor-form]');if(form&&editor){editor[event.target.name]=event.target.type==='checkbox'?event.target.checked:event.target.value;const preview=$('[data-room-expiry-preview]');if(preview)preview.innerHTML=editorExpiry();}});
 document.addEventListener('change',event=>{if(event.target.matches?.('[data-room-image]')){selectFile(event.target.files?.[0]);return;}if(event.target.matches?.('[data-room-editor-form] [name="use_password"]')){editor.use_password=event.target.checked;const label=$('[data-room-password-label]');if(label)label.hidden=!editor.use_password;const input=label?.querySelector('input');if(input)input.required=editor.use_password&&!(mode==='manage'&&state.detail?.room.has_password);return;}if(event.target.closest?.('[data-room-editor-form]')&&editor){editor[event.target.name]=event.target.value;const preview=$('[data-room-expiry-preview]');if(preview)preview.innerHTML=editorExpiry();}});
 document.addEventListener('fw:clipboard-files',event=>{if(!event.target.matches?.('[data-room-image]'))return;const file=Array.from(event.detail?.files||[]).find(f=>f.type.startsWith('image/'));if(file){event.preventDefault();selectFile(file);}});
 document.addEventListener('keydown',event=>{
  if(event.target.matches?.('[data-room-send-form] textarea'))handleMessageEnter(event,{allowWebMeta:true});
 });
 document.addEventListener('submit',async event=>{
  const form=event.target;
  if(form.matches?.('[data-room-editor-form]')){event.preventDefault();try{const e={...editor},editing=mode==='manage';if(e.use_password&&!e.password&&!(editing&&state.detail?.room.has_password))throw new Error('请填写 4–24 位房间密码。');const payload={name:e.name,description:e.description,join_mode:e.join_mode,...(editing?{password_mode:!e.use_password?'clear':e.password?'set':'keep',password:e.password||'',extend_days:e.extend_days}:{password:e.use_password?e.password:'',retention_days:Number(e.retention_days)})};await chatRoomStore.mutate(editing?'settings':'create',editing?state.selectedId:null,payload);mode='chat';editor=null;renderDetail();helpers.toast(editing?'房间设置已保存。':'房间已创建。');}catch(e){formError('[data-room-form-error]',e);}return;}
  if(form.matches?.('[data-room-join-form]')){event.preventDefault();try{const data=await chatRoomStore.mutate('join',state.selectedId,{password:new FormData(form).get('password')||''});helpers.toast(data.status==='pending'?'申请已提交，等待房主同意。':'已加入房间。');}catch(e){formError('[data-room-join-error]',e);}return;}
  if(form.matches?.('[data-room-send-form]')){event.preventDefault();const id=state.selectedId,d=draft();try{await chatRoomStore.send({text:d.text,file:d.file,stickerUrl:d.stickerUrl});release(d);drafts.delete(id);if(state.selectedId===id){renderDetail();const messages=$('[data-room-messages]');if(messages)messages.scrollTop=messages.scrollHeight;$('[data-room-send-form] textarea')?.focus();}}catch(e){helpers.toast(e.message);}return;}
 });
}
function init(options){helpers=options;bind();chatRoomStore.subscribe(render);roomUnread.subscribe(()=>{updateUnread();requestAnimationFrame(markVisibleRead);});socialStore.subscribe(()=>{if(active&&state.detail?.room.joined&&draft().picker)renderDetail();});authStore.subscribe(auth=>{const id=String(auth.user?.id||'');if(id!==lastUser){lastUser=id;drafts.forEach(release);drafts.clear();mode='chat';editor=null;lastRoom='';render();}});}
export const chatRoomUi={init,activate(){active=true;roomUnread.sync();return chatRoomStore.activate();},deactivate(){active=false;chatRoomStore.deactivate();},render};
