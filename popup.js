const form = document.getElementById("settings");
const status = document.getElementById("status");
const button = document.getElementById("testButton");
const shortcutValue = document.getElementById("selectionShortcut");
const shortcutButton = document.getElementById("shortcutButton");

async function refreshShortcut() {
  try {
    const commands = await chrome.commands.getAll();
    const shortcut = commands.find(command => command.name === "translate-selected-text")?.shortcut;
    shortcutValue.textContent = shortcut || "未设置";
  } catch {
    shortcutValue.textContent = "读取失败";
  }
}

refreshShortcut();
window.addEventListener("focus", refreshShortcut);
shortcutButton.addEventListener("click", async () => {
  try {
    await chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
  } catch (error) {
    setStatus(`无法打开快捷键设置：${String(error.message || error)}`, "error");
  }
});

function setStatus(message, kind = "") {
  status.textContent = message;
  status.className = kind;
}

function normalizeBaseUrl(raw) {
  const url = new URL(raw.trim());
  const isLoopback = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
  if (!isLoopback || !["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error("只支持本机地址，例如 http://127.0.0.1:11434/v1");
  }
  if (url.pathname === "/" && url.port === "11434") url.pathname = "/v1";
  return url.href.replace(/\/+$/, "");
}

chrome.storage.local.get("config").then(({ config }) => {
  if (!config) return;
  for (const name of ["baseUrl", "model", "apiKey", "targetLanguage"]) {
    if (typeof config[name] === "string") form.elements[name].value = config[name];
  }
  form.elements.bilingualMode.checked = Boolean(config.bilingualMode);
});

chrome.storage.session.get("lastError").then(({ lastError }) => {
  if (lastError) setStatus(lastError, "error");
});

form.elements.targetLanguage.addEventListener("change", async event => {
  const targetLanguage = event.target.value;
  try {
    const { config = {} } = await chrome.storage.local.get("config");
    await chrome.storage.local.set({ config: { ...config, targetLanguage } });
    setStatus(`目标语言已切换为${targetLanguage}，下次翻译生效。`, "success");
  } catch (error) {
    setStatus(`目标语言保存失败：${String(error.message || error)}`, "error");
  }
});

form.addEventListener("submit", async event => {
  event.preventDefault();
  button.disabled = true;
  setStatus("正在连接本地模型，请稍候……");
  try {
    const config = {
      baseUrl: normalizeBaseUrl(form.elements.baseUrl.value),
      model: form.elements.model.value.trim(),
      apiKey: form.elements.apiKey.value.trim(),
      targetLanguage: form.elements.targetLanguage.value.trim() || "中文",
      bilingualMode: form.elements.bilingualMode.checked
    };
    form.elements.baseUrl.value = config.baseUrl;
    if (!config.model) throw new Error("请输入模型名称。");
    const url = new URL(config.baseUrl);
    const origin = `${url.protocol}//${url.hostname}/*`;
    const granted = await chrome.permissions.request({ origins: [origin] });
    if (!granted) throw new Error("需要允许访问本地模型地址才能翻译。");
    await chrome.storage.local.set({ config });
    const response = await chrome.runtime.sendMessage({ type: "TEST_CONNECTION" });
    if (!response?.ok) throw new Error(response?.error || "连接测试失败。");
    await chrome.storage.session.remove("lastError");
    setStatus(`连接成功：${response.result.slice(0, 80)}。现在可以在网页上右键翻译。`, "success");
  } catch (error) {
    setStatus(String(error.message || error), "error");
  } finally {
    button.disabled = false;
  }
});
