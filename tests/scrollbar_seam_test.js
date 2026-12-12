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
const hashes={"background.js": "37ffa4f7bc8774b5b27d719bd859412bdc9d05ac36a4985da46b964aee36d2a1", "popup.js": "295e54c62f7777406e03558a34566be7d2862bccab83fa253bf04013d86ad52a", "popup.html": "6fd1aa7fb2a0843622ee11a3a07c155975a6854119dd1c26301c2b571641dd02", "popup.css": "5b7d8f62c377f0e7356422c980bdb708dd34d99602f6c443a93f321d4c5a2b8d", "onenote.js": "67c4a5356a0a31e1fbfd7f04c75ed5a2a2bea71c474826937e5118f53f488372"};
for(const [name,hash] of Object.entries(hashes)) {
 assert.strictEqual(require('crypto').createHash('sha256').update(fs.readFileSync(path.join(__dirname,'..',name))).digest('hex'),hash,name+' changed unexpectedly');
}
console.log('PASS: scrollbar rows excluded, overlap covers every article row once, native scale and unrelated functions preserved');
