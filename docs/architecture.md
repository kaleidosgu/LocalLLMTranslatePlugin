# 架构概览

本项目使用 Chrome Manifest V3。仓库根目录即扩展根目录，不需要编译。

| 文件 | 职责 |
| --- | --- |
| `manifest.json` | 声明权限、内容脚本、后台脚本、设置弹窗与快捷键 |
| `background.js` | 注册右键菜单、处理快捷键、调用本地模型、校验并重试译文 |
| `selection.js` | 在普通网页及 iframe 中显示划词图标和翻译浮窗 |
| `content.js` | 扫描网页正文、分批翻译、插入双语译文、暂停/停止/恢复 |
| `popup.html` / `popup.css` / `popup.js` | 本地模型设置、连接测试和快捷键入口 |
| `tests/background.test.js` | 使用 Node.js 内置测试工具验证后台逻辑 |

## 请求路径

1. 用户在设置弹窗保存本机接口地址和模型名；地址仅允许回环主机。扩展向 Chrome 请求该接口的访问权限。
2. 划词浮窗或整页内容脚本通过 `chrome.runtime.sendMessage` 向后台发送待翻译文本。
3. 后台调用本机 OpenAI 兼容 `/chat/completions` 接口；整页翻译要求逐项返回 JSON 字符串数组。
4. 后台检查数量和目标语言，必要时拆分或重试；内容脚本只把纯文本译文写入页面。
5. 整页翻译记录原文或插入节点，以便“恢复页面原文”。

API Key 保存在 `chrome.storage.local`，不会注入网页。内容脚本使用 Shadow DOM 隔离浮窗和双语译文样式。Chrome 内部页面不能注入内容脚本。
