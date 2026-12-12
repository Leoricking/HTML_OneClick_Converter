// Canvas renderer uses text, never source HTML. Every row is checked before downloading.
function dropdownWrapText(ctx, text, maxWidth) {
  const lines=[];let line='';
  const segments=typeof Intl.Segmenter==='function' ? [...new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(String(text))].map(x=>x.segment) : Array.from(String(text));
  for(const character of segments){
    if(character!=='\n' && ctx.measureText(character).width>maxWidth)throw new Error('單一字元超出圖片寬度，已停止以免裁切。');
    if(character==='\n'){lines.push(line);line='';continue;}
    if(line && ctx.measureText(line+character).width>maxWidth){lines.push(line);line=character;}
    else line+=character;
  }
  lines.push(line);return lines;
}
function planDropdownPages(snapshot, ctx, maxCssHeight=2800) {
  const pages=[];let page={rows:[],height:70},count=0;
  for(const row of snapshot.rows){
    const size=Math.max(10,Number(row.fontSize)||16);
    const font=`${row.fontStyle || 'normal'} ${row.fontWeight || '400'} ${size}px ${row.fontFamily || 'sans-serif'}`;
    ctx.font=font;
    const lines=dropdownWrapText(ctx,row.text,snapshot.width-40),lineHeight=Math.ceil(size*1.5);
    const height=lines.length*lineHeight+16;
    if(page.height+height>maxCssHeight && page.rows.length){pages.push(page);page={rows:[],height:70};}
    if(height+70>maxCssHeight)throw new Error('單一項目過長，無法在安全圖片尺寸內完整呈現。請使用文字匯出或縮短單項內容。');
    page.rows.push({...row,font,lines,lineHeight,height});page.height+=height;
    if(row.kind==='option')count++;
  }
  if(page.rows.length)pages.push(page);
  if(count!==snapshot.optionCount)throw new Error(`項目數不符：${count} / ${snapshot.optionCount}，已停止。`);
  return pages;
}
function renderDropdownPage(canvas,page,snapshot,index,total) {
  canvas.width=Math.ceil(snapshot.width*snapshot.scale);canvas.height=Math.ceil(page.height*snapshot.scale);
  const ctx=canvas.getContext('2d');ctx.scale(snapshot.scale,snapshot.scale);
  ctx.fillStyle='#fff';ctx.fillRect(0,0,snapshot.width,page.height);
  ctx.font='bold 18px sans-serif';ctx.fillStyle='#172033';ctx.textBaseline='top';
  ctx.fillText(`下拉清單 · ${snapshot.optionCount} 項 · 第 ${index+1} / ${total} 張`,16,16);
  let y=70;
  for(const row of page.rows){
    const opaque=row.background && !['transparent','rgba(0, 0, 0, 0)'].includes(row.background);
    ctx.fillStyle=row.kind==='group'?'#eef2f8':opaque?row.background:'#fff';ctx.fillRect(0,y,snapshot.width,row.height);
    ctx.font=row.font;ctx.fillStyle=row.color || '#111';
    for(const [i,line] of row.lines.entries())ctx.fillText(line,20,y+8+i*row.lineHeight);
    y+=row.height;
  }
}
if(typeof document!=='undefined' && document.getElementById('preview')) (async()=>{
  const $=id=>document.getElementById(id),status=$('status'),button=$('download'),cancel=$('cancel');
  let cancelled=false,canvases=[],snapshot;
  cancel.addEventListener('click',()=>{cancelled=true;cancel.disabled=true;status.textContent='正在取消…已下載的檔案保留。';});
  try{
    const key='dropdown-capture-'+location.hash.slice(1),stored=await chrome.storage.local.get(key);
    snapshot=stored[key];if(!snapshot)throw new Error('預覽資料已清除，請回原網頁重新選取下拉清單。');
    if(snapshot.rows.filter(r=>r.kind==='option').length!==snapshot.optionCount)throw new Error('清單資料不完整。');
    $('format').value=snapshot.imageOptions?.extension==='jpg'?'jpg':'png';
    const metric=document.createElement('canvas').getContext('2d');
    await document.fonts.ready;
    const pages=planDropdownPages(snapshot,metric);
    $('summary').textContent=`${snapshot.pageTitle}｜${snapshot.optionCount} 個選項、${snapshot.rows.filter(r=>r.kind==='group').length} 個分類，共 ${pages.length} 張圖片。`;
    // Retain only page layouts; rasterize on visibility and on download to bound canvas memory.
    const observer=new IntersectionObserver(entries=>{for(const e of entries)if(e.isIntersecting){const n=Number(e.target.dataset.index);renderDropdownPage(e.target,pages[n],snapshot,n,pages.length);}else {e.target.width=1;e.target.height=1;}},{rootMargin:'400px'});
    canvases=pages.map((page,index)=>{
      const article=document.createElement('article'),label=document.createElement('p'),canvas=document.createElement('canvas');
      label.textContent=`第 ${index+1} / ${pages.length} 張`;
      canvas.dataset.index=index;canvas.style.width=snapshot.width+'px';canvas.style.aspectRatio=`${snapshot.width}/${page.height}`;
      article.append(label,canvas);$('preview').append(article);observer.observe(canvas);return canvas;
    });
    status.textContent='清單已完整讀取，確認後按「下載全部圖片」。';button.disabled=false;
    button.addEventListener('click',async()=>{
      cancelled=false;button.disabled=true;cancel.disabled=false;$('format').disabled=true;
      const ext=$('format').value==='jpg'?'jpg':'png',mime=ext==='jpg'?'image/jpeg':'image/png';let done=0;
      // Dedicated canvas avoids preview visibility callbacks touching the encoding surface.
      const canvas=document.createElement('canvas');
      try{
        for(let i=0;i<pages.length;i++){
          if(cancelled)break;
          status.textContent=`正在儲存第 ${i+1} / ${pages.length} 張…`;
          renderDropdownPage(canvas,pages[i],snapshot,i,pages.length);
          const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('圖片編碼失敗。')),mime,0.96));
          if(cancelled)break;
          const url=URL.createObjectURL(blob);
          try{
            const name=String(snapshot.pageTitle || 'dropdown').replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').slice(0,80);
            const id=await chrome.downloads.download({url,filename:`HTML轉圖片/${name}_下拉清單_${snapshot.createdAt}_${String(i+1).padStart(3,'0')}.${ext}`,saveAs:false});
            if(cancelled)await chrome.downloads.cancel(id).catch(()=>{});else done++;
          }finally{setTimeout(()=>URL.revokeObjectURL(url),60000);}
          await new Promise(r=>setTimeout(r,0));
        }
        status.textContent=cancelled?`已取消；已送出下載 ${done} 張。`:`已送出全部 ${done} 張圖片的下載，共 ${snapshot.optionCount} 個選項。`;
      }catch(error){status.textContent=`下載失敗：${error.message}；已送出 ${done} 張。`;}
      finally{canvas.width=canvas.height=1;button.disabled=false;cancel.disabled=true;$('format').disabled=false;}
    });
  }catch(error){status.textContent=error.message;}
})();
