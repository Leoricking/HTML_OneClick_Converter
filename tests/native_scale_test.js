const fs=require("fs"),vm=require("vm"),assert=require("assert");
const src=fs.readFileSync(require("path").join(__dirname,"../capture.js"),"utf8");
const c={chrome:{runtime:{onMessage:{addListener(){}}}}};
const cases=[
 {w:1842,h:797,vw:1228,rect:{left:0,top:0,width:1228,height:562},sx:1.5,sy:1.5,visible:797/1.5},
 {w:3762,h:1877,vw:1433.142857142857,rect:{left:0,top:0,width:1433.142857142857,height:731},sx:2.625,sy:2.625,visible:1877/2.625},
 {w:3360,h:1680,vw:1680,rect:{left:260,top:50,width:1400,height:780},sx:2,sy:2,visible:780}
];
for(const t of cases){
 c.t=t;
 const r=vm.runInNewContext(src+"\nmapNativeCaptureRect(t.rect,t.w,t.h,t.vw)",c);
 assert(Math.abs(r.scaleX-t.sx)<0.001);
 assert.strictEqual(r.scaleX,r.scaleY);
 assert(Math.abs(r.height/r.scaleY-t.visible)<0.01);
 // Equal horizontal/vertical scale preserves glyph and square aspect ratios.
 assert.strictEqual(40*r.scaleX,40*r.scaleY);
}
console.log("PASS: supplied frame sizes use isotropic sampling, cropped frames never count unseen rows, conversation crop remains exact");
