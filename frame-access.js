const id=location.hash.slice(1),allow=document.getElementById('allow'),cancel=document.getElementById('cancel'),status=document.getElementById('status');
let pattern=null;
chrome.runtime.sendMessage({type:'get-frame-capture-request',id}).then(r=>{
  if(!r?.ok)throw Error(r?.message||'找不到選取的內嵌視窗。');
  pattern=r.pattern;document.getElementById('origin').textContent=r.origin;allow.disabled=false;status.textContent='按「允許並開始擷取」後，瀏覽器可能要求你確認網站存取權。';
}).catch(e=>status.textContent=e.message);
allow.addEventListener('click',()=>{
  if(!pattern)return;
  // Called synchronously from the extension page click: preserve the required user gesture.
  const permission=chrome.permissions.request({permissions:['webNavigation'],origins:[pattern]});
  allow.disabled=true;cancel.disabled=true;status.textContent='正在等候瀏覽器授權…';
  permission.then(async granted=>{
    if(!granted){status.textContent='尚未授權，擷取未開始。可重試或取消返回。';return;}
    status.textContent='正在鎖定內嵌視窗並啟動擷取…';
    const r=await chrome.runtime.sendMessage({type:'start-authorized-frame-capture',id});
    if(!r?.ok)throw Error(r?.message||'無法開始擷取。');
    status.textContent='擷取已開始，可回商品頁查看進度；Esc 可取消。';window.close();
  }).catch(e=>status.textContent=e.message).finally(()=>{allow.disabled=false;cancel.disabled=false;});
});
cancel.addEventListener('click',async()=>{const r=await chrome.runtime.sendMessage({type:'discard-frame-capture-request',id});if(r?.ok)window.close();else status.textContent=r?.message||'無法返回商品頁。';});
