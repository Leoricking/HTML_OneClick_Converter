const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const source=fs.readFileSync(path.join(__dirname,'../capture.js'),'utf8');
const start=source.indexOf('      const bottomGap = height - outputCoveredCss;');
const end=source.indexOf('      if (outputCoveredCss < height - 2)',start);
const block=source.slice(start,end);
async function run(maxY,imageHeight=1923) {
 const calls=[],draws=[],events=[];let removed=false,appended=false;
 const ctx={modalScope:null,height:5477,outputCoveredCss:5468.444661458333,activeScrollerIsReversed:false,
  activeScroller:null,document:{createElement:()=>({style:{},setAttribute(){},remove(){removed=true}})},
  body:{appendChild(){appended=true}},viewportHeight:854,viewportWidth:1672,
  getMaxScrollY:()=>maxY,scrollToAndWait:async y=>{calls.push(y);if(y>maxY)throw Error('unreachable scroll');return y;},
  scrollbarPaint:{refresh(){}},captureSegmentWithRetry:async()=>({dataUrl:'native'}),loadImage:async()=>({width:3762,height:imageHeight,close(){}}),
  captureRect:{left:0,top:0,width:1672,height:854},bottomGutterCss:9,
  chatGPTContentCapture:false,mediaRailWidth:0,jobId:'logged-tail',windowId:1,segmentCaptureOptions:{format:'png'},
  drawAcrossParts:(...args)=>draws.push(args),sendProgress:(...args)=>events.push(args[4])};
 vm.createContext(ctx);
 let error;try{await vm.runInContext('(async()=>{'+block+'})()',ctx);}catch(e){error=e;}
 return {ctx,calls,draws,events,error,removed,appended};
}
(async()=>{
 const result=await run(5043);
 assert.ifError(result.error);assert.deepStrictEqual(result.calls,[5043]);
 assert(result.appended&&result.removed);
 assert.strictEqual(result.ctx.outputCoveredCss,5477);
 assert.strictEqual(result.draws.length,1);
 const d=result.draws[0],scale=2.25;
 assert(Math.abs(d[2]-(5468.444661458333-5043)*scale)<1e-7);
 assert(Math.abs(d[4]-(5477-5468.444661458333)*scale)<1e-7);
 assert(d[2]+d[4]<=1923-Math.ceil(9*scale)+1,'all source pixels must exist');
 assert.strictEqual(d[6],5468.444661458333);
 assert.strictEqual(d[6]+d[8],5477,'append exactly the missing rows without overlap or truncation');
 assert(result.events.some(e=>e?.event==='capture-tail-geometry'&&e.tailTargetY===5043));
 const enough=await run(6000);assert.ifError(enough.error);assert.strictEqual(enough.calls[0],5468.444661458333);
 const insufficient=await run(4623);
 assert(insufficient.error?.message.includes('影格覆蓋不足'));
 assert.strictEqual(insufficient.draws.length,0,'an uncovered tail must still be rejected');
 assert.strictEqual(insufficient.ctx.outputCoveredCss,5468.444661458333);
 console.log('PASS: logged 9px tail captured at reachable max 5043; sufficient range retained; uncovered pixels still rejected');
})().catch(e=>{console.error(e);process.exitCode=1});
