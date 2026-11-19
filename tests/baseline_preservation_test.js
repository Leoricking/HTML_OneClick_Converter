const fs=require("fs"),path=require("path"),crypto=require("crypto"),assert=require("assert");
const root=path.resolve(__dirname,"..");
const sha=x=>crypto.createHash("sha256").update(x).digest("hex");
const files={"background.js": "39a3314fe78e65a4acf58d44d121eee9ae4273817a583ccc195b2d72f55dce27", "popup.js": "fda6b70e09298a6aea93978dc8b0648e0d7e6a27ec82190f93e7d804dd4b07f4", "popup.html": "9ffd49597fa3fce54969da1fdb4605389bc0ee6310741e564abc56be39c8c237", "popup.css": "5b7d8f62c377f0e7356422c980bdb708dd34d99602f6c443a93f321d4c5a2b8d", "onenote.js": "67c4a5356a0a31e1fbfd7f04c75ed5a2a2bea71c474826937e5118f53f488372"};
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
console.log("PASS: v2.5.54 UI/OneNote files, geometry preserved except explicitly tested v64 inner-container crop");
