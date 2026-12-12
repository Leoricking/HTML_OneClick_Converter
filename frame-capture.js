// Optional, exact-frame capture. Loaded by the worker; regular page jobs do not enter this path.
const frameCaptureRequests=new Map();
const FRAME_REQUEST_TTL=5*60*1000;
const FRAME_REQUEST_PREFIX='frameCaptureRequest_';
async function saveFrameRequest(request){
  const saved=await chrome.storage.session.get(null),entries=Object.entries(saved).filter(([k])=>k.startsWith(FRAME_REQUEST_PREFIX));
  const stale=entries.filter(([,r])=>Date.now()-r.createdAt>FRAME_REQUEST_TTL).map(([k])=>k);
  const active=entries.filter(([k])=>!stale.includes(k)).sort((a,b)=>a[1].createdAt-b[1].createdAt);
  stale.push(...active.slice(0,Math.max(0,active.length-19)).map(([k])=>k));
  if(stale.length){await chrome.storage.session.remove(stale);for(const k of stale)frameCaptureRequests.delete(k.slice(FRAME_REQUEST_PREFIX.length));}
  frameCaptureRequests.set(request.id,request);
  await chrome.storage.session.set({[FRAME_REQUEST_PREFIX+request.id]:request});
}
async function dropFrameRequest(id){frameCaptureRequests.delete(id);await chrome.storage.session.remove(FRAME_REQUEST_PREFIX+id);}
async function loadFrameRequest(id){
  if(frameCaptureRequests.has(id))return frameCaptureRequests.get(id);
  const key=FRAME_REQUEST_PREFIX+id,saved=await chrome.storage.session.get(key),request=frameCaptureRequests.get(id)||saved[key];
  if(request)frameCaptureRequests.set(id,request);
  if(request&&Date.now()-request.createdAt<=FRAME_REQUEST_TTL)return request;
  if(request)await dropFrameRequest(id);
  return null;
}
function frameOriginPattern(url){const u=new URL(url);if(!/^https?:$/.test(u.protocol))throw Error('此視窗沒有可授權的 HTTP/HTTPS 網址。');return u.origin+'/*';}
async function readCaptureFrameViewport(tabId,source){
  const result=await chrome.scripting.executeScript({target:{tabId,frameIds:[source.ownerFrameId||0]},func:token=>{
    const chosen=globalThis.__htmlConverterPickedFrame;
    if(!chosen||chosen.token!==token||!chosen.element?.isConnected)throw Error('原付款視窗已關閉，請重新選取。');
    const el=chosen.element,doc=el.ownerDocument,local=el.getBoundingClientRect(),css=doc.defaultView.getComputedStyle(el);
    if(css.display==='none'||css.visibility==='hidden'||Number(css.opacity||1)===0)throw Error('原付款視窗已隱藏，請重新開啟。');
    let w=doc.defaultView,hit=doc.elementFromPoint((local.left+local.right)/2,(local.top+local.bottom)/2);
    if(hit!==el)throw Error('付款視窗被遮住，請保持視窗開啟。');
    let left=local.left+(el.clientLeft||0),top=local.top+(el.clientTop||0);
    while(w!==window&&w.frameElement){const f=w.frameElement,r=f.getBoundingClientRect(),d=f.ownerDocument;if(d.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2)!==f)throw Error('付款視窗被其他內容遮住。');left+=r.left+(f.clientLeft||0);top+=r.top+(f.clientTop||0);w=d.defaultView;}
    if(Math.abs(local.width-el.offsetWidth)>2||Math.abs(local.height-el.offsetHeight)>2)throw Error('此視窗使用額外縮放，暫不支援直接擷取。');
    const width=el.clientWidth,height=el.clientHeight;
    if(left<0||top<0||left+width>w.innerWidth+1||top+height>w.innerHeight+1)throw Error('付款視窗超出目前畫面，請先讓整個視窗顯示在畫面內。');
    return {left,top,width,height,viewportWidth:w.innerWidth,viewportHeight:w.innerHeight,url:el.src};
  },args:[source.token]});
  const rect=result[0]?.result;if(!rect||rect.url!==source.url)throw Error('付款視窗已重新載入或改變來源，請重新選取。');return rect;
}
function captureFramePixelRect(rect,imageWidth,imageHeight){
  const scale=imageWidth/rect.viewportWidth,x=Math.round(rect.left*scale),y=Math.round(rect.top*scale),
    width=Math.round(rect.width*scale),height=Math.round(rect.height*scale);
  if(!Number.isFinite(scale)||scale<=0||width<1||height<1||x<0||y<0||x+width>imageWidth||y+height>imageHeight)
    throw Error('瀏覽器回傳的影像未涵蓋完整付款視窗，已停止。');
  return {x,y,width,height,scale};
}
async function cropCaptureFrame(captured,tabId,source,beforeRect=null){
  const rect=await readCaptureFrameViewport(tabId,source);
  if(beforeRect&&['left','top','width','height','viewportWidth','viewportHeight'].some(k=>Math.abs(rect[k]-beforeRect[k])>1))throw Error('付款視窗的位置在截圖期間改變，請保持網頁穩定後重試。');
  if(Math.abs(rect.width-source.width)>1||Math.abs(rect.height-source.height)>1)throw Error('付款視窗尺寸已改變，請重新擷取。');
  const bitmap=await createImageBitmap(await (await fetch(captured.dataUrl)).blob());
  try{
    const r=captureFramePixelRect(rect,bitmap.width,bitmap.height),canvas=new OffscreenCanvas(r.width,r.height),ctx=canvas.getContext('2d');
    ctx.drawImage(bitmap,r.x,r.y,r.width,r.height,0,0,r.width,r.height);
    return {...captured,dataUrl:await blobToDataUrl(await canvas.convertToBlob({type:'image/png'})),source:'authorized-frame-viewport'};
  }finally{bitmap.close();}
}
async function pinAuthorizedFrame(request){
  const frames=await chrome.webNavigation.getAllFrames({tabId:request.tabId});
  const sameUrl=(a,b)=>{try{const x=new URL(a),y=new URL(b);x.hash='';y.hash='';return x.href===y.href;}catch{return false;}};
  const matches=(frames||[]).filter(f=>f.frameId!==0&&sameUrl(f.url,request.source.url));
  if(matches.length!==1)throw Error('無法唯一確認這個內嵌視窗；可能已重新載入，請回商品頁重新選取。');
  const frame=matches[0],origin=frameOriginPattern(frame.url);
  if(!await chrome.permissions.contains({origins:[origin]}))throw Error('尚未取得這個內嵌視窗網站的授權。');
  const source={...request.source,frameId:frame.frameId};
  const viewport=await readCaptureFrameViewport(request.tabId,source);
  const results=await chrome.scripting.executeScript({target:{tabId:request.tabId,frameIds:[frame.frameId]},func:token=>{
    const isEligible=el=>{const s=getComputedStyle(el);return el.scrollHeight-el.clientHeight>2&&el.clientHeight>=80&&el.clientWidth>=160&&(el===document.scrollingElement||/auto|scroll|overlay|hidden/.test(s.overflowY));};
    let el=document.elementFromPoint(innerWidth/2,innerHeight/2),selected=null;
    for(;el;el=el.parentElement||el.getRootNode?.()?.host)if(isEligible(el)){selected=el;break;}
    if(!selected&&document.scrollingElement&&isEligible(document.scrollingElement))selected=document.scrollingElement;
    if(!selected)throw Error('已取得授權，但視窗內沒有可捲動清單。');
    globalThis.__htmlConverterFrameViewportCapture=true;
    globalThis.__htmlConverterPickedScroll={token,element:selected};
    return {width:innerWidth,height:innerHeight};
  },args:[source.token]});
  const inner=results[0]?.result;
  if(!inner||Math.abs(inner.width-viewport.width)>1||Math.abs(inner.height-viewport.height)>1)throw Error('內嵌視窗的顯示比例無法對應，已停止。');
  await chrome.scripting.executeScript({target:{tabId:request.tabId,frameIds:[frame.frameId]},files:['capture.js']});
  const tab=await chrome.tabs.get(request.tabId);
  // Return to the product before starting; visible-tab fallback must capture the product tab.
  await chrome.tabs.update(request.tabId,{active:true});
  const reply=await chrome.tabs.sendMessage(request.tabId,{type:'start-full-page-capture',jobId:request.job.jobId,windowId:tab.windowId,title:tab.title,
    imageOptions:request.job.imageOptions,pickToken:source.token,sourceFrame:{...source,width:inner.width,height:inner.height}},{frameId:frame.frameId});
  if(!reply?.ok)throw Error(reply?.message||'無法啟動內嵌視窗擷取。');
  try{await chrome.scripting.executeScript({target:{tabId:request.tabId,frameIds:[source.ownerFrameId||0]},func:()=>globalThis.__scrollCapturePickerCleanup?.(true)});}catch{}
  return reply;
}
chrome.runtime.onMessage.addListener((message,sender,respond)=>{
  if(!['prepare-frame-capture','get-frame-capture-request','start-authorized-frame-capture','discard-frame-capture-request'].includes(message?.type))return false;
  (async()=>{
    for(const [key,r]of frameCaptureRequests)if(Date.now()-r.createdAt>FRAME_REQUEST_TTL)await dropFrameRequest(key);
    if(message.type==='prepare-frame-capture'){
      if(!sender.tab?.id||!message.token||!message.job?.jobId)throw Error('內嵌視窗選取資訊不完整。');
      const source={token:message.token,url:message.url,ownerFrameId:sender.frameId||0},pattern=frameOriginPattern(source.url),id=crypto.randomUUID();
      // Verify a real, visible selected iframe before showing any permission request.
      await readCaptureFrameViewport(sender.tab.id,source);
      const request={id,createdAt:Date.now(),tabId:sender.tab.id,source,pattern,job:message.job};
      await saveFrameRequest(request);
      if(await chrome.permissions.contains({permissions:['webNavigation'],origins:[pattern]})){
        try{await pinAuthorizedFrame(request);await dropFrameRequest(id);return {ok:true,started:true};}catch(e){await dropFrameRequest(id);throw e;}
      }
      try{await chrome.tabs.create({url:chrome.runtime.getURL('frame-access.html')+'#'+id});}catch(e){await dropFrameRequest(id);throw e;}
      return {ok:true};
    }
    if((sender.url||sender.tab?.url)?.split('#')[0]!==chrome.runtime.getURL('frame-access.html'))throw Error('授權頁面來源不符。');
    const request=await loadFrameRequest(message.id);if(!request)throw Error('這次選取已逾時，請回商品頁重新選取。');
    if(message.type==='get-frame-capture-request')return {ok:true,pattern:request.pattern,origin:new URL(request.source.url).origin};
    if(message.type==='discard-frame-capture-request'){await dropFrameRequest(message.id);await chrome.scripting.executeScript({target:{tabId:request.tabId,frameIds:[request.source.ownerFrameId||0]},func:()=>globalThis.__scrollCapturePickerCleanup?.()});await chrome.tabs.update(request.tabId,{active:true});return {ok:true};}
    if(request.running)throw Error('這個擷取工作已啟動。');request.running=true;
    try{const result=await pinAuthorizedFrame(request);await dropFrameRequest(message.id);return result;}catch(e){request.running=false;throw e;}
  })().then(respond).catch(e=>respond({ok:false,message:e.message}));return true;
});

function watchFrameCapture(jobId,tabId,frameId){
  setTimeout(async()=>{
    if(!fullPageDebuggerSessions.has(jobId))return;
    try{
      const reply=await chrome.tabs.sendMessage(tabId,{type:'get-full-page-capture-state',jobId},{frameId});
      if(reply?.state?.running&&reply.state.jobId===jobId){watchFrameCapture(jobId,tabId,frameId);return;}
    }catch{}
    await endFullPageDebuggerSession(jobId,tabId);
    for(const [id,job]of pendingFullPageDownloads)if(job.captureJobId===jobId)pendingFullPageDownloads.delete(id);
    if(latestFullPageCaptureState?.jobId===jobId&&latestFullPageCaptureState.running){
      latestFullPageCaptureState={...latestFullPageCaptureState,running:false};
      await chrome.storage.local.set({fullPageCaptureState:latestFullPageCaptureState});
      chrome.runtime.sendMessage({type:'full-capture-progress-update',captureState:latestFullPageCaptureState,status:'內嵌視窗已關閉或離開，擷取已停止。',statusType:'error'}).catch(()=>{});
    }
  },30000);
}
