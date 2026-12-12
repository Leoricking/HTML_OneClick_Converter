const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert'),crypto=require('crypto');
const base=path.resolve(__dirname,'..'),read=n=>fs.readFileSync(path.join(base,n),'utf8');
function fixture(){
 const top={innerWidth:1672,innerHeight:850,getComputedStyle:()=>({display:'block',visibility:'visible',opacity:'1'})},url='https://benefits.example.test/payment?item=123',token='pinned';
 const iframe={src:url,isConnected:true,offsetWidth:604,offsetHeight:754,clientWidth:600,clientHeight:750,clientLeft:2,clientTop:2,
  getBoundingClientRect:()=>({left:550,top:50,right:1154,bottom:804,width:604,height:754})};
 const topDoc={defaultView:top,elementFromPoint:()=>iframe};iframe.ownerDocument=topDoc;
 const outer={window:top,document:topDoc,__htmlConverterPickedFrame:{token,element:iframe},__scrollCapturePickerCleanup:keep=>{outer.cleaned=true;if(!keep)delete outer.__htmlConverterPickedFrame;}};vm.createContext(outer);
 const root={tagName:'HTML',isConnected:true,clientWidth:600,clientHeight:750,scrollHeight:3200,scrollTop:350,style:{},getBoundingClientRect:()=>({left:0,top:-350,right:600,bottom:2850,width:600,height:3200})};
 const childWindow={innerWidth:600,innerHeight:750,frameElement:null};const childDoc={scrollingElement:root,documentElement:root,defaultView:childWindow,elementFromPoint:()=>root};root.ownerDocument=childDoc;
 const child={window:childWindow,document:childDoc,innerWidth:600,innerHeight:750,getComputedStyle:()=>({overflowY:'visible'}),chrome:{runtime:{onMessage:{addListener(){}}}}};vm.createContext(child);
 const routes=[],scripts=[],messages=[],tabs=[],draws=[],timeouts=[],storage=new Map();
 const api={scripting:{executeScript:async s=>{scripts.push(s);const ctx=s.target.frameIds[0]===0?outer:child;
   if(s.files){for(const f of s.files)vm.runInContext(read(f),ctx);return [{result:null}];}
   ctx.arg=s.args?.[0];return [{result:await vm.runInContext('('+s.func.toString()+')(arg)',ctx)}];}},
   permissions:{contains:async()=>true},webNavigation:{getAllFrames:async()=>[{frameId:0,url:'https://shop.test/product'},{frameId:7,parentFrameId:0,url}]},
   runtime:{getURL:p=>'chrome-extension://test/'+p,onMessage:{addListener:f=>routes.push(f)},sendMessage:async()=>({ok:true})},
   tabs:{get:async()=>({id:5,windowId:2,title:'Product'}),update:async(id,o)=>tabs.push({id,o}),create:async o=>tabs.push(o),sendMessage:async(id,m,o)=>{messages.push({id,m,o});return {ok:true,state:{running:true,jobId:m.jobId}};}},
   storage:{session:{get:async key=>key?{[key]:storage.get(key)}:Object.fromEntries(storage),set:async o=>{for(const[k,v]of Object.entries(o))storage.set(k,v);},remove:async key=>{for(const k of Array.isArray(key)?key:[key])storage.delete(k);}},local:{set:async o=>{for(const[k,v]of Object.entries(o))storage.set(k,v);}}}};
 let closed=0;
 const c={console,URL,crypto:crypto.webcrypto,chrome:api,fullPageDebuggerSessions:new Map(),pendingFullPageDownloads:new Map(),latestFullPageCaptureState:null,
  setTimeout:f=>{timeouts.push(f);return timeouts.length;},endFullPageDebuggerSession:async id=>c.fullPageDebuggerSessions.delete(id),
  fetch:async()=>({blob:async()=>({})}),createImageBitmap:async()=>({width:3762,height:1912,close(){closed++;}}),
  OffscreenCanvas:class{constructor(w,h){this.width=w;this.height=h;}getContext(){return {drawImage:(...a)=>draws.push(a)};}async convertToBlob(){return {};}}
  ,blobToDataUrl:async()=>'data:image/png;base64,cropped'};
 vm.createContext(c);vm.runInContext(read('frame-capture.js'),c);
 const source={token,url,ownerFrameId:0,frameId:7,width:600,height:750},request={id:'req',createdAt:Date.now(),tabId:5,source,pattern:'https://benefits.example.test/*',job:{jobId:'frame-job',imageOptions:{format:'png',label:'PNG'}}};
 return {c,api,routes,scripts,messages,draws,tabs,child,outer,iframe,source,request,timeouts,closed:()=>closed};
}
(async()=>{
 const f=fixture(),{c}=f;
 const r=await c.readCaptureFrameViewport(5,f.source);assert.equal(r.left,552);assert.equal(r.top,52);assert.equal(r.width,600);
 const reply=await c.pinAuthorizedFrame(f.request);assert(reply.ok);assert.equal(f.messages[0].o.frameId,7);assert.equal(f.messages[0].m.sourceFrame.frameId,7);
 assert.equal(f.messages[0].m.pickToken,'pinned');assert.equal(f.child.__htmlConverterPickedScroll.element.scrollTop,350);assert(f.child.__htmlConverterFrameViewportCapture);
 const innerRect=vm.runInContext('getCaptureElementLocalViewportRect(document.scrollingElement)',f.child);assert.equal(innerRect.top,0);assert.equal(innerRect.height,750);
 assert(f.outer.cleaned);assert(f.outer.__htmlConverterPickedFrame,'keep selected outer frame for subsequent screenshot checks');
 const cropped=await c.cropCaptureFrame({dataUrl:'data:image/png;base64,whole'},5,f.source);
 assert.equal(cropped.source,'authorized-frame-viewport');const draw=f.draws[0];assert.equal(draw[1],1242);assert.equal(draw[2],117);assert.equal(draw[3],1350);assert.equal(draw[4],1688);assert.equal(draw[7],1350);assert.equal(draw[8],1688);assert.equal(f.closed(),1);
 await assert.rejects(()=>c.cropCaptureFrame({dataUrl:'data:image/png;base64,x'},5,f.source,{...r,left:r.left+20}),/位置在截圖期間改變/);
 assert.throws(()=>c.captureFramePixelRect({left:0,top:800,width:600,height:750,viewportWidth:1672},3762,1912),/未涵蓋完整/);
 const blocked=fixture();blocked.outer.document.elementFromPoint=()=>({});await assert.rejects(()=>blocked.c.readCaptureFrameViewport(5,blocked.source),/被遮住/);
 const moved=fixture();moved.iframe.src='https://another.test/new';await assert.rejects(()=>moved.c.readCaptureFrameViewport(5,moved.source),/改變來源/);
 const ambiguous=fixture();ambiguous.api.webNavigation.getAllFrames=async()=>[{frameId:7,url:ambiguous.source.url},{frameId:8,url:ambiguous.source.url}];await assert.rejects(()=>ambiguous.c.pinAuthorizedFrame(ambiguous.request),/唯一確認/);
 const denied=fixture();denied.api.permissions.contains=async()=>false;await assert.rejects(()=>denied.c.pinAuthorizedFrame(denied.request),/尚未取得/);
 console.log('PASS: exact URL/frame binding, per-origin grant, locked iframe viewport, native crop, no background capture on ambiguity/occlusion/navigation');
 // Real worker handlers: pin request is single-use, permissions are shown by a dedicated extension page.
 const f2=fixture();f2.api.permissions.contains=async p=>!p.permissions;const route=f2.routes[0],send=(m,s)=>new Promise(resolve=>route(m,s,resolve));
 const prepared=await send({type:'prepare-frame-capture',token:'pinned',url:f2.source.url,job:f2.request.job},{tab:{id:5},frameId:0});assert(prepared.ok);
 const page=f2.tabs[0].url;assert(page.startsWith('chrome-extension://test/frame-access.html#'));const id=page.split('#')[1],sender={url:'chrome-extension://test/frame-access.html',tab:{url:'chrome-extension://test/frame-access.html#'+id}};
 vm.runInContext('frameCaptureRequests.clear()',f2.c); // Simulate worker cache loss while permission page is waiting.
 const req=await send({type:'get-frame-capture-request',id},sender);assert.equal(req.pattern,'https://benefits.example.test/*');assert(!req.pattern.includes('*.'),'request exact origin only');
 const untrusted=await send({type:'get-frame-capture-request',id},{url:'https://shop.test',tab:{}});assert(!untrusted.ok);
 const started=await send({type:'start-authorized-frame-capture',id},sender);assert(started.ok);assert(!(await send({type:'start-authorized-frame-capture',id},sender)).ok);
 const auto=fixture();const autoReply=await new Promise(resolve=>auto.routes[0]({type:'prepare-frame-capture',token:'pinned',url:auto.source.url,job:auto.request.job},{tab:{id:5},frameId:0},resolve));
 assert(autoReply.ok&&autoReply.started);assert(!auto.tabs.some(t=>t.url),'already authorized source must start without another permission tab');
 console.log('PASS: visible iframe before permission page, extension-only lookup, single-use start and reuse of existing permission');
 // Real authorization-page code: permission API is invoked directly in the click handler.
 const events={},nodes=Object.fromEntries(['allow','cancel','status','origin'].map(k=>[k,{disabled:k==='allow',addEventListener:(t,f)=>events[k]=f}])),calls=[];
 const pageCtx={location:{hash:'#id'},document:{getElementById:id=>nodes[id]},window:{close(){calls.push('close');}},chrome:{runtime:{sendMessage:async m=>{calls.push(m);return {ok:true,pattern:'https://benefits.example.test/*',origin:'https://benefits.example.test'};}},permissions:{request:p=>{calls.push({permission:p});return Promise.resolve(false);}}}};
 vm.createContext(pageCtx);vm.runInContext(read('frame-access.js'),pageCtx);await new Promise(resolve=>setImmediate(resolve));events.allow();assert(calls.some(x=>x.permission),'permission requested synchronously on click');
 await new Promise(resolve=>setImmediate(resolve));assert(!calls.some(x=>x.type==='start-authorized-frame-capture'));assert(nodes.status.textContent.includes('尚未授權'));assert(!nodes.allow.disabled);
 pageCtx.chrome.permissions.request=p=>{calls.push({permission:p});return Promise.resolve(true);};events.allow();await new Promise(resolve=>setImmediate(resolve));
 assert(calls.some(x=>x.type==='start-authorized-frame-capture'));assert(calls.includes('close'));
 console.log('PASS: direct user-gesture optional permission request, denial/retry and successful authorization/start');
 // A closed frame cannot leave a debugger session and running status behind.
 const f3=fixture();f3.c.fullPageDebuggerSessions.set('job',{});f3.c.latestFullPageCaptureState={jobId:'job',running:true};f3.api.tabs.sendMessage=async()=>{throw Error('frame gone');};
 f3.c.watchFrameCapture('job',5,7);await f3.timeouts[0]();assert(!f3.c.fullPageDebuggerSessions.has('job'));assert(!f3.c.latestFullPageCaptureState.running);
 console.log('PASS: orphaned frame job ends session and clears running state');
 // Production cancellation/query routes must target the actual frame, not another listener in the tab.
 const routes=[],sent=[];const worker={console,importScripts(){},chrome:{debugger:{onDetach:{addListener(){}}},runtime:{onMessage:{addListener:f=>routes.push(f)}},storage:{local:{get:async()=>({fullPageCaptureState:{jobId:'nested',tabId:5,frameId:7,running:true}})}},tabs:{sendMessage:async(id,m,o)=>{sent.push(o);return {ok:true,state:{jobId:'nested',running:true}};}}}};
 vm.createContext(worker);vm.runInContext(read('background.js'),worker);
 const state=await new Promise(resolve=>routes[0]({type:'get-full-page-capture-state'},{},resolve));assert(state.ok);assert.equal(sent[0].frameId,7);
 const cancelled=await new Promise(resolve=>routes[0]({type:'cancel-full-page-capture',jobId:'nested'},{},resolve));assert(cancelled.ok);assert.equal(sent[1].frameId,7);
 console.log('PASS: popup state query routes to the captured iframe');
})().catch(e=>{console.error(e);process.exitCode=1});
