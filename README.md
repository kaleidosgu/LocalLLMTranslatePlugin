# Local LLM Translate Plugin

A Chrome extension that translates selected text and web pages with a local OpenAI-compatible model. Source code is ready to load as an unpacked Manifest V3 extension; no build step or external npm dependency is required.

## Read this project in your language

| Language | README |
| --- | --- |
| 简体中文 | [中文说明](docs/i18n/README.zh-CN.md) |
| 日本語 | [日本語の説明](docs/i18n/README.ja.md) |
| Русский | [Описание на русском](docs/i18n/README.ru.md) |
| Español | [Documentación en español](docs/i18n/README.es.md) |
| Português | [Documentação em português](docs/i18n/README.pt.md) |
| Français | [Documentation en français](docs/i18n/README.fr.md) |
| Italiano | [Documentazione in italiano](docs/i18n/README.it.md) |

## Quick start

1. Start a local OpenAI-compatible model server, such as Ollama.
2. In `chrome://extensions/`, enable Developer mode and choose **Load unpacked**. Select this repository's root directory, which contains `manifest.json`.
3. Open the extension popup and enter the local API base URL and model name. For Ollama, use `http://127.0.0.1:11434/v1` and an installed model name. Save and test the connection.
4. Select text and click the floating icon, or press `Ctrl + Shift + E` on Windows. Use the context menu to translate a whole page.

The extension is written in JavaScript, HTML and CSS. It supports Chinese, Japanese, English, Korean, Russian, Spanish, Portuguese and Italian as **translation targets**. The French README is a documentation translation; French is not yet a target language in the extension.

## Development

Node.js 18 or newer is needed only for tests. No package installation or compilation is required.

```sh
npm run check
npm test
```

See [architecture](docs/architecture.md), [contribution guide](CONTRIBUTING.md) and [license](LICENSE).
