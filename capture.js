function getCaptureDeepHit(doc,x,y) {
  let hit=doc.elementFromPoint(x,y);
  for(let i=0;i<12&&hit?.shadowRoot?.elementFromPoint;i++){
    const next=hit.shadowRoot.elementFromPoint(x,y);if(!next||next===hit)break;hit=next;
  }
  return hit;
}
function getCaptureComposedParent(node){return node?.parentElement || node?.getRootNode?.()?.host || null;}
function captureComposedContains(root,node){
  for(let n=node;n;n=getCaptureComposedParent(n))if(n===root)return true;
  return false;
}
function getCaptureForegroundDiagnostic(doc,view){
  const nodes=[];let hit=getCaptureDeepHit(doc,view.innerWidth/2,view.innerHeight/2);
  for(let n=hit;n&&nodes.length<16;n=getCaptureComposedParent(n)){
    if(!n.getBoundingClientRect)break;
    const r=n.getBoundingClientRect(),s=view.getComputedStyle(n);
    nodes.push({tag:n.tagName,id:n.id||'',className:typeof n.className==='string'?n.className.slice(0,180):'',
      role:n.getAttribute?.('role'),position:s.position,overflowY:s.overflowY,backgroundColor:s.backgroundColor,
      clientHeight:n.clientHeight,scrollHeight:n.scrollHeight,rect:{left:r.left,top:r.top,width:r.width,height:r.height}});
  }
  const frames=[...doc.querySelectorAll('iframe')].map(frame=>{
    let accessible=false;try{accessible=!!frame.contentDocument?.documentElement;}catch{}
    const r=frame.getBoundingClientRect();return {accessible,rect:{left:r.left,top:r.top,width:r.width,height:r.height}};
  });
  return {event:'foreground-context',nodes,frames,openShadowRoots:collectCaptureUiNodes(doc).filter(n=>n.shadowRoot).length};
}
// Prefer the visible foreground dialog to a programmatically scrollable page behind it.
function findCaptureModalScope(doc, view = doc.defaultView) {
  const vw=view.innerWidth, vh=view.innerHeight;
  if (isFacebookPhotoCapture(doc, null)) return null;
  const visible=el=>{
    const r=el.getBoundingClientRect(),s=view.getComputedStyle(el);
    return el.isConnected!==false && s.display!=='none' && s.visibility!=='hidden' && Number(s.opacity||1)>0 &&
      r.width>=Math.min(240,vw*.3) && r.height>=Math.min(160,vh*.3) && r.bottom>0 && r.right>0 && r.top<vh && r.left<vw;
  };
  const roots=[...doc.querySelectorAll('dialog[open],[role="dialog"],[aria-modal="true"],[class*="modal"],[class*="Modal"],[class*="dialog"],[class*="Dialog"]')];
  const center=getCaptureDeepHit(doc,vw*.5,vh*.5);
  for(const node of collectCaptureUiNodes(doc)){
    if(node.shadowRoot)roots.push(...node.shadowRoot.querySelectorAll('dialog[open],[role="dialog"],[aria-modal="true"],[class*="modal"],[class*="Modal"],[class*="dialog"],[class*="Dialog"]'));
  }
  let foregroundFrame=false;
  if(center?.tagName==='IFRAME') for(let n=center;n&&n!==doc.body;n=getCaptureComposedParent(n)){if(view.getComputedStyle(n).position==='fixed'||n.getAttribute?.('aria-modal')==='true'||n.getAttribute?.('role')==='dialog')foregroundFrame=true;}
  if(center?.tagName==='IFRAME' && foregroundFrame){
    let inner;try{inner=center.contentDocument;}catch{}
    if(!inner?.documentElement)throw new Error('目前前景內容位於跨來源 iframe，無法從此頁直接捲動。請將該視窗內容開啟成獨立分頁後再擷取。');
  }
  // A fixed full-screen flex/backdrop shell can contain a relative panel
  // with generated classes and no role=dialog. Require backdrop hit evidence,
  // so fixed SPA application shells are not treated as dialogs.
  const chain=[];
  for(let el=center;el&&el!==doc.body;el=getCaptureComposedParent(el))chain.push(el);
  for(const el of chain){
    const s=view.getComputedStyle(el),r=el.getBoundingClientRect();
    if(s.position==='fixed' && r.width<vw*.95 && r.height<vh*1.05)roots.push(el);
    if(r.width>=vw*.95 || r.height<vh*.4)continue;
    for(let parent=getCaptureComposedParent(el);parent&&parent!==doc.body;parent=getCaptureComposedParent(parent)){
      const ps=view.getComputedStyle(parent),pr=parent.getBoundingClientRect();
      if(ps.position!=='fixed'||pr.width<vw*.9||pr.height<vh*.75)continue;
      const y=Math.max(1,Math.min(vh-2,(r.top+r.bottom)/2));
      const left=r.left>4?doc.elementFromPoint(r.left-3,y):null;
      const right=r.right<vw-4?doc.elementFromPoint(r.right+3,y):null;
      const backdropHit=hit=>{
        if(hit===parent)return true;
        if(!hit?.getBoundingClientRect||!captureComposedContains(parent,hit))return false;
        const hr=hit.getBoundingClientRect(),hs=view.getComputedStyle(hit);
        return hr.width>=vw*.9&&hr.height>=vh*.75&&/rgba\([^)]*,\s*0?\.\d+\s*\)/.test(String(hs.backgroundColor||''));
      };
      if(backdropHit(left)||backdropHit(right)){roots.push(el);break;}
    }
  }
  const ranked=[...new Set(roots)].filter(visible).map(root=>{
    const r=root.getBoundingClientRect(),x=Math.max(1,Math.min(vw-2,(Math.max(0,r.left)+Math.min(vw,r.right))/2)),
      y=Math.max(1,Math.min(vh-2,(Math.max(0,r.top)+Math.min(vh,r.bottom))/2)),hit=getCaptureDeepHit(doc,x,y);
    if(!hit||!captureComposedContains(root,hit))return null;
    let fixed=false;for(let el=root;el&&el!==doc.body;el=getCaptureComposedParent(el)){if(/fixed/.test(view.getComputedStyle(el).position))fixed=true;}
    const semantic=root.tagName==='DIALOG'||root.getAttribute('aria-modal')==='true'||root.getAttribute('role')==='dialog';
    if(!fixed&&!semantic)return null;
    const candidates=[root,...collectCaptureUiNodes(root)].filter(el=>{
      const s=view.getComputedStyle(el),b=el.getBoundingClientRect();
      return visible(el)&&/(auto|scroll|overlay)/.test(s.overflowY)&&el.scrollHeight-el.clientHeight>2&&
        b.width>=Math.min(r.width*.5,vw*.2) && b.height>=Math.min(160,r.height*.35)&&!isCaptureResizeSensor(el);
    }).sort((a,b)=>b.clientWidth*b.clientHeight-a.clientWidth*a.clientHeight);
    const scroller=candidates[0]||root;
    const scrollerRect=scroller.getBoundingClientRect();
    if (getLinkedInMediaRail(doc.location?.hostname || view.location?.hostname || '', scroller,
      {left:scrollerRect.left}, doc, vw, vh)) return null;
    return {root,scroller,rect:r,area:r.width*r.height};
  }).filter(Boolean).sort((a,b)=>a.area-b.area);
  if (ranked.length) return ranked[0];
  if (!isFacebookPhotoCapture(doc,null)) {
    for (const node of chain) {
      const css=view.getComputedStyle(node),r=node.getBoundingClientRect();
      const alpha=String(css.backgroundColor||'').match(/rgba\([^,]+,[^,]+,[^,]+,\s*([.\d]+)\s*\)/);
      if(css.position==='fixed'&&r.width>=vw*.9&&r.height>=vh*.75&&((alpha&&Number(alpha[1])>0&&Number(alpha[1])<1)||(Number(css.opacity)>0&&Number(css.opacity)<1)))
        throw new Error('已偵測前景遮罩，但無法確認視窗捲動區。請改用「擷取指定捲動區」點選付款清單。');
    }
  }
  return null;
}
function verifyCaptureModalScope(scope,doc,view=doc.defaultView){
  if(!scope)return true;
  const root=scope.root;doc=root.ownerDocument || doc;view=doc.defaultView || view;
  const s=view.getComputedStyle(root),r=getCaptureElementLocalViewportRect(root);
  if(root.isConnected===false||scope.scroller.isConnected===false||s.display==='none'||s.visibility==='hidden'||Number(s.opacity||1)===0)return false;
  const x=Math.max(1,Math.min(view.innerWidth-2,(Math.max(0,r.left)+Math.min(view.innerWidth,r.right))/2));
  const y=Math.max(1,Math.min(view.innerHeight-2,(Math.max(0,r.top)+Math.min(view.innerHeight,r.bottom))/2));
  const hit=getCaptureDeepHit(doc,x,y);
  if (!hit || !captureComposedContains(root,hit)) return false;
  // A visible frame document may itself be covered in its parent page.
  while (view.frameElement) {
    const frame=view.frameElement,parentDoc=frame.ownerDocument,r=frame.getBoundingClientRect();
    if (!captureComposedContains(frame,getCaptureDeepHit(parentDoc,(r.left+r.right)/2,(r.top+r.bottom)/2))) return false;
    view=parentDoc.defaultView;
  }
  return true;
}
function createCaptureCancelControls(doc,onCancel){
  if(!doc.createElement||!doc.documentElement?.appendChild)return null;
  const host=doc.createElement('div');host.setAttribute('data-html-converter-capture-ui','true');
  host.style.cssText='position:fixed!important;top:12px!important;right:12px!important;z-index:2147483647!important;';
  const shadow=host.attachShadow({mode:'open'}),style=doc.createElement('style'),panel=doc.createElement('div'),label=doc.createElement('span'),button=doc.createElement('button');
  style.textContent=':host{all:initial}div{display:flex;align-items:center;gap:10px;padding:10px;background:#fff;color:#152033;border:2px solid #335bff;border-radius:8px;box-shadow:0 2px 12px #0004;font:14px system-ui}button{font:inherit;background:#b42318;color:white;border:0;border-radius:5px;padding:8px 12px;cursor:pointer}button:disabled{opacity:.65}';
  button.type='button';button.textContent='取消擷取';label.textContent='正在擷取…（Esc 可取消）';panel.append(label,button);shadow.append(style,panel);
  button.addEventListener('click',onCancel);
  const key=e=>{if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();onCancel();}};
  const keyDocs=getAccessibleCaptureDocuments(doc);
  for(const keyDoc of keyDocs)keyDoc.addEventListener('keydown',key,true);doc.documentElement.appendChild(host);
  return {overlaps(rect){const r=host.getBoundingClientRect();return r.right>rect.left&&r.left<rect.left+rect.width&&r.bottom>rect.top&&r.top<rect.top+rect.height;},update(progress,cancelling){if(progress?.message)label.textContent=progress.message;button.disabled=!!cancelling;if(cancelling){button.textContent='正在取消…';label.textContent='正在還原網頁…';}},
    hide(){host.style.setProperty('visibility','hidden','important');},show(){host.style.removeProperty('visibility');},
    remove(){for(const keyDoc of keyDocs)keyDoc.removeEventListener('keydown',key,true);host.remove();}};
}

function evaluateCaptureScrollClamp(requestedY, maxY, actualY, bottomTolerance = 24, previousY = 0) {
  // Treat the request as a page-tail clamp only when it is just beyond the
  // current live maximum. This does not depend on the preflight estimate of
  // which tile is "last"; lazy-loaded layouts can change that estimate.
  const withinTailClamp = requestedY >= maxY && requestedY - maxY <= 64;
  const allowedRangeChange = withinTailClamp ? 64 : bottomTolerance;
  const overrun = requestedY > maxY + allowedRangeChange;
  // Some Chromium scroll containers report a max scroll position a few
  // dozen pixels beyond the position they can actually reach (Garmin SPA
  // pages reproduce this: request/max=4003, settled position=3972). The
  // scroll loop already verifies that actualY has settled across frames, so
  // accept a bounded discrepancy only when the request is at the live tail.
  const reachedBottom = requestedY >= maxY - bottomTolerance &&
    actualY >= maxY - allowedRangeChange &&
    requestedY - actualY <= allowedRangeChange;
  const targetY = Math.min(requestedY, maxY);
  const settledNearTarget = Math.abs(actualY - targetY) <= 64 &&
    (targetY <= previousY + 3 || actualY > previousY + 3);
  return { allowedRangeChange, overrun, reachedBottom, settledNearTarget };
}

// Pick each tile from the actual covered frontier instead of a precomputed
// scroll list. If a page clamps one scroll by a few pixels, this keeps that
// difference from accumulating across later tiles.
function getCaptureWheelCorrection(targetY, actualY) {
  const remaining = targetY - actualY;
  return Math.abs(remaining) <= 3 ? 0 : Math.max(-1200, Math.min(1200, remaining));
}

function getNextCaptureTarget(outputCoveredCss, viewportHeight, stride, afterFirstTile = false) {
  // The first tile is intentionally shortened to preserve a broad overlap.
  // Its next target is exactly one stride; subsequent tiles end at their real
  // scroll position plus one viewport, so the general frontier formula applies.
  if (afterFirstTile) return stride;
  return Math.max(0, outputCoveredCss - viewportHeight + stride);
}

function getPageCaptureTarget(frontierTarget, liveMaxY, isLastSegment) {
  // A page can shrink while lazy content settles. Never send the old planned
  // tail past the browser's current maximum; the live bottom is authoritative.
  return isLastSegment ? liveMaxY : Math.min(frontierTarget, liveMaxY);
}

function shouldJumpToCaptureTail(isLastSegment, liveMaxY, outputCoveredCss) {
  // A planned last tile may jump to the live bottom only when that position
  // is already inside the captured frontier. Infinite-scroll pages can grow
  // after the plan was made; jumping to their new bottom would skip a gap.
  return Boolean(isLastSegment && liveMaxY <= outputCoveredCss + 2);
}

function getCaptureDocumentHeight(root, body) {
  return Math.max(root.scrollHeight, body?.scrollHeight || 0, root.clientHeight);
}

function shouldProbeFastStaticCapture(hasDataHeavyContent, scrollRange, viewportHeight, hasMutationObserver) {
  return !hasDataHeavyContent && hasMutationObserver && scrollRange > viewportHeight * 0.5;
}

function getFastStaticCaptureStride(viewportHeight) {
  return Math.max(180, Math.floor(viewportHeight * 0.7));
}

function getDynamicCaptureStride(viewportHeight) {
  // Dynamic/unknown pages use a 70%-viewport stride, leaving about 30%
  // overlap to balance capture speed with protection against missing content.
  return Math.max(80, Math.floor(viewportHeight * 0.7));
}

function getFirstCaptureTileLimit(pageHeight, viewportHeight, stride, fastStaticStride, isOnlyTile) {
  // A large stride can exceed the old shortened first tile and create a gap
  // before tile 2. Keep the first tile full-height whenever stride > 50%.
  if (isOnlyTile || fastStaticStride || stride > viewportHeight * 0.5) {
    return Math.min(pageHeight, viewportHeight);
  }
  return Math.max(1, viewportHeight - stride);
}

function isReverseCaptureScroller(element, styleReader = globalThis.getComputedStyle) {
  if (!element) return false;
  const view = element.ownerDocument?.defaultView;
  const reader = view?.getComputedStyle ? view.getComputedStyle.bind(view) : styleReader;
  return element.scrollTop < -3 || (typeof reader === "function" && reader(element).flexDirection === "column-reverse");
}

function getCaptureLogicalScrollY(element, isReversed, maxY) {
  return isReversed ? element.scrollTop + maxY : element.scrollTop;
}

function getCapturePhysicalScrollY(logicalY, maxY, isReversed) {
  return isReversed ? logicalY - maxY : logicalY;
}

function mapCaptureRectToPixels(rect, imageWidth, imageHeight, viewportWidth, viewportHeight) {
  const scaleX = imageWidth / Math.max(1, viewportWidth);
  const scaleY = imageHeight / Math.max(1, viewportHeight);
  return {
    x: Math.round(rect.left * scaleX),
    y: Math.round(rect.top * scaleY),
    width: Math.max(1, Math.round(rect.width * scaleX)),
    height: Math.max(1, Math.round(rect.height * scaleY)),
    scaleX,
    scaleY
  };
}

// Screenshot APIs can return a frame shorter than innerHeight (Opera's
// debugger capture did this at 150% zoom: 797 px for a 562 CSS px viewport).
// Pixel ratio, rather than the requested viewport size, is the source of truth
// for how much page content those pixels actually contain.
function getCaptureSourceCssHeight(sourcePixelHeight, dpr) {
  return Math.max(0, Number(sourcePixelHeight) || 0) / Math.max(1, Number(dpr) || 1);
}

function hasCoveredBottomFrame(actualY, liveMaxY, coveredCss, frameCssHeight, dpr, bottomClampPx = 0) {
  // The scroll verifier can establish a bounded, settled tail clamp even when
  // body.scrollHeight overstates the reachable document range. Use that same
  // evidence here; otherwise a fully consumed bottom frame gets captured again.
  const atBottom = actualY >= liveMaxY - 3 ||
    (bottomClampPx > 0 && bottomClampPx <= 64 && actualY >= liveMaxY - bottomClampPx - 3);
  return atBottom &&
    Math.abs(coveredCss - (actualY + frameCssHeight)) <= 0.5 / dpr;
}

function getCaptureDrawableCssHeight(sourcePixelHeight, dpr, sourceTopCss, requestedCssHeight) {
  const available = getCaptureSourceCssHeight(sourcePixelHeight, dpr) - Math.max(0, Number(sourceTopCss) || 0);
  return Math.max(0, Math.min(Math.max(0, Number(requestedCssHeight) || 0), available));
}

function mapNativeCaptureRect(rect, imageWidth, imageHeight, viewportWidth, bottomGutterCss = 0) {
  const scale = imageWidth / Math.max(1, viewportWidth);
  const x = Math.round(rect.left * scale), y = Math.round(rect.top * scale);
  return {x,y,width:Math.max(1,Math.min(imageWidth-x,Math.round(rect.width*scale))),
    height:Math.max(0,Math.min(imageHeight-y-Math.ceil(bottomGutterCss*scale),Math.round(rect.height*scale))),scaleX:scale,scaleY:scale};
}

function getCaptureScrollProbePoint(scroller, doc, viewportWidth, viewportHeight) {
  const rect = scroller.getBoundingClientRect();
  const left = Math.max(0, rect.left), right = Math.min(viewportWidth, rect.right);
  const top = Math.max(0, rect.top), bottom = Math.min(viewportHeight, rect.bottom);
  for (const fx of [0.5, 0.3, 0.15, 0.8]) {
    for (const fy of [0.45, 0.65, 0.25]) {
      const x = Math.round(left + (right - left) * fx);
      const y = Math.round(top + (bottom - top) * fy);
      for (let node = doc.elementFromPoint(x, y); node; node = node.parentElement) {
        if (node === scroller) return { x, y };
        const style = doc.defaultView.getComputedStyle(node);
        if (/(auto|scroll|overlay)/.test(style.overflowY) && node.scrollHeight - node.clientHeight > 32) break;
      }
    }
  }
  // Retain the existing trusted-wheel discovery for transformed SPA shells.
  return { x: Math.round(viewportWidth * 0.68), y: Math.round(viewportHeight * 0.45) };
}

function isFacebookPhotoCapture(doc, scroller) {
  const location = doc.location || doc.defaultView?.location;
  if (!/(^|\.)facebook\.com$/i.test(location?.hostname || '')) return false;
  return /^\/(?:photo(?:\.php)?|photos)(?:\/|$)/i.test(location.pathname || '') ||
    Boolean(scroller?.closest?.('[role="dialog"]'));
}

function getLinkedInMediaRail(hostname, scroller, contentRect, doc, viewportWidth, viewportHeight) {
  const supported = /(^|\.)linkedin\.com$/i.test(hostname) || isFacebookPhotoCapture(doc, scroller);
  if (!supported || !scroller || contentRect.left < viewportWidth * 0.25) return null;
  const scope = scroller.closest?.('[role="dialog"]') || doc;
  for (const element of scope.querySelectorAll('img')) {
    if (scroller.contains(element) || element.complete === false) continue;
    const style = doc.defaultView.getComputedStyle(element);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity || 1) === 0) continue;
    const rect = element.getBoundingClientRect();
    const width = Math.min(contentRect.left, rect.right) - Math.max(0, rect.left);
    const height = Math.min(viewportHeight, rect.bottom) - Math.max(0, rect.top);
    if (width >= Math.max(180, viewportWidth * 0.2) && height >= Math.max(180, viewportHeight * 0.3) &&
        rect.right <= contentRect.left + 8) {
      return {left:0, top:0, width:contentRect.left, height:viewportHeight};
    }
  }
  return null;
}

function getChatGPTCaptureLayout(contentRect) {
  const sidebarWidth = Math.max(0, contentRect.left);
  const contentWidth = Math.max(1, contentRect.width);
  return { sidebarWidth, contentWidth, outputWidth: sidebarWidth + contentWidth };
}

function getCapturePanelMask(panel, top, bottom, footerTop = Infinity) {
  const start = Math.max(top, panel.startCss || 0);
  const end = Math.min(bottom, footerTop);
  return end > start ? {top:start, height:end-start} : null;
}

function collectCaptureUiNodes(root) {
  const result = [];
  for (const node of root.querySelectorAll("*")) {
    if (node.getAttribute?.("data-html-converter-capture-ui")) continue;
    result.push(node);
    if (node.shadowRoot) result.push(...collectCaptureUiNodes(node.shadowRoot));
  }
  return result;
}

function isCaptureBackToTop(element, rect, styleReader = globalThis.getComputedStyle) {
  const identity = `${element.id || ""} ${element.className?.baseVal || element.className || ""} ${element.getAttribute?.("aria-label") || ""} ${element.getAttribute?.("title") || ""}`;
  const label = String(element.textContent || "").trim();
  const named = /back[-_ ]?to[-_ ]?top|scroll[-_ ]?to[-_ ]?top/i.test(identity);
  const control = /^(BUTTON|A)$/.test(element.tagName || "");
  const labelled = /^(back to top|scroll to top|回到頂端|返回頂部|回頂部)$/i.test(label);
  if (!(named || (control && labelled)) || rect.width <= 1 || rect.width > 350 ||
      rect.height <= 1 || rect.height > 100) return false;
  for (let node = element; node; node = node.parentElement) {
    const position = styleReader(node).position;
    if (position === "fixed" || position === "sticky") return true;
  }
  return false;
}

function isCaptureFeedbackWidget(element, rect, vw) {
  const identity = `${element.id || ""} ${element.className?.baseVal || element.className || ""} ${element.getAttribute?.("src") || ""} ${element.getAttribute?.("title") || ""} ${element.getAttribute?.("aria-label") || ""}`;
  return /feedback|usabilla|qualtrics/i.test(identity) &&
    rect.width > 1 && rect.width <= 100 && rect.height > 1 && rect.height <= 450 &&
    (rect.left <= 40 || rect.right >= vw - 40);
}

function isCaptureSidebarPanel(element, rect, vw, vh, styleReader) {
  const style = styleReader(element);
  const identity = `${element.id || ""} ${element.className?.baseVal || element.className || ""} ${element.getAttribute?.("aria-label") || ""}`;
  const named = /sidebar|side[-_ ]?panel|sidenav|table.of.contents|on.this.page|page.toc/i.test(identity);
  const pinned = style.position === "fixed" || style.position === "sticky";
  const edge = rect.left <= 8 || rect.right >= vw - 8;
  const sideColumn = rect.right <= vw * 0.34 || rect.left >= vw * 0.66;
  const narrow = rect.width > 1 && rect.width <= Math.min(520, vw * 0.42);
  return narrow && ((edge && rect.height >= vh * 0.35 && (named || pinned)) ||
    (sideColumn && named && pinned && rect.height >= vh * 0.2));
}

function isFixedCaptureChrome(element, rect, viewportWidth, viewportHeight, styleReader = globalThis.getComputedStyle) {
  if (!element || !rect || typeof styleReader !== "function") return false;
  const style = styleReader(element);
  const isFixed = style.position === "fixed";
  const isSticky = style.position === "sticky";
  if ((!isFixed && !isSticky) || rect.width <= 1 || rect.height <= 1 ||
      rect.right <= 0 || rect.bottom <= 0 || rect.left >= viewportWidth || rect.top >= viewportHeight) return false;
  // Sticky site headers (for example SwimLab's two-row navigation) are not
  // fixed in CSS, but stay pinned over the page after scrolling and obscure
  // the next screenshot tile. Candidate them only at the top edge and only
  // when they span most of the viewport; movement is verified after scroll.
  if (isSticky) {
    const stickyHeaderMaxHeight = Math.min(220, Math.max(80, viewportHeight * 0.3));
    return rect.top <= 32 && rect.width >= viewportWidth * 0.65 && rect.height <= stickyHeaderMaxHeight;
  }
  const cornerPinned = (rect.left <= 32 || rect.right >= viewportWidth - 32) &&
    (rect.top <= 32 || rect.bottom >= viewportHeight - 32);
  const horizontalChromeBar = rect.height <= 40 && rect.width >= viewportWidth * 0.65 &&
    (rect.top <= 32 || rect.bottom >= viewportHeight - 32);
  const verticalChromeBar = rect.width <= 40 && rect.height >= viewportHeight * 0.6 &&
    (rect.left <= 32 || rect.right >= viewportWidth - 32);
  const compactWidget = rect.width <= 180 && rect.height <= 180 && cornerPinned;
  const verticalFeedback = rect.width <= 60 && rect.height <= 300 &&
    (rect.left <= 32 || rect.right >= viewportWidth - 32);
  return compactWidget || horizontalChromeBar || verticalChromeBar || verticalFeedback;
}

function isRepeatedFixedCaptureUi(element, initialRect, viewportWidth, viewportHeight,
  styleReader = globalThis.getComputedStyle) {
  if (!initialRect || !isFixedCaptureChrome(element, element.getBoundingClientRect(), viewportWidth, viewportHeight, styleReader)) return false;
  const current = element.getBoundingClientRect();
  return Math.abs(current.left - initialRect.left) <= 3 && Math.abs(current.top - initialRect.top) <= 3 &&
    Math.abs(current.width - initialRect.width) <= 3 && Math.abs(current.height - initialRect.height) <= 3;
}

function canTrimCaptureTail(preflightHeight, liveHeight, coveredHeight, scrollY, liveMaxY, bottomClampPx = 0) {
  const atLiveBottom = scrollY >= liveMaxY - 3 ||
    (bottomClampPx > 0 && bottomClampPx <= 64 && scrollY >= liveMaxY - bottomClampPx - 3);
  return liveHeight > 0 && liveHeight < preflightHeight &&
    coveredHeight >= liveHeight - 2 && atLiveBottom;
}

function isCoveredClampedTail(sourceTopCss, viewportHeight, coveredHeight, actualY, liveMaxY, bottomClampPx) {
  return sourceTopCss >= viewportHeight - 1e-7 && bottomClampPx > 0 && bottomClampPx <= 64 &&
    actualY >= liveMaxY - 64 && Math.abs(coveredHeight - (actualY + viewportHeight)) <= 2;
}

async function probeCaptureScrollContainer(element, waitFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))) {
  const max = Math.max(0, element.scrollHeight - element.clientHeight);
  const before = element.scrollTop;
  const probe = before + 64 <= max ? before + 64 : Math.max(0, before - 64);
  if (Math.abs(probe - before) <= 3) return false;
  const oldBehavior = element.style.scrollBehavior;
  try {
    element.style.scrollBehavior = "auto";
    element.scrollTop = probe;
    await waitFrame();
    await waitFrame();
    const moved = Math.abs(element.scrollTop - before) > 3;
    element.scrollTop = before;
    await waitFrame();
    return moved;
  } finally {
    element.style.scrollBehavior = oldBehavior;
  }
}

async function probeCaptureWindowScroll(windowObject, maxY, waitFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))) {
  const before = windowObject.scrollY;
  const documentObject = windowObject.document;
  const documentScroller = documentObject?.scrollingElement || documentObject?.documentElement || documentObject?.body || null;
  const beforeDocumentTop = documentScroller?.scrollTop ?? before;
  const target = before + 64 <= maxY ? before + 64 : Math.max(0, before - 64);
  if (Math.abs(target - before) <= 3) return false;
  const rootStyle = documentObject?.documentElement?.style;
  const oldBehavior = rootStyle?.getPropertyValue?.("scroll-behavior") ?? rootStyle?.scrollBehavior ?? "";
  const oldPriority = rootStyle?.getPropertyPriority?.("scroll-behavior") ?? "";
  try {
    // Some sites set `scroll-behavior:smooth` (occasionally with !important).
    // A two-frame probe then sees only the first few animation pixels and
    // wrongly concludes that the page cannot scroll. Force an instant,
    // reversible probe on the actual document scroller as well as window.
    if (rootStyle?.setProperty) rootStyle.setProperty("scroll-behavior", "auto", "important");
    else if (rootStyle) rootStyle.scrollBehavior = "auto";
    windowObject.scrollTo(0, target);
    if (documentScroller) documentScroller.scrollTop = target;
    await waitFrame();
    await waitFrame();
    return Math.abs(windowObject.scrollY - before) > 3 ||
      Math.abs((documentScroller?.scrollTop ?? beforeDocumentTop) - beforeDocumentTop) > 3;
  } finally {
    // Restore while smooth scrolling is still disabled, otherwise restoration
    // itself can leave the page moving after the probe has completed.
    windowObject.scrollTo(0, before);
    if (documentScroller) documentScroller.scrollTop = beforeDocumentTop;
    if (rootStyle?.setProperty) {
      if (oldBehavior) rootStyle.setProperty("scroll-behavior", oldBehavior, oldPriority);
      else rootStyle.removeProperty("scroll-behavior");
    } else if (rootStyle) rootStyle.scrollBehavior = oldBehavior;
    await waitFrame();
  }
}

async function selectCaptureScrollContainer(windowObject, windowRange, candidates, documentScroller, body,
  waitFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))) {
  if (await probeCaptureWindowScroll(windowObject, windowRange, waitFrame)) return null;
  for (const candidate of candidates.slice(0, 24)) {
    if (await probeCaptureScrollContainer(candidate.element, waitFrame)) return candidate.element;
  }
  if (documentScroller && documentScroller !== body && await probeCaptureScrollContainer(documentScroller, waitFrame)) {
    return documentScroller;
  }
  return null;
}

function isCaptureResizeSensor(element) {
  if (!element) return false;
  const className = typeof element.className === "string" ? element.className : element.className?.baseVal || "";
  const identity = `${element.id || ""} ${className} ${element.getAttribute?.("data-testid") || ""}`;
  return /resize[-_ ]?sensor(?:[-_ ](?:shrink|expand))?/i.test(identity);
}

function getAccessibleCaptureDocuments(documentObject) {
  const documents = [];
  const seen = new Set();
  const pending = [documentObject];
  while (pending.length) {
    const current = pending.shift();
    if (!current || seen.has(current)) continue;
    seen.add(current);
    documents.push(current);
    for (const frame of current.querySelectorAll?.("iframe") || []) {
      try {
        const childDocument = frame.contentDocument;
        if (childDocument?.documentElement && !seen.has(childDocument)) pending.push(childDocument);
      } catch { /* Cross-origin iframe contents are intentionally inaccessible. */ }
    }
  }
  return documents;
}

function suppressCaptureScrollbarPaint(documentObject) {
  // Hide paint only. scrollbar-width:none / display:none would release the
  // gutter and change text wrapping, scroll ranges and stitching coordinates.
  const css = `
    *::-webkit-scrollbar,
    *::-webkit-scrollbar-thumb,
    *::-webkit-scrollbar-track,
    *::-webkit-scrollbar-track-piece,
    *::-webkit-scrollbar-button,
    *::-webkit-scrollbar-corner,
    *::-webkit-resizer {
      visibility: hidden !important;
      background-color: transparent !important;
      background-image: none !important;
      border-color: transparent !important;
      outline-color: transparent !important;
      box-shadow: none !important;
    }
  `;
  const installedRoots = new WeakSet();
  const styles = [];
  const visit = (root) => {
    if (!installedRoots.has(root)) {
      const doc = root.ownerDocument || root;
      const style = doc.createElement('style');
      style.textContent = css;
      (root.head || root.documentElement || root).appendChild(style);
      installedRoots.add(root);
      styles.push(style);
    }
    for (const node of root.querySelectorAll('*')) {
      if (node.shadowRoot) visit(node.shadowRoot);
    }
  };
  const refresh = () => {
    for (const doc of getAccessibleCaptureDocuments(documentObject)) visit(doc);
  };
  try { refresh(); }
  catch (error) { for (const style of styles) style.remove(); throw error; }
  return { refresh, restore() { for (const style of styles) style.remove(); } };
}

function getCaptureElementStyle(element) {
  const view = element?.ownerDocument?.defaultView || globalThis;
  return typeof view.getComputedStyle === "function" ? view.getComputedStyle(element) : globalThis.getComputedStyle(element);
}

function getCaptureElementLocalViewportRect(element) {
  const doc=element.ownerDocument,view=doc?.defaultView;
  if (element===doc?.scrollingElement && (view?.frameElement || (view===globalThis.window && globalThis.__htmlConverterFrameViewportCapture))) {
    // Document roots move with scroll; capture the stationary iframe viewport.
    return {left:0,top:0,right:view.innerWidth,bottom:view.innerHeight,width:view.innerWidth,height:view.innerHeight};
  }
  return element.getBoundingClientRect();
}
function getCaptureElementRectInTopViewport(element, topWindow = globalThis) {
  let rect = getCaptureElementLocalViewportRect(element);
  let view = element.ownerDocument?.defaultView;
  while (view && view !== topWindow && view.frameElement) {
    const frameRect = view.frameElement.getBoundingClientRect();
    rect = { left: rect.left + frameRect.left + (view.frameElement.clientLeft || 0), top: rect.top + frameRect.top + (view.frameElement.clientTop || 0),
      right: rect.right + frameRect.left + (view.frameElement.clientLeft || 0), bottom: rect.bottom + frameRect.top + (view.frameElement.clientTop || 0),
      width: rect.width, height: rect.height };
    view = view.parent;
  }
  return rect;
}

function disableCaptureResizeSensorHitTesting(documentObject) {
  const originals = [];
  for (const currentDocument of getAccessibleCaptureDocuments(documentObject)) {
    for (const sensor of currentDocument.querySelectorAll(".resize-sensor-shrink,.resize-sensor-expand,[class*='resize-sensor']")) {
      const style = sensor.style;
      originals.push({ element: sensor, value: style.getPropertyValue("pointer-events"),
        priority: style.getPropertyPriority("pointer-events") });
      style.setProperty("pointer-events", "none", "important");
    }
  }
  return originals;
}

function restoreCaptureResizeSensorHitTesting(originals) {
  for (const item of originals || []) {
    if (!item.element?.style) continue;
    if (item.value) item.element.style.setProperty("pointer-events", item.value, item.priority || "");
    else item.element.style.removeProperty("pointer-events");
  }
}

async function probeCaptureWheelScrollContainer(windowObject, candidates, documentScroller, dispatchWheel,
  waitFrame = () => new Promise((resolve) => requestAnimationFrame(resolve)), documentObject = null) {
  const elements = [...new Set([
    ...candidates.map((candidate) => candidate.element || candidate),
    documentScroller,
    ...(documentObject ? collectLiveCaptureScrollers(documentObject) : [])
  ].filter((element) => element && !isCaptureResizeSensor(element)))];
  const beforeWindowY = windowObject.scrollY;
  const before = new Map(elements.map((element) => [element, element.scrollTop]));
  const scrollable = elements.filter((element) => element.scrollHeight - element.clientHeight > 32);
  if (!scrollable.length) return { attempted: false, dispatched: false, scroller: null, windowMoved: false, moved: false, movement: "沒有找到有捲動範圍的 DOM 元素" };

  // The first entries are the ancestors under a point in the main content
  // area, followed by other measured candidates. If the conversation is
  // already at its tail, probe upward so a wheel test can still identify it.
  const primary = candidates[0]?.element || candidates[0] || scrollable[0];
  const primaryMax = Math.max(0, primary.scrollHeight - primary.clientHeight);
  const reversed = isReverseCaptureScroller(primary);
  const atBottom = reversed ? primary.scrollTop >= -3 : primary.scrollTop >= primaryMax - 3;
  const direction = atBottom ? -1 : 1;
  const deltaY = direction * 160;
  let dispatched = false;
  let movedScroller = null;
  try {
    dispatched = Boolean(await dispatchWheel(deltaY));
    if (!dispatched) return { attempted: true, dispatched: false, scroller: null, windowMoved: false, moved: false, movement: "背景未送出滾輪事件" };
    await waitFrame();
    await waitFrame();
    movedScroller = documentObject
      ? findMovedCaptureScroller(documentObject, before, direction)
      : elements.map((element) => ({ element, delta: element.scrollTop - before.get(element) }))
        .filter((item) => item.delta * direction > 3)
        .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))[0] || null;
    const moved = movedScroller ? [movedScroller] : [];
    const windowMoved = Math.abs(windowObject.scrollY - beforeWindowY) > 3;
    const scroller = windowMoved ? null : (moved[0]?.element || null);
    const movement = windowMoved ? `window ${Math.round(windowObject.scrollY - beforeWindowY)}px`
      : movedScroller ? `${movedScroller.element.tagName?.toLowerCase?.() || "element"}${movedScroller.element.id ? `#${movedScroller.element.id}` : ""} ${Math.round(movedScroller.delta)}px`
      : "無 DOM 位移";
    return { attempted: true, dispatched: true, scroller, windowMoved, moved: Boolean(scroller || windowMoved), movement };
  } finally {
    for (const element of elements) {
      const originalY = before.get(element);
      if (Math.abs(element.scrollTop - originalY) > 3) element.scrollTop = originalY;
    }
    if (movedScroller && !elements.includes(movedScroller.element) && before.has(movedScroller.element)) {
      movedScroller.element.scrollTop = before.get(movedScroller.element);
    }
    if (Math.abs(windowObject.scrollY - beforeWindowY) > 3) windowObject.scrollTo(0, beforeWindowY);
    if (dispatched) {
      await waitFrame();
      await waitFrame();
    }
  }
}

// On virtualized SPA pages, the real scroll owner may be a nested element
// which was not among the initial size/visibility candidates. Only run this
// more expensive full DOM scan after a direct scroll has stalled.
function collectLiveCaptureScrollers(documentObject) {
  const result = [];
  const seen = new Set();
  const add = (element) => {
    if (!element || seen.has(element) || isCaptureResizeSensor(element)) return;
    seen.add(element);
    if (element.scrollHeight - element.clientHeight > 32) result.push(element);
  };
  for (const current of getAccessibleCaptureDocuments(documentObject)) {
    add(current.scrollingElement);
    add(current.documentElement);
    add(current.body);
    for (const element of current.querySelectorAll("body *")) add(element);
  }
  return result;
}

function collectCaptureScrollCandidates(documentObject, viewportWidth, viewportHeight) {
  const candidates = [];
  for (const currentDocument of getAccessibleCaptureDocuments(documentObject)) {
    for (const element of currentDocument.querySelectorAll("body *")) {
      if (isCaptureResizeSensor(element)) continue;
      const style = getCaptureElementStyle(element);
      const range = element.scrollHeight - element.clientHeight;
      if (range < 32 || element.clientHeight < viewportHeight * 0.3) continue;
      const rect = getCaptureElementRectInTopViewport(element, documentObject.defaultView);
      // A photo viewer uses most of the viewport for a static picture and
      // only ~22% for the article. Admit that narrow column only when a large
      // visible photo beside it proves this is the Facebook viewer layout.
      const facebookPhotoPanel = isFacebookPhotoCapture(currentDocument, element) &&
        /(auto|scroll|overlay)/.test(style.overflowY) && rect.left >= viewportWidth * 0.55 &&
        element.clientWidth >= Math.min(240, viewportWidth * 0.15) &&
        element.clientHeight >= viewportHeight * 0.4 &&
        Boolean(getLinkedInMediaRail(currentDocument.location?.hostname || currentDocument.defaultView?.location?.hostname || '',
          element, rect, currentDocument, viewportWidth, viewportHeight));
      if (element.clientWidth < viewportWidth * 0.3 && !facebookPhotoPanel) continue;
      const visibleWidth = Math.max(0, Math.min(rect.right, viewportWidth) - Math.max(rect.left, 0));
      const visibleHeight = Math.max(0, Math.min(rect.bottom, viewportHeight) - Math.max(rect.top, 0));
      if ((visibleWidth < viewportWidth * 0.25 && !facebookPhotoPanel) || visibleHeight < viewportHeight * 0.25) continue;
      const visibleAreaRatio = visibleWidth * visibleHeight / (viewportWidth * viewportHeight);
      candidates.push({ element, range, score: range * (0.5 + visibleAreaRatio), facebookPhotoPanel });
    }
  }
  return candidates.sort((a, b) => b.score - a.score);
}

function findMovedCaptureScroller(documentObject, beforePositions, direction = 1) {
  return collectLiveCaptureScrollers(documentObject)
    // Only compare nodes that were actually measured before dispatching the
    // wheel event. Treating an untracked node's existing scrollTop as a delta
    // from zero can mistake a scroller already at the bottom for one moved by
    // this wheel event (common on long SPA conversations).
    .filter((element) => beforePositions.has(element))
    .map((element) => ({ element, delta: element.scrollTop - beforePositions.get(element) }))
    .filter((item) => item.delta * direction > 3)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))[0] || null;
}

(() => {
  const CAPTURE_CODE_VERSION = "2.5.75";
  if (globalThis.__htmlConverterCaptureListener) {
    if (globalThis.__htmlConverterCaptureVersion === CAPTURE_CODE_VERSION) return;
    if (globalThis.__htmlConverterCaptureRunning || !globalThis.__htmlConverterCaptureListenerCleanup)
      throw new Error("網頁仍載入舊版截圖程式，請重新整理此網頁後再擷取。");
    globalThis.__htmlConverterCaptureListenerCleanup();
  }
  globalThis.__htmlConverterCaptureListener = true;
  globalThis.__htmlConverterCaptureVersion = CAPTURE_CODE_VERSION;

  let captureControls = null;
  let captureControlCrop = null;
  let captureState = { jobId: "", running: false, cancelling: false };
  let restoring = false;
  let wakeCancellation = null;
  const checkpoint = () => {
    if (captureState.cancelling && !restoring) {
      const error = new Error("使用者已取消擷取。");
      error.name = "CaptureCancelled";
      throw error;
    }
  };
  const sleep = async (ms) => {
    checkpoint();
    await new Promise((resolve) => {
      const finish = () => { clearTimeout(timer); wakeCancellation = null; resolve(); };
      const timer = setTimeout(finish, ms);
      wakeCancellation = finish;
    });
    checkpoint();
  };
  const sendProgress = (jobId, progress, status, statusType = "", details = null) => {
    if (captureState.cancelling && statusType !== "cancelled" && details?.event !== "capture-finished" && status !== "正在取消並還原網頁…") return;
    captureControls?.update(progress, captureState.cancelling);
    const entry = {
      time: new Date().toISOString(),
      progress: progress?.message || "",
      status: status || "",
      details: details || undefined
    };
    const log = globalThis.__htmlConverterCurrentDiagnostics || (globalThis.__htmlConverterCurrentDiagnostics = []);
    log.push(entry);
    if (log.length > 500) log.splice(0, log.length - 500);
    chrome.runtime.sendMessage({
      type: "full-page-capture-progress",
      jobId,
      captureState: { ...captureState },
      progress,
      status,
      statusType,
      diagnostic: entry
    }).catch(() => {});
  };

  const captureMessageListener = (message, _sender, sendResponse) => {
    if (message?.type === "get-full-page-capture-state") {
      sendResponse({ ok: true, state: { ...captureState } });
      return false;
    }
    if (message?.type === "cancel-full-page-capture") {
      if (!captureState.running || message.jobId !== captureState.jobId) {
        sendResponse({ ok: false, message: "這個擷取工作已結束。" });
        return false;
      }
      captureState.cancelling = true;
      wakeCancellation?.();
      sendProgress(captureState.jobId, null, "正在取消並還原網頁…", "warning");
      sendResponse({ ok: true, state: { ...captureState } });
      return false;
    }
    if (message?.type !== "start-full-page-capture") return false;
    if (globalThis.__htmlConverterCaptureRunning) {
      sendResponse({ ok: false, message: "目前已有一個完整頁面截圖正在執行。" });
      return false;
    }
    captureControlCrop = null;
    captureState = { jobId: message.jobId, running: true, cancelling: false, codeVersion: CAPTURE_CODE_VERSION };
    restoring = false;
    globalThis.__htmlConverterCaptureRunning = true;
    sendProgress(message.jobId, { done: 0, total: 1, message: "準備擷取…" }, "正在啟動完整頁面截圖…");
    captureControls = createCaptureCancelControls(document, () => {
      if (!captureState.running || captureState.cancelling) return;
      captureState.cancelling = true;
      wakeCancellation?.();
      sendProgress(message.jobId, null, "正在取消並還原網頁…", "warning");
      chrome.runtime.sendMessage({ type: "cancel-full-page-capture", jobId: message.jobId }).catch(() => {});
    });
    sendProgress(message.jobId, null, "", "", {event:"capture-code-version",version:CAPTURE_CODE_VERSION});
    sendResponse({ ok: true, state: { ...captureState } });
    runFullPageCapture(message)
      .catch((error) => {
        if (error?.name === "CaptureCancelled" || captureState.cancelling) {
          return;
        }
        const reason = error?.message || String(error);
        sendProgress(message.jobId, null, `完整頁面截圖失敗：${reason}`, "error", {
          event: "capture-error", message: reason, stack: error?.stack || ""
        });
      })
      .finally(() => {
        captureControls?.remove();
        captureControls = null;
        captureState.running = false;
        globalThis.__htmlConverterCaptureRunning = false;
        if (captureState.cancelling) {
          sendProgress(message.jobId, null, "已取消擷取並還原網頁。已下載的檔案會保留。", "cancelled", { event: "capture-cancelled" });
        } else {
          sendProgress(message.jobId, null, "", "", { event: "capture-finished" });
        }
      });
    return false;
  };
  chrome.runtime.onMessage.addListener(captureMessageListener);
  globalThis.__htmlConverterCaptureListenerCleanup = () => chrome.runtime.onMessage.removeListener(captureMessageListener);

  async function runFullPageCapture(job) {
    const { jobId, windowId, title, imageOptions } = job;
    let pickedScope = null;
    if (job.pickToken) {
      const picked = globalThis.__htmlConverterPickedScroll;
      delete globalThis.__htmlConverterPickedScroll;
      if (!picked || picked.token !== job.pickToken || picked.element.isConnected === false)
        throw new Error("指定捲動區已失效，請重新選取。");
      pickedScope = {root:picked.element,scroller:picked.element,manual:true};
    }
    // Keep every scroll tile lossless. Encoding each tile as JPG and then
    // encoding the stitched canvas as JPG caused double compression blur.
    const segmentCaptureOptions = { format: "png" };
    globalThis.__htmlConverterCurrentDiagnostics = [];
    const root = document.documentElement;
    const body = document.body;
    if (!root || !body) throw new Error("網頁內容尚未載入完成。");

    const original = {
      x: window.scrollX,
      y: window.scrollY,
      behavior: root.style.scrollBehavior,
      overflow: root.style.overflow
    };
    let activeScroller = null;
    let activeScrollerIsReversed = false;
    let scrollerOriginal = null;
    let canvases = [];
    let persistentSidePanelRegions = [];
    let chatGPTHiddenUi = [];
    let repeatedFixedUi = [];
    let repeatedFixedUiOriginals = [];
    let repeatedFixedUiFiltered = false;
    let debuggerSessionStarted = false;
    let bottomClampPx = 0;
    let tailSpacer = null;
    let scrollbarPaint = null;
    let scrollProbeDiagnostics = "尚未執行滾輪驗證";
    let captureScrollInputPoint = null;
    const resizeSensorHitTestOriginals = [];
    try {
      const debuggerStart = await chrome.runtime.sendMessage({ type: "begin-full-page-capture-session", jobId, ...(job.sourceFrame?{sourceFrame:job.sourceFrame}:{}) });
      if (!debuggerStart?.ok) throw new Error(debuggerStart?.message || "無法啟用來源分頁背景截圖。");
      debuggerSessionStarted = true;
      checkpoint();
      scrollbarPaint = suppressCaptureScrollbarPaint(document);
      const backgroundMode = debuggerStart.mode || "debugger";
      const modeNotice = backgroundMode === "visible"
        ? "瀏覽器不允許背景連接此分頁；截圖會暫停等待原網頁，切回後自動續跑。"
        : `正在準備完整網頁截圖（${imageOptions.label}）…`;
      sendProgress(jobId, { done: 0, total: 1, message: "分析頁面尺寸…" }, modeNotice, backgroundMode === "visible" ? "warning" : "");
      sendProgress(jobId, null, "", "", { event: "capture-zoom", originalZoom: debuggerStart.originalZoom,
        normalizedTo100: false, effectiveZoom: debuggerStart.originalZoom });
      if(job.sourceFrame)sendProgress(jobId,null,"","",{event:"authorized-frame-capture",frameId:job.sourceFrame.frameId,
        ownerFrameId:job.sourceFrame.ownerFrameId,width:job.sourceFrame.width,height:job.sourceFrame.height});
      root.style.scrollBehavior = "auto";
      // HackMD's resize-sensor-shrink can cover the viewport with an invisible
      // iframe. Its scrollHeight/scrollTop are only a resize measurement, and
      // it can also intercept the trusted wheel used to find the real owner.
      // Ignore it as a candidate and temporarily let pointer events pass
      // through; restore the exact inline style in finally.
      resizeSensorHitTestOriginals.push(...disableCaptureResizeSensorHitTesting(document));
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      // Native frames contain browser scrollbars. Keep the native sampling
      // scale, but never count their bottom pixels as article coverage.
      const bottomGutterCss = Math.max(0, viewportHeight - root.clientHeight);
      const pageWidth = Math.max(root.scrollWidth, body.scrollWidth || 0, root.clientWidth);
      let pageHeight = getCaptureDocumentHeight(root, body);
      let windowRange = Math.max(0, pageHeight - viewportHeight);

      // Detect likely nested scrollers, then probe their actual scrollTop
      // behavior. ChatGPT and other SPAs can expose a large scrollHeight on a
      // wrapper that is not the element that owns user scrolling.
      // Do not rely on overflowY alone. SPA pages can route wheel events
      // through clipped/transformed shells whose CSS does not advertise their
      // scroll ownership. Scan accessible frames too; resize sensors are
      // filtered centrally before ranking.
      const scrollCandidates = collectCaptureScrollCandidates(document, viewportWidth, viewportHeight);
      // Keep a second, less restrictive inventory for the trusted-wheel
      // probe. ChatGPT can place its conversation scroller inside a transformed
      // shell whose visible size/overflow styles fail the initial candidate
      // filters. If that happens, the old path saw windowRange=0, skipped the
      // real owner, and silently reported a successful 1/1 viewport capture.
      const allLiveScrollers = collectLiveCaptureScrollers(document);
      const describeScroller = (el) => {
        const rect = el.getBoundingClientRect();
        const style = getCaptureElementStyle(el);
        const className = typeof el.className === "string" ? el.className.trim().replace(/\s+/g, ".").slice(0, 180) : "";
        return {
          node: `${el.tagName?.toLowerCase() || "element"}${el.id ? `#${el.id}` : ""}${className ? `.${className}` : ""}`,
          connected: el.isConnected,
          scrollTop: Math.round(el.scrollTop),
          scrollLeft: Math.round(el.scrollLeft),
          scrollHeight: el.scrollHeight,
          clientHeight: el.clientHeight,
          range: Math.max(0, el.scrollHeight - el.clientHeight),
          overflowY: style.overflowY,
          flexDirection: style.flexDirection,
          scrollModel: isReverseCaptureScroller(el) ? "reverse-negative-scrollTop" : "normal-positive-scrollTop",
          rect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) }
        };
      };
      sendProgress(jobId, null, "", "", {
        event: "page-inventory",
        page: { origin: location.origin, path: location.pathname, title, viewport: { width: viewportWidth, height: viewportHeight, dpr: window.devicePixelRatio || 1 },
          document: { width: pageWidth, height: pageHeight, windowRange } },
        browser: navigator.userAgent,
        filteredCandidates: scrollCandidates.slice(0, 20).map((item) => describeScroller(item.element)),
        allScrollableElements: allLiveScrollers.slice(0, 80).map(describeScroller)
      });
      // Choose by observed behavior, not by comparing estimated document and
      // element heights. SPA shells such as ChatGPT can report similar ranges
      // for window and the real conversation scroller while only the latter
      // actually moves.
      sendProgress(jobId, null, "", "", getCaptureForegroundDiagnostic(document, window));
      const modalScope = pickedScope || findCaptureModalScope(document, window);
      const windowScrollVerified = modalScope ? false : await probeCaptureWindowScroll(window, windowRange);
      if (modalScope) {
        activeScroller = modalScope.scroller;
        const range = Math.max(0, activeScroller.scrollHeight - activeScroller.clientHeight);
        if (range > 2 && !await probeCaptureScrollContainer(activeScroller)) {
          throw new Error("目前彈出視窗的捲動區未通過驗證，請保持視窗開啟後重試。");
        }
        scrollProbeDiagnostics = "前景彈出視窗捲動已驗證";
        const modalRect=getCaptureElementRectInTopViewport(activeScroller,window);
        captureScrollInputPoint = {x:Math.round((Math.max(0,modalRect.left)+Math.min(viewportWidth,modalRect.right))/2),
          y:Math.round((Math.max(0,modalRect.top)+Math.min(viewportHeight,modalRect.bottom))/2)};
        sendProgress(jobId, null, "已偵測到彈出視窗，將擷取視窗內完整內容。", "", {
          event: "modal-scroll-preflight", manual: Boolean(pickedScope), selectedScroller: describeScroller(activeScroller) });
      } else {
        activeScroller = windowScrollVerified ? null :
          await selectCaptureScrollContainer(window, windowRange, scrollCandidates, document.scrollingElement, body);
      }
      if (!activeScroller) {
        if (windowScrollVerified) {
          // When Opera/Chromium refuses debugger attachment, the background
          // cannot synthesize a trusted wheel event. A reversible movement of
          // the real document scroller is sufficient proof for window capture;
          // requiring CDP wheel proof here incorrectly rejects ordinary pages.
          scrollProbeDiagnostics = `文件捲動已驗證；window=${Math.round(window.scrollY)}；document=${Math.round(document.scrollingElement?.scrollTop || 0)}；range=${Math.round(windowRange)}`;
          sendProgress(jobId, null, "", "", { event: "window-scroll-preflight", diagnostic: scrollProbeDiagnostics,
            window: { scrollY: window.scrollY, range: windowRange }, selectedScroller: null });
        } else {
        const fallbackPhotoPanel = scrollCandidates.find(candidate => candidate.facebookPhotoPanel)?.element;
        const fallbackPoint = fallbackPhotoPanel
          ? getCaptureScrollProbePoint(fallbackPhotoPanel, document, viewportWidth, viewportHeight)
          : { x: Math.round(viewportWidth * 0.68), y: Math.round(viewportHeight * 0.45) };
        const probeX = Math.min(viewportWidth - 1, Math.max(0, fallbackPoint.x));
        const probeY = Math.min(viewportHeight - 1, Math.max(0, fallbackPoint.y));
        const pointCandidates = [];
        for (let node = document.elementFromPoint(probeX, probeY); node && node !== body; node = node.parentElement) {
          if (!isCaptureResizeSensor(node) && node.scrollHeight - node.clientHeight > 32) pointCandidates.push(node);
        }
        const wheelCandidates = [...pointCandidates, ...scrollCandidates.map((candidate) => candidate.element), ...allLiveScrollers];
        const wheelProbe = await probeCaptureWheelScrollContainer(window, wheelCandidates, document.scrollingElement,
          async (deltaY) => {
            const response = await chrome.runtime.sendMessage({
              type: "scroll-capture-by-wheel", jobId,
              x: probeX, y: probeY, deltaY
            });
            if (response?.ok) await sleep(180);
            return response?.ok === true;
          },
          async () => sleep(60), document
        );
        if (wheelProbe.moved) captureScrollInputPoint = { x: probeX, y: probeY };
        const hit = document.elementFromPoint(probeX, probeY);
        scrollProbeDiagnostics = `wheel=${wheelProbe.dispatched ? "已送出" : "未送出"}；位置=${probeX},${probeY}；命中=${hit?.tagName?.toLowerCase() || "無"}${hit?.id ? `#${hit.id}` : ""}；位移=${wheelProbe.movement}；DOM可捲動元素=${allLiveScrollers.length}`;
        if (wheelProbe.scroller) {
          activeScroller = wheelProbe.scroller;
        } else if (wheelProbe.windowMoved) {
          // The first measurement may have happened while an SPA still had a
          // viewport-sized document shell. Once the wheel proves that the
          // window itself scrolls, refresh BOTH values used for canvas sizing;
          // updating only windowRange creates a viewport-height "full page".
          pageHeight = getCaptureDocumentHeight(root, body);
          windowRange = Math.max(0, pageHeight - viewportHeight);
        } else if ((windowRange > 32 || fallbackPhotoPanel) && wheelProbe.attempted && !wheelProbe.moved) {
          throw new Error(`找不到可驗證的頁面捲動來源；${scrollProbeDiagnostics}；候選數=${wheelCandidates.length}。為避免下載不完整圖片，已停止。`);
        } else if (resizeSensorHitTestOriginals.length && hit?.tagName === "IFRAME" && !wheelProbe.moved) {
          sendProgress(jobId, null, "", "", { event: "resize-sensor-iframe-hit-unresolved",
            diagnostic: scrollProbeDiagnostics, sensorCount: resizeSensorHitTestOriginals.length,
            message: "resize sensor 已穿透，但 iframe 內容沒有可驗證的捲動位置；不輸出只有目前畫面的圖片。" });
          throw new Error(`頁面內容位於 iframe，且未偵測到可驗證的捲動位置；${scrollProbeDiagnostics}。為避免把目前畫面誤當整頁，已停止。請確認 iframe 內容已載入後再試。`);
        }
        sendProgress(jobId, null, "", "", { event: "wheel-preflight", diagnostic: scrollProbeDiagnostics,
          selectedScroller: activeScroller ? describeScroller(activeScroller) : null,
          window: { scrollY: window.scrollY, range: windowRange }, inputPoint: captureScrollInputPoint });
        }
      }
      // A successful programmatic scrollTop probe is not proof that a SPA
      // actually uses that node. In particular, ChatGPT can contain large
      // inert/clipped DIVs whose scrollTop accepts values but whose user scroll
      // is owned by another node. Verify every selected element with a real
      // browser wheel event before sizing or stitching the output.
      if (activeScroller && !modalScope) {
        const probePoint = activeScroller.ownerDocument === document
          ? getCaptureScrollProbePoint(activeScroller, document, viewportWidth, viewportHeight)
          : { x: Math.round(viewportWidth * 0.68), y: Math.round(viewportHeight * 0.45) };
        const probeX = probePoint.x;
        const probeY = probePoint.y;
        const pointCandidates = [];
        for (let node = document.elementFromPoint(probeX, probeY); node && node !== body; node = node.parentElement) {
          if (!isCaptureResizeSensor(node) && node.scrollHeight - node.clientHeight > 32) pointCandidates.push(node);
        }
        const wheelProbe = await probeCaptureWheelScrollContainer(window, [
          ...pointCandidates,
          activeScroller,
          ...scrollCandidates.map((candidate) => candidate.element),
          ...allLiveScrollers
        ], document.scrollingElement, async (deltaY) => {
          const response = await chrome.runtime.sendMessage({
            type: "scroll-capture-by-wheel", jobId,
            x: probeX, y: probeY, deltaY
          });
          if (response?.ok) await sleep(180);
          return response?.ok === true;
        }, async () => sleep(60), document);
        if (wheelProbe.moved) captureScrollInputPoint = { x: probeX, y: probeY };
        const hit = document.elementFromPoint(probeX, probeY);
        scrollProbeDiagnostics = `已選容器=${activeScroller.tagName.toLowerCase()}${activeScroller.id ? `#${activeScroller.id}` : ""}；range=${Math.max(0, activeScroller.scrollHeight - activeScroller.clientHeight)}；wheel=${wheelProbe.dispatched ? "已送出" : "未送出"}；位置=${probeX},${probeY}；命中=${hit?.tagName?.toLowerCase() || "無"}${hit?.id ? `#${hit.id}` : ""}；位移=${wheelProbe.movement}；DOM可捲動元素=${allLiveScrollers.length}`;
        if (!wheelProbe.moved && windowRange > 32) {
          throw new Error(`捲動來源預檢未通過；${scrollProbeDiagnostics}；候選數=${scrollCandidates.length}。請將這段診斷回傳，以便精確修正；本次未產生長圖。`);
        }
        if (wheelProbe.scroller) activeScroller = wheelProbe.scroller;
        else if (wheelProbe.windowMoved) {
          activeScroller = null;
          pageHeight = getCaptureDocumentHeight(root, body);
          windowRange = Math.max(0, pageHeight - viewportHeight);
        }
        sendProgress(jobId, null, "", "", { event: "selected-scroller-verified", diagnostic: scrollProbeDiagnostics,
          selectedScroller: activeScroller ? describeScroller(activeScroller) : null,
          window: { scrollY: window.scrollY, range: windowRange }, inputPoint: captureScrollInputPoint });
      }
      activeScrollerIsReversed = isReverseCaptureScroller(activeScroller);
      sendProgress(jobId, null, "", "", { event: "scroll-model-detected",
        model: activeScrollerIsReversed ? "reverse-negative-scrollTop" : "normal-positive-scrollTop",
        scroller: activeScroller ? describeScroller(activeScroller) : { node: "window" } });
      const elementRange = activeScroller ? Math.max(0, activeScroller.scrollHeight - activeScroller.clientHeight) : 0;
      const scrollRange = activeScroller ? elementRange : windowRange;
      const captureStepHeight = activeScroller ? activeScroller.clientHeight : viewportHeight;
      // Unknown or data-heavy pages use the proven conservative stride. A
      // larger stride is selected only after a preflight confirms a static,
      // non-table page; see the mutation probe before the capture loop.
      const conservativeStride = getDynamicCaptureStride(captureStepHeight);
      let captureStepStride = conservativeStride;
      const chatGPTContentCapture = Boolean(!modalScope && activeScroller && /(^|\.)chatgpt\.com$/i.test(location.hostname));
      const iframeContentCapture = Boolean(activeScroller && activeScroller.ownerDocument !== document &&
        activeScroller.ownerDocument?.defaultView?.frameElement);
      const scrollerRect = activeScroller
        ? getCaptureElementRectInTopViewport(activeScroller, window) : null;
      const captureRect = activeScroller ? {
        left: Math.max(0, scrollerRect.left),
        top: Math.max(0, scrollerRect.top),
        width: Math.max(1, Math.min(viewportWidth, scrollerRect.right) - Math.max(0, scrollerRect.left)),
        height: Math.max(1, Math.min(viewportHeight, scrollerRect.bottom) - Math.max(0, scrollerRect.top))
      } : { left: 0, top: 0, width: viewportWidth, height: viewportHeight };
      captureControlCrop = modalScope ? captureRect : null;
      const captureViewportHeight = activeScroller
        ? Math.min(activeScroller.clientHeight, captureRect.height)
        : viewportHeight;
      // Preserve the visible left rail once at the top of the finished image.
      // It is fixed UI, so copying it into every 125 px overlap tile caused
      // repeated navigation labels; omitting it entirely made the v2.5.32
      // content-only crop lose the user's left-column context.
      const chatGPTLayout = chatGPTContentCapture
        ? getChatGPTCaptureLayout(captureRect)
        : { sidebarWidth: 0, contentWidth: captureRect.width, outputWidth: activeScroller ? captureRect.width : pageWidth };
      const chatGPTSidebarWidth = chatGPTLayout.sidebarWidth;
      let width = chatGPTLayout.outputWidth;
      let height = activeScroller ? captureViewportHeight + scrollRange : pageHeight;
      scrollerOriginal = activeScroller ? {
        x: activeScroller.scrollLeft,
        y: activeScroller.scrollTop,
        behavior: activeScroller.style.scrollBehavior
      } : null;
      if (activeScroller) {
        activeScroller.style.scrollBehavior = "auto";
        activeScroller.scrollTo(0, getCapturePhysicalScrollY(0, scrollRange, activeScrollerIsReversed));
      } else window.scrollTo(0, 0);

      const isVisible = (el, rect = el.getBoundingClientRect()) => {
        const style = getComputedStyle(el);
        return style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity || 1) !== 0 &&
          rect.width > 1 && rect.height > 1 && rect.right > 0 && rect.bottom > 0 &&
          rect.left < viewportWidth && rect.top < viewportHeight;
      };

      const mediaRail = modalScope ? null : getLinkedInMediaRail(location.hostname, activeScroller, captureRect,
        document, viewportWidth, viewportHeight);
      const mediaRailWidth = mediaRail?.width || 0;
      if (mediaRail) {
        width = mediaRailWidth + captureRect.width;
        height = Math.max(height, mediaRail.height);
        sendProgress(jobId, null, "", "", {event:"media-viewer-layout", mediaRail,
          contentRect:captureRect, outputWidth:width, placement:"left-once"});
      }

      // Snapshot compact fixed controls and wide sticky top headers. They
      // belong in the first tile, but repeated overlays obscure page content
      // in later tiles. Their pinned position is re-verified after scrolling
      // before any element is hidden; ordinary moving content is preserved.
      if (!modalScope && !chatGPTContentCapture && !iframeContentCapture) {
        const fixedCandidates = collectCaptureUiNodes(document).filter((element) => {
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return isVisible(element, rect) && (isFixedCaptureChrome(element, rect, viewportWidth, viewportHeight,
            () => style) || isCaptureFeedbackWidget(element, rect, viewportWidth));
        });
        repeatedFixedUi = fixedCandidates.filter((element) =>
          !fixedCandidates.some((other) => other !== element && other.contains(element)))
          .map((element) => ({ element, rect: element.getBoundingClientRect() }));
      }

      const dpr = window.devicePixelRatio || 1;
      const outputWidth = Math.round(width * dpr);
      const outputHeight = Math.round(height * dpr);
      if (outputWidth > 32767) {
        throw new Error(`頁面寬度 ${outputWidth} 像素超出瀏覽器單張圖片上限；請縮小瀏覽器縮放比例後重試。`);
      }
      const maxCanvasHeight = Math.min(16384, 32767, Math.floor(268435456 / outputWidth));
      const partCssHeight = Math.max(1, Math.floor(maxCanvasHeight / dpr));
      const partCount = Math.ceil(height / partCssHeight);
      if (partCount > 100) throw new Error(`頁面長度需要拆成 ${partCount} 張，超出安全下載數量。請改用「另存 PDF」。`);

      const scrollDescription = modalScope ? "前景彈出視窗" : activeScroller ? "內部捲動區" : "整個頁面";

      // Detect the complete edge sidebar, not just its outer fixed element.
      // Frameworks may mark inner controls/containers fixed or sticky too; if
      // those descendants are hidden independently, labels remain but inputs
      // disappear in stitched segments.
      const isSidebarIdentity = (el) => {
        const identity = `${el.id || ""} ${el.className?.baseVal || el.className || ""} ${el.getAttribute?.("aria-label") || ""} ${el.getAttribute?.("data-testid") || ""}`;
        return /sidebar|side[-_ ]?panel|sidenav/i.test(identity);
      };
      const isPersistentSidePanel = (el, rect = el.getBoundingClientRect()) => {
        return isCaptureSidebarPanel(el, rect, viewportWidth, viewportHeight, getComputedStyle);
      };
      const sidebarCandidates = (modalScope || chatGPTContentCapture || iframeContentCapture) ? [] : [...document.querySelectorAll("body *")]
        .filter((el) => isVisible(el) && isPersistentSidePanel(el));
      const persistentSidePanelRoots = sidebarCandidates.filter((el) => {
        for (let parent = el.parentElement; parent && parent !== body; parent = parent.parentElement) {
          if (sidebarCandidates.includes(parent)) return false;
        }
        return true;
      });
      // Side rails can have full-height outer boxes behind the fixed banner.
      // Their later, header-hidden capture must never overwrite that banner.
      const headerBottom = Math.max(0, ...[...document.querySelectorAll('header,[role="banner"],.bd-header,.navbar')]
        .filter(el => isVisible(el))
        .map(el => el.getBoundingClientRect())
        .filter(rect => rect.top <= 2 && rect.bottom > 0 &&
          rect.height < viewportHeight * 0.35 && rect.width >= viewportWidth * 0.65)
        .map(rect => rect.bottom));
      persistentSidePanelRegions = persistentSidePanelRoots.map((el) => {
        const rect = el.getBoundingClientRect();
        let backgroundColor = "#ffffff";
        for (let node = el; node && node !== body; node = node.parentElement) {
          const candidate = getComputedStyle(node).backgroundColor;
          if (candidate && candidate !== "transparent" && !/^rgba\([^)]*,\s*0\s*\)$/i.test(candidate)) {
            backgroundColor = candidate;
            break;
          }
        }
        const panelLeft = Math.max(0, rect.left);
        const panelRight = Math.min(viewportWidth, rect.right);
        const scrollCandidates = [el, ...el.querySelectorAll("*")].filter((node) => {
          if (node === activeScroller) return false;
          const style = getComputedStyle(node);
          const range = node.scrollHeight - node.clientHeight;
          return /(auto|scroll|overlay|hidden)/.test(style.overflowY) && range > 32 &&
            node.clientHeight >= viewportHeight * 0.3 && node.clientWidth >= (panelRight - panelLeft) * 0.55;
        });
        scrollCandidates.sort((a, b) =>
          (b.scrollHeight - b.clientHeight) * b.clientWidth - (a.scrollHeight - a.clientHeight) * a.clientWidth
        );
        const panelScroller = scrollCandidates[0] || null;
        return {
          left: panelLeft,
          right: panelRight,
          startCss: Math.max(headerBottom, rect.top + window.scrollY, 0),
          backgroundColor,
          scroller: panelScroller,
          scrollRange: panelScroller ? Math.max(0, panelScroller.scrollHeight - panelScroller.clientHeight) : 0,
          contentHeight: panelScroller ? panelScroller.scrollHeight : viewportHeight,
          originalScrollTop: panelScroller ? panelScroller.scrollTop : 0,
          originalScrollBehavior: panelScroller?.style.scrollBehavior || ""
        };
      }).filter((panel) => panel.right > panel.left);
      const isRelatedToPersistentSidePanel = (el) => persistentSidePanelRoots.some((rootEl) =>
        rootEl === el || rootEl.contains(el) || el.contains(rootEl)
      );
      if (chatGPTContentCapture) {
        // The full page screenshot includes the ChatGPT sidebar, fixed composer,
        // and floating controls in every small overlap tile. Capture only the
        // measured conversation viewport and temporarily hide those controls.
        const candidates = new Set();
        for (const form of document.querySelectorAll("form,[data-testid*='composer'],[data-testid*='prompt']")) {
          const rect = form.getBoundingClientRect();
          if (isVisible(form, rect) && rect.bottom >= viewportHeight * 0.55 && rect.height <= 280 &&
              rect.width >= viewportWidth * 0.25) candidates.add(form);
        }
        for (const editor of document.querySelectorAll("textarea,[contenteditable]:not([contenteditable='false'])")) {
          const rect = editor.getBoundingClientRect();
          if (!isVisible(editor, rect) || rect.bottom < viewportHeight * 0.55 || rect.height > 180) continue;
          const form = editor.closest("form");
          let overlay = form || editor;
          // Some ChatGPT builds use nested DIVs instead of a FORM. Walk only
          // the compact bottom composer subtree, never the whole scroll pane.
          for (let parent = overlay.parentElement; parent && parent !== activeScroller && parent !== body; parent = parent.parentElement) {
            const parentRect = parent.getBoundingClientRect();
            if (parentRect.height > 280) break;
            if (parentRect.bottom >= viewportHeight * 0.55 && parentRect.width >= viewportWidth * 0.25) overlay = parent;
          }
          const overlayRect = overlay.getBoundingClientRect();
          if (overlayRect.height <= 280 && overlayRect.bottom >= viewportHeight * 0.55 &&
              overlayRect.width >= viewportWidth * 0.25) candidates.add(overlay);
        }
        for (const el of document.querySelectorAll("button,[role='button']")) {
          const rect = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          const label = `${el.getAttribute("aria-label") || ""} ${el.getAttribute("data-testid") || ""}`;
          const centerX = captureRect.left + captureRect.width / 2;
          const centerControl = rect.width <= 100 && rect.height <= 100 && rect.top >= viewportHeight * 0.55 &&
            Math.abs((rect.left + rect.width / 2) - centerX) <= Math.max(80, captureRect.width * 0.08);
          const floatingControl = ["fixed", "sticky", "absolute"].includes(style.position) && rect.width <= 120 && rect.height <= 120 &&
            (rect.top >= viewportHeight * 0.62 || rect.right >= viewportWidth * 0.94 || centerControl);
          const scrollControl = /scroll.*bottom|bottom.*scroll|scroll-to-bottom|jump.*latest|latest.*message/i.test(label);
          if (isVisible(el, rect) && (floatingControl || scrollControl)) candidates.add(el);
        }
        const roots = [...candidates].filter((el) => ![...candidates].some((other) => other !== el && other.contains(el)));
        chatGPTHiddenUi = roots.map((element) => ({ element,
          visibility: element.style.getPropertyValue("visibility"),
          priority: element.style.getPropertyPriority("visibility") }));
        for (const item of chatGPTHiddenUi) item.element.style.setProperty("visibility", "hidden", "important");
        sendProgress(jobId, null, "", "", { event: "chatgpt-ui-filter", contentRect: captureRect,
          hiddenControls: chatGPTHiddenUi.map(({ element }) => {
            const rect = element.getBoundingClientRect();
            return { tag: element.tagName?.toLowerCase(), testId: element.getAttribute?.("data-testid") || "",
              label: element.getAttribute?.("aria-label") || "", position: getComputedStyle(element).position,
              rect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) } };
          }) });
      }
      const outputScaleX = dpr;
      for (let partIndex = 0; partIndex < partCount; partIndex++) {
        const startCss = partIndex * partCssHeight;
        const heightCss = Math.min(partCssHeight, height - startCss);
        canvases.push({ canvas: null, ctx: null, mainBlob: null, startCss, heightCss });
      }
      const ensurePartCanvas = (part) => {
        if (part.canvas) return;
        const canvas = document.createElement("canvas");
        canvas.width = outputWidth;
        canvas.height = Math.max(1, Math.round(part.heightCss * dpr));
        const ctx = canvas.getContext("2d", { alpha: false });
        if (!ctx) throw new Error("無法建立截圖拼接畫布。");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        for (const panel of persistentSidePanelRegions) {
          ctx.fillStyle = panel.backgroundColor;
          ctx.fillRect(panel.left * outputScaleX, 0, (panel.right - panel.left) * outputScaleX, canvas.height);
        }
        part.canvas = canvas;
        part.ctx = ctx;
      };
      const expandCaptureHeight = (measuredHeight) => {
        if (!Number.isFinite(measuredHeight) || measuredHeight <= height + 2) return false;
        const oldHeight = height;
        height = measuredHeight;
        let cursor = oldHeight;
        const lastPart = canvases.at(-1);
        if (lastPart && Math.abs(lastPart.startCss + lastPart.heightCss - oldHeight) <= 2 && !lastPart.mainBlob) {
          const expandedPartHeight = Math.min(partCssHeight, height - lastPart.startCss);
          if (expandedPartHeight > lastPart.heightCss && lastPart.canvas) {
            const expandedCanvas = document.createElement("canvas");
            expandedCanvas.width = outputWidth;
            expandedCanvas.height = Math.max(1, Math.round(expandedPartHeight * dpr));
            const expandedContext = expandedCanvas.getContext("2d", { alpha: false });
            if (!expandedContext) throw new Error("無法擴充分段截圖畫布。");
            expandedContext.fillStyle = "#ffffff";
            expandedContext.fillRect(0, 0, expandedCanvas.width, expandedCanvas.height);
            expandedContext.drawImage(lastPart.canvas, 0, 0);
            lastPart.canvas.width = 1;
            lastPart.canvas.height = 1;
            lastPart.canvas = expandedCanvas;
            lastPart.ctx = expandedContext;
          }
          lastPart.heightCss = expandedPartHeight;
          cursor = lastPart.startCss + expandedPartHeight;
        }
        while (cursor < height - 2) {
          const partHeight = Math.min(partCssHeight, height - cursor);
          canvases.push({ canvas: null, ctx: null, mainBlob: null, startCss: cursor, heightCss: partHeight });
          cursor += partHeight;
          if (canvases.length > 100) throw new Error("動態載入後的頁面過長，超出安全分段下載數量；請改用「另存 PDF」。");
        }
        sendProgress(jobId, null, "", "", { event: "page-height-expanded", previousHeight: oldHeight,
          newHeight: height, parts: canvases.length, outputCoveredCss });
        return true;
      };
      const getFooterTop = () => {
        if (activeScroller) return Infinity;
        const footers = [...document.querySelectorAll("footer,[role='contentinfo']")]
          .filter(el => !el.closest("article, main article") && el.getBoundingClientRect().height > 0);
        return footers.length ? Math.min(...footers.map(el => el.getBoundingClientRect().top + window.scrollY)) : Infinity;
      };
      const drawAcrossParts = (image, sourceX, sourceY, sourceWidth, sourceHeight, destXCss, destYCss, destWidthCss, destHeightCss, excludePanels = false) => {
        const destBottomCss = destYCss + destHeightCss;
        for (const part of canvases) {
          const overlapTop = Math.max(destYCss, part.startCss);
          const overlapBottom = Math.min(destBottomCss, part.startCss + part.heightCss);
          if (overlapBottom <= overlapTop) continue;
          ensurePartCanvas(part);
          const sourcePerCss = sourceHeight / Math.max(0.001, destHeightCss);
          const sourcePartY = sourceY + (overlapTop - destYCss) * sourcePerCss;
          const sourcePartHeight = (overlapBottom - overlapTop) * sourcePerCss;
          const destinationY = (overlapTop - part.startCss) * dpr;
          const destinationHeight = (overlapBottom - overlapTop) * dpr;
          const destinationX = destXCss * outputScaleX;
          const destinationWidth = destWidthCss * outputScaleX;
          if (excludePanels && persistentSidePanelRegions.length) {
            part.ctx.save();
            part.ctx.beginPath();
            part.ctx.rect(0, destinationY, outputWidth, destinationHeight);
            for (const panel of persistentSidePanelRegions) {
              const mask = getCapturePanelMask(panel, overlapTop, overlapBottom, getFooterTop());
              if (mask) part.ctx.rect(panel.left * outputScaleX, (mask.top - part.startCss) * dpr,
                (panel.right - panel.left) * outputScaleX, mask.height * dpr);
            }
            part.ctx.clip("evenodd");
          }
          part.ctx.drawImage(image, sourceX, sourcePartY, sourceWidth, sourcePartHeight,
            destinationX, destinationY, destinationWidth, destinationHeight);
          if (excludePanels && persistentSidePanelRegions.length) part.ctx.restore();
        }
      };

      const flushCompleteParts = async (coveredCss) => {
        for (let index = 0; index < canvases.length; index++) {
          const part = canvases[index];
          if (part.mainBlob || !part.canvas || part.startCss + part.heightCss > coveredCss + 2) continue;
          // Keep the intermediate stitched tile lossless. The selected output
          // format is applied exactly once after all crops and overlays finish.
          part.mainBlob = await canvasToBlob(part.canvas, "image/png");
          part.canvas.width = 1;
          part.canvas.height = 1;
          part.canvas = null;
          part.ctx = null;
          sendProgress(jobId, { done: index + 1, total: canvases.length, message: `第 ${index + 1} / ${canvases.length} 張已拼接` },
            `已完成 ${index + 1} / ${canvases.length} 張頁面分段，繼續擷取…`);
        }
      };

      const setScrollY = (value) => activeScroller
        ? activeScroller.scrollTo(0, getCapturePhysicalScrollY(value,
          Math.max(0, activeScroller.scrollHeight - activeScroller.clientHeight), activeScrollerIsReversed))
        : window.scrollTo(0, value);
      const getScrollY = () => activeScroller
        ? getCaptureLogicalScrollY(activeScroller, activeScrollerIsReversed,
          Math.max(0, activeScroller.scrollHeight - activeScroller.clientHeight))
        : window.scrollY;
      const getMaxScrollY = () => activeScroller
        ? Math.max(0, activeScroller.scrollHeight - activeScroller.clientHeight)
        : Math.max(0, Math.max(root.scrollHeight, body.scrollHeight || 0, root.clientHeight) - viewportHeight);
      const scrollToAndWait = async (value) => {
        if (modalScope && !verifyCaptureModalScope(modalScope, document, window)) {
          throw new Error("擷取中的彈出視窗已關閉或被其他視窗遮住，已停止擷取。");
        }
        const requestedY = Math.max(0, value);
        const previousY = getScrollY();
        const maxY = getMaxScrollY();
        const bottomTolerance = 24;
        if (evaluateCaptureScrollClamp(requestedY, maxY, maxY, bottomTolerance).overrun) {
          throw new Error(`頁面捲動範圍在擷取途中改變（要求 ${Math.round(requestedY)} px，目前上限 ${Math.round(maxY)} px），為避免輸出不完整圖片，已停止擷取。`);
        }
        const targetY = Math.min(requestedY, maxY);
        // The popup no longer needs a visible animation. Instant positioning
        // avoids spending hundreds of milliseconds animating every small tile;
        // we still verify the settled position and wait for page rendering.
        if (activeScroller) setScrollY(targetY);
        else window.scrollTo(0, targetY);
        const start = performance.now();
        let settledFrames = 0;
        let wheelFallbackAttempts = 0;
        let lastWheelFallbackAt = 0;
        while (performance.now() - start < 5000) {
          await sleep(50);
          let observedY = getScrollY();
          const withinWheelSettleWindow = evaluateCaptureScrollClamp(
            requestedY, getMaxScrollY(), observedY, bottomTolerance, previousY
          ).settledNearTarget;
          if (Math.abs(targetY - observedY) > 3 && !withinWheelSettleWindow &&
              performance.now() - start >= 350 && performance.now() - lastWheelFallbackAt >= 300 &&
              wheelFallbackAttempts < 6 && backgroundMode === "debugger") {
            wheelFallbackAttempts++;
            lastWheelFallbackAt = performance.now();
            const windowBeforeWheel = window.scrollY;
            const documentScroller = document.scrollingElement;
            const documentBeforeWheel = documentScroller?.scrollTop || 0;
            const liveScrollers = collectLiveCaptureScrollers(document);
            const candidatePositions = new Map(liveScrollers.map((element) => [element, element.scrollTop]));
            try {
              const wheelDeltaY = getCaptureWheelCorrection(Math.min(targetY, getMaxScrollY()), getScrollY());
              const wheelDirection = Math.sign(wheelDeltaY);
              const wheelResult = await chrome.runtime.sendMessage({
                type: "scroll-capture-by-wheel",
                jobId,
                // Use the exact point that the preflight proved scrollable.
                // The viewport center can hit a code block, toolbar, or a
                // different nested pane on ChatGPT and leave the main feed at 0.
                x: captureScrollInputPoint?.x ?? Math.round(viewportWidth * 0.68),
                y: captureScrollInputPoint?.y ?? Math.round(viewportHeight * 0.45),
                // Recompute the signed remaining distance on every attempt.
                // An overshoot must move upward, and a short remainder must
                // not be expanded into an unconditional downward quantum.
                deltaY: wheelDeltaY
              });
              let movedCandidate = null;
              if (wheelResult?.ok) {
                await sleep(180);
                if (modalScope) {
                  // The chosen foreground owner is locked; wheel motion must not switch to the background.
                } else if ((window.scrollY - windowBeforeWheel) * wheelDirection > 3) {
                  activeScroller = null;
                  activeScrollerIsReversed = false;
                } else if (documentScroller && (documentScroller.scrollTop - documentBeforeWheel) * wheelDirection > 3) {
                  activeScroller = documentScroller;
                  activeScrollerIsReversed = isReverseCaptureScroller(activeScroller);
                } else {
                  movedCandidate = findMovedCaptureScroller(document, candidatePositions, wheelDirection);
                  if (movedCandidate) {
                    activeScroller = movedCandidate.element;
                    activeScrollerIsReversed = isReverseCaptureScroller(activeScroller);
                  }
                }
                observedY = getScrollY();
              }
              const largestChanges = [...candidatePositions.entries()]
                .map(([element, before]) => ({ element, before, after: element.scrollTop, delta: element.scrollTop - before }))
                .filter((item) => Math.abs(item.delta) > 2)
                .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 8)
                .map((item) => ({ node: describeScroller(item.element), before: item.before, after: item.after, delta: item.delta }));
              sendProgress(jobId, null, "", "", { event: "wheel-fallback-attempt", attempt: wheelFallbackAttempts,
                responseOk: wheelResult?.ok === true, requestedY, beforeY: previousY, observedY,
                deltaY: wheelDeltaY, point: captureScrollInputPoint, windowBefore: windowBeforeWheel, windowAfter: window.scrollY,
                documentScrollerBefore: documentBeforeWheel, documentScrollerAfter: documentScroller?.scrollTop || 0,
                activeScrollerAfter: activeScroller ? describeScroller(activeScroller) : { node: "window", scrollY: window.scrollY },
                movedCandidate: movedCandidate ? describeScroller(movedCandidate.element) : null, changedNodes: largestChanges });
            } catch (error) {
              sendProgress(jobId, null, "", "", { event: "wheel-fallback-error", attempt: wheelFallbackAttempts,
                message: error?.message || String(error), stack: error?.stack || "" });
              console.warn("CDP 滾輪捲動備援失敗：", error);
            }
          }
          const currentPolicy = evaluateCaptureScrollClamp(
            requestedY, getMaxScrollY(), observedY, bottomTolerance, previousY
          );
          if (Math.abs(observedY - targetY) <= 3 || currentPolicy.settledNearTarget) {
            if (++settledFrames >= 3) break;
          } else settledFrames = 0;
        }
        const actualY = getScrollY();
        const currentMaxY = getMaxScrollY();
        sendProgress(jobId, null, "", "", { event: "scroll-settled", requestedY, targetY, actualY, currentMaxY,
          previousY, elapsedMs: Math.round(performance.now() - start), wheelFallbackAttempts,
          owner: activeScroller ? describeScroller(activeScroller) : { node: "window", scrollY: window.scrollY, range: currentMaxY },
          inputPoint: captureScrollInputPoint });
        // Browsers can clamp a requested final position by more than a fixed
        // pixel tolerance when lazy content changes the document height.
        // Accept the discrepancy only when the page really reached its live
        // maximum; a mid-page stall still fails closed.
        const scrollPolicy = evaluateCaptureScrollClamp(requestedY, currentMaxY, actualY, bottomTolerance, previousY);
        if (Math.abs(actualY - targetY) > 3 && !scrollPolicy.reachedBottom && !scrollPolicy.settledNearTarget) {
          const elementLabel = (element) => {
            const id = element?.id ? `#${element.id}` : "";
            const className = typeof element?.className === "string"
              ? `.${element.className.trim().split(/\s+/).filter(Boolean).slice(0, 3).join(".")}` : "";
            return `${element?.tagName?.toLowerCase?.() || "element"}${id}${className}${element?.isConnected === false ? "（已脫離 DOM）" : ""}`;
          };
          const owner = activeScroller
            ? `${elementLabel(activeScroller)}（scrollTop ${Math.round(activeScroller.scrollTop)} / range ${Math.max(0, activeScroller.scrollHeight - activeScroller.clientHeight)}）`
            : `window（scrollY ${Math.round(window.scrollY)} / range ${Math.round(getMaxScrollY())}）`;
          throw new Error(`網頁沒有捲動到第 ${Math.round(targetY)} px（目前 ${Math.round(actualY)} px）；實際追蹤容器 ${owner}；滾輪重試 ${wheelFallbackAttempts}/6 次；背景模式 ${backgroundMode}；預檢：${scrollProbeDiagnostics}。已停止以免重複截取同一畫面。`);
        }
        if (scrollPolicy.reachedBottom || (requestedY > actualY + 3 && actualY >= currentMaxY - 3)) {
          bottomClampPx = Math.max(bottomClampPx, requestedY - actualY);
        }
        await sleep(100);
        return actualY;
      };

      // Fast path: take a short, reversible scroll probe. Only pages with no
      // table/grid/canvas content, no known Garmin app surface, and no DOM
      // mutations during the probe use the former ~70%-viewport stride.
      // Uncertain or data-heavy pages keep a 40%-viewport stride (60% overlap)
      // to cover virtualized rows and delayed images while reducing tile count.
      const hasDataHeavyContent = Boolean(
        /(^|\.)garmin\.com$/i.test(location.hostname) ||
        document.querySelector("table,[role='grid'],[role='table'],canvas")
      );
      let fastStaticStride = false;
      if (shouldProbeFastStaticCapture(hasDataHeavyContent, scrollRange, captureStepHeight, "MutationObserver" in window)) {
        const fastStride = getFastStaticCaptureStride(captureStepHeight);
        let mutationSeen = false;
        const observer = new MutationObserver((records) => { if (records.length) mutationSeen = true; });
        // Ignore sticky-header style/class changes; they are not evidence that
        // article rows were virtualized. Text/node replacement still forces
        // the conservative stride.
        const mutationRoots = [...new Set([body, activeScroller?.ownerDocument?.body].filter(Boolean))];
        for (const mutationRoot of mutationRoots) {
          observer.observe(mutationRoot, { subtree: true, childList: true, characterData: true });
        }
        try {
          await scrollToAndWait(Math.min(fastStride, scrollRange));
        } finally {
          observer.disconnect();
        }
        await scrollToAndWait(0);
        if (!mutationSeen) {
          captureStepStride = fastStride;
          fastStaticStride = true;
        }
      }
      const steps = [];
      for (let y = 0; y < scrollRange; y += captureStepStride) steps.push(y);
      if (!steps.length || steps.at(-1) !== scrollRange) steps.push(scrollRange);
      const uniqueSteps = [...new Set(steps)];
      sendProgress(jobId, { done: 0, total: uniqueSteps.length, message: `已偵測${scrollDescription}，可捲動 ${Math.round(scrollRange)} px，共 ${uniqueSteps.length} 段…` },
        `已啟動完整頁面截圖：${scrollDescription}，${uniqueSteps.length} 段（${imageOptions.label}）；可關閉擴充功能視窗。`);
      // Protect the panel and its ancestor chain. Some SPA frameworks put a
      // fixed sidebar inside a fixed application shell; hiding that shell also
      // removes every navigation label even though the sidebar itself was
      // correctly classified and excluded from the page crop.
      for (const panel of persistentSidePanelRegions) {
        if (!panel.scroller) continue;
        panel.scroller.style.scrollBehavior = "auto";
        panel.scroller.scrollTop = 0;
      }

      let outputCoveredCss = 0;
      for (let i = 0; i < uniqueSteps.length; i++) {
        const liveHeightBeforeScroll = activeScroller
          ? captureViewportHeight + getMaxScrollY()
          : getCaptureDocumentHeight(root, body);
        expandCaptureHeight(liveHeightBeforeScroll);
        const isLastPlannedSegment = i === uniqueSteps.length - 1;
        const frontierTarget = i === 0
          ? 0
          : getNextCaptureTarget(outputCoveredCss, captureViewportHeight, captureStepStride, i === 1);
        // The final planned tile may reach the live tail only if the newly
        // measured page has not grown beyond the pixels already covered.
        const liveMaxBeforeScroll = getMaxScrollY();
        const y = getPageCaptureTarget(frontierTarget, liveMaxBeforeScroll,
          shouldJumpToCaptureTail(isLastPlannedSegment, liveMaxBeforeScroll, outputCoveredCss));
        sendProgress(jobId, { done: i, total: uniqueSteps.length, message: `擷取第 ${i + 1} / ${uniqueSteps.length} 段…` },
          `正在擷取完整網頁（${imageOptions.label}）…`);
        const actualY = await scrollToAndWait(y);
        const liveHeightAfterScroll = activeScroller
          ? captureViewportHeight + getMaxScrollY()
          : getCaptureDocumentHeight(root, body);
        expandCaptureHeight(liveHeightAfterScroll);
        // Static pages verified by the reversible probe need less paint time;
        // keep the longer delay on dynamic/unknown pages to avoid missing rows.
        await sleep(fastStaticStride ? 110 : 260);
        if (i >= 0) {
          repeatedFixedUiFiltered = true;
          const verifiedFixedUi = (i > 0 ? repeatedFixedUi : []).filter(({ element, rect }) =>
            isRepeatedFixedCaptureUi(element, rect, viewportWidth, viewportHeight, getComputedStyle));
          for (const element of collectCaptureUiNodes(document)) {
            const rect = element.getBoundingClientRect();
            if (isVisible(element, rect) && ((i > 0 && isCaptureFeedbackWidget(element, rect, viewportWidth)) || isCaptureBackToTop(element, rect)) &&
                !verifiedFixedUi.some(item => item.element === element)) verifiedFixedUi.push({element});
          }
          const newlyHidden = verifiedFixedUi.filter(({element}) =>
            !repeatedFixedUiOriginals.some(item => item.element === element)).map(({ element }) => ({
            element,
            visibility: element.style.getPropertyValue("visibility"),
            priority: element.style.getPropertyPriority("visibility")
          }));
          repeatedFixedUiOriginals.push(...newlyHidden);
          for (const item of newlyHidden) item.element.style.setProperty("visibility", "hidden", "important");
          sendProgress(jobId, null, "", "", { event: "repeated-pinned-ui-filter",
            hiddenCount: repeatedFixedUiOriginals.length,
            controls: repeatedFixedUiOriginals.map(({ element }) => {
              const rect = element.getBoundingClientRect();
              return { tag: element.tagName?.toLowerCase() || "element", id: element.id || "",
                rect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) } };
            }) });
        }
        const documentClip = null;
        scrollbarPaint.refresh();
        const captured = await captureSegmentWithRetry(jobId, windowId, segmentCaptureOptions, `第 ${i + 1} 段`);
        const image = await loadImage(captured.dataUrl);
        if (modalScope && !verifyCaptureModalScope(modalScope, document, window)) {
          image.close?.();
          throw new Error("彈出視窗在截圖期間已關閉或被遮住，已停止擷取。");
        }
        sendProgress(jobId, null, "", "", { event: "segment-capture-geometry",
          documentClip, viewport: { width: viewportWidth, height: viewportHeight }, bottomGutterCss, dpr });

        sendProgress(jobId, null, "", "", { event: "segment-captured", segment: i + 1, total: uniqueSteps.length,
          scrollY: actualY, image: { width: image.width, height: image.height }, outputCoveredCss,
          sourceOrigin: captured.source || "debugger-or-tab-capture", segmentFormat: "png-lossless" });
        const sourceRect = mapNativeCaptureRect(captureRect, image.width, image.height, viewportWidth, bottomGutterCss);
        // Do not stretch a short screenshot to the full CSS viewport. That
        // distorts text and shifts tile seams; use the device pixel ratio for
        // vertical source coordinates and track the pixels actually present.
        const sourceScaleY = sourceRect.scaleY;
        const sourceCssHeight = getCaptureSourceCssHeight(sourceRect.height, sourceScaleY);
        const expectedSourceCssHeight = captureRect.height;
        if (i === 0 && Math.abs(sourceCssHeight - expectedSourceCssHeight) > 2) {
          sendProgress(jobId, null, "偵測到瀏覽器截圖高度與視窗不同，將依實際影像尺寸拼接，必要時補擷取頁尾…", "warning", {
            event: "capture-frame-size-mismatch",
            expectedCssHeight: expectedSourceCssHeight,
            actualCssHeight: sourceCssHeight,
            imageHeight: image.height,
            dpr
          });
        }
        const sourceTopCss = i === 0 ? 0 : outputCoveredCss - actualY;
        if (isCoveredClampedTail(sourceTopCss, sourceCssHeight, outputCoveredCss, actualY, getMaxScrollY(), bottomClampPx)) {
          // At a short-clamped page tail this frame adds no pixels: the prior
          // tile already reaches the actual visible bottom. The reported max
          // may be a few pixels too large (e.g. 4099 vs 4068); skip this empty
          // overlap and let the verified tail-trim step use the covered edge.
          image.close?.();
          break;
        }
        if (sourceTopCss < -2 || sourceTopCss >= sourceCssHeight) {
          image.close?.();
          throw new Error(`拼接位置不連續（第 ${i + 1} 段：要求 ${Math.round(y)} px、實際 ${Math.round(actualY)} px、已覆蓋 ${Math.round(outputCoveredCss)} px、視窗 ${Math.round(captureViewportHeight)} px），已停止以免輸出缺列。`);
        }
        const firstTileLimit = i === 0
          ? getFirstCaptureTileLimit(height, captureViewportHeight, captureStepStride, fastStaticStride, uniqueSteps.length === 1)
          : sourceCssHeight - sourceTopCss;
        const drawCssHeight = getCaptureDrawableCssHeight(sourceRect.height, sourceScaleY, sourceTopCss,
          Math.min(firstTileLimit, sourceCssHeight - sourceTopCss, height - outputCoveredCss));
        if (drawCssHeight <= 0) { image.close?.(); break; }
        const sourcePixelTop = sourceRect.y + Math.round(Math.max(0, sourceTopCss) * sourceScaleY);
        const sourcePixelLeft = sourceRect.x;
        const sourcePixelWidth = Math.min(image.width - sourcePixelLeft, sourceRect.width);
        const sourcePixelHeight = Math.min(sourceRect.y + sourceRect.height - sourcePixelTop, Math.round(drawCssHeight * sourceScaleY));
        const destinationPixelHeight = Math.round(drawCssHeight * dpr);
        if (sourcePixelHeight <= 0 || destinationPixelHeight <= 0) {
          image.close?.();
          throw new Error(`第 ${i + 1} 段截圖高度無效，已停止以免下載不完整長圖。`);
        }
        if (chatGPTContentCapture && i === 0 && chatGPTSidebarWidth > 0) {
          const railHeightCss = Math.min(viewportHeight, height);
          const railWidthPixels = Math.min(image.width, Math.round(chatGPTSidebarWidth * sourceRect.scaleX));
          const railHeightPixels = Math.min(image.height, Math.round(railHeightCss * sourceScaleY));
          drawAcrossParts(image, 0, 0, railWidthPixels, railHeightPixels,
            0, 0, chatGPTSidebarWidth, railHeightCss, false);
          sendProgress(jobId, null, "", "", { event: "chatgpt-sidebar-preserved-once",
            width: chatGPTSidebarWidth, height: railHeightCss });
        }
        if (mediaRail && i === 0) {
          const rail = mapNativeCaptureRect(mediaRail, image.width, image.height, viewportWidth, bottomGutterCss);
          const railHeightCss = rail.height / rail.scaleY;
          drawAcrossParts(image, rail.x, rail.y, rail.width, rail.height,
            0, 0, mediaRailWidth, railHeightCss, false);
          sendProgress(jobId, null, "", "", {event:"media-viewer-preserved-once",
            width:mediaRailWidth, height:railHeightCss});
        }
        const mainDestinationX = chatGPTContentCapture ? chatGPTSidebarWidth : mediaRailWidth;
        drawAcrossParts(image, sourcePixelLeft, sourcePixelTop, sourcePixelWidth, sourcePixelHeight,
          mainDestinationX, outputCoveredCss, chatGPTContentCapture ? chatGPTLayout.contentWidth : captureRect.width, drawCssHeight, true);
        outputCoveredCss += drawCssHeight;
        sendProgress(jobId, null, "", "", { event: "segment-stitched", segment: i + 1, total: uniqueSteps.length,
          drawCssHeight, outputCoveredCss, pageHeight: height, dimensions: { width: outputWidth, height: outputHeight } });
        image.close?.();
        await flushCompleteParts(outputCoveredCss);
        // The physical frame can end before the nominal viewport. At the
        // live bottom, hand the uncovered strip to the tail capture instead
        // of taking the same scroll frame again.
        if (hasCoveredBottomFrame(actualY, getMaxScrollY(), outputCoveredCss, sourceCssHeight, dpr, bottomClampPx)) {
          sendProgress(jobId, null, "", "", { event: "capture-bottom-frame-covered",
            actualY, reportedMaxY: getMaxScrollY(), bottomClampPx, outputCoveredCss, sourceCssHeight });
          break;
        }
        if (i === uniqueSteps.length - 1 && outputCoveredCss < height - 2) {
          // Infinite-scroll sites can extend after the original last planned
          // tile. Add another iteration and keep following the covered edge.
          uniqueSteps.push(null);
          sendProgress(jobId, { done: i + 1, total: uniqueSteps.length,
            message: `頁面新增內容，延長擷取至第 ${uniqueSteps.length} 段…` },
            "偵測到頁面載入更多內容，正在接續擷取…");
        }
      }

      // A page may report a taller preflight size, then settle to a shorter
      // live document as lazy/virtualized content finishes rendering. If the
      // final scroll was clamped at the actual document bottom and the height
      // delta matches that clamp, trim only the now-nonexistent tail. Keep the
      // captured pixels intact; do not synthesize or stretch image data.
      {
        const reportedLiveDocumentHeight = activeScroller
          ? captureViewportHeight + getMaxScrollY()
          : Math.max(root.scrollHeight, body.scrollHeight || 0, root.clientHeight);
        const nearClampedBottom = bottomClampPx > 0 && bottomClampPx <= 64 &&
          getScrollY() >= getMaxScrollY() - bottomClampPx - 3;
        const liveDocumentHeight = nearClampedBottom
          ? Math.min(reportedLiveDocumentHeight, getScrollY() + captureViewportHeight)
          : reportedLiveDocumentHeight;
        if (canTrimCaptureTail(height, liveDocumentHeight, outputCoveredCss, getScrollY(), getMaxScrollY(), bottomClampPx)) {
          height = liveDocumentHeight;
          const keepPartCount = Math.max(1, Math.ceil(height / partCssHeight));
          for (const droppedPart of canvases.splice(keepPartCount)) {
            if (droppedPart.canvas) { droppedPart.canvas.width = 1; droppedPart.canvas.height = 1; }
            droppedPart.canvas = null;
            droppedPart.ctx = null;
            droppedPart.mainBlob = null;
          }
          const lastPart = canvases.at(-1);
          if (lastPart && lastPart.startCss < height && lastPart.startCss + lastPart.heightCss > height) {
            const croppedCssHeight = height - lastPart.startCss;
            const croppedPixelHeight = Math.max(1, Math.round(croppedCssHeight * dpr));
            if (lastPart.canvas) {
              const croppedCanvas = document.createElement("canvas");
              croppedCanvas.width = outputWidth;
              croppedCanvas.height = croppedPixelHeight;
              const croppedContext = croppedCanvas.getContext("2d", { alpha: false });
              if (!croppedContext) throw new Error("無法整理頁尾截圖。");
              croppedContext.drawImage(lastPart.canvas, 0, 0, croppedCanvas.width, croppedCanvas.height,
                0, 0, croppedCanvas.width, croppedCanvas.height);
              lastPart.canvas.width = 1;
              lastPart.canvas.height = 1;
              lastPart.canvas = croppedCanvas;
              lastPart.ctx = croppedContext;
            } else if (lastPart.mainBlob) {
              const sourceBitmap = await createImageBitmap(lastPart.mainBlob);
              const croppedCanvas = document.createElement("canvas");
              croppedCanvas.width = outputWidth;
              croppedCanvas.height = croppedPixelHeight;
              const croppedContext = croppedCanvas.getContext("2d", { alpha: false });
              if (!croppedContext) throw new Error("無法整理頁尾截圖。");
              croppedContext.drawImage(sourceBitmap, 0, 0, outputWidth, croppedPixelHeight,
                0, 0, outputWidth, croppedPixelHeight);
              sourceBitmap.close?.();
              lastPart.mainBlob = await canvasToBlob(croppedCanvas, "image/png");
              croppedCanvas.width = 1;
              croppedCanvas.height = 1;
            }
            lastPart.heightCss = croppedCssHeight;
          }
          bottomClampPx = 0;
        }
      }

      const bottomGap = height - outputCoveredCss;
      if (bottomGap > 2 && !activeScrollerIsReversed) {
        tailSpacer = (activeScroller?.ownerDocument || document).createElement("div");
        tailSpacer.setAttribute("aria-hidden", "true");
        tailSpacer.style.cssText = `display:block!important;position:relative!important;height:${viewportHeight}px!important;min-height:${viewportHeight}px!important;flex-shrink:0!important;pointer-events:none!important;`;
        (activeScroller || body).appendChild(tailSpacer);
        // Coverage is a document coordinate, not a reachable scroll offset.
        // Absolute/overflowing content can make the added spacer increase the
        // live range by less than its CSS height. Capture from the reachable
        // bottom, then retain only the still-missing document rows below it.
        const tailMaxY = Math.max(0, getMaxScrollY());
        const tailTargetY = Math.min(outputCoveredCss, tailMaxY);
        const tailY = await scrollToAndWait(tailTargetY);
        scrollbarPaint.refresh();
        const tailCapture = await captureSegmentWithRetry(jobId, windowId, segmentCaptureOptions, "頁尾補擷取");
        const tailImage = await loadImage(tailCapture.dataUrl);
        if (modalScope && !verifyCaptureModalScope(modalScope, document, window)) {
          tailImage.close?.();
          throw new Error("彈出視窗在頁尾補擷取期間已關閉，已停止擷取。");
        }
        const scale = tailImage.width / viewportWidth;
        const sourceTop = (captureRect.top + Math.max(0, outputCoveredCss - tailY)) * scale;
        const sourceHeight = bottomGap * scale;
        sendProgress(jobId, null, "", "", {event:"capture-tail-geometry",
          coveredCss:outputCoveredCss, gapCss:bottomGap, tailMaxY, tailTargetY, actualY:tailY,
          sourceTop, sourceHeight, imageHeight:tailImage.height, scale});
        if (sourceTop + sourceHeight > tailImage.height - Math.ceil(bottomGutterCss * scale) + 1) {
          tailImage.close?.();
          throw new Error("頁尾原尺寸影格覆蓋不足，已停止下載，請複製診斷 Log。");
        }
        drawAcrossParts(tailImage, captureRect.left * scale, sourceTop, captureRect.width * scale, sourceHeight,
          chatGPTContentCapture ? chatGPTSidebarWidth : mediaRailWidth, outputCoveredCss, captureRect.width, bottomGap, true);
        tailImage.close?.();
        outputCoveredCss += bottomGap;
        tailSpacer.remove(); tailSpacer = null;
        sendProgress(jobId, null, "", "", {event:"capture-tail-filled",height:bottomGap,source:"native-viewport"});
      }

      if (outputCoveredCss < height - 2) {
        throw new Error(`長圖只拼接到 ${Math.round(outputCoveredCss)} / ${Math.round(height)} px；已取消下載，請重試。`);
      }
      await flushCompleteParts(height);
      for (let index = 0; index < canvases.length; index++) {
        if (!canvases[index].mainBlob) throw new Error(`第 ${index + 1} 張長圖沒有內容，已停止避免輸出空白圖片。`);
      }
      const panelStrips = [];

      if (persistentSidePanelRegions.length) {
        const panelPassHeight = Math.max(...persistentSidePanelRegions.map((panel) => panel.contentHeight));
        const panelSteps = [];
        for (let y = 0; y < panelPassHeight; y += viewportHeight) panelSteps.push(y);
        await scrollToAndWait(0);
        sendProgress(jobId, { done: 0, total: panelSteps.length, message: `正在完整拼接左側欄（${panelSteps.length} 段）…` },
          "正在獨立擷取側欄內容；完成後會接續產生完整網頁圖片…");
        for (let index = 0; index < panelSteps.length; index++) {
          const panelY = panelSteps[index];
          for (const panel of persistentSidePanelRegions) {
            if (panel.scroller) panel.scroller.scrollTop = Math.min(panelY, panel.scrollRange);
          }
          if (persistentSidePanelRegions.some((panel) => panel.scroller)) await sleep(200);
          await sleep(fastStaticStride ? 110 : 260);
          scrollbarPaint.refresh();
          const captured = await captureSegmentWithRetry(jobId, windowId,
            segmentCaptureOptions, `側欄第 ${index + 1} 段`);
          const image = await loadImage(captured.dataUrl);
          const sourceScaleX = image.width / Math.max(1, viewportWidth);
          const sourceScaleY = sourceScaleX;
          for (const panel of persistentSidePanelRegions) {
            const panelScrollTop = Math.min(panelY, panel.scrollRange);
            const sourceTopCss = panelY - panelScrollTop;
            const drawHeightCss = Math.min(viewportHeight - sourceTopCss, panel.contentHeight - panelY);
            if (drawHeightCss <= 0) continue;
            const stripCanvas = document.createElement("canvas");
            stripCanvas.width = Math.max(1, Math.round((panel.right - panel.left) * outputScaleX));
            stripCanvas.height = Math.max(1, Math.round(drawHeightCss * dpr));
            const stripContext = stripCanvas.getContext("2d", { alpha: false });
            if (!stripContext) throw new Error("無法建立側欄拼接畫布。");
            stripContext.fillStyle = panel.backgroundColor;
            stripContext.fillRect(0, 0, stripCanvas.width, stripCanvas.height);
            stripContext.drawImage(image,
              panel.left * sourceScaleX, sourceTopCss * sourceScaleY,
              (panel.right - panel.left) * sourceScaleX, drawHeightCss * sourceScaleY,
              0, 0, stripCanvas.width, stripCanvas.height);
            const stripBlob = await canvasToBlob(stripCanvas, "image/png");
            stripCanvas.width = 1;
            stripCanvas.height = 1;
            panelStrips.push({ panelIndex: persistentSidePanelRegions.indexOf(panel), y: panelY, heightCss: drawHeightCss, blob: stripBlob });
          }
          image.close?.();
          sendProgress(jobId, { done: index + 1, total: panelSteps.length, message: `側欄第 ${index + 1} / ${panelSteps.length} 段已拼接` },
            "正在拼接側欄內容…");
        }
      }

      const timestampLabel = timestamp();
      const downloads = [];
      for (let partIndex = 0; partIndex < canvases.length; partIndex++) {
        const part = canvases[partIndex];
        sendProgress(jobId, { done: partIndex, total: canvases.length, message: `正在產生第 ${partIndex + 1} / ${canvases.length} 張…` },
          canvases.length > 1 ? `完整頁面較長，將分成 ${canvases.length} 張圖片自動下載…` : "正在產生完整網頁圖片…");
        const finalCanvas = document.createElement("canvas");
        finalCanvas.width = outputWidth;
        finalCanvas.height = Math.max(1, Math.round(part.heightCss * dpr));
        const finalContext = finalCanvas.getContext("2d", { alpha: false });
        if (!finalContext) throw new Error(`無法整理第 ${partIndex + 1} 張長圖。`);
        const mainBitmap = await createImageBitmap(part.mainBlob);
        finalContext.drawImage(mainBitmap, 0, 0, finalCanvas.width, finalCanvas.height);
        mainBitmap.close?.();
        for (const strip of panelStrips) {
          const panel = persistentSidePanelRegions[strip.panelIndex];
          if (!panel) continue;
          const panelMask = getCapturePanelMask(panel, Math.max(strip.y, part.startCss),
            Math.min(strip.y + strip.heightCss, part.startCss + part.heightCss), getFooterTop());
          if (!panelMask) continue;
          const overlapTop = panelMask.top;
          const overlapBottom = panelMask.top + panelMask.height;
          if (overlapBottom <= overlapTop) continue;
          const stripBitmap = await createImageBitmap(strip.blob);
          const sourceScale = stripBitmap.height / strip.heightCss;
          const sourceY = (overlapTop - strip.y) * sourceScale;
          const sourceHeight = (overlapBottom - overlapTop) * sourceScale;
          finalContext.drawImage(stripBitmap, 0, sourceY, stripBitmap.width, sourceHeight,
            panel.left * outputScaleX, (overlapTop - part.startCss) * dpr,
            (panel.right - panel.left) * outputScaleX, (overlapBottom - overlapTop) * dpr);
          stripBitmap.close?.();
        }
        const blob = await canvasToBlob(finalCanvas, imageOptions.mimeType,
          imageOptions.captureFormat === "jpeg" ? imageOptions.quality / 100 : undefined);
        finalCanvas.width = 1;
        finalCanvas.height = 1;
        part.mainBlob = null;
        const partSuffix = canvases.length > 1 ? `_完整網頁_第${String(partIndex + 1).padStart(3, "0")}部分` : "_完整網頁";
        const filename = `HTML轉圖片/${safeFilename(title)}_${timestampLabel}${partSuffix}.${imageOptions.extension}`;
        const dataUrl = await blobToDataUrl(blob);
        const result = await transferImageForDownload(`${jobId}-${partIndex + 1}`, filename, dataUrl);
        sendProgress(jobId, null, "", "", { event: "download-started", filename, bytes: blob.size, downloadId: result?.downloadId });
        if (!result?.ok) throw new Error(result?.message || `第 ${partIndex + 1} 張圖片下載失敗。`);
        downloads.push(result);
        sendProgress(jobId, { done: partIndex + 1, total: canvases.length, message: `已下載第 ${partIndex + 1} / ${canvases.length} 張` },
          canvases.length > 1 ? `已下載 ${partIndex + 1} / ${canvases.length} 張完整頁面圖片…` : "正在完成下載…");
      }
      sendProgress(jobId, { done: canvases.length, total: canvases.length, message: "下載完成" },
        `完整網頁 ${imageOptions.label} 已自動下載${canvases.length > 1 ? ` ${canvases.length} 張分段圖片` : ""}，共拼接 ${uniqueSteps.length} 段。`, "ok");
    } finally {
      restoring = true;
      scrollbarPaint?.restore();
      tailSpacer?.remove();
      for (const panel of persistentSidePanelRegions) {
        if (!panel.scroller) continue;
        panel.scroller.style.scrollBehavior = panel.originalScrollBehavior;
      }
      for (const item of chatGPTHiddenUi) {
        if (!item.element?.style) continue;
        if (item.visibility) item.element.style.setProperty("visibility", item.visibility, item.priority || "");
        else item.element.style.removeProperty("visibility");
      }
      for (const item of repeatedFixedUiOriginals) {
        if (!item.element?.style) continue;
        if (item.visibility) item.element.style.setProperty("visibility", item.visibility, item.priority || "");
        else item.element.style.removeProperty("visibility");
      }
      restoreCaptureResizeSensorHitTesting(resizeSensorHitTestOriginals);
      root.style.scrollBehavior = original.behavior || "";
      root.style.overflow = original.overflow || "";
      if (debuggerSessionStarted) {
        try { await chrome.runtime.sendMessage({ type: "end-full-page-capture-session", jobId }); }
        catch (error) { console.warn("Could not release screenshot session:", error); }
        debuggerSessionStarted = false;
      }
      for (const panel of persistentSidePanelRegions) {
        if (panel.scroller) panel.scroller.scrollTop = panel.originalScrollTop;
      }
      if (activeScroller && scrollerOriginal) {
        activeScroller.style.scrollBehavior = scrollerOriginal.behavior || "";
        activeScroller.scrollTo(scrollerOriginal.x || 0, scrollerOriginal.y || 0);
      }
      window.scrollTo(original.x || 0, original.y || 0);
      for (const part of canvases) {
        if (part.canvas) { part.canvas.width = 1; part.canvas.height = 1; }
        part.mainBlob = null;
      }
      if (debuggerSessionStarted) {
        try { await chrome.runtime.sendMessage({ type: "end-full-page-capture-session", jobId }); }
        catch (error) { console.warn("Could not release screenshot session:", error); }
      }
    }
  }

  async function captureSegmentWithRetry(jobId, windowId, options, label) {
    let lastError = null;
    const maxAttempts = 6;
    let attempt = 1;
    while (true) {
      checkpoint();
      try {
        let response;
        try {
          if (captureControls && (!captureControlCrop || captureControls.overlaps(captureControlCrop))) { captureControls.hide(); await sleep(32); }
          response = await chrome.runtime.sendMessage({ type: "capture-full-page-segment", jobId, windowId, options });
        } finally { captureControls?.show(); }
        checkpoint();
        if (!response?.ok || !response.dataUrl) throw new Error(response?.message || "瀏覽器沒有回傳截圖片段。");
        return response;
      } catch (error) {
        checkpoint();
        lastError = error;
        const reason = error?.message || String(error);
        if (reason.includes("[CAPTURE_WAITING_FOR_SOURCE_TAB]")) {
          sendProgress(jobId, null, "截圖暫停中：請切回原網頁；回到原分頁後會自動續跑並下載。", "warning");
          await sleep(1800);
          continue;
        }
        if (/請保持原網頁為目前分頁|權限|permission|受保護頁面/i.test(reason) || attempt === maxAttempts) break;
        const quotaLimited = /MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND|quota/i.test(reason);
        const delay = quotaLimited ? Math.min(8000, 1200 * attempt) : Math.min(5000, 700 * attempt);
        sendProgress(jobId, null, `${label}暫時無法擷取（${attempt}/${maxAttempts}），${Math.ceil(delay / 1000)} 秒後自動重試…`);
        await sleep(delay);
        attempt++;
      }
    }
    throw new Error(`${label}連續擷取失敗（已自動重試）：${lastError?.message || "瀏覽器未回傳截圖片段。"}`);
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => { try { checkpoint(); resolve(image); } catch (error) { reject(error); } };
      image.onerror = () => reject(new Error("截圖片段載入失敗。"));
      image.src = src;
    });
  }
  function canvasToBlob(canvas, type, quality) {
    checkpoint();
    return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("無法產生完整網頁圖片。")), type, quality));
  }
  function blobToDataUrl(blob) {
    checkpoint();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error("圖片轉換失敗。"));
      reader.readAsDataURL(blob);
    });
  }
  async function transferImageForDownload(jobId, filename, dataUrl) {
    checkpoint();
    const chunkSize = 512 * 1024;
    const started = await chrome.runtime.sendMessage({ type: "begin-full-page-download", jobId, captureJobId: captureState.jobId, filename });
    if (!started?.ok) throw new Error(started?.message || "無法準備長圖下載。");
    try {
      for (let offset = 0; offset < dataUrl.length; offset += chunkSize) {
        checkpoint();
        const appended = await chrome.runtime.sendMessage({
          type: "append-full-page-download", jobId, chunk: dataUrl.slice(offset, offset + chunkSize)
        });
        if (!appended?.ok) throw new Error(appended?.message || "長圖資料傳送失敗。");
      }
      checkpoint();
      const result = await chrome.runtime.sendMessage({ type: "finish-full-page-download", jobId });
      checkpoint();
      if (!result?.ok) throw new Error(result?.message || "完整網頁圖片下載失敗。");
      return result;
    } catch (error) {
      await chrome.runtime.sendMessage({ type: "abort-full-page-download", jobId }).catch(() => {});
      throw error;
    }
  }
  function safeFilename(value) {
    return String(value || "webpage").replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_").replace(/\s+/g, " ").replace(/[. ]+$/g, "").trim().slice(0, 150) || "webpage";
  }
  function timestamp() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  }
})();
