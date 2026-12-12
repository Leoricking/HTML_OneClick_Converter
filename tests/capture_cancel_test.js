const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert');
const root=path.resolve(__dirname,'..');
const capture=fs.readFileSync(path.join(root,'capture.js'),'utf8');
const flush=async()=>{for(let i=0;i<30;i++)await Promise.resolve();};
function content(send) {
 let listener;const messages=[],scrolls=[];
 const style={scrollBehavior:'smooth',overflow:'clip'};
 const ctx={console,setTimeout,clearTimeout,document:{documentElement:{style},body:{}},
  window:{scrollX:11,scrollY:321,scrollTo:(...xy)=>scrolls.push(xy)},
  chrome:{runtime:{onMessage:{addListener:f=>listener ||= f},sendMessage:async m=>{messages.push(m);return send(m);}}}};
 vm.createContext(ctx);
 // Expose private production helpers only in the test VM.
 const pos=capture.lastIndexOf('})();');
 vm.runInContext(capture.slice(0,pos)+`globalThis.testAPI={sleep,captureSegmentWithRetry,transferImageForDownload,
  setControls(c){captureControls=c;},setState(s){captureState=s;restoring=false;},getState(){return {...captureState};}};`+capture.slice(pos),ctx);
 return {ctx,messages,style,scrolls,request(m){let reply;listener(m,{},r=>reply=r);return reply;}};
}
(async()=>{
 // Execute the real job and its finally path: cancel while debugger attach is in flight.
 let releaseBegin;const pendingBegin=new Promise(r=>releaseBegin=r);
 const c=content(m=>m.type==='begin-full-page-capture-session'?pendingBegin:{ok:true});
 assert(c.request({type:'start-full-page-capture',jobId:'job',imageOptions:{}}).ok);
 assert(!c.request({type:'start-full-page-capture',jobId:'duplicate'}).ok);
 assert(!c.request({type:'cancel-full-page-capture',jobId:'stale'}).ok);
 assert(c.request({type:'cancel-full-page-capture',jobId:'job'}).ok);
 assert(c.request({type:'get-full-page-capture-state'}).state.running,'must stay locked until cleanup finishes');
 releaseBegin({ok:true,mode:'debugger'});await flush();
 assert(!c.request({type:'get-full-page-capture-state'}).state.running);
 assert.deepStrictEqual(c.scrolls,[[11,321]]);
 assert.strictEqual(c.style.scrollBehavior,'smooth');assert.strictEqual(c.style.overflow,'clip');
 assert(c.messages.some(m=>m.type==='end-full-page-capture-session'));
 assert(c.messages.some(m=>m.diagnostic?.details?.event==='capture-cancelled'));
 assert(!c.messages.some(m=>m.diagnostic?.details?.event==='capture-error'));
 assert(!c.messages.some(m=>m.type==='capture-full-page-segment'||m.type==='begin-full-page-download'));
 assert(!c.request({type:'cancel-full-page-capture',jobId:'job'}).ok);
 console.log('PASS: actual job cancellation waits for cleanup, releases debugger and restores original window/styles');
 // Waiting for source tab and quota backoff must wake immediately, with no subsequent retry.
 for(const reason of ['[CAPTURE_WAITING_FOR_SOURCE_TAB]','MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND']) {
  let attempts=0;const w=content(()=>({ok:false,message:reason}));
  w.ctx.testAPI.setState({jobId:'wait',running:true,cancelling:false});
  const work=w.ctx.testAPI.captureSegmentWithRetry('wait',1,{format:'png'},'test');
  const outcome=work.catch(e=>e);await flush();
  attempts=w.messages.filter(m=>m.type==='capture-full-page-segment').length;
  const before=Date.now();w.request({type:'cancel-full-page-capture',jobId:'wait'});
  const error=await outcome;assert.strictEqual(error.name,'CaptureCancelled');assert(Date.now()-before<500);
  assert.strictEqual(w.messages.filter(m=>m.type==='capture-full-page-segment').length,attempts);
 }
 console.log('PASS: foreground wait and quota retry interrupted without another screenshot');
 // A pending screenshot response must be discarded when cancellation wins.
 let resolveFrame;const f=content(m=>m.type==='capture-full-page-segment'?new Promise(r=>resolveFrame=r):{ok:true});
 f.ctx.testAPI.setState({jobId:'frame',running:true,cancelling:false});
 const frame=f.ctx.testAPI.captureSegmentWithRetry('frame',1,{},'frame').catch(e=>e);
 f.request({type:'cancel-full-page-capture',jobId:'frame'});resolveFrame({ok:true,dataUrl:'data:image/png;base64,AA=='});
 assert.strictEqual((await frame).name,'CaptureCancelled');
 // Cancel between transfer chunks: abort buffer, never issue finish/download.
 let t;t=content(m=>{if(m.type==='append-full-page-download')t.request({type:'cancel-full-page-capture',jobId:'transfer'});return {ok:true};});
 t.ctx.testAPI.setState({jobId:'transfer',running:true,cancelling:false});
 await assert.rejects(t.ctx.testAPI.transferImageForDownload('transfer-1','test.png','x'.repeat(600000)),{name:'CaptureCancelled'});
 assert(t.messages.some(m=>m.type==='abort-full-page-download'));
 assert(!t.messages.some(m=>m.type==='finish-full-page-download'));
 console.log('PASS: cancelled frame discarded; transfer aborts buffered image without initiating download');
 let hidden=false;const visibility=[];
 const painted=content(m=>{if(m.type==='capture-full-page-segment')assert(hidden,'cancel controls must be absent from captured frame');return {ok:true,dataUrl:'data:image/png;base64,AA=='};});
 painted.ctx.testAPI.setState({jobId:'paint',running:true,cancelling:false});
 painted.ctx.testAPI.setControls({hide(){hidden=true;visibility.push('hide');},show(){hidden=false;visibility.push('show');},update(){}});
 await painted.ctx.testAPI.captureSegmentWithRetry('paint',1,{},'paint');
 assert.deepStrictEqual(visibility,['hide','show']);assert(!hidden);
 console.log('PASS: actual frame request hides source cancellation UI then restores it');

 // Full worker router: reopening popup resolves live source, cancellation clears buffers and blocks late work.
 let listener,downloads=0;const saved={},bgMessages=[];
 const b={console:{...console,error(){}},setTimeout,clearTimeout,importScripts(){},chrome:{
  debugger:{onDetach:{addListener(){}}},
  storage:{local:{get:async defaults=>({...defaults,...saved}),set:async values=>Object.assign(saved,values)}},
  tabs:{sendMessage:async(tabId,m)=>{bgMessages.push({tabId,...m});return {ok:true,state:{jobId:m.jobId,running:true,cancelling:m.type.startsWith('cancel')}};}},
  runtime:{onMessage:{addListener:f=>listener ||= f},sendMessage:async()=>({}),lastError:null},
  downloads:{download:(_o,cb)=>{downloads++;cb(1);},cancel:async()=>{}}}};
 vm.createContext(b);vm.runInContext(fs.readFileSync(path.join(root,'background.js'),'utf8'),b);
 const request=(m,sender={})=>new Promise(resolve=>{assert(listener(m,sender,resolve));});
 const sender={tab:{id:7,windowId:1}};
 await request({type:'full-page-capture-progress',jobId:'worker',captureState:{jobId:'worker',running:true,cancelling:false}},sender);
 assert.strictEqual((await request({type:'get-full-page-capture-state'})).state.tabId,7);
 assert((await request({type:'begin-full-page-download',jobId:'worker-1',captureJobId:'worker',filename:'x.png'},sender)).ok);
 assert((await request({type:'append-full-page-download',jobId:'worker-1',chunk:'data:image/png;base64,AA=='},sender)).ok);
 assert((await request({type:'cancel-full-page-capture',jobId:'worker'})).ok);
 assert(!(await request({type:'finish-full-page-download',jobId:'worker-1'},sender)).ok);
 assert(!(await request({type:'begin-full-page-download',jobId:'worker-2',captureJobId:'worker',filename:'x.png'},sender)).ok);
 assert(!(await request({type:'capture-full-page-segment',jobId:'worker'},sender)).ok);
 assert(!(await request({type:'scroll-capture-by-wheel',jobId:'worker'},sender)).ok);
 assert.strictEqual(downloads,0);
 assert(bgMessages.some(m=>m.type==='cancel-full-page-capture'&&m.tabId===7));
 console.log('PASS: popup reopen retrieves original job; background rejects late segments, wheel events and downloads');
 // A frame already queued by the rate limiter must not reach the browser after cancellation.
 let visibleCalls=0;
 b.chrome.tabs.captureVisibleTab=(_id,_options,cb)=>{visibleCalls++;cb('data:image/png;base64,AA==');};
 await request({type:'full-page-capture-progress',captureState:{jobId:'queued',running:true,cancelling:false}},sender);
 const queued=vm.runInContext('visibleCaptureStartedAt.set(1,Date.now()); captureVisibleTabCompat(1,{format:"png"},"queued")',b).catch(e=>e);
 await flush();await request({type:'cancel-full-page-capture',jobId:'queued'});
 assert((await queued).message.includes('取消'));assert.strictEqual(visibleCalls,0);
 // If cancellation arrives after downloads.download was called, cancel its returned ID too.
 let downloadCallback;const cancelledDownloads=[];
 b.chrome.downloads.download=(_o,cb)=>{downloadCallback=cb;};
 b.chrome.downloads.cancel=async id=>cancelledDownloads.push(id);
 await request({type:'full-page-capture-progress',captureState:{jobId:'race',running:true,cancelling:false}},sender);
 await request({type:'begin-full-page-download',jobId:'race-1',captureJobId:'race',filename:'race.png'},sender);
 await request({type:'append-full-page-download',jobId:'race-1',chunk:'data:image/png;base64,AA=='},sender);
 const finishing=request({type:'finish-full-page-download',jobId:'race-1'},sender);
 await flush();assert(downloadCallback);await request({type:'cancel-full-page-capture',jobId:'race'});
 downloadCallback(88);assert(!(await finishing).ok);assert.deepStrictEqual(cancelledDownloads,[88]);
 console.log('PASS: queued frame suppressed and in-flight download callback cancelled');

 // Actual popup state/button code: cancel survives normal busy state, old responses cannot revive a completed job.
 const popup=fs.readFileSync(path.join(root,'popup.js'),'utf8'),elements={};let queryResolve,cancelResolve;
 function el(id){return elements[id]||(elements[id]={id,disabled:false,textContent:'',hidden:false,
  classList:{toggle(_name,value){elements[id].hidden=value;}},addEventListener(_event,handler){this.click=handler;}});}
 const ui={setInterval:()=>0,$:el,setStatus(){},document:{querySelectorAll:()=>Object.values(elements)},chrome:{runtime:{sendMessage:m=>new Promise(r=>{if(m.type==='get-full-page-capture-state')queryResolve=r;else cancelResolve=r;})}}};
 vm.createContext(ui);vm.runInContext(popup.slice(popup.indexOf('let activeCaptureState ='),popup.indexOf('function setStatus(')),ui);
 queryResolve({ok:true,state:{jobId:'reopen',running:true,cancelling:false}});await flush();
 assert(!el('cancel-capture').hidden);assert(!el('cancel-capture').disabled);
 vm.runInContext('setBusy(true)',ui);assert(!el('cancel-capture').disabled);assert(el('capture-full').disabled);
 const click=el('cancel-capture').click();assert(el('cancel-capture').disabled);
 vm.runInContext('showCaptureState({jobId:"reopen",running:false,cancelling:true})',ui);
 cancelResolve({ok:true,state:{jobId:'reopen',running:true,cancelling:true}});await click;
 assert(el('cancel-capture').hidden,'late cancel response must not revive a completed job');
 console.log('PASS: reopened popup cancel button, busy exemption, terminal-state race');
})().catch(e=>{console.error(e);process.exitCode=1;});
