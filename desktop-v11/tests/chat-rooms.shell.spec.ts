import {expect,test,Page} from '@playwright/test';
const me='00000000-0000-4000-8000-000000000024',other='00000000-0000-4000-8000-000000000025';
const user={id:me,aud:'authenticated',role:'authenticated',email:'room-test@example.com',app_metadata:{provider:'email',providers:['email']},user_metadata:{nickname:'测试研究员',lab_code:'FWTEST1'},created_at:'2026-09-18T00:00:00Z'};
const owner={id:other,nickname:'房主',avatar_url:''},self={id:me,nickname:'测试研究员',avatar_url:''};
function room(id:string,password=false,approval=false,owned=false){return {id,owner_id:owned?me:other,name:owned?'我创建的闲聊房间':password?'密码闲聊房间':'公开闲聊房间',description:'进来聊聊今天的工作和生活。',owner:owned?self:owner,join_mode:approval?'approval':'direct',has_password:password,retention_days:7,expires_at:new Date(Date.now()+7*86400000).toISOString(),created_at:new Date().toISOString(),member_count:owned?1:2,joined:owned,is_owner:owned,request_status:null,pending_count:owned?1:0};}
async function setup(page:Page,options:{password?:boolean,approval?:boolean,owned?:boolean}={}){
 const rooms:any[]=[room('11111111-1111-4111-8111-111111111111',!!options.password,!!options.approval,!!options.owned)];
 const messages:any[]=[{id:1,room_id:rooms[0].id,user_id:other,content:'这里是房间聊天记录',created_at:new Date().toISOString(),author:owner}];
 const members:any[]=[{user_id:rooms[0].owner_id,nickname:rooms[0].owner.nickname,is_owner:true,joined_at:new Date().toISOString()},{user_id:other,nickname:'待管理成员',is_owner:false,joined_at:new Date().toISOString()}];
 const requests:any[]=[{user_id:other,nickname:'申请研究员',created_at:new Date().toISOString()}];
 const calls:any[]=[];let failure=false;
 await page.addInitScript(user=>localStorage.setItem('fw-lab-auth-token',JSON.stringify({access_token:'room-test-token',refresh_token:'room-test-refresh',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer',user})),user);
 await page.route('https://**.supabase.co/**',async route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname,body=req.postDataJSON()||{};let data:any=[];
  if(path.endsWith('/auth/v1/user'))data=user;
  else if(path.endsWith('/fw_get_current_profile'))data=[{id:me,nickname:'测试研究员',role:'user',lab_code:'FWTEST1',is_banned:false}];
  else if(path.endsWith('/fw_chat_room_list')){
   calls.push({op:'list',...body});if(failure)return route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({message:'读取房间暂时失败'})});
   data={rooms:rooms.filter(r=>body.p_filter==='all'||body.p_filter==='mine'&&(r.joined||r.request_status==='pending')||body.p_filter==='owned'&&r.is_owner||body.p_filter==='joined'&&r.joined&&!r.is_owner||body.p_filter==='pending'&&r.request_status==='pending'),has_more:false,server_time:new Date().toISOString()};
  }else if(path.endsWith('/fw_chat_room_read')){
   const r=rooms.find(r=>r.id===body.p_room_id);if(!r)return route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({message:'房间已解散或到期。'})});
   const visible=r.joined?messages.filter(m=>m.room_id===r.id&&(!body.p_before_id||m.id<body.p_before_id)).slice(-100):[];
   data={room:r,messages:visible,members:r.joined?members:[],requests:r.is_owner?requests:[],has_more:visible.length===100,server_time:new Date().toISOString()};
  }else if(path.endsWith('/fw_chat_room_action')){
   calls.push({op:body.p_action,...body});const r=rooms.find(r=>r.id===body.p_room_id),p=body.p_payload||{};
   if(body.p_action==='create'){const created=room('22222222-2222-4222-8222-222222222222',!!p.password,p.join_mode==='approval',true);Object.assign(created,p,{expires_at:p.retention_days?new Date(Date.now()+p.retention_days*86400000).toISOString():null});delete created.password;rooms.push(created);data={room_id:created.id,status:'joined'};}
   if(body.p_action==='join'){if(r.has_password&&p.password!=='123456')data={error:'房间密码不正确。'};else if(r.join_mode==='approval'){r.request_status='pending';data={status:'pending'};}else{r.joined=true;data={status:'joined'};}}
   if(body.p_action==='cancel_request'){r.request_status=null;data={status:'cancelled'};}
   if(body.p_action==='send'){messages.push({id:messages.length+1,room_id:r.id,user_id:me,content:p.content,sticker_url:p.sticker_url,media_path:p.media_path,created_at:new Date().toISOString(),author:self});data={message_id:messages.length};}
   if(body.p_action==='accept'||body.p_action==='reject'){requests.splice(0);r.pending_count=0;data={status:body.p_action};}
   if(body.p_action==='kick'){const index=members.findIndex(m=>m.user_id===p.user_id&&!m.is_owner);if(index>=0)members.splice(index,1);data={status:'removed'};}
   if(body.p_action==='delete_message'){const index=messages.findIndex(m=>String(m.id)===String(p.message_id));if(index>=0)messages.splice(index,1);data={status:'deleted'};}
   if(body.p_action==='settings'){Object.assign(r,{name:p.name,description:p.description,join_mode:p.join_mode});if(p.password_mode==='clear')r.has_password=false;if(p.password_mode==='set')r.has_password=true;if(p.extend_days==='0')r.expires_at=null;data={status:'saved'};}
   if(body.p_action==='leave'){r.joined=false;data={status:'left'};}
   if(body.p_action==='dissolve'){rooms.splice(rooms.indexOf(r),1);data={status:'dissolved'};}
  }else if(path.endsWith('/chat_room_members'))data=rooms.filter(r=>r.joined).map(r=>({room_id:r.id,joined_at:'2026-09-18T00:00:00Z',chat_rooms:{expires_at:r.expires_at}}));
  else if(path.endsWith('/chat_room_messages')){const roomId=url.searchParams.get('room_id')?.slice(3),since=url.searchParams.get('created_at')?.slice(4)||'';data=messages.filter(m=>m.room_id===roomId&&m.user_id!==me&&m.created_at>=since).sort((a,b)=>b.id-a.id).slice(0,1).map(m=>({id:m.id}));}
  else if(path.endsWith('/profiles'))data=[self,owner];
  else if(path.endsWith('/storage/v1/object/sign/room-media'))data=(body.paths||[]).map((path:string)=>({path,signedURL:'/object/sign/room-media/'+path+'?token=mock'}));
  else if(path.includes('/storage/v1/object/room-media/'))data={Key:'room-media/mock'};
  else if(path.endsWith('/auth/v1/logout'))data={};
  else if(path.endsWith('/chat-room-maintenance'))data={ok:true,removed:0};
  await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
 });
 return {rooms,messages,calls,setFailure:(v:boolean)=>{failure=v;}};
}
async function enter(page:Page){await page.goto('/');await page.locator('.nav-item[data-nav="chatrooms"]').click();await expect(page.locator('[data-room-list] .room-card')).toHaveCount(1);await page.locator('[data-room-open]').first().click();}
for(const password of [false,true])for(const approval of [false,true])test(`${password?'有密码':'无密码'}房间${approval?'需要申请':'直接加入'}，加入前隐藏聊天记录`,async({page})=>{
 const {calls,rooms}=await setup(page,{password,approval});await enter(page);
 await expect(page.locator('[data-room-detail]')).not.toContainText('这里是房间聊天记录');
 if(password){await page.locator('[data-room-join-form] [name="password"]').fill('wrong');await page.locator('[data-room-join-form]').evaluate((form:HTMLFormElement)=>form.requestSubmit());await expect(page.locator('[data-room-join-error]')).toHaveText('房间密码不正确。');await page.locator('[data-room-join-form] [name="password"]').fill('123456');}
 await page.locator('[data-room-join-form]').evaluate((form:HTMLFormElement)=>form.requestSubmit());
 if(approval){await expect(page.locator('[data-room-detail]')).toContainText('等待房主同意');await expect(page.locator('[data-room-send-form]')).toHaveCount(0);await page.locator('[data-room-mine-toggle]').click();await page.locator('[data-room-filter="pending"]').click();await expect(page.locator('[data-room-list]')).toContainText('申请中');await page.locator('[data-room-cancel-request]').click();await expect(page.locator('[data-room-join-form]')).toBeVisible();}
 else{await expect(page.locator('[data-room-messages]')).toContainText('这里是房间聊天记录');await page.locator('[data-room-send-form] textarea').fill('加入后正常聊天');await page.locator('[data-room-send-form]').evaluate((form:HTMLFormElement)=>form.requestSubmit());await expect(page.locator('[data-room-messages]')).toContainText('加入后正常聊天');}
 expect(calls.some(c=>c.op==='join')).toBe(true);expect(rooms[0].has_password).toBe(password);
});

test('闲聊房间按 Enter 发送，Ctrl + Enter 换行',async({page})=>{
 const {calls}=await setup(page,{owned:true});
 await enter(page);
 const form=page.locator('[data-room-send-form]');
 const input=form.locator('textarea');
 await expect(input).toHaveAttribute('title','Enter 发送 · Ctrl + Enter 换行');
 await input.fill('第一行');
 await input.press('Control+Enter');
 await input.press('End');
 await input.type('第二行');
 await expect(input).toHaveValue('第一行\n第二行');
 expect(calls.filter(call=>call.op==='send')).toHaveLength(0);
 await input.press('Enter');
 await expect(page.locator('[data-room-message="2"] .room-message-bubble br')).toHaveCount(1);
 expect(calls.filter(call=>call.op==='send').map(call=>call.p_payload.content)).toEqual(['第一行\n第二行']);
});

test('普通用户创建房间可选四种期限、密码和审核，永久房间创建后进入聊天',async({page})=>{
 const {calls}=await setup(page);await page.goto('/');await page.locator('.nav-item[data-nav="chatrooms"]').click();await page.locator('[data-room-create]').click();
 await expect(page.locator('[name="retention_days"] option')).toHaveText(['3 天','7 天','30 天','永久保存']);
 await page.locator('[data-room-editor-form] [name="name"]').fill('上班摸鱼闲聊');await page.locator('[name="description"]').fill('午休时聊聊');await page.locator('[name="use_password"]').check();await page.locator('[data-room-editor-form] [name="password"]').fill('123456');await page.locator('[name="join_mode"]').selectOption('approval');await page.locator('[name="retention_days"]').selectOption('0');
 await expect(page.locator('[data-room-expiry-preview]')).toContainText('永久保存');await page.locator('[data-room-editor-form]').evaluate((form:HTMLFormElement)=>form.requestSubmit());await expect(page.locator('.room-detail-head h2')).toHaveText('上班摸鱼闲聊');
 const create=calls.find(c=>c.op==='create');expect(create.p_payload).toMatchObject({password:'123456',retention_days:0,join_mode:'approval'});
 await page.screenshot({path:'/tmp/fw-member-chat-room-create.png'});
});

test('房主处理申请、管理成员、修改设置并解散，普通成员没有管理入口',async({page})=>{
 const {calls}=await setup(page,{owned:true});await enter(page);await page.locator('[data-room-members-toggle]').click();await expect(page.locator('[data-room-accept]')).toBeVisible();await page.locator('[data-room-accept]').click();await expect(page.locator('[data-room-accept]')).toHaveCount(0);
 page.once('dialog',d=>d.accept());await page.locator('[data-room-kick]').click();await expect(page.locator('[data-room-kick]')).toHaveCount(0);
 await page.locator('[data-room-manage]').click();await page.locator('[name="name"]').fill('我的新房间');await page.locator('[name="extend_days"]').selectOption('0');await page.locator('[data-room-editor-form]').evaluate((form:HTMLFormElement)=>form.requestSubmit());await expect(page.locator('.room-detail-head')).toContainText('位成员');await page.locator('[data-room-members-toggle]').click();await expect(page.locator('.room-member-expiry')).toContainText('永久保存');await page.locator('[data-room-members-toggle]').click();
 await page.locator('[data-room-manage]').click();page.once('dialog',d=>d.accept());await page.locator('[data-room-dissolve]').click();await expect(page.locator('[data-room-detail]')).toContainText('房间已解散');await expect(page.locator('[data-room-list] .room-card')).toHaveCount(0);
 expect(calls.filter(c=>['accept','kick','settings','dissolve'].includes(c.op)).map(c=>c.op)).toEqual(['accept','kick','settings','dissolve']);
});

test('聊天表情选择后关闭、可粘贴图片，窄窗口布局无横向溢出',async({page})=>{
 await setup(page,{owned:true});await enter(page);await page.locator('.room-compose-actions [data-room-picker-toggle]').click();await expect(page.locator('[data-room-emoji]')).toHaveCount(89);await page.locator('[data-room-picker-tab="fufu1"]').click();await expect(page.locator('[data-room-emoji]')).toHaveCount(24);await page.locator('[data-room-emoji]').first().click();await expect(page.locator('.room-picker')).toBeHidden();await expect(page.locator('[data-room-send-form] textarea')).toHaveValue('[伏伏1:01]');
 await page.locator('[data-room-send-form] textarea').evaluate(node=>{const data=new DataTransfer();data.items.add(new File([new Uint8Array([137,80,78,71])],'test.png',{type:'image/png'}));node.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));});await expect(page.locator('.room-attachment-preview img')).toHaveAttribute('src',/^blob:/);
 await page.locator('[data-room-attachment-remove]').click();
 for(const width of [1280,1066,760]){await page.setViewportSize({width,height:width===760?560:728});await expect(page.locator('[data-room-send-form]')).toBeInViewport();expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);await expect(page.locator('.nav-item[data-nav="chatrooms"]')).toBeInViewport({ratio:1});}
 await page.screenshot({path:'/tmp/fw-member-chat-room-narrow.png'});
});

test('退出账号清空房间内容和草稿，读取失败可重试',async({page})=>{
 const {setFailure}=await setup(page,{owned:true});await enter(page);await page.locator('[data-room-send-form] textarea').fill('未发送的个人草稿');await page.locator('[data-room-create]').click();await expect(page.locator('[data-room-editor-form]')).toBeVisible();await page.locator('[data-room-editor-close]').click();
 await page.locator('[data-room-mine-toggle]').click();setFailure(true);await page.locator('[data-room-refresh]').click();await expect(page.locator('.room-inline-error')).toContainText('读取房间暂时失败');setFailure(false);await page.locator('.room-inline-error [data-room-refresh]').click();await expect(page.locator('.room-inline-error')).toHaveCount(0);
 await page.locator('.account-button[data-open-account]').click();page.once('dialog',d=>d.accept());await page.locator('[data-sign-out]').click();await expect(page.locator('#app')).toBeHidden();await expect(page.locator('[data-room-detail]')).not.toContainText('这里是房间聊天记录');
});


test('已加载的历史聊天在新消息刷新后保留，成员退出后隐藏记录',async({page})=>{
 const {messages,rooms}=await setup(page,{owned:true});messages.splice(0,messages.length,...Array.from({length:150},(_,i)=>({id:i+1,room_id:rooms[0].id,user_id:other,content:`历史消息 ${i+1}`,created_at:new Date().toISOString(),author:owner})));await enter(page);
 await expect(page.locator('[data-room-message]')).toHaveCount(100);await page.locator('[data-room-history]').click();await expect(page.locator('[data-room-message]')).toHaveCount(150);await expect(page.locator('[data-room-history]')).toHaveCount(0);
 messages.push({id:151,room_id:rooms[0].id,user_id:other,content:'最新消息',created_at:new Date().toISOString(),author:owner});
 await page.evaluate(async()=>{const {chatRoomStore}=await import('/src/chat-room-store.js');await chatRoomStore.readRoom();});await expect(page.locator('[data-room-message]')).toHaveCount(151);await expect(page.locator('[data-room-messages]')).toContainText('历史消息 1');await expect(page.locator('[data-room-history]')).toHaveCount(0);
 rooms[0].joined=false;rooms[0].is_owner=false;await page.evaluate(async()=>{const {chatRoomStore}=await import('/src/chat-room-store.js');await chatRoomStore.readRoom();});await expect(page.locator('[data-room-send-form]')).toHaveCount(0);await expect(page.locator('[data-room-detail]')).not.toContainText('历史消息 1');
});


test('收起房间保留草稿，其他房间和后台消息显示红点，逐房间清除',async({page})=>{
 const {rooms,messages}=await setup(page,{owned:true});
 const second=room('22222222-2222-4222-8222-222222222222',false,false,true);second.name='第二个房间';rooms.push(second);
 await page.goto('/');await page.locator('[data-nav="chatrooms"]').click();await expect(page.locator('[data-room-open]')).toHaveCount(2);
 await page.locator('[data-room-open]').first().click();const input=page.locator('[data-room-send-form] textarea');await input.fill('保留草稿');
 await page.locator('[data-room-list-toggle]').click();await expect(page.locator('#chat-room-list-column')).toBeHidden();await expect(input).toHaveValue('保留草稿');
 const deliver=async(id:number,roomId:string,userId=other)=>{
  const message={id,room_id:roomId,user_id:userId,content:'后台新消息',created_at:new Date().toISOString(),author:owner};messages.push(message);
  await page.evaluate(async(message)=>{const {authStore}=await import('/src/auth-store.js');const channel=authStore.client.getChannels().find(c=>c.topic.includes('desktop-room-unread'));const handler=channel?.bindings.postgres_changes.find(b=>b.filter.table==='chat_room_messages')?.callback;handler?.({new:message,eventType:'INSERT'});},message);
 };
 await expect.poll(()=>page.evaluate(uid=>Object.keys(JSON.parse(localStorage.getItem('fw:desktop:v11:room-read:'+uid)||'{}')).length,me)).toBe(2);
 await deliver(10,second.id);await expect(page.locator('[data-dot="chatrooms"]')).toBeVisible();await expect(page.locator('[data-room-toggle-unread]')).toBeVisible();
 await page.locator('[data-room-list-toggle]').click();await expect(page.locator('#chat-room-list-column')).toBeVisible();await expect(input).toHaveValue('保留草稿');await expect(page.locator(`[data-room-open="${second.id}"] [data-room-unread]`)).toBeVisible();
 await page.locator('.nav-item[data-nav="home"]').click();await deliver(11,rooms[0].id);await expect(page.locator('[data-dot="chatrooms"]')).toBeVisible();
 await page.locator('[data-nav="chatrooms"]').click();await page.locator(`[data-room-open="${second.id}"]`).click();await expect(page.locator('[data-room-detail]')).toContainText('后台新消息');await expect(page.locator(`[data-room-open="${second.id}"] [data-room-unread]`)).toBeHidden();
 await deliver(12,second.id,me);await expect(page.locator(`[data-room-open="${second.id}"] [data-room-unread]`)).toBeHidden();
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('fw:window-attention',{detail:{active:false}})));
 await deliver(13,second.id);await page.evaluate(async()=>{const {chatRoomStore}=await import('/src/chat-room-store.js');await chatRoomStore.readRoom();});await expect(page.locator(`[data-room-open="${second.id}"] [data-room-unread]`)).toBeVisible();
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('fw:window-attention',{detail:{active:true}})));await expect(page.locator(`[data-room-open="${second.id}"] [data-room-unread]`)).toBeHidden();
});

test('外观设置切换、自由取色、恢复默认及重开记忆',async({page})=>{
 await setup(page,{owned:true});await page.goto('/');await page.locator('[data-sidebar-more-toggle]').click();await page.locator('[data-nav="settings"]').click();await page.locator('#settings-tab-appearance').click();
 const form=page.locator('[data-appearance-form]');await expect(form).toBeVisible();await form.locator('[value="dark"]').check();await expect(page.locator('html')).toHaveAttribute('data-appearance-mode','dark');
 await expect.poll(()=>page.locator('#settings-appearance').evaluate(el=>{const rgb=getComputedStyle(el).backgroundColor.match(/\d+/g)?.map(Number)||[];return rgb.slice(0,3).every(value=>value<80);})).toBe(true);
 await form.locator('[data-appearance-accent="#527dbb"]').click();await expect.poll(()=>page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--accent').trim())).toBe('#527dbb');
 await form.locator('[name="autoText"]').uncheck();await form.locator('[name="text"]').fill('#eeeeee');await expect.poll(()=>page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--ink').trim())).toBe('#eeeeee');
 await page.screenshot({path:'/tmp/fw-member-appearance-dark.png'});
 await page.reload();await expect(page.locator('html')).toHaveAttribute('data-appearance-mode','dark');await expect.poll(()=>page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--accent').trim())).toBe('#527dbb');
 await page.locator('[data-sidebar-more-toggle]').click();await page.locator('[data-nav="settings"]').click();await page.locator('#settings-tab-appearance').click();await form.locator('[data-appearance-reset]').click();await expect(page.locator('html')).not.toHaveAttribute('data-custom-appearance','');await expect.poll(()=>page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--accent').trim())).toBe('#ff969e');
});


test('房间聊天紧凑布局，连续消息分组，右键操作和自动增高输入框',async({page})=>{
 const {rooms,messages,calls}=await setup(page,{owned:true});
 await page.addInitScript(()=>{Object.defineProperty(navigator,'clipboard',{value:{writeText:async(value:string)=>{(window as any).__copiedRoomText=value;}}});});
 const at=(minutes:number)=>new Date(Date.parse('2026-12-15T06:00:00Z')+minutes*60000).toISOString();
 messages.splice(0,messages.length,...[
  {id:1,room_id:rooms[0].id,user_id:other,content:'你好',created_at:at(0),author:owner},
  {id:2,room_id:rooms[0].id,user_id:other,content:'今天工作忙吗？',created_at:at(1),author:owner},
  {id:3,room_id:rooms[0].id,user_id:me,content:'还好，来聊会儿天。',created_at:at(2),author:self},
  {id:4,room_id:rooms[0].id,user_id:other,content:'👍',created_at:at(8),author:owner}
 ]);
 await page.setViewportSize({width:1024,height:670});await enter(page);await page.locator('[data-room-list-toggle]').click();
 const rows=page.locator('[data-room-message]');await expect(rows).toHaveCount(4);await expect(page.locator('.room-chat-time')).toHaveCount(2);await expect(page.locator('[data-room-message="2"]')).toHaveClass(/consecutive/);await expect(page.locator('[data-room-message="2"] .social-avatar')).toHaveCount(0);
 await expect(page.locator('[data-room-message="1"] .room-message-author')).not.toContainText('举报');await expect(page.locator('[data-room-message="1"] .room-message-author')).not.toContainText('删除');
 const form=page.locator('[data-room-send-form]'),input=form.locator('textarea');
 expect(await form.evaluate(el=>el.getBoundingClientRect().height)).toBeLessThan(70);
 const first=page.locator('[data-room-message="1"] .room-message-bubble');
 await first.click({button:'right'});await expect(page.locator('[data-room-message-menu]')).toBeVisible();await expect(page.locator('[data-room-message-menu] button')).toHaveText(['复制','举报','删除']);
 await page.locator('[data-room-copy-message="1"]').click();await expect.poll(()=>page.evaluate(()=>(window as any).__copiedRoomText)).toBe('你好');
 await first.click({button:'right'});await page.locator('[data-review-report="room_message"]').click();await expect(page.locator('.review-report-dialog')).toBeVisible();await page.locator('[data-report-cancel]').click();
 await page.locator('[data-room-message="3"] .room-message-more').focus();await page.locator('[data-room-message="3"] .room-message-more').press('Enter');await expect(page.locator('[data-room-message-menu] button')).toHaveText(['复制','删除']);await page.keyboard.press('Escape');await expect(page.locator('[data-room-message-menu]')).toHaveCount(0);
 await first.click({button:'right'});page.once('dialog',d=>d.accept());await page.locator('[data-room-delete-message="1"]').click();await expect(page.locator('[data-room-message="1"]')).toHaveCount(0);expect(calls.some(call=>call.op==='delete_message'&&call.p_payload.message_id==='1')).toBeTruthy();
 await input.fill('第一行\n第二行\n第三行');expect(await input.evaluate(el=>el.getBoundingClientRect().height)).toBeGreaterThan(60);await expect(page.locator('.room-character-count')).toBeHidden();await input.fill('长'.repeat(801));await expect(page.locator('.room-character-count')).toHaveText('801/1000');await input.fill('');await expect(page.locator('.room-character-count')).toBeHidden();expect(await form.evaluate(el=>el.getBoundingClientRect().height)).toBeLessThan(70);
 await page.screenshot({path:'/tmp/fw-member-room-compact.png'});
});


test('再次点当前房间和返回闲聊房间都定位最新，延迟撑高气泡后保持贴底并清除红点',async({page})=>{
 const {messages,rooms}=await setup(page,{owned:true});const id=rooms[0].id;
 messages.splice(0,messages.length,...Array.from({length:100},(_,i)=>({id:i+1,room_id:id,user_id:other,content:`历史消息 ${i+1}`,created_at:new Date().toISOString(),author:owner})));
 await enter(page);const scroll=page.locator('[data-room-messages]');
 const gap=()=>scroll.evaluate(el=>el.scrollHeight-el.scrollTop-el.clientHeight);
 await expect.poll(gap).toBeLessThanOrEqual(2);
 await scroll.evaluate(el=>{el.scrollTop=0;});await expect.poll(()=>scroll.evaluate(el=>el.scrollTop)).toBe(0);
 await page.waitForTimeout(80);
 const deliver=async(n:number)=>{
  const message={id:n,room_id:id,user_id:other,content:`新消息 ${n}`,created_at:new Date().toISOString(),author:owner};messages.push(message);
  await page.evaluate(async(message)=>{const {authStore}=await import('/src/auth-store.js');const channel=authStore.client.getChannels().find(c=>c.topic.includes('desktop-room-unread'));const handler=channel?.bindings.postgres_changes.find(b=>b.filter.table==='chat_room_messages')?.callback;handler?.({new:message,eventType:'INSERT'});},message);
 };
 await deliver(101);await page.evaluate(async()=>{const {chatRoomStore}=await import('/src/chat-room-store.js');await chatRoomStore.readRoom();});
 await expect(page.locator('[data-room-unread]')).toBeVisible();await expect(page.locator('[data-dot="chatrooms"]')).toBeVisible();await expect.poll(gap).toBeGreaterThan(200);
 await page.locator('[data-room-open]').click();await expect.poll(gap).toBeLessThanOrEqual(2);await expect(page.locator('[data-room-unread]')).toBeHidden();await expect(page.locator('[data-dot="chatrooms"]')).toBeHidden();
 // A photo can gain height after the first layout. The timeline observer must
 // follow the changed height, even when the reader has not touched the scroll bar.
 await scroll.locator('.room-message').first().evaluate(el=>{(el as HTMLElement).style.minHeight='300px';});await expect.poll(gap).toBeLessThanOrEqual(2);
 await scroll.evaluate(el=>{el.scrollTop=0;});await page.waitForTimeout(80);
 await page.locator('.nav-item[data-nav="home"]').click();await deliver(102);await expect(page.locator('[data-dot="chatrooms"]')).toBeVisible();
 await page.locator('[data-nav="chatrooms"]').click();await expect(scroll).toContainText('新消息 102');await expect.poll(gap).toBeLessThanOrEqual(2);await expect(page.locator('[data-dot="chatrooms"]')).toBeHidden();
});

test('房间消息先于成员未读资料到达时仍保存已读游标',async({page})=>{
 const {rooms,messages}=await setup(page,{owned:true});const id=rooms[0].id;
 let release=()=>{};const blocked=new Promise<void>(resolve=>{release=resolve;});
 await page.route('**/rest/v1/chat_room_members?**',async route=>{await blocked;await route.fulfill({json:[{room_id:id,joined_at:'2026-09-18T00:00:00Z',chat_rooms:{expires_at:rooms[0].expires_at}}]});});
 messages[0].id=80;
 await enter(page);await expect(page.locator('[data-room-message="80"]')).toBeVisible();await page.waitForTimeout(150);
 await page.locator('.nav-item[data-nav="home"]').click();release();
 await expect.poll(()=>page.evaluate(({uid,id})=>JSON.parse(localStorage.getItem('fw:desktop:v11:room-read:'+uid)||'{}')[id]?.read,{uid:me,id})).toBe(80);
});


test('Windows 窗口重新聚焦后进入房间，以原生窗口状态确认已读',async({page})=>{
 const {rooms,messages}=await setup(page,{owned:true});const id=rooms[0].id;
 await page.addInitScript(()=>{const w=window as any;w.__nativeRoomFocus=false;w.__TAURI__={core:{invoke:async(command:string)=>command==='desktop_window_is_active'?w.__nativeRoomFocus:null}};});
 await page.goto('/');await page.locator('[data-nav="chatrooms"]').click();await expect(page.locator('[data-room-open]')).toBeVisible();
 await expect.poll(()=>page.evaluate(uid=>Object.keys(JSON.parse(localStorage.getItem('fw:desktop:v11:room-read:'+uid)||'{}')).length,me)).toBe(1);
 const msg={id:99,room_id:id,user_id:other,content:'需要查看的新消息',created_at:new Date().toISOString(),author:owner};messages.push(msg);
 await page.evaluate(async(message)=>{const {authStore}=await import('/src/auth-store.js');const channel=authStore.client.getChannels().find(c=>c.topic.includes('desktop-room-unread'));channel?.bindings.postgres_changes.find(b=>b.filter.table==='chat_room_messages')?.callback({new:message,eventType:'INSERT'});},msg);
 await expect(page.locator('[data-room-unread]')).toBeVisible();
 await page.evaluate(()=>{(window as any).__nativeRoomFocus=true;Object.defineProperty(document,'hasFocus',{value:()=>false});});
 await page.locator('[data-room-open]').click();await expect(page.locator('[data-room-message="99"]')).toBeVisible();await expect(page.locator('[data-room-unread]')).toBeHidden();await expect(page.locator('[data-dot="chatrooms"]')).toBeHidden();
});


test('首次连接房间消息通道时补齐房间读取与订阅之间的新消息',async({page})=>{
 const {rooms,messages}=await setup(page,{owned:true});const id=rooms[0].id;
 await page.goto('/');await page.locator('[data-nav="chatrooms"]').click();await expect(page.locator('[data-room-open]')).toBeVisible();
 await page.evaluate(async()=>{const {authStore}=await import('/src/auth-store.js');const original=authStore.client.channel.bind(authStore.client);authStore.client.channel=(...args)=>{const channel=original(...args);if(String(args[0]).startsWith('desktop-chat-room-')){const subscribe=channel.subscribe.bind(channel);channel.subscribe=callback=>{(window as any).__firstRoomSubscription=callback;return subscribe(callback);};}return channel;};});
 await page.locator('[data-room-open]').click();await expect(page.locator('[data-room-message="1"]')).toBeVisible();await expect.poll(()=>page.evaluate(()=>typeof (window as any).__firstRoomSubscription)).toBe('function');
 const message={id:100,room_id:id,user_id:other,content:'订阅建立前到达的消息',created_at:new Date().toISOString(),author:owner};messages.push(message);
 await page.evaluate(async(message)=>{const {authStore}=await import('/src/auth-store.js');const channel=authStore.client.getChannels().find(c=>c.topic.includes('desktop-room-unread'));channel?.bindings.postgres_changes.find(b=>b.filter.table==='chat_room_messages')?.callback({new:message,eventType:'INSERT'});},message);
 await expect(page.locator('[data-room-unread]')).toBeVisible();await page.evaluate(()=>(window as any).__firstRoomSubscription('SUBSCRIBED'));
 await expect(page.locator('[data-room-message="100"]')).toBeVisible();await expect(page.locator('[data-room-unread]')).toBeHidden();
});
