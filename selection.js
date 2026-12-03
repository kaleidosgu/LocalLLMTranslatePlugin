(() => {
  if (globalThis.__localSelectionTranslator) return;
  globalThis.__localSelectionTranslator = true;

  let ui;
  let selectedText = "";
  let selectionRect = null;
  let updateTimer;
  let requestId = 0;
  let panelSourceText = "";
  let selectionReplacementTarget = null;
  let panelReplacementTarget = null;
  let activeTranslationJobId = null;
  const supportedLanguages = ["中文", "日语", "英语", "韩语", "俄语", "西班牙语", "葡萄牙语", "意大利语"];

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

  function ensureUi() {
    if (ui) return ui;
    const host = document.createElement("div");
    host.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483646;pointer-events:none";
    const shadow = host.attachShadow({ mode: "closed" });
    shadow.innerHTML = `<style>
      *{box-sizing:border-box}
      .icon{position:fixed;display:none;width:34px;height:34px;border:0;border-radius:50%;background:#1769d2;color:#fff;box-shadow:0 3px 12px #0005;font:700 16px system-ui,sans-serif;cursor:pointer;pointer-events:auto}
      .icon:hover,.icon:focus-visible{background:#0d55b1;outline:2px solid #fff}
      .panel{position:fixed;display:none;max-width:calc(100vw - 24px);max-height:calc(100vh - 24px);overflow:auto;border:1px solid #d6e0ea;border-radius:12px;background:#fff;color:#17202a;box-shadow:0 8px 30px #0004;font:13px/1.6 system-ui,"Microsoft YaHei",sans-serif;pointer-events:auto}
      .header{position:sticky;top:0;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 12px;background:#f3f7fc;border-bottom:1px solid #e0e8f0;font-weight:700}
      .header-controls{display:flex;align-items:center;gap:7px}.language{max-width:112px;border:1px solid #c7d4e2;border-radius:6px;padding:4px 22px 4px 7px;background:#fff;color:#243447;font:12px system-ui,"Microsoft YaHei",sans-serif;cursor:pointer}.language:focus{outline:2px solid #2478e5;outline-offset:1px}
      .close{border:0;background:none;color:#526274;font:20px/1 system-ui;cursor:pointer}
      .section{padding:10px 14px}.label-row{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 5px}.label{margin:0;color:#63758a;font-size:11px;font-weight:700}
      .result-actions{display:flex;align-items:center;gap:6px}.copy,.replace-input{border:1px solid #cbd8e6;border-radius:6px;padding:3px 8px;background:#f7faff;color:#1769d2;font:11px system-ui,"Microsoft YaHei",sans-serif;cursor:pointer}.copy:hover:not(:disabled),.replace-input:hover:not(:disabled){background:#eaf3ff}.copy:disabled,.replace-input:disabled{color:#98a5b3;cursor:default;opacity:.7}.replace-input[hidden]{display:none}
      .text{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text}
      .source{max-height:100px;overflow:auto;border-bottom:1px solid #edf0f3;color:#526274}
      .result{min-height:56px}.error{color:#b3261e}
    </style>
    <button class="icon" type="button" title="翻译选中文字" aria-label="翻译选中文字">文</button>
    <section class="panel" role="dialog" aria-label="选中文字翻译">
      <div class="header"><span>本地模型翻译</span><span class="header-controls"><select class="language" aria-label="选择目标语言">${supportedLanguages.map(language => `<option value="${language}">${language}</option>`).join("")}</select><button class="close" type="button" aria-label="关闭翻译窗口">×</button></span></div>
      <div class="section source"><p class="label">原文</p><p class="text original"></p></div>
      <div class="section result"><div class="label-row"><p class="label">译文</p><span class="result-actions"><button class="replace-input" type="button" hidden disabled>替换选中内容</button><button class="copy" type="button" disabled>复制</button></span></div><p class="text translated" role="status" aria-live="polite"></p></div>
    </section>`;
    document.documentElement.appendChild(host);
    const icon = shadow.querySelector(".icon");
    const panel = shadow.querySelector(".panel");
    const original = shadow.querySelector(".original");
    const translated = shadow.querySelector(".translated");
    const copy = shadow.querySelector(".copy");
    const replaceInput = shadow.querySelector(".replace-input");
    const language = shadow.querySelector(".language");
    icon.addEventListener("pointerdown", event => event.preventDefault());
    icon.addEventListener("click", openPanel);
    copy.addEventListener("click", copyTranslation);
    replaceInput.addEventListener("click", replaceSelectedInputText);
    language.addEventListener("change", () => {
      if (panelSourceText) translateInPanel(panelSourceText, language.value);
    });
    shadow.querySelector(".close").addEventListener("click", closePanel);
    ui = { host, shadow, icon, panel, original, translated, copy, replaceInput, language };
    return ui;
  }

  function hideIcon() {
    if (ui) ui.icon.style.display = "none";
  }

  function closePanel() {
    requestId++;
    cancelActiveSelectionRequest();
    panelSourceText = "";
    panelReplacementTarget = null;
    if (ui) ui.panel.style.display = "none";
  }

  function cancelActiveSelectionRequest() {
    const jobId = activeTranslationJobId;
    activeTranslationJobId = null;
    if (jobId) chrome.runtime.sendMessage({ type: "CANCEL_TRANSLATION", jobId }).catch(() => {});
  }

  async function copyTranslation() {
    if (!ui || ui.copy.disabled || !ui.translated.textContent) return;
    const text = ui.translated.textContent;
    try {
      let copied = false;
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(text);
          copied = true;
        } catch {}
      }
      if (!copied) {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
        document.body.appendChild(textarea);
        try {
          textarea.select();
          if (!document.execCommand("copy")) throw new Error("copy failed");
        } finally {
          textarea.remove();
        }
      }
      ui.copy.textContent = "已复制";
      setTimeout(() => { if (ui) ui.copy.textContent = "复制"; }, 1400);
    } catch {
      ui.copy.textContent = "复制失败";
      setTimeout(() => { if (ui) ui.copy.textContent = "复制"; }, 1800);
    }
  }

  function setReplaceButtonFeedback(message, delay = 1500) {
    if (!ui) return;
    ui.replaceInput.textContent = message;
    setTimeout(() => {
      if (ui) ui.replaceInput.textContent = "替换选中内容";
    }, delay);
  }

  function dispatchInputEvent(element, text) {
    element.dispatchEvent(new InputEvent("input", {
      bubbles: true,
      composed: true,
      inputType: "insertText",
      data: text
    }));
  }

  function replaceSelectedInputText() {
    if (!ui || ui.replaceInput.disabled || !panelReplacementTarget) return;
    const translation = ui.translated.textContent;
    const target = panelReplacementTarget;
    const replacementText = `${target.leadingWhitespace || ""}${translation}${target.trailingWhitespace || ""}`;
    try {
      if (target.type === "control") {
        const element = target.element;
        if (!element.isConnected || element.value.slice(target.start, target.end) !== target.sourceText) {
          throw new Error("input changed");
        }
        const nextValue = element.value.slice(0, target.start) + replacementText + element.value.slice(target.end);
        const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const valueSetter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
        if (valueSetter) valueSetter.call(element, nextValue);
        else element.value = nextValue;
        const caret = target.start + replacementText.length;
        element.focus();
        element.setSelectionRange(caret, caret);
        dispatchInputEvent(element, replacementText);
      } else if (target.type === "contenteditable") {
        if (!target.element.isConnected || target.range.toString() !== target.sourceText) throw new Error("content changed");
        const textNode = document.createTextNode(replacementText);
        target.range.deleteContents();
        target.range.insertNode(textNode);
        target.range.setStartAfter(textNode);
        target.range.collapse(true);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(target.range);
        target.element.focus();
        dispatchInputEvent(target.element, replacementText);
      }
      panelReplacementTarget = null;
      ui.replaceInput.disabled = true;
      setReplaceButtonFeedback("已替换");
    } catch {
      setReplaceButtonFeedback("内容已变化，请重新选择", 2200);
    }
  }

  function readSelection() {
    const selection = window.getSelection();
    if (selection?.rangeCount && !selection.isCollapsed) {
      if (ui && selection.anchorNode?.getRootNode() === ui.shadow) return null;
      const sourceText = selection.toString();
      const text = sourceText.trim();
      if (text) {
        const range = selection.getRangeAt(0);
        const rects = range.getClientRects();
        const rect = rects.length ? rects[rects.length - 1] : range.getBoundingClientRect();
        const anchorElement = selection.anchorNode?.nodeType === Node.ELEMENT_NODE
          ? selection.anchorNode
          : selection.anchorNode?.parentElement;
        const editableElement = anchorElement?.closest?.("[contenteditable]");
        const commonAncestor = range.commonAncestorContainer;
        const replacement = editableElement?.isContentEditable && editableElement.contains(commonAncestor)
          ? {
              type: "contenteditable",
              element: editableElement,
              range: range.cloneRange(),
              sourceText,
              leadingWhitespace: sourceText.match(/^\s*/)?.[0] || "",
              trailingWhitespace: sourceText.match(/\s*$/)?.[0] || ""
            }
          : null;
        return { text, rect, replacement };
      }
    }
    const element = document.activeElement;
    if (element instanceof HTMLTextAreaElement || (element instanceof HTMLInputElement && ["text", "search", "url", "tel", "email"].includes(element.type))) {
      if (element.selectionStart !== null && element.selectionEnd > element.selectionStart) {
        const start = element.selectionStart;
        const end = element.selectionEnd;
        const text = element.value.slice(start, end);
        return {
          text: text.trim(),
          rect: element.getBoundingClientRect(),
          replacement: {
            type: "control",
            element,
            start,
            end,
            sourceText: text,
            leadingWhitespace: text.match(/^\s*/)?.[0] || "",
            trailingWhitespace: text.match(/\s*$/)?.[0] || ""
          }
        };
      }
    }
    return null;
  }

  function updateSelection() {
    const selected = readSelection();
    if (!selected?.text || !selected.rect || selected.rect.width === 0 && selected.rect.height === 0) {
      selectedText = "";
      selectionReplacementTarget = null;
      hideIcon();
      return;
    }
    selectedText = selected.text;
    selectionReplacementTarget = selected.replacement || null;
    selectionRect = selected.rect;
    const { icon } = ensureUi();
    const left = Math.max(8, Math.min(window.innerWidth - 42, selected.rect.right + 6));
    const top = Math.max(8, Math.min(window.innerHeight - 42, selected.rect.bottom + 6));
    icon.style.left = `${left}px`;
    icon.style.top = `${top}px`;
    icon.style.display = "block";
  }

  function scheduleUpdate() {
    clearTimeout(updateTimer);
    updateTimer = setTimeout(updateSelection, 80);
  }

  async function translateInPanel(text, targetLanguage) {
    const { translated, copy, replaceInput } = ensureUi();
    cancelActiveSelectionRequest();
    translated.classList.remove("error");
    translated.textContent = `正在翻译为${targetLanguage}……`;
    positionPanel(selectionRect);
    copy.disabled = true;
    copy.textContent = "复制";
    replaceInput.disabled = true;
    const thisRequest = ++requestId;
    const jobId = `selection-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    activeTranslationJobId = jobId;
    try {
      const response = await chrome.runtime.sendMessage({ type: "TRANSLATE_SELECTION", jobId, targetLanguage, text });
      if (thisRequest !== requestId) return;
      if (!response?.ok) throw new Error(response?.error || "翻译失败，请检查模型连接。");
      translated.textContent = response.translation;
      positionPanel(selectionRect);
      copy.disabled = false;
      replaceInput.disabled = !panelReplacementTarget;
    } catch (error) {
      if (thisRequest !== requestId) return;
      translated.classList.add("error");
      translated.textContent = String(error.message || error);
      positionPanel(selectionRect);
      copy.disabled = true;
      replaceInput.disabled = true;
    } finally {
      if (activeTranslationJobId === jobId) activeTranslationJobId = null;
    }
  }

  function positionPanel(rect) {
    if (!ui || !rect) return;
    const margin = 12;
    const gap = 10;
    const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
    const viewportHeight = document.documentElement.clientHeight || window.innerHeight;
    const width = Math.max(0, Math.min(380, viewportWidth - margin * 2));
    ui.panel.style.width = `${width}px`;
    ui.panel.style.maxHeight = `${Math.max(80, viewportHeight - margin * 2)}px`;
    ui.panel.style.display = "block";
    const panelRect = ui.panel.getBoundingClientRect();
    const left = Math.max(margin, Math.min(viewportWidth - panelRect.width - margin, rect.left));
    const belowTop = rect.bottom + gap;
    const aboveTop = rect.top - gap - panelRect.height;
    const belowSpace = viewportHeight - belowTop - margin;
    const aboveSpace = rect.top - gap - margin;
    const preferredTop = belowSpace >= panelRect.height || belowSpace >= aboveSpace ? belowTop : aboveTop;
    const top = Math.max(margin, Math.min(viewportHeight - panelRect.height - margin, preferredTop));
    ui.panel.style.left = `${left}px`;
    ui.panel.style.top = `${top}px`;
  }

  async function openPanel() {
    const text = selectedText;
    if (!text) return;
    const { panel, original, translated, copy, replaceInput, language } = ensureUi();
    const rect = selectionRect;
    hideIcon();
    panelSourceText = text;
    panelReplacementTarget = selectionReplacementTarget;
    original.textContent = text;
    translated.classList.remove("error");
    translated.textContent = "正在翻译……";
    copy.disabled = true;
    copy.textContent = "复制";
    replaceInput.hidden = !panelReplacementTarget;
    replaceInput.disabled = true;
    replaceInput.textContent = "替换选中内容";
    positionPanel(rect);
    const openingRequest = ++requestId;
    try {
      const { config = {} } = await readLocalConfig();
      if (openingRequest !== requestId) return;
      const targetLanguage = supportedLanguages.includes(config.targetLanguage) ? config.targetLanguage : "中文";
      language.value = targetLanguage;
      translateInPanel(text, targetLanguage);
    } catch (error) {
      if (openingRequest !== requestId) return;
      translated.classList.add("error");
      translated.textContent = String(error.message || error);
      positionPanel(rect);
      copy.disabled = true;
    }
  }

  chrome.runtime.onMessage.addListener(message => {
    if (message?.type !== "OPEN_SELECTION_TRANSLATION") return;
    const selected = readSelection();
    if (!selected?.text || !selected.rect || (!selected.rect.width && !selected.rect.height)) return;
    selectedText = selected.text;
    selectionRect = selected.rect;
    selectionReplacementTarget = selected.replacement || null;
    openPanel();
  });

  document.addEventListener("selectionchange", scheduleUpdate);
  document.addEventListener("pointerup", scheduleUpdate);
  document.addEventListener("keyup", event => {
    if (event.key === "Escape") { hideIcon(); closePanel(); }
    else scheduleUpdate();
  });
  document.addEventListener("pointerdown", event => {
    if (ui && !event.composedPath().includes(ui.host)) {
      hideIcon();
      closePanel();
    }
  }, true);
  window.addEventListener("scroll", hideIcon, true);
  window.addEventListener("resize", () => {
    hideIcon();
    if (ui?.panel.style.display === "block") positionPanel(selectionRect);
  });
})();
