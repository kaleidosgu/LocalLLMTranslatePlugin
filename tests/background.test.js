const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadBackground(modelResponse, fetchResponse = {}, configOverrides = {}) {
  let onMessage;
  let request;
  let menuClick;
  let commandClick;
  const requests = [];
  const menus = [];
  const executedScripts = [];
  const sentMessages = [];
  let responseIndex = 0;
  const config = { baseUrl: "http://127.0.0.1:11434/v1", model: "test-model", targetLanguage: "中文", ...configOverrides };
  const context = vm.createContext({
    URL,
    setTimeout,
    clearTimeout,
    AbortController,
    fetch: async (url, options) => {
      request = { url, options };
      requests.push(request);
      if (typeof fetchResponse.fetch === "function") return fetchResponse.fetch(url, options);
      const content = Array.isArray(modelResponse)
        ? modelResponse[Math.min(responseIndex++, modelResponse.length - 1)]
        : modelResponse;
      return {
        ok: fetchResponse.ok ?? true,
        status: fetchResponse.status ?? 200,
        text: async () => fetchResponse.text ?? "",
        json: async () => ({ choices: [{ message: { content } }] })
      };
    },
    chrome: {
      contextMenus: {
        onClicked: { addListener(fn) { menuClick = fn; } },
        removeAll(callback) { callback?.(); },
        create(item) { menus.push(item); }
      },
      commands: { onCommand: { addListener(fn) { commandClick = fn; } } },
      runtime: { getURL: () => "chrome-extension://testextensionid/", onInstalled: { addListener() {} }, onStartup: { addListener() {} }, onMessage: { addListener(fn) { onMessage = fn; } } },
      storage: { local: { get: async () => ({ config }) }, session: { set: async () => {} } },
      permissions: { contains: async () => true },
      action: { setBadgeBackgroundColor: async () => {}, setBadgeText: async () => {} },
      scripting: { executeScript: async options => { executedScripts.push(options); } },
      tabs: { query: async () => [{ id: 1 }], sendMessage: async (...args) => { sentMessages.push(args); } }
    }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "background.js"), "utf8"), context);
  return {
    context,
    getRequest: () => request,
    getRequests: () => requests,
    getMenus: () => menus,
    getExecutedScripts: () => executedScripts,
    getSentMessages: () => sentMessages,
    clickMenu(info, tab = { id: 1 }) { return menuClick(info, tab); },
    clickCommand(command, tab) { return commandClick(command, tab); },
    send(message) {
      return new Promise(resolve => onMessage(message, { tab: { id: 1 } }, resolve));
    }
  };
}

test("shortcut opens selection translation in the active tab", async () => {
  const background = loadBackground("unused");
  await background.clickCommand("translate-selected-text");
  const [tabId, message] = background.getSentMessages()[0];
  assert.equal(tabId, 1);
  assert.equal(message.type, "OPEN_SELECTION_TRANSLATION");
  assert.equal(background.getRequests().length, 0);
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "manifest.json"), "utf8"));
  assert.equal(manifest.commands["translate-selected-text"].suggested_key.windows, "Ctrl+Shift+E");
});

test("adds and routes the selected-text translation context menu", async () => {
  const background = loadBackground("unused");
  vm.runInContext("createMenus()", background.context);
  const selectionMenu = background.getMenus().find(item => item.id === "translate-selection");
  assert.ok(selectionMenu);
  assert.deepEqual(Array.from(selectionMenu.contexts), ["selection"]);
  await background.clickMenu({ menuItemId: "translate-selection", selectionText: "Hello", frameId: 3 });
  assert.deepEqual(Array.from(background.getExecutedScripts()[0].target.frameIds), [3]);
  const [tabId, message, options] = background.getSentMessages()[0];
  assert.equal(tabId, 1);
  assert.equal(message.type, "TRANSLATE_CONTEXT_SELECTION");
  assert.equal(message.text, "Hello");
  assert.equal(message.targetLanguage, "中文");
  assert.equal(options.frameId, 3);
});

test("accepts only loopback model addresses", () => {
  const { context } = loadBackground("连接成功");
  assert.equal(vm.runInContext('normalizeBaseUrl("http://127.0.0.1:11434/v1/")', context), "http://127.0.0.1:11434/v1");
  assert.equal(vm.runInContext('normalizeBaseUrl("http://127.0.0.1:11434/")', context), "http://127.0.0.1:11434/v1");
  assert.equal(vm.runInContext('originPattern("http://127.0.0.1:11434/v1")', context), "http://127.0.0.1/*");
  assert.throws(() => vm.runInContext('normalizeBaseUrl("https://example.com/v1")', context));
});

test("translates a batch with the selected model", async () => {
  const background = loadBackground('["你好","世界"]');
  const result = await background.send({ type: "TRANSLATE_BATCH", jobId: "job-1", texts: ["Hello", "World"] });
  assert.equal(result.ok, true);
  assert.deepEqual(Array.from(result.translations), ["你好", "世界"]);
  const request = background.getRequest();
  assert.equal(request.url, "http://127.0.0.1:11434/v1/chat/completions");
  assert.equal(JSON.parse(request.options.body).model, "test-model");
});

test("splits and retries a batch when the model returns too few items", async () => {
  const background = loadBackground(['["合并结果"]', '["你好"]', '["世界"]']);
  const result = await background.send({ type: "TRANSLATE_BATCH", jobId: "job-2", texts: ["Hello", "World"] });
  assert.equal(result.ok, true);
  assert.deepEqual(Array.from(result.translations), ["你好", "世界"]);
  assert.equal(result.recovered, 1);
  assert.equal(background.getRequests().length, 3);
});

test("falls back to plain-text translation for one malformed item", async () => {
  const background = loadBackground(["not json", "单条译文"]);
  const result = await background.send({ type: "TRANSLATE_BATCH", jobId: "job-3", texts: ["One item"] });
  assert.equal(result.ok, true);
  assert.deepEqual(Array.from(result.translations), ["单条译文"]);
  assert.equal(result.recovered, 1);
  assert.equal(background.getRequests().length, 2);
});

test("translates selected text into a plain result", async () => {
  const background = loadBackground("这是一段译文。");
  const result = await background.send({ type: "TRANSLATE_SELECTION", text: "This is a passage." });
  assert.equal(result.ok, true);
  assert.equal(result.translation, "这是一段译文。");
  const requestBody = JSON.parse(background.getRequest().options.body);
  assert.equal(requestBody.messages[1].content, "This is a passage.");
});

test("uses the selected target language in the translation prompt", async () => {
  const background = loadBackground("こんにちは", {}, { targetLanguage: "日语" });
  const result = await background.send({ type: "TRANSLATE_SELECTION", text: "Hello" });
  assert.equal(result.ok, true);
  const requestBody = JSON.parse(background.getRequest().options.body);
  assert.match(requestBody.messages[0].content, /日语/);
});

test("allows the selection popup to override the saved target language", async () => {
  const background = loadBackground("안녕하세요", {}, { targetLanguage: "日语" });
  const result = await background.send({
    type: "TRANSLATE_SELECTION",
    jobId: "selection-language",
    targetLanguage: "韩语",
    text: "Hello"
  });
  assert.equal(result.ok, true);
  const requestBody = JSON.parse(background.getRequest().options.body);
  assert.match(requestBody.messages[0].content, /韩语/);
  assert.doesNotMatch(requestBody.messages[0].content, /日语/);
});

test("repairs a selection when the model returns the wrong target language", async () => {
  const background = loadBackground(["This is still English and not the requested language.", "Esta es la traducción solicitada."], {}, { targetLanguage: "西班牙语" });
  const result = await background.send({ type: "TRANSLATE_SELECTION", text: "これはテストです。" });
  assert.equal(result.ok, true);
  assert.equal(result.translation, "Esta es la traducción solicitada.");
  assert.equal(background.getRequests().length, 2);
  const repairBody = JSON.parse(background.getRequests()[1].options.body);
  assert.match(repairBody.messages[0].content, /严格的翻译校正器/);
  assert.match(repairBody.messages[0].content, /西班牙语/);
});

test("repairs wrong-language items in a page translation batch", async () => {
  const background = loadBackground(['["Hello, this is still the original English text."]', "你好，这是中文译文。"]);
  const result = await background.send({ type: "TRANSLATE_BATCH", jobId: "language-repair", texts: ["Hello, this is still the original English text."] });
  assert.equal(result.ok, true);
  assert.deepEqual(Array.from(result.translations), ["你好，这是中文译文。"]);
  assert.equal(result.recovered, 1);
  assert.equal(background.getRequests().length, 2);
});

test("validates every supported target language", () => {
  const { context } = loadBackground("unused");
  const cases = [
    ["中文", "这是一段中文翻译。", "This game is very good and this is English."],
    ["日语", "これは日本語の翻訳です。", "This game is very good and this is English."],
    ["韩语", "이것은 한국어 번역입니다.", "This game is very good and this is English."],
    ["俄语", "Это перевод на русский язык.", "This game is very good and this is English."],
    ["英语", "This game is very good and this is English.", "Это перевод на русский язык."],
    ["西班牙语", "Este juego es muy bueno y esta es la traducción.", "This game is very good and this is English."],
    ["葡萄牙语", "Este jogo é muito bom e esta é a tradução.", "This game is very good and this is English."],
    ["意大利语", "Questo gioco è molto bello e questa è la traduzione.", "This game is very good and this is English."]
  ];
  for (const [language, valid, invalid] of cases) {
    context.__language = language;
    context.__valid = valid;
    context.__invalid = invalid;
    assert.equal(vm.runInContext("matchesTargetLanguage(__valid, __language)", context), true, language);
    assert.equal(vm.runInContext("matchesTargetLanguage(__invalid, __language)", context), false, language);
  }
  assert.equal(vm.runInContext('needsLanguageRepair("THUNDERFORCE V", "THUNDERFORCE V", "中文")', context), false);
  assert.equal(vm.runInContext('needsLanguageRepair("Reviewed by Bill Whitman (Morrigan),", "Reviewed by Bill Whitman (Morrigan)", "中文")', context), true);
});

test("rejects a second result that still does not match the target language", async () => {
  const background = loadBackground(["This is still English and it is not Chinese.", "The retry is also still English."]);
  const result = await background.send({ type: "TRANSLATE_SELECTION", text: "This sentence should be translated." });
  assert.equal(result.ok, false);
  assert.match(result.error, /不符合目标语言/);
  assert.match(result.error, /中文/);
});

test("skips a stubborn wrong-language page item without stopping the batch", async () => {
  const background = loadBackground(['["This is still English and not Chinese."]', "Still English after retry one.", "Still English after retry two."]);
  const result = await background.send({ type: "TRANSLATE_BATCH", jobId: "language-skip", texts: ["This sentence should be translated."] });
  assert.equal(result.ok, true);
  assert.deepEqual(Array.from(result.translations), [null]);
  assert.equal(result.failed, 1);
});

test("rejects oversized selection before calling the model", async () => {
  const background = loadBackground("unused");
  const result = await background.send({ type: "TRANSLATE_SELECTION", text: "x".repeat(8001) });
  assert.equal(result.ok, false);
  assert.match(result.error, /8000/);
  assert.equal(background.getRequest(), undefined);
});

test("explains how to allow this extension when Ollama returns 403", async () => {
  const background = loadBackground("unused", { ok: false, status: 403 });
  const result = await background.send({ type: "TRANSLATE_SELECTION", text: "Hello" });
  assert.equal(result.ok, false);
  assert.match(result.error, /OLLAMA_ORIGINS/);
  assert.match(result.error, /chrome-extension:\/\/testextensionid/);
});

test("cancels the active model request for a stopped page translation", async () => {
  const background = loadBackground("unused", {
    fetch: (_url, options) => new Promise((_resolve, reject) => {
      const abort = () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
      if (options.signal.aborted) abort();
      else options.signal.addEventListener("abort", abort, { once: true });
    })
  });
  const pending = background.send({ type: "TRANSLATE_BATCH", jobId: "job-stop", texts: ["Hello"] });
  await new Promise(resolve => setTimeout(resolve, 0));
  const cancellation = await background.send({ type: "CANCEL_TRANSLATION", jobId: "job-stop" });
  const result = await pending;
  assert.equal(cancellation.ok, true);
  assert.equal(cancellation.cancelled, true);
  assert.equal(result.ok, false);
  assert.match(result.error, /已停止/);
});
