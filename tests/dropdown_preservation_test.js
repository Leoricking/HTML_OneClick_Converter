const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert');
const root=path.resolve(__dirname,'..'),read=n=>fs.readFileSync(path.join(root,n)),sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const expected={"capture.js": "897264f51132328b337e90752243620a93cbda037ad4fbf0212eb8f40fd2067f", "popup.css": "5b7d8f62c377f0e7356422c980bdb708dd34d99602f6c443a93f321d4c5a2b8d", "onenote.js": "67c4a5356a0a31e1fbfd7f04c75ed5a2a2bea71c474826937e5118f53f488372"};
for(const [name,hash] of Object.entries(expected))assert.strictEqual(sha(read(name)),hash,name+' changed');
const background=read('background.js').toString(),marker='\n// Native dropdown preview is independent of the existing page screenshot job.';
assert.strictEqual(sha(background.slice(0,background.indexOf(marker))),"fbe6077bdf4e49c437ff4b305d817f9295874cbc1764ff7fc140ee1a60613637");
console.log('PASS: existing full-page capture, scrollbar CSS, OneNote and original background router are byte-identical to v2.5.70');
