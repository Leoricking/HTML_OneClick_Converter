const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const src=fs.readFileSync(path.join(__dirname,'../capture.js'),'utf8');
const c={chrome:{runtime:{onMessage:{addListener(){}}}}};vm.createContext(c);vm.runInContext(src,c);
const main={getBoundingClientRect:()=>({left:0,right:1433,top:52,bottom:731}),scrollHeight:5508,clientHeight:679};
const nested={parentElement:main,scrollHeight:2451,clientHeight:488};
const text={parentElement:main,scrollHeight:20,clientHeight:20};
const doc={defaultView:{getComputedStyle:n=>({overflowY:n===nested?'auto':'visible'})},elementFromPoint:x=>x>=937?nested:text};
const point=c.getCaptureScrollProbePoint(main,doc,1433,731);
assert(point.x<937,'probe must not hit the logged right-side nested scroller');
// If the center lies in a nested pane, search another column inside main.
doc.elementFromPoint=x=>x>500?nested:text;
assert(c.getCaptureScrollProbePoint(main,doc,1433,731).x<500);
const crop=c.mapNativeCaptureRect({left:0,top:52,width:1433,height:679},3762,1877,1433,0);
assert.strictEqual(crop.scaleX,crop.scaleY);
assert(crop.y>0,'exclude the fixed top bar from every content tile');
assert(crop.height/crop.scaleY<679,'short physical frames must not be stretched');
// Execute the real tail branch with the dimensions reported in the log.
const block=src.slice(src.indexOf('      const bottomGap = height - outputCoveredCss;'),src.indexOf('      if (outputCoveredCss < height - 2)'));
let appended=false,removed=false,draw;
Object.assign(c,{modalScope:null,height:2694,outputCoveredCss:2677.6429683476417,activeScrollerIsReversed:false,scrollbarPaint:{refresh(){}},
 activeScroller:{appendChild(){appended=true}},document:{createElement(){return {setAttribute(){},style:{},remove(){removed=true}}}},
 viewportHeight:731,viewportWidth:1433,body:{},tailSpacer:null,jobId:'test',windowId:1,segmentCaptureOptions:{format:'png'},
 getMaxScrollY:()=>3000,scrollToAndWait:async y=>y,captureSegmentWithRetry:async()=>({dataUrl:'test'}),loadImage:async()=>({width:3762,height:1877}),
 captureRect:{left:0,top:152,width:376,height:488},bottomGutterCss:0,chatGPTContentCapture:false,mediaRailWidth:0,
 drawAcrossParts:(...args)=>{draw=args},sendProgress(){}});
(async()=>{
 await vm.runInContext('(async()=>{'+block+'})()',c);
 assert(appended&&removed,'temporary space must be added to and removed from the active scroller');
 assert.strictEqual(c.outputCoveredCss,2694);
 assert.strictEqual(draw[6],2677.6429683476417);
 assert(draw[2]>0&&draw[2]+draw[4]<1877,'tail must sample inside the inset native frame');
 console.log('PASS: logged nested-pane misrouting avoided, inset crop preserves scale, actual tail branch fills logged 16px gap');
})().catch(e=>{console.error(e);process.exitCode=1});
