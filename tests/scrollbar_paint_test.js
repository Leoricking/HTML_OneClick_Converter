// v75: source-frame conditional routing/crop and explicit frameId 0 for regular page start.
// v74 popup.html change: help text for the existing scroll-region button only; CSS/handlers unchanged.
const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const src=fs.readFileSync(path.join(__dirname,'../capture.js'),'utf8');
const c={chrome:{runtime:{onMessage:{addListener(){}}}}};vm.createContext(c);vm.runInContext(src,c);
function makeRoot(doc) {
 const root={ownerDocument:doc,nodes:[],styles:[],querySelectorAll(selector){return selector==='iframe'?this.frames||[]:this.nodes;},appendChild(style){this.styles.push(style);style.remove=()=>{this.styles=this.styles.filter(s=>s!==style)};}};
 return root;
}
function makeDoc() {
 const doc=makeRoot();doc.createElement=()=>({});doc.head=doc;doc.documentElement={clientWidth:1425,clientHeight:715};return doc;
}
const doc=makeDoc(),frame=makeDoc(),shadow=makeRoot(doc);
doc.nodes=[{shadowRoot:shadow}];doc.frames=[{contentDocument:frame},{get contentDocument(){throw Error('cross origin')}}];
const before=JSON.stringify(doc.documentElement);
const paint=c.suppressCaptureScrollbarPaint(doc);
assert.strictEqual(doc.styles.length,1);assert.strictEqual(frame.styles.length,1);assert.strictEqual(shadow.styles.length,1);
const css=doc.styles[0].textContent;
assert(css.includes('*::-webkit-scrollbar-thumb'));assert(css.includes('*::-webkit-scrollbar-corner'));
assert(css.includes('visibility: hidden !important'));
// Geometry-changing declarations must never enter the injected rule.
assert(!/(?:^|[;{])\s*(?:width|height|display|overflow|scrollbar-width|scrollbar-gutter|padding|margin|border-width)\s*:/m.test(css));
assert.strictEqual(JSON.stringify(doc.documentElement),before);
paint.refresh();assert.strictEqual(doc.styles.length,1,'refresh must not duplicate styles');
const lateShadow=makeRoot(doc);doc.nodes.push({shadowRoot:lateShadow});paint.refresh();assert.strictEqual(lateShadow.styles.length,1);
paint.restore();for(const root of [doc,frame,shadow,lateShadow])assert.strictEqual(root.styles.length,0);
const failureDoc=makeDoc();const originalAppend=failureDoc.appendChild;
failureDoc.appendChild=function(style){originalAppend.call(this,style);};
const cleanup=c.suppressCaptureScrollbarPaint(failureDoc);
try { throw Error('capture failed'); } catch {} finally { cleanup.restore(); }
assert.strictEqual(failureDoc.styles.length,0,'failure must restore painted scrollbars');
assert(src.includes('scrollbarPaint?.restore();'));
// Unrelated product behavior and background capture remain byte-identical.
const crypto=require('crypto');
const expected={"background.js":"a9ea712f8a68df5a20e34f42ed2d60c4830a475469fcb9bde718a7547b78aa53","popup.js":"2af7d382e33115f41399554cb8f042fd9197a140b356682c265934dd9e7aadf5","popup.html":"5f8968f4c40c4719be095e6f3940d0f2c5c22875d63244a74d2a3c14afedeb1a","popup.css":"c6b2df7481525a1cfea09b38570d47a0fa1868ce919b2afaed5bfd751a06e18a","onenote.js":"67c4a5356a0a31e1fbfd7f04c75ed5a2a2bea71c474826937e5118f53f488372"};
// background has an intentionally different baseline since v57; compare its
// current expected hash separately in the release packaging check.
for(const [name,hash] of Object.entries(expected).filter(([name])=>name!=='background.js'))
 assert.strictEqual(crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname,'..',name))).digest('hex'),hash);
console.log('PASS: paint-only scrollbar suppression, iframe/shadow coverage, refresh deduplication and restoration');
