const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const src=fs.readFileSync(path.join(__dirname,'../capture.js'),'utf8');
const c={chrome:{runtime:{onMessage:{addListener(){}}}}};vm.createContext(c);vm.runInContext(src,c);
const rect={left:937,top:152,width:376,height:488};
let candidates=[];
const scroller={contains:el=>el.inside===true,closest:()=>null};
const doc={querySelectorAll:()=>candidates,defaultView:{getComputedStyle:el=>({display:'block',visibility:el.hidden?'hidden':'visible',opacity:'1'})}};
const image={complete:true,getBoundingClientRect:()=>({left:86,right:706,top:0,bottom:715})};
candidates=[image];
const rail=c.getLinkedInMediaRail('www.linkedin.com',scroller,rect,doc,1433,731);
assert(rail);assert.strictEqual(rail.width,937);
assert.strictEqual(c.getLinkedInMediaRail('docs.nvidia.com',scroller,rect,doc,1433,731),null);
assert.strictEqual(c.getLinkedInMediaRail('www.linkedin.com',scroller,{...rect,left:0},doc,1433,731),null);
candidates=[{...image,inside:true}];assert.strictEqual(c.getLinkedInMediaRail('www.linkedin.com',scroller,rect,doc,1433,731),null);
candidates=[{...image,hidden:true}];assert.strictEqual(c.getLinkedInMediaRail('www.linkedin.com',scroller,rect,doc,1433,731),null);
candidates=[{complete:true,getBoundingClientRect:()=>({left:10,right:50,top:0,bottom:40})}];
assert.strictEqual(c.getLinkedInMediaRail('www.linkedin.com',scroller,rect,doc,1433,731),null,'avatars must not trigger media layout');
// Run the actual composition block at 175% / DPR 2.625, including the
// physically short native frame from the previous log.
const start=src.indexOf('        if (mediaRail && i === 0)');
const end=src.indexOf('        drawAcrossParts(image, sourcePixelLeft',start);
const block=src.slice(start,end);
const draws=[];
Object.assign(c,{mediaRail:rail,mediaRailWidth:937,image:{width:3762,height:1877},viewportWidth:1433,
 bottomGutterCss:0,chatGPTContentCapture:false,drawAcrossParts:(...args)=>draws.push(args),sendProgress(){},jobId:'test'});
for(const i of [0,1,2]) {
 c.i=i;
 const offset=vm.runInContext('{'+block+' mainDestinationX;}',c);
 assert.strictEqual(offset,937,'article must keep its original horizontal position');
}
assert.strictEqual(draws.length,1,'static image must appear only once');
const draw=draws[0],scale=3762/1433;
assert(Math.abs(draw[3]/draw[7]-scale)<0.002,'left image scale must match native text sampling');
assert.strictEqual(draw[8],1877/scale,'do not vertically stretch the left picture');
console.log('PASS: LinkedIn media retained once beside article at native scale; avatars, hidden images and other sites excluded');
