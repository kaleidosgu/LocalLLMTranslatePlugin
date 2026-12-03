(() => {
  if (globalThis.__localPageTranslator) return;

  const state = {
    running: false,
    paused: false,
    generation: 0,
    originals: new Map(),
    insertedTranslations: new Set(),
    pauseWaiters: [],
    progressMessage: "",
    jobId: null,
    completedCount: 0,
    notice: null,
    selectionJobId: null,
    selectionGeneration: 0
  };
  globalThis.__localPageTranslator = state;

  async function readLocalConfig() {
    try {
      const storage = globalThis.chrome?.storage?.local;
      if (!storage) throw new Error("extension storage unavailable");
      return await storage.get("config");
    } catch (error) {
      const message = String(error?.message || error);
      if (!globalThis.chrome?.runtime?.id || /context invalidated|storage unavailable/i.test(message)) {
        throw new Error("插件刚刚更新或重新加载，请刷新当前网页后再翻译。");
      }
      throw error;
    }
  }

  function releasePauseWaiters() {
    for (const resolve of state.pauseWaiters.splice(0)) resolve();
  }

  function showNotice(message, isError = false, canPause = false) {
    if (!state.notice) {
      const host = document.createElement("div");
      host.id = "local-page-translator-status";
      host.style.cssText = "all:initial;position:fixed;right:18px;bottom:18px;z-index:2147483647";
      const shadow = host.attachShadow({ mode: "closed" });
      shadow.innerHTML = `<style>
        .box{display:flex;align-items:center;gap:12px;max-width:390px;padding:10px 12px;border-radius:10px;background:#17202a;color:white;box-shadow:0 4px 18px #0005;font:13px/1.5 system-ui,"Microsoft YaHei",sans-serif}
        .label{min-width:150px}.error{background:#982d28}.actions{display:flex;align-items:center;gap:5px;margin-left:auto}
        button{border:0;border-radius:6px;color:white;cursor:pointer}.pause,.stop{display:none;padding:5px 9px;font:12px system-ui,"Microsoft YaHei",sans-serif}.pause{background:#ffffff24}.pause:hover{background:#ffffff38}.stop{background:#b5413b}.stop:hover{background:#cb4c45}
        .close{padding:2px 4px;background:none;font:19px/1 system-ui}.close:hover{background:#ffffff24}
      </style><div class="box"><span class="label"></span><span class="actions"><button class="pause" type="button">暂停</button><button class="stop" type="button">停止</button><button class="close" type="button" aria-label="关闭提示">×</button></span></div>`;
      shadow.querySelector(".pause").addEventListener("click", () => {
        if (!state.running) return;
        state.paused = !state.paused;
        if (!state.paused) releasePauseWaiters();
        showNotice(state.progressMessage, false, true);
      });
      shadow.querySelector(".stop").addEventListener("click", stopTranslation);
      shadow.querySelector(".close").addEventListener("click", () => {
        if (state.paused) {
          state.paused = false;
          releasePauseWaiters();
        }
        host.remove();
        state.notice = null;
      });
      document.documentElement.appendChild(host);
      state.notice = {
        host,
        box: shadow.querySelector(".box"),
        label: shadow.querySelector(".label"),
        pause: shadow.querySelector(".pause"),
        stop: shadow.querySelector(".stop")
      };
    }
    if (canPause) state.progressMessage = message;
    state.notice.box.classList.toggle("error", isError);
    state.notice.pause.style.display = canPause ? "inline-block" : "none";
    state.notice.stop.style.display = canPause ? "inline-block" : "none";
    state.notice.pause.textContent = state.paused ? "继续" : "暂停";
    state.notice.pause.setAttribute("aria-label", state.paused ? "继续翻译" : "暂停翻译");
    state.notice.label.textContent = canPause && state.paused ? "翻译已暂停，点击“继续”恢复。" : message;
  }

  async function waitWhilePaused(generation) {
    while (state.paused && generation === state.generation) {
      await new Promise(resolve => state.pauseWaiters.push(resolve));
    }
  }

  function cancelActiveRequest() {
    const jobId = state.jobId;
    state.jobId = null;
    if (jobId) chrome.runtime.sendMessage({ type: "CANCEL_TRANSLATION", jobId }).catch(() => {});
  }

  function stopTranslation() {
    if (!state.running) return;
    const completed = state.completedCount;
    state.generation++;
    state.running = false;
    state.paused = false;
    releasePauseWaiters();
    cancelActiveRequest();
    showNotice(`已停止本次翻译，已完成 ${completed} 处。右键可恢复原文。`);
  }

  function shouldTranslate(node) {
    if (!node?.parentElement || !node.nodeValue?.trim()) return false;
    if (node.parentElement.closest("script,style,noscript,template,pre,code,textarea,svg,[contenteditable],[hidden],[aria-hidden='true'],#local-page-translator-status,[data-local-page-translator-translation]")) return false;
    return true;
  }

  function splitText(text) {
    const chars = Array.from(text);
    const parts = [];
    while (chars.length) parts.push(chars.splice(0, 900).join(""));
    return parts;
  }

  function collectEntries() {
    const entries = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!shouldTranslate(node)) continue;
      const original = node.nodeValue;
      const leading = original.match(/^\s*/u)[0];
      const trailing = original.match(/\s*$/u)[0];
      const core = original.slice(leading.length, original.length - trailing.length);
      if (!core) continue;
      entries.push({ node, original, leading, trailing, chunks: splitText(core), translated: [] });
    }
    return entries;
  }

  function makeBatches(entries) {
    const batches = [];
    let batch = [];
    let chars = 0;
    for (const entry of entries) {
      for (const chunk of entry.chunks) {
        if (batch.length && (batch.length >= 8 || chars + chunk.length > 1600)) {
          batches.push(batch);
          batch = [];
          chars = 0;
        }
        batch.push({ entry, text: chunk });
        chars += chunk.length;
      }
    }
    if (batch.length) batches.push(batch);
    return batches;
  }

  function insertBilingualTranslation(entry, translation, targetLanguage) {
    const languageCodes = {
      "中文": "zh-CN",
      "日语": "ja",
      "英语": "en",
      "韩语": "ko",
      "俄语": "ru",
      "西班牙语": "es",
      "葡萄牙语": "pt",
      "意大利语": "it"
    };
    const host = document.createElement("span");
    host.dataset.localPageTranslatorTranslation = "true";
    host.lang = languageCodes[targetLanguage] || "";
    host.style.cssText = "all:initial;display:block;margin:.28em 0 .55em;padding:.12em 0 .12em .65em;border-left:2px solid #4c8fea;color:#1769d2;font:inherit;line-height:inherit;text-align:inherit;direction:auto;";
    const shadow = host.attachShadow({ mode: "closed" });
    const text = document.createElement("span");
    text.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere;color:inherit;font:inherit;line-height:inherit;";
    text.textContent = translation;
    shadow.appendChild(text);
    entry.node.parentNode.insertBefore(host, entry.node.nextSibling);
    state.insertedTranslations.add(host);
  }

  function findSelectionAnchor(range) {
    const node = range.endContainer.nodeType === Node.ELEMENT_NODE ? range.endContainer : range.endContainer.parentElement;
    if (!node || node.closest("input,textarea,[contenteditable]")) return null;
    const semanticBlock = node.closest("p,li,blockquote,dd,dt,h1,h2,h3,h4,h5,h6,figcaption,pre");
    if (semanticBlock) return semanticBlock;
    const fallback = node.closest("div,section,article,main,aside,td,th");
    return fallback && fallback !== document.body && fallback !== document.documentElement ? fallback : node;
  }

  function insertSelectionTranslation(anchor, translation, targetLanguage) {
    const marker = document.createTextNode("");
    const entry = { node: marker };
    if (anchor.parentNode) {
      anchor.parentNode.insertBefore(marker, anchor.nextSibling);
      insertBilingualTranslation(entry, translation, targetLanguage);
      marker.remove();
    } else {
      throw new Error("选中的内容已经发生变化，请重新选择。");
    }
  }

  async function translateContextSelection(text, targetLanguage = "中文") {
    const sourceText = String(text || "").trim();
    if (!sourceText) { showNotice("没有读取到选中的文字。", true); return; }
    if (state.running) { showNotice("整页翻译正在进行中，请完成或停止后再翻译选中内容。"); return; }
    const selection = window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) { showNotice("选区已经失效，请重新选择文字。", true); return; }
    const range = selection.getRangeAt(0).cloneRange();
    const anchor = findSelectionAnchor(range);
    if (!anchor) { showNotice("输入框或编辑区请使用划词浮窗进行翻译。", true); return; }
    const generation = ++state.selectionGeneration;
    const jobId = `context-selection-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    state.selectionJobId = jobId;
    showNotice("正在翻译选中内容……");
    try {
      const response = await chrome.runtime.sendMessage({
        type: "TRANSLATE_SELECTION",
        jobId,
        targetLanguage,
        text: sourceText
      });
      if (generation !== state.selectionGeneration) return;
      if (!response?.ok) throw new Error(response?.error || "模型没有返回翻译结果。");
      if (!anchor.isConnected) throw new Error("选中的内容已经发生变化，请重新选择。");
      insertSelectionTranslation(anchor, response.translation, targetLanguage);
      showNotice("选中内容翻译完成，已在原文下方显示中文。右键可恢复原文。");
    } catch (error) {
      if (generation === state.selectionGeneration) showNotice(`选中内容翻译失败：${String(error.message || error)}`, true);
    } finally {
      if (state.selectionJobId === jobId) state.selectionJobId = null;
    }
  }

  async function startTranslation() {
    if (state.running) { showNotice("翻译正在进行中……"); return; }
    restore(false);
    const generation = ++state.generation;
    let config;
    try {
      ({ config = {} } = await readLocalConfig());
    } catch (error) {
      showNotice(String(error.message || error), true);
      return;
    }
    const bilingualMode = Boolean(config.bilingualMode);
    const targetLanguage = String(config.targetLanguage || "中文");
    const entries = collectEntries();
    const batches = makeBatches(entries);
    if (!batches.length) { showNotice("这个页面没有可翻译的正文文字。"); return; }
    state.running = true;
    state.paused = false;
    state.jobId = `page-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    state.completedCount = 0;
    releasePauseWaiters();
    let changed = 0;
    let recovered = 0;
    let failed = 0;
    try {
      for (let i = 0; i < batches.length; i++) {
        await waitWhilePaused(generation);
        if (generation !== state.generation) return;
        showNotice(`正在翻译页面：${i + 1}/${batches.length} 批`, false, true);
        const batch = batches[i];
        const response = await chrome.runtime.sendMessage({ type: "TRANSLATE_BATCH", jobId: state.jobId, texts: batch.map(item => item.text) });
        if (generation !== state.generation) return;
        if (!response?.ok) throw new Error(response?.error || "模型没有返回翻译结果。");
        if (!Array.isArray(response.translations) || response.translations.length !== batch.length) throw new Error("模型返回的翻译条数不正确。");
        recovered += Number(response.recovered || 0);
        failed += Number(response.failed || 0);
        await waitWhilePaused(generation);
        if (generation !== state.generation) return;
        batch.forEach((item, index) => {
          const entry = item.entry;
          entry.translated.push(typeof response.translations[index] === "string" ? response.translations[index] : null);
          if (entry.translated.length === entry.chunks.length && entry.node.isConnected && entry.node.nodeValue === entry.original) {
            if (entry.translated.every(item => typeof item === "string")) {
              if (bilingualMode) {
                insertBilingualTranslation(entry, entry.translated.join(""), targetLanguage);
              } else {
                state.originals.set(entry.node, entry.original);
                entry.node.nodeValue = entry.leading + entry.translated.join("") + entry.trailing;
              }
              changed++;
              state.completedCount = changed;
            }
          }
        });
      }
      const recoveryText = recovered ? `，自动校验或重试 ${recovered} 次` : "";
      const failedText = failed ? `，跳过 ${failed} 个仍不符合目标语言的片段` : "";
      const modeText = bilingualMode ? "，已保留原文" : "";
      showNotice(`翻译完成，共处理 ${changed} 处文字${modeText}${recoveryText}${failedText}。右键可恢复原文。`);
    } catch (error) {
      showNotice(`翻译中断：${String(error.message || error)}（已处理 ${changed} 处）`, true);
    } finally {
      if (generation === state.generation) {
        state.running = false;
        state.paused = false;
        state.jobId = null;
        releasePauseWaiters();
      }
    }
  }

  function restore(show = true) {
    cancelActiveRequest();
    if (state.selectionJobId) {
      chrome.runtime.sendMessage({ type: "CANCEL_TRANSLATION", jobId: state.selectionJobId }).catch(() => {});
      state.selectionJobId = null;
    }
    state.selectionGeneration++;
    state.generation++;
    state.running = false;
    state.paused = false;
    state.completedCount = 0;
    releasePauseWaiters();
    for (const [node, original] of state.originals) {
      if (node.isConnected) node.nodeValue = original;
    }
    state.originals.clear();
    for (const element of state.insertedTranslations) element.remove();
    state.insertedTranslations.clear();
    if (show) showNotice("已恢复页面原文。");
  }

  chrome.runtime.onMessage.addListener(message => {
    if (message?.type === "START_TRANSLATION") startTranslation();
    if (message?.type === "TRANSLATE_CONTEXT_SELECTION") translateContextSelection(message.text, message.targetLanguage);
    if (message?.type === "RESTORE_ORIGINAL") restore();
  });
})();
