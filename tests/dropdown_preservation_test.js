// v75: optional iframe route extends the worker; native dropdown implementation is unchanged.
// v74 intentional capture changes: stationary iframe document viewport, frame border offsets/occlusion, frame Esc and modal wheel point. Geometry/stitching gates remain in the functional tests.
const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert');
const root=path.resolve(__dirname,'..'),read=n=>fs.readFileSync(path.join(root,n)),sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const expected={"capture.js": "a18592e13ff25d023d9e1e6c11e4dd7d9085c730392690e3207c7f3901842586", "popup.css": "c6b2df7481525a1cfea09b38570d47a0fa1868ce919b2afaed5bfd751a06e18a", "onenote.js": "67c4a5356a0a31e1fbfd7f04c75ed5a2a2bea71c474826937e5118f53f488372"};
for(const [name,hash] of Object.entries(expected))assert.strictEqual(sha(read(name)),hash,name+' changed');
const background=read('background.js').toString(),marker='\n// Native dropdown preview is independent of the existing page screenshot job.';
assert.strictEqual(sha(background.slice(0,background.indexOf(marker))),"f49c8f3e08cb67dd168075018fad5ec10ac0069fa8d76b9904b4944a54398809");
console.log('PASS: v75 authorized-frame source baseline, preserved OneNote and original background router');
