const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert'),crypto=require('crypto');
const base=path.resolve(__dirname,'..'),source=fs.readFileSync(path.join(base,'capture.js'),'utf8');
function makeFixture(shadow=false){
 const box={left:650,top:70,right:1350,bottom:1050,width:700,height:980},full={left:0,top:0,right:2048,bottom:1100,width:2048,height:1100};
 const css={position:'relative',overflowY:'visible',display:'block',visibility:'visible',opacity:'1',backgroundColor:'rgb(255,255,255)'};
 const body={},backdrop={tagName:'DIV',css:{...css,position:'fixed',backgroundColor:'rgba(0,0,0,0.5)'},parentElement:body,getBoundingClientRect:()=>full};
 const host={tagName:'X-PAYMENT',getAttribute:()=>null,querySelectorAll:()=>[],css,parentElement:backdrop,getBoundingClientRect:()=>box};
 const panel={tagName:'DIV',isConnected:true,css,parentElement:shadow?null:backdrop,getRootNode:()=>({host}),getAttribute:()=>null,getBoundingClientRect:()=>box,querySelectorAll:()=>[scroller]};
 const scroller={tagName:'DIV',isConnected:true,css:{...css,overflowY:'auto'},parentElement:panel,clientWidth:680,clientHeight:900,scrollHeight:3000,scrollTop:350,
  style:{scrollBehavior:'smooth'},getAttribute:()=>null,getBoundingClientRect:()=>({...box,top:130,bottom:1030,height:900}),querySelectorAll:()=>[],scrollTo(_x,y){this.scrollTop=y;}};
 const doc={body,location:{hostname:'www.tw.coupang.com',pathname:'/products/709628597665874'},querySelectorAll:s=>s==='*'&&shadow?[host]:[],
  elementFromPoint:x=>x>=650&&x<=1350?(shadow?host:scroller):backdrop};
 if(shadow)host.shadowRoot={elementFromPoint:()=>scroller,querySelectorAll:s=>s==='*'?[panel,scroller]:[]};
 const view={innerWidth:2048,innerHeight:1100,getComputedStyle:n=>n.css,scrollY:867};doc.defaultView=view;scroller.ownerDocument=panel.ownerDocument=doc;
 return {doc,view,scroller,panel,backdrop,host};
}
const newContext=extra=>{const c={chrome:{runtime:{onMessage:{addListener(){}}}},...extra};vm.createContext(c);vm.runInContext(source,c);return c;};
(async()=>{
 for(const shadow of [false,true]){
  const f=makeFixture(shadow),c=newContext({doc:f.doc,view:f.view});
  const scope=vm.runInContext('findCaptureModalScope(doc,view)',c);assert(scope);assert.strictEqual(scope.scroller,f.scroller);
  c.scope=scope;assert(vm.runInContext('verifyCaptureModalScope(scope,doc,view)',c));
  // Capture only the selected content bounds at native DPR 2.25, not the 1672px-wide background.
  const r=scope.scroller.getBoundingClientRect();c.rect={left:r.left,top:r.top,width:r.width,height:r.height};
  const pixels=vm.runInContext('mapNativeCaptureRect(rect,4608,2475,2048,0)',c);
  assert.strictEqual(pixels.width,1575);assert.strictEqual(pixels.x,1463);assert(pixels.width<4608);
 }
 const f=makeFixture(),c=newContext({doc:f.doc,view:f.view});
 f.doc.elementFromPoint=()=>f.backdrop;
 assert.throws(()=>vm.runInContext('findCaptureModalScope(doc,view)',c),/前景遮罩/);
 const foreign={tagName:'IFRAME',css:{position:'fixed'},parentElement:f.doc.body,get contentDocument(){return null;}};f.doc.elementFromPoint=()=>foreign;
 assert.throws(()=>vm.runInContext('findCaptureModalScope(doc,view)',c),/跨來源 iframe/);
 foreign.css.position='static';foreign.getBoundingClientRect=()=>({left:0,top:0,width:500,height:200});
 assert.strictEqual(vm.runInContext('findCaptureModalScope(doc,view)',c),null,'ordinary inline iframe must preserve page capture');
 console.log('PASS: relative panel in fixed backdrop, generated names, open Shadow DOM, native crop; unresolved overlay/cross-origin frame rejected');
 // Existing unversioned injected code must never be silently reused.
 const legacy={__htmlConverterCaptureListener:true,__htmlConverterCaptureRunning:false,chrome:{runtime:{onMessage:{addListener(){throw Error('should not install');}}}}};vm.createContext(legacy);
 assert.throws(()=>vm.runInContext(source,legacy),/舊版截圖程式/);
 const listeners=[];const protocol={chrome:{runtime:{onMessage:{addListener:f=>listeners.push(f),removeListener:f=>listeners.splice(listeners.indexOf(f),1)}}}};
 vm.createContext(protocol);vm.runInContext(source,protocol);vm.runInContext(source,protocol);assert.strictEqual(listeners.length,1);
 protocol.__htmlConverterCaptureVersion='older';vm.runInContext(source,protocol);assert.strictEqual(listeners.length,1);
 console.log('PASS: stale content-script guard, current-version reinjection and replaceable idle listener');
 // Manual picker UI, iframe roots, retry and cancellation execute in scroll_picker_ui_test.js.
 // Worker bridge routes only to the originating tab, with no background-page scroll command.
 const routes=[],forwarded=[];const worker={console,importScripts(){},chrome:{debugger:{onDetach:{addListener(){}}},runtime:{onMessage:{addListener:f=>routes.push(f)}},tabs:{sendMessage:async(id,m)=>{forwarded.push({id,m});return {ok:true};}}}};
 vm.createContext(worker);vm.runInContext(fs.readFileSync(path.join(base,'background.js'),'utf8'),worker);
 const reply=await new Promise(resolve=>routes.at(-1)({type:'start-picked-scroll-capture',pickToken:'token',jobId:'manual',imageOptions:{}},{tab:{id:7,windowId:3,title:'product'}},resolve));
 assert(reply.ok);assert.strictEqual(forwarded[0].id,7);assert.strictEqual(forwarded[0].m.pickToken,'token');
 console.log('PASS: manual capture bridge retains original tab/window and selected token');
})().catch(e=>{console.error(e);process.exitCode=1});
