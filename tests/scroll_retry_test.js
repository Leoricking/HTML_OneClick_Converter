const fs = require("fs");
const vm = require("vm");
const assert = require("assert");
const source = fs.readFileSync(require("path").join(__dirname, "../capture.js"), "utf8");
const start = source.indexOf("      const scrollToAndWait = async (value)");
const end = source.indexOf("      // Fast path:", start);
const loop = source.slice(start, end);
(async () => {
  for (const scenario of [
    {name:"logged 6261 overshoot", previous:5870,target:6261.333333333333,initial:6366.66650390625,factor:1},
    {name:"logged overshoot", previous:6448,target:6827,initial:6933.33349609375,factor:1},
    {name:"partial downward",previous:0,target:125,initial:0,factor:0.7},
    {name:"backward positioning",previous:7000,target:6827,initial:6933.33349609375,factor:1},
    {name:"small remainder",previous:6448,target:6827,initial:6817,factor:1},
    {name:"already reached",previous:6448,target:6827,initial:6827,factor:1}
  ]) {
    const context = {chrome:{runtime:{onMessage:{addListener(){}}}},console,scenario};
    const result = await vm.runInNewContext(source + `
(async()=>{
 const modalScope=null;
 let position=scenario.previous, clock=0, activeScroller=null, activeScrollerIsReversed=false;
 const events=[],deltas=[];
 const window={get scrollY(){return position;},scrollTo(){position=scenario.initial;}};
 const document={scrollingElement:{get scrollTop(){return position;}}};
 const performance={now:()=>clock},sleep=async(ms)=>{clock+=ms;};
 const getScrollY=()=>position,getMaxScrollY=()=>8144,setScrollY=(v)=>{position=v;};
 const backgroundMode="debugger",captureScrollInputPoint=null,viewportWidth=1200,viewportHeight=542,jobId="test";
 const scrollProbeDiagnostics="fixture",collectLiveCaptureScrollers=()=>[],describeScroller=()=>({});
 const sendProgress=(_j,_p,_s,_t,detail)=>events.push(detail);
 chrome.runtime.sendMessage=async(msg)=>{
  const error=scenario.target-position;
  if(msg.deltaY*error<=0 || Math.abs(msg.deltaY)>Math.abs(error)+0.001)
    throw Error("Correction moves away from target or exceeds remaining distance");
  deltas.push(msg.deltaY);position+=msg.deltaY*scenario.factor;return {ok:true};
 };
 ${loop}
 const actual=await scrollToAndWait(scenario.target);
 return {actual,deltas,events,clock};
})()`,context);
    assert(Math.abs(result.actual-scenario.target)<=64, scenario.name);
    assert(result.clock<5000, scenario.name+" timed out");
    assert(result.deltas.length<=6);
    if(scenario.name==="logged overshoot" || scenario.name==="logged 6261 overshoot") {
      assert(result.deltas[0]<0);
      assert(Math.abs(result.actual-scenario.target)<0.001);
    }
    if(scenario.name==="small remainder") assert.strictEqual(result.deltas.length,0);
    if(scenario.name==="already reached") assert.strictEqual(result.deltas.length,0);
    console.log("PASS:",scenario.name);
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
