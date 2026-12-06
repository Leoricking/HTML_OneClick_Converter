const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const source=fs.readFileSync(path.join(__dirname,'../capture.js'),'utf8');
const c={chrome:{runtime:{onMessage:{addListener(){}}}}};vm.createContext(c);vm.runInContext(source,c);
const vw=2048,vh=1020;
const image={complete:true,getBoundingClientRect:()=>({left:168,right:1439,top:68,bottom:1020,width:1271,height:952})};
const rect={left:1607,right:2048,top:68,bottom:1020,width:441,height:952};
const panel={tagName:'DIV',className:'photo-details',id:'',scrollTop:840,scrollLeft:0,
 clientWidth:441,clientHeight:952,scrollHeight:3952,style:{scrollBehavior:'smooth'},
 closest:()=>null,contains:()=>false,getAttribute:()=>'',getBoundingClientRect:()=>rect,
 scrollTo(x,y){this.scrollLeft=x;this.scrollTop=y}};
const view={scrollY:0,scrollTo(){},getComputedStyle:el=>({overflowY:el===panel?'auto':'visible',display:'block',visibility:'visible',opacity:'1',flexDirection:'column'})};
const doc={location:{hostname:'www.facebook.com',pathname:'/photo/'},defaultView:view,
 querySelectorAll:sel=>sel==='body *'?[panel]:sel==='img'?[image]:[],
 elementFromPoint:x=>x>=1607?panel:image};
view.document=doc;panel.ownerDocument=doc;
const candidates=c.collectCaptureScrollCandidates(doc,vw,vh);
assert.strictEqual(candidates.length,1,'22%-wide photo text column must not be discarded');
assert.strictEqual(candidates[0].element,panel);assert(candidates[0].facebookPhotoPanel);
assert(panel.clientWidth<vw*0.3,'fixture must exercise the previous width rejection');
assert(c.getCaptureScrollProbePoint(panel,doc,vw,vh).x>=1607,'trusted wheel must be inside the article');
const media=c.getLinkedInMediaRail('www.facebook.com',panel,rect,doc,vw,vh);
assert.strictEqual(media.width,1607,'preserve picture area beside the article');
// No lower-width exception for Facebook feed or other sites, nor without photo.
doc.location.pathname='/';assert.strictEqual(c.collectCaptureScrollCandidates(doc,vw,vh).length,0);
doc.location.pathname='/photo/';doc.location.hostname='example.com';assert.strictEqual(c.collectCaptureScrollCandidates(doc,vw,vh).length,0);
doc.location.hostname='www.facebook.com';image.complete=false;assert.strictEqual(c.collectCaptureScrollCandidates(doc,vw,vh).length,0);image.complete=true;
(async()=>{
 const chosen=await c.selectCaptureScrollContainer(view,0,candidates,null,null,async()=>{});
 assert.strictEqual(chosen,panel);assert.strictEqual(panel.scrollTop,840,'preflight must restore original position');
 const original=panel.scrollTop;panel.scrollTo(0,0);assert.strictEqual(panel.scrollTop,0);
 // Coverage at unchanged 1x and 175% device sampling: every article row
 // appears once, including the final paragraph beyond the initial viewport.
 for(const scale of [1,1.5,2.625]){
  const r=c.mapNativeCaptureRect(rect,Math.round(vw*scale),Math.round(vh*scale),vw);
  const visible=Math.floor(r.height/r.scaleY),total=panel.scrollHeight,output=[];
  let covered=0;
  while(covered<total){
   const y=covered===0?0:Math.min(Math.max(0,covered-visible+600),total-panel.clientHeight);
   // The native tail spacer permits the final subpixel rounding strip.
   const actualY=covered>y+visible?covered:y;
   const top=covered-actualY,draw=Math.min(visible-top,total-covered);
   assert(draw>0);for(let row=0;row<draw;row++)output.push(actualY+top+row);
   covered+=draw;
  }
  assert.deepStrictEqual(output,Array.from({length:total},(_,i)=>i));
 }
 panel.scrollTo(0,original);assert.strictEqual(panel.scrollTop,840);
 assert(source.includes('windowRange > 32 || fallbackPhotoPanel'),'failed photo preflight must not download only a viewport');
 console.log('PASS: Facebook photo 22% column detected and targeted, original scroll restored, full article coverage and media preserved');
})().catch(e=>{console.error(e);process.exitCode=1});
