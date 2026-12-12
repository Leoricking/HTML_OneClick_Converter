// v75: source-frame conditional routing/crop and explicit frameId 0 for regular page start.
// v74 popup.html change: help text for the existing scroll-region button only; CSS/handlers unchanged.
const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const src=fs.readFileSync(path.join(__dirname,'../capture.js'),'utf8');
const context={chrome:{runtime:{onMessage:{addListener(){}}}}};
vm.createContext(context);vm.runInContext(src,context);
// Synthetic native frames: last 16 CSS px are a horizontal scrollbar.
// Every other row identifies its article coordinate. No scrollbar sentinel
// may enter the output, and every article row must appear exactly once.
for(const scale of [1,1.5,2.625,3]) {
  const vw=800,vh=600,gutter=16,total=2100,stride=400;
  let covered=0;const output=[];
  while(covered<total) {
    const y=covered===0?0:Math.min(Math.max(0,covered-(vh-gutter)+stride),total-(vh-gutter));
    const r=context.mapNativeCaptureRect({left:0,top:0,width:vw,height:vh},vw*scale,vh*scale,vw,gutter);
    assert.strictEqual(r.scaleX,r.scaleY);
    assert(r.height <= (vh-gutter)*scale);
    const start=covered-y;
    const end=Math.min(Math.floor(r.height/scale),total-y);
    assert(end>start,'overlap must advance the frontier');
    for(let row=start;row<end;row++) {assert(row<vh-gutter);output.push(y+row);}
    covered=y+end;
  }
  assert.deepStrictEqual(output,Array.from({length:total},(_,i)=>i));
  // A physically shorter frame also loses the gutter, never stretches it.
  const short=context.mapNativeCaptureRect({left:0,top:0,width:vw,height:vh},vw*scale,590*scale,vw,gutter);
  assert(short.height<=574*scale);
}
const hashes={"background.js": "a9ea712f8a68df5a20e34f42ed2d60c4830a475469fcb9bde718a7547b78aa53", "popup.js": "2af7d382e33115f41399554cb8f042fd9197a140b356682c265934dd9e7aadf5", "popup.html": "5f8968f4c40c4719be095e6f3940d0f2c5c22875d63244a74d2a3c14afedeb1a", "popup.css": "c6b2df7481525a1cfea09b38570d47a0fa1868ce919b2afaed5bfd751a06e18a", "onenote.js": "67c4a5356a0a31e1fbfd7f04c75ed5a2a2bea71c474826937e5118f53f488372"};
for(const [name,hash] of Object.entries(hashes)) {
 assert.strictEqual(require('crypto').createHash('sha256').update(fs.readFileSync(path.join(__dirname,'..',name))).digest('hex'),hash,name+' changed unexpectedly');
}
console.log('PASS: scrollbar rows excluded, overlap covers every article row once, native scale and unrelated functions preserved');
