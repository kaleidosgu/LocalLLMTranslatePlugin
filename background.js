const TRANSLATE_MENU = "translate-page";
const TRANSLATE_SELECTION_MENU = "translate-selection";
const RESTORE_MENU = "restore-page";
const TRANSLATE_SELECTION_COMMAND = "translate-selected-text";
const activeTranslationRequests = new Map();
const SUPPORTED_TARGET_LANGUAGES = new Set(["中文", "日语", "英语", "韩语", "俄语", "西班牙语", "葡萄牙语", "意大利语"]);

function resolveTargetLanguage(value, fallback = "中文") {
  const requested = String(value || "").trim();
  return SUPPORTED_TARGET_LANGUAGES.has(requested) ? requested : fallback;
}

function createMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: TRANSLATE_MENU, title: "使用本地模型翻译整个页面", contexts: ["all"] });
    chrome.contextMenus.create({ id: TRANSLATE_SELECTION_MENU, title: "翻译选中内容（原文/中文对照）", contexts: ["selection"] });
    chrome.contextMenus.create({ id: RESTORE_MENU, title: "恢复页面原文", contexts: ["all"] });
  });
}

chrome.runtime.onInstalled.addListener(createMenus);
chrome.runtime.onStartup.addListener(createMenus);

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== TRANSLATE_SELECTION_COMMAND) return;
  const activeTab = tab?.id ? tab : (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  if (!activeTab?.id) return;
  try {
    await chrome.tabs.sendMessage(activeTab.id, { type: "OPEN_SELECTION_TRANSLATION" });
  } catch (error) {
    await setError(activeTab.id, error);
  }
});

function normalizeBaseUrl(raw) {
  const url = new URL(String(raw || "").trim());
  const isLoopback = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
  if (!isLoopback || !["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error("模型地址须为本机 http(s) 地址，例如 http://127.0.0.1:11434/v1");
  }
  if (url.pathname === "/" && url.port === "11434") url.pathname = "/v1";
  return url.href.replace(/\/+$/, "");
}

function originPattern(baseUrl) {
  const url = new URL(baseUrl);
  return `${url.protocol}//${url.hostname}/*`;
}

async function getConfig() {
  const { config } = await chrome.storage.local.get("config");
  if (!config?.baseUrl || !config?.model) throw new Error("请先点击扩展图标，填写并测试本地模型参数。");
  return {
    baseUrl: normalizeBaseUrl(config.baseUrl),
    model: String(config.model).trim(),
    apiKey: String(config.apiKey || ""),
    targetLanguage: resolveTargetLanguage(config.targetLanguage)
  };
}

async function callModel(config, messages, maxTokens = 2048, externalSignal = null) {
  const controller = new AbortController();
  let timedOut = false;
  const abortFromExternal = () => controller.abort();
  externalSignal?.addEventListener("abort", abortFromExternal, { once: true });
  if (externalSignal?.aborted) controller.abort();
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 29000);
  const requestUrl = `${config.baseUrl}/chat/completions`;
  try {
    const response = await fetch(requestUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {})
      },
      body: JSON.stringify({ model: config.model, messages, temperature: 0, stream: false, max_tokens: maxTokens }),
      signal: controller.signal
    });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 300);
      if (response.status === 403 && new URL(config.baseUrl).port === "11434") {
        const extensionOrigin = chrome.runtime.getURL("").replace(/\/$/, "");
        throw new Error(`Ollama 拒绝了 Chrome 扩展请求。请将 Windows 用户环境变量 OLLAMA_ORIGINS 设置为 ${extensionOrigin}，完全退出并重启 Ollama 后再测试。`);
      }
      throw new Error(`模型请求失败（HTTP ${response.status}，请求地址：${requestUrl}）：${detail}`);
    }
    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) throw new Error("模型未返回有效文本，请检查模型名称和接口格式。");
    return content.trim();
  } catch (error) {
    if (error.name === "AbortError" && externalSignal?.aborted) throw new Error("本次翻译已停止。");
    if (error.name === "AbortError" && timedOut) throw new Error("模型单次响应超过 29 秒。请先在 Ollama 中运行一次该模型完成预热，再重新测试。");
    throw error;
  } finally {
    clearTimeout(timeout);
    externalSignal?.removeEventListener("abort", abortFromExternal);
  }
}

class TranslationFormatError extends Error {
  constructor(message) {
    super(message);
    this.name = "TranslationFormatError";
  }
}

class TranslationLanguageError extends Error {
  constructor(targetLanguage) {
    super(`模型连续返回了不符合目标语言“${targetLanguage}”的内容，请更换翻译模型或缩小翻译范围。`);
    this.name = "TranslationLanguageError";
  }
}

const LATIN_LANGUAGE_WORDS = {
  "英语": new Set(["the", "this", "that", "and", "is", "are", "was", "were", "with", "for", "from", "have", "has", "not", "you", "your", "game", "it", "of", "to", "in", "on"]),
  "西班牙语": new Set(["el", "los", "las", "del", "que", "una", "uno", "este", "esta", "es", "son", "con", "para", "por", "juego", "como", "pero", "muy", "de", "en", "y"]),
  "葡萄牙语": new Set(["os", "as", "do", "da", "dos", "das", "que", "uma", "este", "esta", "é", "são", "com", "para", "por", "jogo", "como", "mas", "muito", "de", "em", "e"]),
  "意大利语": new Set(["il", "lo", "gli", "le", "della", "che", "una", "questo", "questa", "è", "sono", "con", "per", "gioco", "come", "ma", "molto", "di", "in", "e"])
};

function countCharacters(text, pattern) {
  return Array.from(String(text || "").matchAll(pattern)).length;
}

function languageProfile(text) {
  const sample = String(text || "")
    .replace(/https?:\/\/\S+|www\.\S+|\b[\w.+-]+@[\w.-]+\.\w+\b/giu, " ")
    .replace(/`[^`]*`/gu, " ");
  return {
    han: countCharacters(sample, /\p{Script=Han}/gu),
    kana: countCharacters(sample, /[\p{Script=Hiragana}\p{Script=Katakana}]/gu),
    hangul: countCharacters(sample, /\p{Script=Hangul}/gu),
    cyrillic: countCharacters(sample, /\p{Script=Cyrillic}/gu),
    latin: countCharacters(sample, /\p{Script=Latin}/gu),
    sample
  };
}

function detectLatinLanguage(text) {
  const words = String(text || "").toLocaleLowerCase().match(/\p{Script=Latin}+/gu) || [];
  const scores = Object.fromEntries(Object.entries(LATIN_LANGUAGE_WORDS).map(([language, vocabulary]) => [
    language,
    words.reduce((score, word) => score + (vocabulary.has(word) ? 1 : 0), 0)
  ]));
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  if (!ranked.length || ranked[0][1] < 2 || ranked[0][1] === ranked[1]?.[1]) return null;
  return ranked[0][0];
}

function matchesTargetLanguage(text, targetLanguage) {
  const profile = languageProfile(text);
  const scriptLetters = profile.han + profile.kana + profile.hangul + profile.cyrillic + profile.latin;
  if (scriptLetters < 2) return true;
  if (targetLanguage === "中文") return profile.han > 0 && profile.kana === 0 && profile.hangul === 0 && profile.cyrillic === 0;
  if (targetLanguage === "日语") return (profile.kana > 0 || profile.han > 0) && profile.hangul === 0 && profile.cyrillic === 0;
  if (targetLanguage === "韩语") return profile.hangul > 0 && profile.cyrillic === 0;
  if (targetLanguage === "俄语") return profile.cyrillic > 0;
  if (["英语", "西班牙语", "葡萄牙语", "意大利语"].includes(targetLanguage)) {
    if (profile.latin === 0 || profile.han + profile.kana + profile.hangul + profile.cyrillic > profile.latin) return false;
    const detected = detectLatinLanguage(profile.sample);
    return !detected || detected === targetLanguage;
  }
  return true;
}

function normalizedLanguageText(text) {
  return String(text || "").normalize("NFKC").toLocaleLowerCase().replace(/[\p{P}\p{S}\s]+/gu, "");
}

function looksLikeProtectedContent(text) {
  const source = String(text || "").trim();
  if (!source) return true;
  if (/^(?:https?:\/\/|www\.)\S+$/iu.test(source)) return true;
  if (!/[\p{L}]/u.test(source)) return true;
  if (/^[\p{Lu}\d\s._+\-:/]+$/u.test(source) && source.length <= 40) return true;
  const nameParts = source.match(/[\p{L}\d]+/gu) || [];
  if (nameParts.length > 0 && nameParts.length <= 6 && source.length <= 60 && nameParts.every(part =>
    /^\d+$/u.test(part) || /^[IVXLCDM]+$/u.test(part) || /^\p{Lu}[\p{L}\d]*$/u.test(part)
  )) return true;
  return false;
}

function needsLanguageRepair(source, translation, targetLanguage) {
  const unchanged = normalizedLanguageText(source) === normalizedLanguageText(translation);
  if (unchanged && looksLikeProtectedContent(source)) return false;
  if (!matchesTargetLanguage(translation, targetLanguage)) return true;
  if (!unchanged) return false;
  if (targetLanguage === "日语") {
    const profile = languageProfile(source);
    if (profile.han >= 4 && profile.kana === 0) return true;
  }
  return !matchesTargetLanguage(source, targetLanguage);
}

function cleanPlainTranslation(output) {
  const cleaned = String(output || "").replace(/^```(?:text)?\s*/i, "").replace(/\s*```$/, "").trim();
  if (cleaned.startsWith('"') && cleaned.endsWith('"')) {
    try {
      const parsed = JSON.parse(cleaned);
      if (typeof parsed === "string") return parsed.trim();
    } catch {}
  }
  return cleaned;
}

async function repairTranslationLanguage(config, source, previousTranslation, signal) {
  let rejectedTranslation = previousTranslation;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const output = await callModel(config, [
      { role: "system", content: `你是严格的翻译校正器。必须把原文翻译成${config.targetLanguage}。此前结果未通过目标语言检查。只返回${config.targetLanguage}译文，不要解释、标签、引号或 Markdown。不得因为原文是其他语言而照抄；仅保留 URL、数字、代码和确实无需翻译的专有名词。这是第 ${attempt} 次校正。` },
      { role: "user", content: JSON.stringify({ source, rejectedTranslation }) }
    ], 4096, signal);
    const repaired = cleanPlainTranslation(output);
    if (repaired && !needsLanguageRepair(source, repaired, config.targetLanguage)) return repaired;
    rejectedTranslation = repaired || rejectedTranslation;
  }
  throw new TranslationLanguageError(config.targetLanguage);
}

async function ensureTargetLanguage(config, source, translation, signal) {
  if (!needsLanguageRepair(source, translation, config.targetLanguage)) return { translation, repaired: 0 };
  return {
    translation: await repairTranslationLanguage(config, source, translation, signal),
    repaired: 1
  };
}

function parseTranslations(content, count) {
  let parsed;
  try {
    parsed = JSON.parse(content.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""));
  } catch {
    const start = content.indexOf("[");
    const end = content.lastIndexOf("]");
    if (start < 0 || end <= start) throw new TranslationFormatError("模型未按要求返回 JSON 数组。");
    try {
      parsed = JSON.parse(content.slice(start, end + 1));
    } catch {
      throw new TranslationFormatError("模型返回的 JSON 数组格式不完整。");
    }
  }
  if (!Array.isArray(parsed) || parsed.length !== count || parsed.some(item => typeof item !== "string")) {
    const actual = Array.isArray(parsed) ? parsed.length : "非数组";
    throw new TranslationFormatError(`模型返回的翻译条数与原文不一致（预期 ${count} 条，实际 ${actual} 条）。`);
  }
  return parsed;
}

function validateBatch(texts) {
  if (!Array.isArray(texts) || !texts.length || texts.length > 16 || texts.some(t => typeof t !== "string" || t.length > 1200)) {
    throw new Error("翻译批次无效。");
  }
}

async function translateBatchOnce(config, texts, signal) {
  const messages = [
    { role: "system", content: `你是网页翻译助手。将用户给出的 JSON 字符串数组逐项翻译成${config.targetLanguage}。只返回相同长度的 JSON 字符串数组，不要解释、Markdown 或额外文本。保留 URL、数字、代码、专有名词及原有的前后空白；已是目标语言的内容保持不变。` },
    { role: "user", content: JSON.stringify(texts) }
  ];
  const output = await callModel(config, messages, 4096, signal);
  return parseTranslations(output, texts.length);
}

async function translateSelection(config, selectedText, signal = null) {
  if (typeof selectedText !== "string" || !selectedText.trim() || selectedText.length > 8000) {
    throw new Error("选中文字为空或超过 8000 字符，请缩小选择范围。");
  }
  const translation = cleanPlainTranslation(await callModel(config, [
    { role: "system", content: `你是网页翻译助手。将用户提供的文字翻译成${config.targetLanguage}。只返回译文，不要解释、引号或 Markdown 包装。保持原有段落和列表结构，保留 URL、数字、代码和专有名词；已是目标语言的内容保持不变。` },
    { role: "user", content: selectedText }
  ], 4096, signal));
  return (await ensureTargetLanguage(config, selectedText, translation, signal)).translation;
}

async function translateBatchResilient(config, texts, signal) {
  validateBatch(texts);
  try {
    const translations = await translateBatchOnce(config, texts, signal);
    let recovered = 0;
    let failed = 0;
    for (let index = 0; index < translations.length; index++) {
      try {
        const checked = await ensureTargetLanguage(config, texts[index], translations[index], signal);
        translations[index] = checked.translation;
        recovered += checked.repaired;
      } catch (error) {
        if (!(error instanceof TranslationLanguageError)) throw error;
        translations[index] = null;
        failed++;
      }
    }
    return { translations, recovered, failed };
  } catch (error) {
    if (!(error instanceof TranslationFormatError)) throw error;
    if (texts.length === 1) {
      try {
        const translation = await translateSelection(config, texts[0], signal);
        return { translations: [translation], recovered: 1, failed: 0 };
      } catch (selectionError) {
        if (!(selectionError instanceof TranslationLanguageError)) throw selectionError;
        return { translations: [null], recovered: 1, failed: 1 };
      }
    }
    const middle = Math.ceil(texts.length / 2);
    const left = await translateBatchResilient(config, texts.slice(0, middle), signal);
    const right = await translateBatchResilient(config, texts.slice(middle), signal);
    return {
      translations: [...left.translations, ...right.translations],
      recovered: 1 + left.recovered + right.recovered,
      failed: Number(left.failed || 0) + Number(right.failed || 0)
    };
  }
}

async function setError(tabId, error) {
  await chrome.action.setBadgeBackgroundColor({ tabId, color: "#B3261E" });
  await chrome.action.setBadgeText({ tabId, text: "!" });
  await chrome.storage.session.set({ lastError: String(error.message || error) });
}

async function runCancellableRequest(sender, jobId, operation) {
  if (typeof jobId !== "string" || !jobId) return operation(null);
  const requestKey = `${sender.tab.id}:${sender.frameId ?? 0}:${jobId}`;
  const controller = new AbortController();
  activeTranslationRequests.set(requestKey, controller);
  try {
    return await operation(controller.signal);
  } finally {
    if (activeTranslationRequests.get(requestKey) === controller) activeTranslationRequests.delete(requestKey);
  }
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (![TRANSLATE_MENU, TRANSLATE_SELECTION_MENU, RESTORE_MENU].includes(info.menuItemId) || !tab?.id) return;
  try {
    if ([TRANSLATE_MENU, TRANSLATE_SELECTION_MENU].includes(info.menuItemId)) {
      const config = await getConfig();
      if (!(await chrome.permissions.contains({ origins: [originPattern(config.baseUrl)] }))) {
        throw new Error("请先在扩展弹窗中测试连接并允许访问模型地址。");
      }
    }
    const isSelection = info.menuItemId === TRANSLATE_SELECTION_MENU;
    const frameId = Number.isInteger(info.frameId) ? info.frameId : 0;
    const target = isSelection ? { tabId: tab.id, frameIds: [frameId] } : { tabId: tab.id };
    await chrome.scripting.executeScript({ target, files: ["content.js"] });
    if (isSelection) {
      await chrome.tabs.sendMessage(tab.id, {
        type: "TRANSLATE_CONTEXT_SELECTION",
        text: String(info.selectionText || ""),
        targetLanguage: "中文"
      }, { frameId });
    } else {
      await chrome.tabs.sendMessage(tab.id, { type: info.menuItemId === TRANSLATE_MENU ? "START_TRANSLATION" : "RESTORE_ORIGINAL" });
    }
    await chrome.action.setBadgeText({ tabId: tab.id, text: "" });
  } catch (error) {
    await setError(tab.id, error);
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "TEST_CONNECTION") {
    (async () => {
      const config = await getConfig();
      if (!(await chrome.permissions.contains({ origins: [originPattern(config.baseUrl)] }))) throw new Error("尚未允许访问模型地址。");
      const result = await callModel(config, [
        { role: "system", content: "请只回复：连接成功" },
        { role: "user", content: "测试连接" }
      ], 32);
      return result;
    })().then(result => sendResponse({ ok: true, result }))
      .catch(error => sendResponse({ ok: false, error: String(error.message || error) }));
    return true;
  }
  if (message?.type === "CANCEL_TRANSLATION" && sender.tab?.id && typeof message.jobId === "string") {
    const requestKey = `${sender.tab.id}:${sender.frameId ?? 0}:${message.jobId}`;
    const controller = activeTranslationRequests.get(requestKey);
    if (controller) controller.abort();
    activeTranslationRequests.delete(requestKey);
    sendResponse({ ok: true, cancelled: Boolean(controller) });
    return;
  }
  if (!["TRANSLATE_BATCH", "TRANSLATE_SELECTION"].includes(message?.type) || !sender.tab?.id) return;
  (async () => {
    const config = await getConfig();
    if (!(await chrome.permissions.contains({ origins: [originPattern(config.baseUrl)] }))) throw new Error("模型地址访问权限已失效，请重新测试连接。");
    if (message.type === "TRANSLATE_SELECTION") {
      const selectionConfig = { ...config, targetLanguage: resolveTargetLanguage(message.targetLanguage, config.targetLanguage) };
      return runCancellableRequest(sender, message.jobId, async signal => ({
        translation: await translateSelection(selectionConfig, message.text, signal)
      }));
    }
    if (typeof message.jobId !== "string" || !message.jobId) throw new Error("翻译任务标识无效。");
    return runCancellableRequest(sender, message.jobId, signal => translateBatchResilient(config, message.texts, signal));
  })().then(result => sendResponse({ ok: true, ...result }))
    .catch(error => sendResponse({ ok: false, error: String(error.message || error) }));
  return true;
});
