importScripts("onenote.js");

const cancelledCaptureJobs = new Set();
let latestFullPageCaptureState = null;
function assertCaptureNotCancelled(jobId) {
  if (jobId && cancelledCaptureJobs.has(jobId)) throw new Error("使用者已取消擷取。");
}

const pendingFullPageDownloads = new Map();
const fullPageDebuggerSessions = new Map();
const visibleCaptureQueues = new Map();
const visibleCaptureStartedAt = new Map();
const VISIBLE_CAPTURE_MIN_INTERVAL_MS = 600;
let captureDiagnosticWriteQueue = Promise.resolve();

function debuggerCommand(target, method, params = {}) {
  return chrome.debugger.sendCommand(target, method, params);
}

async function beginFullPageDebuggerSession(tabId, windowId, jobId) {
  if (!Number.isInteger(tabId) || !jobId) throw new Error("完整頁面截圖工作資訊不完整。");
  if (fullPageDebuggerSessions.has(jobId)) return { ok: true };
  const target = { tabId };
  let attached = false;
  let originalZoom = null;
  try {
    // Record the current zoom for diagnostics, but never alter the user's
    // browser zoom: the screenshot must preserve the exact visible layout.
    try {
      originalZoom = await chrome.tabs.getZoom(tabId);
    } catch (zoomError) {
      originalZoom = null;
      console.warn("Could not read page zoom for capture diagnostics:", zoomError);
    }
    await chrome.debugger.attach(target, "1.3");
    attached = true;
    await debuggerCommand(target, "Page.enable");
  } catch (error) {
    if (attached) {
      try { await chrome.debugger.detach(target); } catch {}
    }
    // Some Chromium builds/pages reject debugger attachment. Keep the job
    // usable by falling back to captureVisibleTab; segment requests will wait
    // for the source tab to become active instead of accidentally capturing a
    // different tab or cancelling the whole job.
    const reason = error?.message || String(error);
    fullPageDebuggerSessions.set(jobId, { tabId, windowId, target, mode: "visible", fallbackReason: reason, originalZoom });
    return { ok: true, mode: "visible", warning: reason, originalZoom, zoomAdjusted: false };
  }
  fullPageDebuggerSessions.set(jobId, { tabId, windowId, target, mode: "debugger", originalZoom });
  return { ok: true, mode: "debugger", originalZoom, zoomAdjusted: false };
}

async function endFullPageDebuggerSession(jobId, tabId) {
  const session = fullPageDebuggerSessions.get(jobId);
  if (!session || (Number.isInteger(tabId) && session.tabId !== tabId)) return { ok: true };
  fullPageDebuggerSessions.delete(jobId);
  if(session.sourceFrame){
    try{await chrome.scripting.executeScript({target:{tabId:session.tabId,frameIds:[session.sourceFrame.ownerFrameId||0]},func:token=>{
      if(globalThis.__htmlConverterPickedFrame?.token===token)delete globalThis.__htmlConverterPickedFrame;
    },args:[session.sourceFrame.token]});}catch{}
  }
  try { if (session.mode === "debugger") await chrome.debugger.detach(session.target); } catch (error) {
    console.warn("Could not detach screenshot debugger session:", error);
  }
  return { ok: true };
}

chrome.debugger.onDetach.addListener((source) => {
  for (const [jobId, session] of fullPageDebuggerSessions) {
    if (session.tabId === source.tabId && session.mode === "debugger") {
      session.mode = "visible";
      session.fallbackReason = "背景截圖連線已中斷";
    }
  }
});

async function captureTabViewport(tabId, options, jobId) {
  const session = fullPageDebuggerSessions.get(jobId);
  if (!session || session.tabId !== tabId) throw new Error("來源分頁的背景截圖工作已中斷，請重新開始。");
  if (session.mode === "visible") {
    const [activeTab] = await chrome.tabs.query({ active: true, windowId: session.windowId });
    if (activeTab?.id !== tabId) throw new Error("[CAPTURE_WAITING_FOR_SOURCE_TAB] 請切回原網頁；截圖會在原分頁回到前景後自動續跑。");
    const dataUrl = await captureVisibleTabCompat(session.windowId, { format: options?.format === "jpeg" ? "jpeg" : "png", ...(options?.format === "jpeg" && Number.isFinite(options?.quality) ? { quality: options.quality } : {}) }, jobId);
    return { dataUrl, mode: "visible" };
  }
  const format = options?.format === "jpeg" ? "jpeg" : "png";
  const clip = options?.clip && typeof options.clip === "object" ? options.clip : null;
  const params = { format, fromSurface: true, captureBeyondViewport: Boolean(clip) };
  if (clip) {
    // CDP's legacy clip coordinates use device-independent page units.
    // CSS DOM positions must scale with page zoom together with the extent;
    // scaling only the output magnifies a smaller region and crops its edges.
    const zoom = Number.isFinite(session.originalZoom) && session.originalZoom > 0
      ? session.originalZoom : await chrome.tabs.getZoom(tabId);
    params.clip = {
      x: clip.x * zoom, y: clip.y * zoom,
      width: clip.width * zoom, height: clip.height * zoom,
      scale: clip.scale || 1
    };
  }
  if (format === "jpeg" && Number.isFinite(options?.quality)) params.quality = options.quality;
  assertCaptureNotCancelled(jobId);
  const result = await debuggerCommand(session.target, "Page.captureScreenshot", params);
  if (typeof result?.data !== "string" || !result.data) throw new Error("瀏覽器沒有回傳來源分頁截圖資料。");
  return { dataUrl: `data:image/${format};base64,${result.data}`, mode: "debugger" };
}

async function dispatchCaptureWheel(jobId, tabId, x, y, deltaY) {
  const session = fullPageDebuggerSessions.get(jobId);
  if (!session || session.tabId !== tabId) throw new Error("來源分頁的截圖工作已中斷，無法執行滾輪捲動。");
  if (session.mode !== "debugger") return { ok: false, mode: "visible" };
  await debuggerCommand(session.target, "Input.dispatchMouseEvent", {
    type: "mouseWheel",
    x: Math.max(0, Number(x) || 0),
    y: Math.max(0, Number(y) || 0),
    deltaX: 0,
    deltaY: Math.max(-1200, Math.min(1200, Number(deltaY) || 0))
  });
  return { ok: true, mode: "debugger" };
}

function safeFilename(value, fallback = "webpage") {
  const cleaned = String(value || "")
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/g, "")
    .trim()
    .slice(0, 150);
  return cleaned || fallback;
}

function timestamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

async function blobToDataUrl(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:${blob.type || "application/octet-stream"};base64,${btoa(binary)}`;
}

function clipFolder(options = {}) {
  return `HTML網頁剪藏/${safeFilename(options.notebook, "未分類")}`;
}

function metadataText(options = {}) {
  return [
    `標題：${options.title || ""}`,
    `網址：${options.url || ""}`,
    `下載分類：${options.notebook || "未分類"}`,
    `OneNote 位置：${options.oneNoteNotebookName && options.oneNoteSectionName ? `${options.oneNoteNotebookName} / ${options.oneNoteSectionName}` : "剪貼簿模式"}`,
    `標籤：${Array.isArray(options.tags) ? options.tags.join(", ") : ""}`,
    `剪藏時間：${new Date().toLocaleString("zh-TW", { hour12: false })}`,
    "",
    "備註：",
    options.note || ""
  ].join("\r\n");
}

async function downloadBlob(blob, filename) {
  const url = await blobToDataUrl(blob);
  return chrome.downloads.download({
    url,
    filename,
    saveAs: false,
    conflictAction: "uniquify"
  });
}

function captureVisibleTabCompat(windowId, options, captureJobId) {
  const previous = visibleCaptureQueues.get(windowId) || Promise.resolve();
  const capture = previous.catch(() => {}).then(async () => {
    const lastStarted = visibleCaptureStartedAt.get(windowId);
    if (Number.isFinite(lastStarted)) {
      const waitMs = VISIBLE_CAPTURE_MIN_INTERVAL_MS - (Date.now() - lastStarted);
      if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
    assertCaptureNotCancelled(captureJobId);
    visibleCaptureStartedAt.set(windowId, Date.now());
    return captureVisibleTabOnce(windowId, options);
  });
  visibleCaptureQueues.set(windowId, capture.catch(() => {}));
  return capture;
}

function captureVisibleTabOnce(windowId, options) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      callback(value);
    };
    const timer = setTimeout(() => finish(reject, new Error("瀏覽器截圖逾時。")), 25000);
    const callback = (dataUrl) => {
      const apiError = chrome.runtime.lastError;
      if (apiError) finish(reject, new Error(apiError.message || "瀏覽器截圖失敗。"));
      else if (typeof dataUrl !== "string" || !/^data:image\/(png|jpeg);base64,/i.test(dataUrl)) finish(reject, new Error("瀏覽器沒有回傳有效的截圖資料。"));
      else finish(resolve, dataUrl);
    };
    try {
      const result = chrome.tabs.captureVisibleTab(windowId, options, callback);
      if (result && typeof result.then === "function") result.then((dataUrl) => {
        if (typeof dataUrl !== "string" || !/^data:image\/(png|jpeg);base64,/i.test(dataUrl)) finish(reject, new Error("瀏覽器沒有回傳有效的截圖資料。"));
        else finish(resolve, dataUrl);
      }, (error) => finish(reject, error));
    } catch (error) {
      finish(reject, error);
    }
  });
}

async function saveSelectedHtml(message) {
  const options = message.options || {};
  const title = safeFilename(options.title, "selected-content");
  const suffix = safeFilename(message.suffix, "選取元素");
  const filename = `${clipFolder(options)}/${title}_${timestamp()}_${suffix}.html`;
  const blob = new Blob(["\uFEFF", message.html || ""], { type: "text/html;charset=utf-8" });
  const shouldDownload = options.target !== "onenote";
  const shouldCreateOneNote = options.target !== "download" && options.oneNoteMode === "direct";
  if (shouldDownload) await downloadBlob(blob, filename);
  if (shouldCreateOneNote) {
    await OneNoteClient.createHtmlPage(options.oneNoteSectionId, message.html || "", options.title);
  }
  return {
    ok: true,
    oneNoteCreated: shouldCreateOneNote,
    message: shouldDownload && shouldCreateOneNote
      ? `${suffix} HTML 已下載，並在 OneNote 建立新頁面。`
      : shouldCreateOneNote ? `${suffix}已在 OneNote 建立新頁面。` : `${suffix} HTML 已下載。`
  };
}

async function saveSelectedRegion(message, sender) {
  const tab = sender.tab;
  if (!tab?.windowId) throw new Error("找不到來源分頁視窗。");
  const options = message.options || {};
  // Capture losslessly first. OneNote's clipboard and Graph paths always get
  // the original PNG pixels; JPG is generated separately only for a requested
  // file download, so a JPG setting cannot blur the image pasted into OneNote.
  const requestedDownloadFormat = options.imageFormat === "jpg" ? "jpeg" : "png";
  const captureFormat = "png";
  const captureOptions = { format: captureFormat };
  const dataUrl = await captureVisibleTabCompat(tab.windowId, captureOptions);
  const sourceBlob = await (await fetch(dataUrl)).blob();
  const bitmap = await createImageBitmap(sourceBlob);
  const rect = message.rect || {};
  const scaleX = bitmap.width / Math.max(1, Number(message.viewportWidth) || bitmap.width);
  const scaleY = bitmap.height / Math.max(1, Number(message.viewportHeight) || bitmap.height);
  const sx = Math.max(0, Math.round((Number(rect.x) || 0) * scaleX));
  const sy = Math.max(0, Math.round((Number(rect.y) || 0) * scaleY));
  const sw = Math.max(1, Math.min(bitmap.width - sx, Math.round((Number(rect.width) || 1) * scaleX)));
  const sh = Math.max(1, Math.min(bitmap.height - sy, Math.round((Number(rect.height) || 1) * scaleY)));
  const canvas = new OffscreenCanvas(sw, sh);
  const context = canvas.getContext("2d", { alpha: true });
  context.drawImage(bitmap, sx, sy, sw, sh, 0, 0, sw, sh);
  bitmap.close();
  const pngBlob = await canvas.convertToBlob({ type: "image/png" });
  const shouldDownload = options.target !== "onenote" || Boolean(message.forceDownload);
  const shouldCreateOneNote = options.target !== "download" && options.oneNoteMode === "direct" && !message.forceDownload;
  const useJpgForDownload = shouldDownload && requestedDownloadFormat === "jpeg" && !(message.forceDownload && options.target === "onenote");
  const extension = useJpgForDownload ? "jpg" : "png";
  const outputBlob = useJpgForDownload
    ? await canvas.convertToBlob({ type: "image/jpeg", quality: 0.92 })
    : pngBlob;
  const title = safeFilename(options.title, tab.title || "selected-region");
  const stamp = timestamp();
  const filename = `${clipFolder(options)}/${title}_${stamp}_選取區域.${extension}`;
  if (shouldDownload) {
    await downloadBlob(outputBlob, filename);
    const metadataBlob = new Blob(["\uFEFF", metadataText(options)], { type: "text/plain;charset=utf-8" });
    await downloadBlob(metadataBlob, `${clipFolder(options)}/${title}_${stamp}_剪藏資訊.txt`);
  }
  if (shouldCreateOneNote) {
    await OneNoteClient.createImagePage(options.oneNoteSectionId, pngBlob, options);
  }
  let clipboardDataUrl = "";
  if (options.target !== "download" && options.oneNoteMode !== "direct" && !message.forceDownload) {
    clipboardDataUrl = await blobToDataUrl(pngBlob);
  }
  return {
    ok: true,
    oneNoteCreated: shouldCreateOneNote,
    message: shouldDownload && shouldCreateOneNote
      ? `選取區域 ${extension.toUpperCase()} 已下載，並在 OneNote 建立新頁面。`
      : shouldCreateOneNote ? "選取區域已在 OneNote 建立新頁面。"
      : shouldDownload ? `選取區域 ${extension.toUpperCase()} 已下載。` : "選取區域已準備複製。",
    clipboardDataUrl,
    clipboardMime: clipboardDataUrl ? "image/png" : ""
  };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message) return false;
  if (["get-full-page-capture-state", "cancel-full-page-capture"].includes(message.type)) {
    (async () => {
      const saved = latestFullPageCaptureState || (await chrome.storage.local.get({ fullPageCaptureState: null })).fullPageCaptureState;
      if (!saved?.tabId || (message.jobId && message.jobId !== saved.jobId)) return { ok: true, state: { running: false } };
      if (message.type === "cancel-full-page-capture") {
        cancelledCaptureJobs.add(saved.jobId);
        for (const [id, pending] of pendingFullPageDownloads) {
          if (pending.captureJobId === saved.jobId) pendingFullPageDownloads.delete(id);
        }
      }
      try {
        const result = await chrome.tabs.sendMessage(saved.tabId, { type: message.type, jobId: saved.jobId }, {frameId:saved.frameId || 0});
        return { ...result, state: result?.state ? { ...result.state, tabId: saved.tabId } : { running: false } };
      } catch (error) {
        if (message.type === "cancel-full-page-capture") throw error;
        return { ok: true, state: { running: false } };
      }
    })().then(sendResponse).catch(error => sendResponse({ ok: false, message: error.message }));
    return true;
  }
  if (message.type === "full-page-capture-progress") {
    const state = message.captureState && sender.tab?.id
      ? { ...message.captureState, tabId: sender.tab.id, frameId:sender.frameId || 0 } : null;
    const stateChanged = state && JSON.stringify(state) !== JSON.stringify(latestFullPageCaptureState);
    if (state) latestFullPageCaptureState = state;
    captureDiagnosticWriteQueue = captureDiagnosticWriteQueue.then(async () => {
    if (stateChanged) await chrome.storage.local.set({ fullPageCaptureState: state });
    if (message.diagnostic) {
      const stored = await chrome.storage.local.get({ fullPageCaptureLog: { jobId: "", entries: [] } });
        const current = stored.fullPageCaptureLog || { jobId: "", entries: [] };
        const entries = current.jobId === message.jobId ? current.entries : [];
        entries.push(message.diagnostic);
        if (entries.length > 500) entries.splice(0, entries.length - 500);
        await chrome.storage.local.set({ fullPageCaptureLog: { jobId: message.jobId, updatedAt: new Date().toISOString(), entries } });
      }
      chrome.runtime.sendMessage({
        type: "full-capture-progress-update",
        captureState: message.captureState,
        progress: message.progress,
        status: message.status,
        statusType: message.statusType,
        diagnostic: message.diagnostic
      }).catch(() => {});
    }).then(() => sendResponse?.({ ok: true })).catch((error) => {
      console.warn("無法保存完整頁面診斷記錄：", error);
      sendResponse?.({ ok: false, message: error?.message || String(error) });
    });
    return true;
  }
  if (message.type === "get-full-page-capture-log") {
    captureDiagnosticWriteQueue.then(() => chrome.storage.local.get({ fullPageCaptureLog: null })).then(({ fullPageCaptureLog }) => {
      sendResponse({ ok: true, log: fullPageCaptureLog || null });
    }).catch((error) => sendResponse({ ok: false, message: error?.message || String(error) }));
    return true;
  }
  if (!["clip-selected-html", "clip-selected-region", "begin-full-page-capture-session", "end-full-page-capture-session", "capture-full-page-segment", "scroll-capture-by-wheel",
    "begin-full-page-download", "append-full-page-download", "finish-full-page-download", "abort-full-page-download"].includes(message.type)) return false;
  (async () => {
    if (message.type === "clip-selected-html") return saveSelectedHtml(message);
    if (message.type === "clip-selected-region") return saveSelectedRegion(message, sender);
    if (message.type === "begin-full-page-capture-session") {
      assertCaptureNotCancelled(message.jobId);
      if (!sender.tab?.id) throw new Error("找不到來源分頁，無法啟用背景截圖。");
      if (!Number.isInteger(sender.tab.windowId)) throw new Error("找不到來源分頁視窗，無法啟用截圖。");
      if(message.sourceFrame){
        if(sender.frameId!==message.sourceFrame.frameId)throw Error('內嵌視窗來源不符。');
        await readCaptureFrameViewport(sender.tab.id,message.sourceFrame);
      }
      const result=await beginFullPageDebuggerSession(sender.tab.id, sender.tab.windowId, message.jobId);
      if(message.sourceFrame){
        fullPageDebuggerSessions.get(message.jobId).sourceFrame=message.sourceFrame;
        watchFrameCapture(message.jobId,sender.tab.id,sender.frameId);
      }
      return result;
    }
    if (message.type === "end-full-page-capture-session") {
      return endFullPageDebuggerSession(message.jobId, sender.tab?.id);
    }
    if (message.type === "capture-full-page-segment") {
      assertCaptureNotCancelled(message.jobId);
      if (!sender.tab?.id || !Number.isInteger(sender.tab.windowId)) throw new Error("找不到完整頁面截圖的來源分頁。");
      const sourceFrame=fullPageDebuggerSessions.get(message.jobId)?.sourceFrame;
      if(sourceFrame&&sender.frameId!==sourceFrame.frameId)throw Error('截圖工作與內嵌視窗來源不符。');
      const beforeRect=sourceFrame?await readCaptureFrameViewport(sender.tab.id,sourceFrame):null;
      let captured = await captureTabViewport(sender.tab.id, message.options || { format: "png" }, message.jobId);
      if(sourceFrame)captured=await cropCaptureFrame(captured,sender.tab.id,sourceFrame,beforeRect);
      return { ok: true, ...captured };
    }
    if (message.type === "scroll-capture-by-wheel") {
      assertCaptureNotCancelled(message.jobId);
      if (!sender.tab?.id) throw new Error("找不到完整頁面截圖的來源分頁。");
      const sourceFrame=fullPageDebuggerSessions.get(message.jobId)?.sourceFrame;
      if(sourceFrame&&sender.frameId!==sourceFrame.frameId)throw Error('捲動工作與內嵌視窗來源不符。');
      const rect=sourceFrame?await readCaptureFrameViewport(sender.tab.id,sourceFrame):{left:0,top:0};
      return dispatchCaptureWheel(message.jobId, sender.tab.id, message.x+rect.left, message.y+rect.top, message.deltaY);
    }
    if (message.type === "begin-full-page-download") {
      if (!sender.tab?.id || !message.jobId || typeof message.filename !== "string") throw new Error("長圖下載工作資訊不完整。");
      assertCaptureNotCancelled(message.captureJobId);
      pendingFullPageDownloads.set(message.jobId, { captureJobId: message.captureJobId, tabId: sender.tab.id, filename: message.filename, chunks: [] });
      return { ok: true };
    }
    if (message.type === "append-full-page-download") {
      const pending = pendingFullPageDownloads.get(message.jobId);
      if (!pending || pending.tabId !== sender.tab?.id) throw new Error("長圖下載工作已逾時或來源分頁不符，請重新截圖。");
      if (typeof message.chunk !== "string" || message.chunk.length > 512 * 1024) throw new Error("長圖資料區塊格式不正確。");
      pending.chunks.push(message.chunk);
      return { ok: true };
    }
    if (message.type === "abort-full-page-download") {
      const pending = pendingFullPageDownloads.get(message.jobId);
      if (pending?.tabId === sender.tab?.id) pendingFullPageDownloads.delete(message.jobId);
      return { ok: true };
    }
    if (message.type === "finish-full-page-download") {
      const pending = pendingFullPageDownloads.get(message.jobId);
      if (!pending || pending.tabId !== sender.tab?.id) throw new Error("長圖下載工作已逾時，請重新截圖。");
      assertCaptureNotCancelled(pending.captureJobId);
      pendingFullPageDownloads.delete(message.jobId);
      const dataUrl = pending.chunks.join("");
      if (!/^data:image\/(png|jpeg);base64,/i.test(dataUrl)) throw new Error("完整網頁圖片資料無效，無法下載。");
      const downloadId = await new Promise((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (!settled) { settled = true; reject(new Error("圖片下載逾時；請重新執行完整頁面截圖。")); }
        }, 30000);
        try {
          chrome.downloads.download({ url: dataUrl, filename: pending.filename, saveAs: false, conflictAction: "uniquify" }, (id) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            const apiError = chrome.runtime.lastError;
            if (apiError) reject(new Error(apiError.message || "完整網頁圖片下載失敗。"));
            else resolve(id);
          });
        } catch (error) {
          if (!settled) { settled = true; clearTimeout(timer); reject(error); }
        }
      });
      if (cancelledCaptureJobs.has(pending.captureJobId)) {
        await chrome.downloads.cancel(downloadId).catch(() => {});
        throw new Error("使用者已取消擷取。");
      }
      return { ok: true, downloadId };
    }
  })().then(sendResponse).catch((error) => {
    console.error(error);
    sendResponse({ ok: false, message: error?.message || String(error) });
  });
  return true;
});

// Native dropdown preview is independent of the existing page screenshot job.
chrome.runtime.onMessage.addListener((message,sender,sendResponse)=>{
  if(message?.type!=='open-dropdown-capture-preview')return false;
  (async()=>{
    if(!sender.tab?.id)throw new Error('找不到來源分頁。');
    const snapshot=message.snapshot;
    if(!snapshot || !Array.isArray(snapshot.rows) || !snapshot.optionCount ||
      snapshot.rows.filter(r=>r.kind==='option').length!==snapshot.optionCount ||
      !Number.isFinite(snapshot.width) || snapshot.width<400 || snapshot.width>1800 ||
      !Number.isFinite(snapshot.scale) || snapshot.scale<1 || snapshot.scale>3)throw new Error('下拉清單資料不完整。');
    const key='dropdown-capture-'+crypto.randomUUID();
    const stored=await chrome.storage.local.get({'dropdown-capture-index':[]});
    const previous=stored['dropdown-capture-index'].filter(k=>typeof k==='string'&&k.startsWith('dropdown-capture-'));
    await chrome.storage.local.set({[key]:snapshot,'dropdown-capture-index':[...previous.slice(-3),key]});
    if(previous.length>3)await chrome.storage.local.remove(previous.slice(0,-3));
    try{await chrome.tabs.create({url:chrome.runtime.getURL('dropdown.html')+'#'+key.slice('dropdown-capture-'.length)});}
    catch(error){await chrome.storage.local.remove(key);throw error;}
    return {ok:true,optionCount:snapshot.optionCount};
  })().then(sendResponse).catch(error=>sendResponse({ok:false,message:error.message}));
  return true;
});

chrome.runtime.onMessage.addListener((message,sender,sendResponse)=>{
  if(message?.type!=='start-picked-scroll-capture')return false;
  if(!sender.tab?.id||typeof message.pickToken!=='string'){sendResponse({ok:false,message:'指定捲動區資訊不完整。'});return false;}
  chrome.tabs.sendMessage(sender.tab.id,{type:'start-full-page-capture',jobId:message.jobId,windowId:sender.tab.windowId,
    title:sender.tab.title,imageOptions:message.imageOptions,pickToken:message.pickToken},{frameId:sender.frameId || 0})
    .then(sendResponse).catch(error=>sendResponse({ok:false,message:error.message}));
  return true;
});

importScripts("frame-capture.js");
