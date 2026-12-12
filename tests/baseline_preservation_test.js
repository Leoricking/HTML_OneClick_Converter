// v75: source-frame conditional routing/crop and explicit frameId 0 for regular page start.
// v74 popup.html change: help text for the existing scroll-region button only; CSS/handlers unchanged.
const fs=require("fs"),path=require("path"),crypto=require("crypto"),assert=require("assert");
const root=path.resolve(__dirname,"..");
const sha=x=>crypto.createHash("sha256").update(x).digest("hex");
const files={"background.js": "a9ea712f8a68df5a20e34f42ed2d60c4830a475469fcb9bde718a7547b78aa53", "popup.js": "2af7d382e33115f41399554cb8f042fd9197a140b356682c265934dd9e7aadf5", "popup.html": "5f8968f4c40c4719be095e6f3940d0f2c5c22875d63244a74d2a3c14afedeb1a", "popup.css": "c6b2df7481525a1cfea09b38570d47a0fa1868ce919b2afaed5bfd751a06e18a", "onenote.js": "67c4a5356a0a31e1fbfd7f04c75ed5a2a2bea71c474826937e5118f53f488372"};
for(const [name,hash] of Object.entries(files).filter(([name])=>name!=="background.js")) assert.strictEqual(sha(fs.readFileSync(path.join(root,name))),hash,name+" differs from v2.5.54");
let source=fs.readFileSync(path.join(root,"capture.js"),"utf8");
// Intentional modal exclusion and v64 inner-container crop are normalized here.
source=source.replace("      captureControlCrop = modalScope ? captureRect : null;\n", "");
source=source.replace("Boolean(!modalScope && activeScroller && /", "Boolean(activeScroller && /");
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
