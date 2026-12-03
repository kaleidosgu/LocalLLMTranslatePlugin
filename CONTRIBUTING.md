# 参与开发

感谢关注本项目。请先阅读 [README](README.md) 的安装说明，在 Chrome 中加载仓库根目录进行手动验证。

## 本地检查

需要 Node.js 18 或更新版本。项目没有第三方 npm 依赖，不需要运行 `npm install`。

```sh
npm run check
npm test
```

修改翻译流程时，请检查目标语言选择、批次重试、暂停与停止、恢复原文。修改划词浮窗时，请检查普通网页文字、输入框和网页可编辑区域。更新扩展代码后，在 `chrome://extensions/` 重新加载并刷新测试网页。

## 提交内容

- 提交源码、测试和相关文档。
- 不提交 `release/`、ZIP 分发包、本地模型配置、API Key、浏览器个人资料或 `node_modules/`。
- 若修改 `manifest.json` 的版本号，请同步更新 `package.json`。

架构概览见 [docs/architecture.md](docs/architecture.md)。
