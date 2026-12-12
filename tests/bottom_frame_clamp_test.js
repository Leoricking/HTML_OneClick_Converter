const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert');
const source=fs.readFileSync(process.env.CAPTURE_SOURCE||path.join(__dirname,'../capture.js'),'utf8');
const begin=source.indexOf('      let outputCoveredCss = 0;');
const end=source.indexOf('      // A page may report a taller preflight size',begin);
const loop=source.slice(begin,end);
async function replay(grow=false) {
 const c={chrome:{runtime:{onMessage:{addListener(){}}}},console,grow};vm.createContext(c);
 return vm.runInContext(source+`\n(async()=>{
 let height=5444,outputWidth=3741,outputHeight=14214,bottomClampPx=0,position=0;
 let maxY=4683,frames=0,closed=0;
 const events=[],draws=[],root={scrollHeight:5385,clientHeight:732},body={scrollHeight:5415};
 const viewportWidth=1433,viewportHeight=732,dpr=2.625,captureRect={left:0,top:0,width:1425,height:732};
 const modalScope=null;
 const activeScroller=null,activeScrollerIsReversed=false,captureViewportHeight=732,captureStepStride=512;
 const uniqueSteps=Array(11).fill(0),fastStaticStride=true,jobId='104-log',windowId=1;
 const imageOptions={label:'JPG'},segmentCaptureOptions={format:'png'},repeatedFixedUi=[],repeatedFixedUiOriginals=[];
 let repeatedFixedUiFiltered=false;
 const getMaxScrollY=()=>maxY,getScrollY=()=>position;
 const expandCaptureHeight=h=>{height=Math.max(height,h);};
 const scrollToAndWait=async y=>{
  position=Math.min(Math.round(y),grow&&frames>=11?maxY:4652.9521484375);
  if(y>=maxY&&y-position>3&&y-position<=64)bottomClampPx=Math.max(bottomClampPx,y-position);
  return position;
 };
 const sleep=async()=>{},sendProgress=(_j,_p,_s,_t,detail)=>{if(detail)events.push(detail);};
 const document={querySelectorAll:()=>[]},isVisible=()=>false,getComputedStyle=()=>({}),scrollbarPaint={refresh(){}};
 const captureSegmentWithRetry=async()=>{frames++;return {dataUrl:'frame'};};
 const loadImage=async()=>({width:3762,height:1923,close(){closed++;}});
 const chatGPTContentCapture=false,mediaRail=null,mediaRailWidth=0,bottomGutterCss=0;
 const drawAcrossParts=(...args)=>draws.push(args),flushCompleteParts=async()=>{
  if(grow&&frames===11){maxY=5200;root.scrollHeight=5932;body.scrollHeight=5932;}
 };
 ${loop}
 return {frames,closed,height,outputCoveredCss,events,draws,bottomClampPx,position,maxY,
  canTrim:canTrimCaptureTail(height,position+captureViewportHeight,outputCoveredCss,position,maxY,bottomClampPx)};
})()`,c);
}
(async()=>{
 const result=await replay();assert.strictEqual(result.frames,11);assert.strictEqual(result.closed,11);
 assert(Math.abs(result.outputCoveredCss-5385.069639133938)<1e-8);
 assert(Math.abs(result.bottomClampPx-30.0478515625)<1e-8);
 assert(result.canTrim,'verified live tail should pass existing tail reconciliation');
 assert(result.events.some(e=>e.event==='capture-bottom-frame-covered'));
 assert(result.draws.every(d=>d[4]>0),'every drawn rectangle must contain pixels');
 const next=await replay(true);assert(next.frames>11,'actual new content must not be mistaken for a clamped tail');
 assert(next.outputCoveredCss>result.outputCoveredCss);
 const checks=vm.runInNewContext(source+`\n({
  noClamp:hasCoveredBottomFrame(4652.9521484375,4683,5385.069639133938,732.117490696438,2.625),
  missingRows:hasCoveredBottomFrame(4652.9521484375,4683,5300,732.117490696438,2.625,30.0478515625),
  staleClamp:hasCoveredBottomFrame(4652.9521484375,5000,5385.069639133938,732.117490696438,2.625,30.0478515625),
  unbounded:hasCoveredBottomFrame(4600,4683,5332,732,2.625,83),
  tinyOverlap:isCoveredClampedTail(732.1174906964379,732.117490696438,5385.069639133938,4652.9521484375,4683,30.0478515625),
  realPixel:isCoveredClampedTail(731,732.117490696438,5385.069639133938,4652.9521484375,4683,30.0478515625)
 })`,{chrome:{runtime:{onMessage:{addListener(){}}}}});
 assert.strictEqual(checks.noClamp,false);assert.strictEqual(checks.missingRows,false);assert.strictEqual(checks.staleClamp,false);
 assert.strictEqual(checks.unbounded,false);assert.strictEqual(checks.tinyOverlap,true);assert.strictEqual(checks.realPixel,false);
 console.log('PASS: supplied 104 production-loop replay finishes in 11 frames; real growth continues; missing pixels/stale clamp rejected; floating overlap handled');
})().catch(e=>{console.error(e);process.exitCode=1;});
