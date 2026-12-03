# Local LLM Translate Plugin

[返回首页与语言目录](../../README.md)

一个连接本机大模型的 Chrome 网页翻译扩展。使用本地 OpenAI 兼容接口翻译选中文字或整页内容，默认目标语言为中文。

## 功能

- 选中文字后点击浮动“文”按钮，或在 Windows 版 Chrome 中按 `Ctrl + Shift + E`，打开原文与译文浮窗。
- 浮窗支持切换目标语言、复制译文；在输入框或可编辑区域中还能将译文替换回原选区。
- 右键菜单可翻译整个网页、恢复原文，或将选中的网页正文以原文和中文对照形式显示。
- 全文翻译可选双语对照模式，并提供暂停、继续和停止操作。
- 支持中文、日语、英语、韩语、俄语、西班牙语、葡萄牙语和意大利语。
- 对模型返回条数错误或明显不符合目标语言的结果进行校验与有限重试。

## 技术栈与运行要求

| 项目 | 说明 |
| --- | --- |
| 浏览器 | Google Chrome，Manifest V3，最低 Chrome 102 |
| 开发语言 | JavaScript、HTML、CSS |
| 本地模型接口 | 本机回环地址上的 OpenAI 兼容 `POST /v1/chat/completions` |
| 示例服务 | Ollama、LM Studio 等提供兼容接口的本地服务 |
| 构建依赖 | 无，源码即为可加载的扩展 |
| 测试环境 | Node.js 18+，使用内置 `node:test`，无需安装 npm 包 |

## 安装与配置

1. 克隆或下载此仓库，在 Chrome 打开 `chrome://extensions/`，开启“开发者模式”。
2. 点击“加载已解压的扩展程序”，选择**仓库根目录**（包含 `manifest.json` 的目录）。
3. 点击扩展图标，填写本机模型的接口基础地址和模型名称，点击“保存并测试连接”。
4. 在网页中选中文字，点击“文”按钮或按 `Ctrl + Shift + E`。右键菜单可选择全文翻译。

Ollama 示例配置：

| 设置 | 示例 |
| --- | --- |
| 接口基础地址 | `http://127.0.0.1:11434/v1`，输入 `http://127.0.0.1:11434/` 也会自动补 `/v1` |
| 模型名称 | 本机已安装模型名，例如 `translategemma:12b` |
| API Key | Ollama 可留空 |
| 目标语言 | 默认中文 |

扩展只接受 `localhost`、`127.0.0.1`、`[::1]` 的 HTTP(S) 地址。模型地址的访问权限在测试连接时向 Chrome 请求。API Key 保存在扩展本地存储中。

### Ollama 返回 HTTP 403

Ollama 可能拒绝扩展来源。在 `chrome://extensions/` 复制扩展 ID，设置 `OLLAMA_ORIGINS` 为 `chrome-extension://你的扩展ID`，然后完全退出并重启 Ollama。Windows PowerShell 示例：

```powershell
setx OLLAMA_ORIGINS "chrome-extension://你的扩展ID"
```

更新扩展代码后，在 `chrome://extensions/` 点击“重新加载”，并刷新已打开的网页。快捷键可在 `chrome://extensions/shortcuts` 修改，设置页也提供入口。

## 开发、构建与测试

本项目没有打包器、编译步骤或第三方运行依赖。直接修改根目录下的源码文件并在 Chrome 重新加载扩展即可。

```sh
npm run check
npm test
```

`package.json` 仅提供检查命令，不引入依赖。推送或提交 PR 时，GitHub Actions 也会运行相同检查。开发约定见 [CONTRIBUTING.md](../../CONTRIBUTING.md)，模块关系见 [架构说明](../architecture.md)。

如需自行制作分发压缩包，将 `manifest.json`、`background.js`、`content.js`、`selection.js`、`popup.html`、`popup.css`、`popup.js` 放在 ZIP 根目录；不要把 `.git`、测试目录或本地配置打入扩展包。仓库不包含生成的版本压缩包。

## 目录结构

```text
manifest.json              扩展权限、内容脚本、快捷键和入口
background.js              右键菜单、模型请求、翻译校验与重试
content.js                 整页翻译、双语插入、暂停和恢复
selection.js               划词图标、翻译浮窗、输入框替换
popup.html / popup.css     插件设置界面
popup.js                   设置保存、连接测试、快捷键入口
tests/background.test.js   后台逻辑的 Node.js 测试
docs/architecture.md       模块与请求流程说明
.github/workflows/ci.yml  GitHub Actions 自动检查
package.json              本地检查命令，无外部依赖
CONTRIBUTING.md           开发与提交约定
.editorconfig             编辑器格式约定
.gitignore                排除生成包和本地工具文件
LICENSE                    Apache License 2.0
```

## 已知限制

- Chrome 内部页面、扩展页面和 Chrome 网上应用店等不允许注入脚本的页面无法翻译。
- 图片中的文字、跨域 iframe，以及滚动后才载入的内容可能不在当前翻译范围内。
- 模型响应时间和翻译质量取决于本机模型；单次请求超时为 29 秒。模型返回不符合目标语言时，扩展会尝试重译，仍失败的全文片段会保留原文。
- 页面刷新会恢复原文；动态网页自行重绘的区域可能覆盖已插入的译文。

## 许可

本仓库采用 [Apache License 2.0](../../LICENSE)。
