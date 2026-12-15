// Follow the current conversation through async media and layout changes until
// the reader scrolls away. Read receipts run after layout, outside rendering.
export function createChatScroll(container,onAtBottom=()=>{}){
  let target='',following=false,frame=0,recordedTop=container.scrollTop,content=null;
  const events=new AbortController();
  const nearBottom=()=>container.scrollHeight-container.clientHeight-container.scrollTop<70;
  const pause=()=>{following=false;if(frame)cancelAnimationFrame(frame);frame=0;};
  const pinToBottom=()=>{
    if(!following||!target||container.dataset.target!==target||!container.clientHeight)return;
    // Set the position before the browser paints the new list or media size.
    container.scrollTop=container.scrollHeight;
    recordedTop=container.scrollTop;
    if(!frame)frame=requestAnimationFrame(()=>{
      frame=0;
      if(following&&container.dataset.target===target&&nearBottom())onAtBottom();
    });
  };
  const observer=new ResizeObserver(pinToBottom);observer.observe(container);
  container.addEventListener('scroll',()=>{
    const top=container.scrollTop;
    // Height changes can leave the same scrollTop temporarily far from bottom.
    // Only a position change should stop following, not that temporary gap.
    if(Math.abs(top-recordedTop)>1){if(nearBottom())following=Boolean(target);else pause();}
    recordedTop=top;if(nearBottom())onAtBottom();
  },{passive:true,signal:events.signal});
  container.addEventListener('wheel',event=>{if(event.deltaY<0)pause();},{passive:true,signal:events.signal});
  container.addEventListener('touchstart',pause,{passive:true,signal:events.signal});
  container.addEventListener('keydown',event=>{if(['ArrowUp','PageUp','Home'].includes(event.key))pause();},{signal:events.signal});
  container.addEventListener('pointerdown',event=>{
    if(event.clientX>=container.getBoundingClientRect().right-(container.offsetWidth-container.clientWidth))pause();
  },{passive:true,signal:events.signal});
  return{
    get following(){return following;},
    setTarget(value){const next=String(value||'');if(next===target)return;pause();target=next;following=Boolean(next);},
    follow(scrollNow=true){following=Boolean(target);if(scrollNow)pinToBottom();},
    pause,
    destroy(){pause();observer.disconnect();events.abort();},
    afterRender(){
      recordedTop=container.scrollTop;
      const next=container.querySelector('[data-chat-timeline]');
      if(next!==content){if(content)observer.unobserve(content);content=next;if(content)observer.observe(content);}
      pinToBottom();
    }
  };
}
