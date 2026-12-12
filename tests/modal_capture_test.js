const fs=require('fs'),vm=require('vm'),path=require('path'),assert=require('assert');
const source=fs.readFileSync(path.join(__dirname,'../capture.js'),'utf8');
function fixture({visible=true,stalled=false,photo=false}={}){
 const rect={left:650,top:70,right:1350,bottom:1050,width:700,height:980};let pos=350;
 const body={},view={innerWidth:2048,innerHeight:1100,scrollY:1750,getComputedStyle:el=>el.css};
 const root={tagName:'DIV',isConnected:true,parentElement:body,css:{position:'fixed',display:visible?'block':'none',visibility:'visible',opacity:'1',overflowY:'visible'},
  getBoundingClientRect:()=>visible?rect:{...rect,width:0,height:0},getAttribute:n=>n==='role'?'dialog':null,contains:el=>el===root||el===scroller,querySelectorAll:()=>[scroller]};
 const scroller={tagName:'DIV',parentElement:root,isConnected:true,css:{position:'relative',display:'block',visibility:'visible',opacity:'1',overflowY:'auto'},clientHeight:900,clientWidth:680,scrollHeight:3000,
  style:{scrollBehavior:'smooth'},get scrollTop(){return pos},set scrollTop(v){if(!stalled)pos=v;},getBoundingClientRect:()=>({...rect,top:130,height:900}),getAttribute:()=>null};
 const doc={body,location:{hostname:photo?'www.facebook.com':'shop.test',pathname:photo?'/photo/123':'/product'},defaultView:view,querySelectorAll:()=>[root],elementFromPoint:()=>visible?scroller:body};
 view.document=doc;return {doc,view,root,scroller};
}
async function selection(f){
 const a=source.indexOf('      const modalScope = pickedScope || findCaptureModalScope(document, window);'),b=source.indexOf('      activeScrollerIsReversed = isReverseCaptureScroller(activeScroller);',a);
 let backgroundProbes=0,wheels=0;
 const c={document:f.doc,window:f.view,viewportWidth:2048,viewportHeight:1100,windowRange:9000,body:f.doc.body,activeScroller:null,
  pickedScope:null,captureScrollInputPoint:null,scrollProbeDiagnostics:'',scrollCandidates:[],allLiveScrollers:[],jobId:'modal',
  chrome:{runtime:{onMessage:{addListener(){}},sendMessage:async()=>{wheels++;return {ok:true}}}},
  describeScroller:()=>({}),sendProgress(){},requestAnimationFrame:cb=>cb(),};
 vm.createContext(c);vm.runInContext(source,c);
 c.probeCaptureWindowScroll=async()=>{backgroundProbes++;return true;};
 let error;try{await vm.runInContext('(async()=>{'+source.slice(a,b)+'})()',c)}catch(e){error=e}
 return {c,error,backgroundProbes,wheels};
}
(async()=>{
 const f=fixture(),r=await selection(f);assert.ifError(r.error);assert.strictEqual(r.c.activeScroller,f.scroller);
 assert.strictEqual(r.backgroundProbes,0);assert.strictEqual(r.wheels,0,'no wheel should be delivered to background');
 assert.strictEqual(f.view.scrollY,1750);assert.strictEqual(f.scroller.scrollTop,350);assert.strictEqual(f.scroller.style.scrollBehavior,'smooth');
 const closed=await selection(fixture({visible:false}));assert.ifError(closed.error);assert.strictEqual(closed.backgroundProbes,1);assert.strictEqual(closed.c.activeScroller,null);
 const blocked=await selection(fixture({stalled:true}));assert(blocked.error.message.includes('未通過驗證'));assert.strictEqual(blocked.backgroundProbes,0);
 const photo=fixture({photo:true}),pc={chrome:{runtime:{onMessage:{addListener(){}}}},doc:photo.doc,view:photo.view};vm.createContext(pc);vm.runInContext(source,pc);
 assert.strictEqual(vm.runInContext('findCaptureModalScope(doc,view)',pc),null,'Facebook media capture must retain its existing left-image path');
 const linked=fixture();linked.doc.location.hostname='www.linkedin.com';linked.scroller.contains=()=>false;
 const image={complete:true,css:{display:'block',visibility:'visible',opacity:'1'},getBoundingClientRect:()=>({left:0,right:620,top:0,bottom:1000,width:620,height:1000})};
 linked.doc.querySelectorAll=selector=>selector==='img'?[image]:[linked.root];
 const lc={chrome:{runtime:{onMessage:{addListener(){}}}},doc:linked.doc,view:linked.view};vm.createContext(lc);vm.runInContext(source,lc);
 assert.strictEqual(vm.runInContext('findCaptureModalScope(doc,view)',lc),null,'LinkedIn image and right-column article must retain media composition');

 const scope={root:f.root,scroller:f.scroller},c={chrome:{runtime:{onMessage:{addListener(){}}}},scope,doc:f.doc,view:f.view};vm.createContext(c);vm.runInContext(source,c);
 assert(vm.runInContext('verifyCaptureModalScope(scope,doc,view)',c));f.root.isConnected=false;assert(!vm.runInContext('verifyCaptureModalScope(scope,doc,view)',c));
 console.log('PASS: payment modal wins over scrollable background; scroll/style restored; closed modal falls back; invalid modal stops; Facebook media path preserved');
 // Actual controls: button and Escape both cancel; hidden control excluded from UI scanning and removed exactly.
 const events={},nodes=[];function node(){return {style:{setProperty(n,v){this[n]=v;},removeProperty(n){delete this[n];}},setAttribute(n,v){this[n]=v;},getAttribute(n){return this[n];},append(...x){nodes.push(...x);},addEventListener(t,h){this[t]=h;},attachShadow(){return node();},remove(){this.removed=true;}};}
 const doc={createElement:()=>node(),documentElement:{appendChild(n){this.host=n;}},addEventListener:(t,h)=>events[t]=h,removeEventListener:t=>delete events[t]};let count=0;
 const ui={chrome:{runtime:{onMessage:{addListener(){}}}},doc,onCancel:()=>count++};vm.createContext(ui);vm.runInContext(source,ui);
 const controls=vm.runInContext('createCaptureCancelControls(doc,onCancel)',ui),button=nodes.find(n=>n.textContent==='取消擷取');
 button.click();assert.strictEqual(count,1);events.keydown({key:'Escape',preventDefault(){},stopImmediatePropagation(){}});assert.strictEqual(count,2);
 controls.update({message:'擷取第 13 / 37 段…'},true);assert(button.disabled);controls.hide();assert.strictEqual(doc.documentElement.host.style.visibility,"hidden");controls.show();assert(!doc.documentElement.host.style.visibility);
 ui.scan={querySelectorAll:()=>[doc.documentElement.host]};assert.strictEqual(vm.runInContext("collectCaptureUiNodes(scan).length",ui),0);controls.remove();
 assert(doc.documentElement.host.removed);assert(!events.keydown);
 console.log('PASS: source-page button/Escape cancellation, progress state, screenshot hide/show and cleanup');
})().catch(e=>{console.error(e);process.exitCode=1});
