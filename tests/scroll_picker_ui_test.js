const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert'),crypto=require('crypto');
const root=path.resolve(__dirname,'..'),capture=fs.readFileSync(path.join(root,'capture.js'),'utf8'),picker=fs.readFileSync(path.join(root,'scroll-picker.js'),'utf8');
const box=(left,top,width,height)=>({left,top,right:left+width,bottom:top+height,width,height});
function fixture({iframe=false,foreign=false,broken=false}={}){
 const css={display:'block',visibility:'visible',opacity:'1',overflowY:'visible',position:'static',flexDirection:'row'},nodes=[],timers=new Set();
 function node(tag='DIV',rect=box(0,0,700,700)){
  const ev={},attrs={},n={tagName:tag,isConnected:true,css:{...css},style:{setProperty(k,v){this[k]=v;},removeProperty(k){delete this[k];},getPropertyValue(k){return this[k]||'';}},
   parentElement:null,clientWidth:rect.width,clientHeight:rect.height,scrollHeight:rect.height,scrollTop:0,
   getBoundingClientRect:()=>rect,getAttribute:k=>attrs[k],setAttribute:(k,v)=>attrs[k]=v,querySelectorAll:()=>[],
   addEventListener(t,f){(ev[t]??=[]).push(f);},removeEventListener(t,f){ev[t]=(ev[t]||[]).filter(x=>x!==f);},
   async emit(t,e={}){for(const f of [...(ev[t]||[])])await f(e);},events:ev,
   remove(){this.isConnected=false;},appendChild(c){c.parentElement=this;},append(...cs){cs.forEach(c=>this.appendChild(c));}};
  nodes.push(n);return n;
 }
 function doc(w,h){
  const d=node('DOCUMENT'),html=node('HTML',box(0,0,w,h)),body=node('BODY',box(0,0,w,h)),v={innerWidth:w,innerHeight:h,getComputedStyle:n=>n.css,scrollY:867};
  v.document=d;d.defaultView=v;d.documentElement=html;d.body=body;html.ownerDocument=body.ownerDocument=d;body.parentElement=html;
  d.scrollingElement=html;d.nodes=[];d.frames=[];d.querySelectorAll=s=>s==='iframe'||s==='iframe,frame'?d.frames:s==='*'?d.nodes:[];
  d.createElement=t=>{const n=node(t.toUpperCase());n.ownerDocument=d;n.attachShadow=()=>{const controls={};for(const id of ['status','error','start','outline','rescan','cancel'])controls[id]=node();n.controls=controls;return {set innerHTML(s){n.markup=s;},getElementById:id=>controls[id]};};return n;};
  return d;
 }
 const d=doc(1600,900),inner=iframe?doc(700,700):d,frame=iframe||foreign?node('IFRAME',box(450,100,700,700)):null;
 let target;
 if(iframe){
  frame.ownerDocument=d;frame.parentElement=d.body;frame.contentDocument=inner;frame.clientLeft=2;frame.clientTop=3;d.frames=[frame];inner.defaultView.frameElement=frame;inner.defaultView.parent=d.defaultView;
  target=inner.scrollingElement;target.scrollHeight=3200;target.scrollTop=350;target.getBoundingClientRect=()=>box(0,-target.scrollTop,700,3200);
 }else if(!foreign){target=node('DIV',box(450,100,700,700));target.ownerDocument=d;target.parentElement=d.body;target.css.overflowY='auto';target.scrollHeight=3200;target.scrollTop=350;d.nodes=[target];}
 if(foreign){frame.ownerDocument=d;frame.contentDocument=null;frame.src='https://benefits.example.test/list';d.frames=[frame];}
 const text=node('SPAN');text.ownerDocument=inner;text.parentElement=target||inner.body;inner.elementFromPoint=()=>text;
 if(iframe||foreign)d.elementFromPoint=(x,y)=>x>=450&&x<=1150&&y>=100&&y<=800?frame:d.body;
 else d.elementFromPoint=(x,y)=>target&&x>=450&&x<=1150&&y>=100&&y<=800?text:d.body;
 const sent=[],c={document:d,window:d.defaultView,crypto:crypto.webcrypto,URL,__scrollCaptureJob:{jobId:'picker-ui',imageOptions:{format:'png'}},
   setInterval:f=>{timers.add(f);return f;},clearInterval:f=>timers.delete(f),chrome:{runtime:{onMessage:{addListener(){}},sendMessage:async m=>{sent.push(m);return broken?{ok:false,message:'測試啟動失敗'}:{ok:true};}}}};
 vm.createContext(c);vm.runInContext(capture,c);vm.runInContext(picker,c);
 const host=nodes.find(n=>n.markup),controls=host.controls,event=n=>({target:n,composedPath:()=>[n],preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;}});
 return {c,d,inner,target,frame,text,host,controls,sent,event,timers};
}
(async()=>{
 for(const iframe of [false,true]){
  const f=fixture({iframe});assert(!f.controls.start.disabled,'central visible scroller auto-selected');assert.equal(f.sent.length,0,'selection must not start capture');
  assert.equal(f.controls.outline.style.display,'block');assert(f.controls.status.textContent.includes('3200'));assert(f.controls.start.textContent===undefined||!f.controls.start.disabled);
  const click=f.event(f.text);await f.inner.emit('click',click);assert(click.prevented);assert.equal(f.sent.length,0,'click only selects');
  assert.equal(f.target.scrollTop,350,'picker must not scroll');
  if(iframe){
   const a=f.c.getCaptureElementRectInTopViewport(f.target,f.d.defaultView);assert.equal(a.left,452);assert.equal(a.top,103);assert.equal(a.height,700,'iframe viewport height, not root document height');
   f.target.scrollTop=1800;const b=f.c.getCaptureElementRectInTopViewport(f.target,f.d.defaultView);assert.equal(b.top,a.top,'crop must not move with document scrolling');
   assert(f.c.verifyCaptureModalScope({root:f.target,scroller:f.target},f.d,f.d.defaultView));
   const hit=f.d.elementFromPoint;f.d.elementFromPoint=()=>f.d.body;assert(!f.c.verifyCaptureModalScope({root:f.target,scroller:f.target},f.d,f.d.defaultView),'covered iframe must reject');f.d.elementFromPoint=hit;
  }
  await f.controls.start.emit('click');assert.equal(f.sent.length,1);assert.strictEqual(f.c.__htmlConverterPickedScroll.element,f.target);
  assert.equal(f.sent[0].pickToken,f.c.__htmlConverterPickedScroll.token);assert(!f.host.isConnected);assert.equal(f.timers.size,0);
  for(const doc of new Set([f.d,f.inner]))for(const handlers of Object.values(doc.events))assert.equal(handlers.length,0,'picker listeners removed');
 }
 console.log('PASS: explicit start, auto range, iframe document root, stable bordered-frame crop, occlusion, exact token and cleanup');
 const f=fixture({broken:true});await f.controls.start.emit('click');assert(f.controls.error.textContent.includes('啟動失敗'));assert(!f.controls.start.disabled);assert(f.host.isConnected);assert(!f.host.style.visibility);
 const invalid=f.event(f.d.body);await f.d.emit('click',invalid);assert(invalid.prevented);assert(f.controls.error.textContent.includes('未找到'));
 await f.controls.cancel.emit('click');assert(!f.host.isConnected);assert(!f.c.__htmlConverterPickedScroll);assert.equal(f.timers.size,0);
 const escape=fixture({iframe:true});const key=escape.event(escape.text);key.key='Escape';await escape.inner.emit('keydown',key);assert(!escape.host.isConnected);
 const foreign=fixture({foreign:true});assert(!foreign.controls.start.disabled);assert(foreign.controls.start.textContent.includes('允許擷取'));assert(foreign.controls.status.textContent.includes('benefits.example.test'));
 await foreign.controls.start.emit('click');assert.equal(foreign.sent[0].type,'prepare-frame-capture');assert.equal(foreign.sent[0].url,foreign.frame.src);assert(foreign.host.isConnected);assert(foreign.c.__htmlConverterPickedFrame);
 const esc=foreign.event(foreign.d.body);esc.key='Escape';await foreign.d.emit('keydown',esc);assert(!foreign.c.__htmlConverterPickedFrame);assert(!foreign.host.isConnected);
 console.log('PASS: inline failure/retry, invalid-click feedback, cancel button, iframe Escape and inaccessible-frame explanation');
 // Real source controls must listen for Esc while focus stays in a same-origin frame.
 const cancel=fixture({iframe:true});cancel.c.__scrollCapturePickerCleanup();let count=0;
 // createCaptureCancelControls uses append nodes in its shadow, supplied here separately.
 const old=cancel.d.createElement;cancel.d.createElement=t=>{const n=old(t);n.attachShadow=()=>({append(){}});return n;};
 const controls=cancel.c.createCaptureCancelControls(cancel.d,()=>count++);const key2=cancel.event(cancel.text);key2.key='Escape';await cancel.inner.emit('keydown',key2);assert.equal(count,1);controls.remove();
 assert.equal(cancel.inner.events.keydown.length,0);
 console.log('PASS: in-progress Escape also works inside a same-origin iframe');
})().catch(e=>{console.error(e);process.exitCode=1});
