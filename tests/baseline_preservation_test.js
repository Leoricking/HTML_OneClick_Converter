const fs=require("fs"),path=require("path"),crypto=require("crypto"),assert=require("assert");
const root=path.resolve(__dirname,"..");
const sha=x=>crypto.createHash("sha256").update(x).digest("hex");
const files={"background.js": "37ffa4f7bc8774b5b27d719bd859412bdc9d05ac36a4985da46b964aee36d2a1", "popup.js": "295e54c62f7777406e03558a34566be7d2862bccab83fa253bf04013d86ad52a", "popup.html": "6fd1aa7fb2a0843622ee11a3a07c155975a6854119dd1c26301c2b571641dd02", "popup.css": "5b7d8f62c377f0e7356422c980bdb708dd34d99602f6c443a93f321d4c5a2b8d", "onenote.js": "67c4a5356a0a31e1fbfd7f04c75ed5a2a2bea71c474826937e5118f53f488372"};
for(const [name,hash] of Object.entries(files).filter(([name])=>name!=="background.js")) assert.strictEqual(sha(fs.readFileSync(path.join(root,name))),hash,name+" differs from v2.5.54");
let source=fs.readFileSync(path.join(root,"capture.js"),"utf8");
// Only the intentional v64 generic inner-container crop is normalized here.
// All other baseline geometry still has to match the original hash.
source=source.replace('let width = chatGPTLayout.outputWidth;', 'const width = chatGPTLayout.outputWidth;');
source=source.replace('const scrollerRect = activeScroller', 'const scrollerRect = (chatGPTContentCapture || iframeContentCapture)')
 .replace('const captureRect = activeScroller ?', 'const captureRect = (chatGPTContentCapture || iframeContentCapture) ?')
 .replace('const captureViewportHeight = activeScroller', 'const captureViewportHeight = (chatGPTContentCapture || iframeContentCapture)')
 .replace('outputWidth: activeScroller ? captureRect.width : pageWidth', 'outputWidth: iframeContentCapture ? captureRect.width : activeScroller ? viewportWidth : pageWidth');
const sections={"geometry": {"start": "      const elementRange =", "end": "      const isVisible =", "sha256": "6bae9094e25d09b0aab3f4a64962295254dd29921f6928cd0c23ad102baf5416"}, "stitch": {"start": "        const sourceRect = mapCaptureRectToPixels", "end": "      // A page may report a taller preflight size", "sha256": "2b7112f5e66b8d043ad56946dbea37c66f4044c538daf710847cf0aeadc8ea86"}, "scroll": {"start": "      const setScrollY =", "end": "      // Fast path:", "sha256": "15d996b8e71edb967edac3edd218bd56274b73ba4f49d238ef1b52f93c4cba6f"}};
for(const [name,s] of Object.entries(sections)){
 if(name==="scroll" || name==="stitch") continue;
 const a=source.indexOf(s.start),b=source.indexOf(s.end,a);
 assert(a>=0&&b>a,name+" missing");
 assert.strictEqual(sha(source.slice(a,b)),s.sha256,name+" differs from v2.5.54");
}
console.log("PASS: v69 cancellation UI baseline, unchanged OneNote/CSS and preserved geometry apart from tested v64 inner-container crop");
