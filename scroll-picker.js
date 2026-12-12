(() => {
  globalThis.__scrollCapturePickerCleanup?.();
  const host=document.createElement('div');
  host.setAttribute('data-html-converter-capture-ui','true');
  host.style.cssText='position:fixed!important;left:12px!important;top:12px!important;z-index:2147483647!important;max-width:calc(100vw - 24px)!important;';
  const ui=host.attachShadow({mode:'open'});
  ui.innerHTML=`<style>
    :host{all:initial}*{box-sizing:border-box}section{width:330px;max-width:calc(100vw - 24px);padding:16px;background:#fff;color:#162033;border:2px solid #335bff;border-radius:12px;box-shadow:0 4px 24px #0004;font:15px/1.5 system-ui}
    h2{font-size:18px;margin:0 0 8px}p{margin:8px 0;overflow-wrap:anywhere}#status{min-height:48px}button{font:inherit;cursor:pointer;border-radius:7px;padding:10px 12px;border:1px solid #cbd2df;background:#fff;color:#162033}#start{display:block;width:100%;background:#335bff;color:#fff;border:0;font-weight:700;margin:12px 0 8px}button:disabled{opacity:.5;cursor:default}.actions{display:flex;gap:8px}.actions button{flex:1}.hint{color:#536176;font-size:13px}#error{color:#b42318}#outline{position:fixed;pointer-events:none;border:3px solid #335bff;background:#335bff0a;display:none;z-index:2147483646}#badge{position:absolute;left:0;top:0;background:#335bff;color:#fff;padding:2px 8px;font:14px system-ui}
  </style><div id="outline"><span id="badge">擷取範圍</span></div><section aria-label="選擇擷取範圍"><h2>擷取視窗／內部清單</h2><p id="status" role="status" aria-live="polite">正在尋找可擷取範圍…</p><p id="error" role="alert"></p><button id="start" disabled>開始擷取此範圍</button><div class="actions"><button id="rescan">重新偵測</button><button id="cancel">取消</button></div><p class="hint">藍框是輸出範圍。可點清單更換範圍，再按開始。Esc 取消。</p></section>`;
  document.documentElement.appendChild(host);
  const status=ui.getElementById('status'),error=ui.getElementById('error'),start=ui.getElementById('start'),outline=ui.getElementById('outline');
  const docs=new Set(),handlers=[],frameHandlers=new Map();
  let selected=null,selectedFrame=null,locked=false,disposed=false,timer;
  const parent=el=>el?.parentElement||el?.getRootNode?.()?.host;
  const inside=(root,n)=>{for(;n;n=parent(n))if(n===root)return true;return false;};
  const isUi=e=>(e.composedPath?.()||[e.target]).some(n=>n===host);
  function localRect(el){const d=el.ownerDocument,w=d.defaultView;return el===d.scrollingElement&&w.frameElement?{left:0,top:0,right:w.innerWidth,bottom:w.innerHeight,width:w.innerWidth,height:w.innerHeight}:el.getBoundingClientRect();}
  function rectInTop(el){return getCaptureElementRectInTopViewport(el,window);}
  function eligible(el){
    if(!el?.getBoundingClientRect||el.isConnected===false)return false;
    const d=el.ownerDocument,w=d.defaultView,s=w.getComputedStyle(el),r=localRect(el),documentRoot=el===d.scrollingElement&&w.frameElement;
    if(d===document&&(el===d.body||el===d.documentElement))return false;
    return (documentRoot||/auto|scroll|overlay|hidden/.test(s.overflowY))&&el.scrollHeight-el.clientHeight>2&&el.clientHeight>=80&&el.clientWidth>=160&&r.width>=160&&r.height>=80&&s.display!=='none'&&s.visibility!=='hidden'&&Number(s.opacity||1)>0;
  }
  function visible(el){
    if(!eligible(el))return false;
    let d=el.ownerDocument,w=d.defaultView,r=localRect(el);
    let hit=getCaptureDeepHit(d,Math.max(1,Math.min(w.innerWidth-2,(Math.max(0,r.left)+Math.min(w.innerWidth,r.right))/2)),Math.max(1,Math.min(w.innerHeight-2,(Math.max(0,r.top)+Math.min(w.innerHeight,r.bottom))/2)));
    if(!inside(el,hit))return false;
    while(w!==window&&w.frameElement){const f=w.frameElement;d=f.ownerDocument;w=d.defaultView;r=f.getBoundingClientRect();if(!inside(f,getCaptureDeepHit(d,(r.left+r.right)/2,(r.top+r.bottom)/2)))return false;}
    r=rectInTop(el);return r.right>0&&r.bottom>0&&r.left<window.innerWidth&&r.top<window.innerHeight;
  }
  function find(e){
    for(let el=e.composedPath?.()[0]||e.target;el;el=parent(el)){
      if(eligible(el))return el;
      if(el.tagName==='IFRAME'||el.tagName==='FRAME'){
        try{const d=el.contentDocument;if(d){const list=[d.scrollingElement,...d.querySelectorAll('*')].filter(Boolean).filter(eligible);if(list.length===1)return list[0];}}
        catch{}
      }
    }
    return null;
  }
  function visibleFrame(frame){
    if(!frame?.isConnected||isCaptureResizeSensor(frame))return false;
    const r=frame.getBoundingClientRect(),d=frame.ownerDocument,css=d.defaultView.getComputedStyle(frame);
    return css.display!=='none'&&css.visibility!=='hidden'&&Number(css.opacity||1)>0&&r.width>=160&&r.height>=80&&d.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2)===frame;
  }
  function chooseFrame(frame){
    if(locked||!visibleFrame(frame))return;
    selected=null;selectedFrame=frame;error.textContent='';paint();
    let origin='';try{origin=new URL(frame.src).origin;}catch{}
    status.textContent='已找到前景內嵌視窗'+(origin?'（'+origin+'）':'')+'。需要你允許網站存取權，才能捲動並擷取完整清單。';
    start.textContent='允許擷取此視窗';
  }
  function paint(){
    const target=selectedFrame||selected;
    if(!target||!(selectedFrame?visibleFrame(selectedFrame):visible(selected))){outline.style.display='none';start.disabled=true;return false;}
    const r=rectInTop(target),left=Math.max(0,r.left),top=Math.max(0,r.top);
    Object.assign(outline.style,{display:'block',left:left+'px',top:top+'px',width:Math.max(0,Math.min(window.innerWidth,r.right)-left)+'px',height:Math.max(0,Math.min(window.innerHeight,r.bottom)-top)+'px'});
    start.disabled=locked;return true;
  }
  function choose(el){
    if(locked||!el)return;
    selected=el;selectedFrame=null;start.textContent="開始擷取此範圍";
    if(!paint()){status.textContent='選取的範圍已關閉或被遮住，請重新選取。';return;}
    error.textContent='';
    status.textContent=`已找到${el.ownerDocument!==document?'內嵌視窗':'內部清單'}：寬 ${Math.round(rectInTop(el).width)} px，完整高度 ${Math.round(el.scrollHeight)} px。按下方按鈕開始。`;
  }
  function cleanup(preserveFrame=false){if(!preserveFrame)delete globalThis.__htmlConverterPickedFrame;if(disposed)return;disposed=true;clearInterval(timer);for(const [d,t,f]of handlers)d.removeEventListener(t,f,true);for(const [f,h]of frameHandlers)f.removeEventListener('load',h);host.remove();delete globalThis.__scrollCapturePickerCleanup;delete globalThis.__scrollCaptureJob;}
  globalThis.__scrollCapturePickerCleanup=cleanup;
  function visit(doc){
    if(!docs.has(doc)){
      docs.add(doc);
      const over=e=>{if(isUi(e)||locked)return;const target=find(e);if(target)choose(target);else{const frame=e.composedPath?.()[0]||e.target;if(/^(IFRAME|FRAME)$/.test(frame?.tagName||""))chooseFrame(frame);}};
      const down=e=>{if(isUi(e)||locked)return;e.preventDefault();e.stopImmediatePropagation();};
      const click=e=>{if(isUi(e)||locked)return;e.preventDefault();e.stopImmediatePropagation();const target=find(e);if(target)choose(target);else{const frame=e.composedPath?.()[0]||e.target;if(/^(IFRAME|FRAME)$/.test(frame?.tagName||'')){chooseFrame(frame);return;}error.textContent='這裡未找到可捲動清單。請移到清單內容，或按「重新偵測」。';}};
      const key=e=>{if(e.key==='Escape'&&(!locked||selectedFrame)){e.preventDefault();e.stopImmediatePropagation();cleanup();}};
      for(const [t,f]of [['pointerover',over],['pointermove',over],['pointerdown',down],['mousedown',down],['click',click],['keydown',key]]){doc.addEventListener(t,f,true);handlers.push([doc,t,f]);}
    }
    for(const frame of doc.querySelectorAll('iframe,frame')){
      if(!frameHandlers.has(frame)){const load=()=>{if(!disposed)scan();};frame.addEventListener('load',load);frameHandlers.set(frame,load);}
      try{if(frame.contentDocument?.documentElement)visit(frame.contentDocument);}catch{}
    }
  }
  function scan(){
    if(disposed||locked)return;
    visit(document);
    const candidates=[];
    for(const d of docs){if(!d.documentElement?.isConnected)continue;const nodes=[d.scrollingElement,...collectCaptureUiNodes(d)].filter(Boolean);for(const el of nodes)if(!candidates.includes(el)&&eligible(el)&&visible(el))candidates.push(el);}
    const central=candidates.filter(el=>{const r=rectInTop(el);return r.left<window.innerWidth*.5&&r.right>window.innerWidth*.5&&r.top<window.innerHeight*.5&&r.bottom>window.innerHeight*.5;});
    central.sort((a,b)=>{const ar=rectInTop(a),br=rectInTop(b);return ar.width*ar.height-br.width*br.height;});
    if(central.length)choose(central[0]);
    else if(candidates.length===1)choose(candidates[0]);
    else if(!selected){
      const foreground=[...frameHandlers.keys()].filter(f=>{if(!visibleFrame(f))return false;try{if(f.contentDocument)return false;}catch{}const r=rectInTop(f);return r.left<window.innerWidth*.5&&r.right>window.innerWidth*.5&&r.top<window.innerHeight*.5&&r.bottom>window.innerHeight*.5;});
      if(foreground.length===1){chooseFrame(foreground[0]);return;}
      status.textContent=candidates.length?'找到多個清單。請點要擷取的清單，看到藍框後按「開始擷取此範圍」。':'尚未找到可捲動範圍。請將滑鼠移到清單內。';start.disabled=true;
      error.textContent='若付款清單沒有藍框，請點清單中央以辨識內嵌視窗。';
    }
  }
  ui.getElementById('rescan').addEventListener('click',()=>{locked=false;selected=null;selectedFrame=null;error.textContent='';scan();});
  ui.getElementById('cancel').addEventListener('click',()=>cleanup());
  start.addEventListener('click',async()=>{
    if(locked||!paint())return;
    locked=true;start.disabled=true;start.textContent='正在啟動…';
    const token=crypto.randomUUID(),job=globalThis.__scrollCaptureJob;
    if(selectedFrame){
      globalThis.__htmlConverterPickedFrame={token,element:selectedFrame};
      status.textContent='正在開啟瀏覽器授權頁…';
      try{const r=await chrome.runtime.sendMessage({type:'prepare-frame-capture',token,url:selectedFrame.src,job});if(!r?.ok)throw Error(r?.message||'無法開啟授權頁。');if(r.started){cleanup(true);return;}status.textContent='請在剛開啟的授權頁按「允許並開始擷取」。';start.textContent='等待授權…';}
      catch(e){locked=false;delete globalThis.__htmlConverterPickedFrame;error.textContent=e.message;start.textContent='重試授權';paint();}
      return;
    }
    globalThis.__htmlConverterPickedScroll={token,element:selected};
    host.style.setProperty('visibility','hidden','important');
    try{const reply=await chrome.runtime.sendMessage({type:'start-picked-scroll-capture',...job,pickToken:token});if(!reply?.ok)throw new Error(reply?.message||'無法啟動指定區域擷取。');cleanup();}
    catch(e){delete globalThis.__htmlConverterPickedScroll;locked=false;host.style.removeProperty('visibility');start.textContent='重試擷取此範圍';error.textContent=e.message;paint();}
  });
  scan();
  timer=setInterval(()=>{if(disposed||locked)return;visit(document);if((selected||selectedFrame)&&!paint()){selected=null;selectedFrame=null;status.textContent='原範圍已關閉或被遮住，請重新選取或按「重新偵測」。';}},700);
})();
