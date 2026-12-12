// Independent native-select capture. Does not change the selected value or dispatch change events.
function collectDropdownSnapshot(select, imageOptions) {
  if (select?.tagName !== 'SELECT') throw new Error('請選取原生下拉選單。');
  const view = select.ownerDocument.defaultView;
  const css = view.getComputedStyle(select);
  const rows = [];
  let optionCount = 0;
  const readStyle = element => {
    const s = view.getComputedStyle(element);
    return { color: s.color || css.color, background: s.backgroundColor,
      fontFamily: s.fontFamily || css.fontFamily, fontSize: parseFloat(s.fontSize) || 16,
      fontWeight: s.fontWeight || '400', fontStyle: s.fontStyle || 'normal' };
  };
  function visit(parent) {
    for (const node of parent.children) {
      if (node.tagName === 'OPTGROUP') {
        rows.push({kind:'group',text:node.label || '',...readStyle(node)});
        visit(node);
      } else if (node.tagName === 'OPTION') {
        rows.push({kind:'option',text:node.text,selected:node.selected,disabled:node.disabled || parent.disabled,
          index:optionCount++,...readStyle(node)});
      }
    }
  }
  visit(select);
  if (!optionCount) throw new Error('這個下拉選單目前沒有項目，請先讓網頁載入商品。');
  if (optionCount !== select.options.length) throw new Error('選單在讀取途中改變，請重新選取。');
  return {version:1,title:select.getAttribute('aria-label') || select.name || select.id || '下拉清單',
    pageTitle:select.ownerDocument.title,url:select.ownerDocument.location.href,optionCount,rows,
    width:Math.max(400,Math.min(1800,Math.ceil(select.getBoundingClientRect().width))),
    scale:Math.max(1,Math.min(3,view.devicePixelRatio || 1)),imageOptions,createdAt:Date.now()};
}
(() => {
  globalThis.__dropdownPickerCleanup?.();
  const docs = [], handlers = [];
  function visit(doc) {
    if (docs.includes(doc)) return;
    docs.push(doc);
    for (const frame of doc.querySelectorAll('iframe,frame')) {
      try { if (frame.contentDocument) visit(frame.contentDocument); } catch {}
    }
  }
  visit(document);
  const host = document.createElement('div');
  host.style.cssText='position:fixed!important;top:12px!important;left:12px!important;z-index:2147483647!important;';
  const shadow = host.attachShadow({mode:'open'});
  shadow.innerHTML='<style>:host{all:initial}section{font:16px system-ui;background:#fff;color:#162033;border:2px solid #335bff;border-radius:10px;padding:12px;box-shadow:0 3px 18px #0005}button{font:inherit;margin-left:12px;padding:5px 12px;cursor:pointer}</style><section>請點選要完整擷取的下拉欄位（先關閉展開中的選單）；Esc 取消。<button type="button">取消</button></section>';
  document.documentElement.appendChild(host);
  let outlined = null, outlineValue = '', outlinePriority = '', locked = false;
  function restoreOutline() {
    if (!outlined) return;
    if (outlineValue) outlined.style.setProperty('outline',outlineValue,outlinePriority);
    else outlined.style.removeProperty('outline');
    outlined = null;
  }
  function cleanup() {
    restoreOutline();host.remove();
    for (const [doc,type,handler] of handlers) doc.removeEventListener(type,handler,true);
    if (globalThis.__dropdownPickerCleanup === cleanup) delete globalThis.__dropdownPickerCleanup;
  }
  globalThis.__dropdownPickerCleanup=cleanup;
  const targetSelect = e => (e.composedPath?.() || [e.target]).find(n=>n?.tagName==='SELECT') || e.target?.closest?.('select');
  for (const doc of docs) {
    const over = e => {
      const s=targetSelect(e);if(s===outlined)return;restoreOutline();
      if(s){outlined=s;outlineValue=s.style.getPropertyValue('outline');outlinePriority=s.style.getPropertyPriority('outline');s.style.setProperty('outline','3px solid #335bff','important');}
    };
    const down = e => {if(targetSelect(e)){e.preventDefault();e.stopImmediatePropagation();}};
    const click = async e => {
      const select=targetSelect(e);if(!select||locked)return;
      e.preventDefault();e.stopImmediatePropagation();locked=true;
      try {
        const snapshot=collectDropdownSnapshot(select,globalThis.__dropdownCaptureOptions || {});
        cleanup();
        const response=await chrome.runtime.sendMessage({type:'open-dropdown-capture-preview',snapshot});
        if(!response?.ok)throw new Error(response?.message || '無法開啟清單預覽。');
      } catch(error){cleanup();alert(error.message);}
    };
    const key=e=>{if(e.key==='Escape'){e.preventDefault();cleanup();}};
    for(const [type,handler] of [['pointerover',over],['pointerdown',down],['mousedown',down],['click',click],['keydown',key]]){
      doc.addEventListener(type,handler,true);handlers.push([doc,type,handler]);
    }
  }
  shadow.querySelector('button').addEventListener('click',cleanup);
})();
