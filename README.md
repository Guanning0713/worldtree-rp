# 🌳 WorldTree RP · 酒馆 + 世界树 Agent 知识网关

零侵入 SillyTavern（酒馆）的本地 Agent 知识网关与世界树仓库：保留你原本的角色卡、预设、MVU 变量、正则美化与全部插件，把世界书升级为 AI 自主的 **「短概括 → 长概括分块目录 → 精准取块与按需看图」** 三级下钻检索。

## 快速开始

### Windows 用户（最简单）
直接双击根目录的 **`启动WorldTreeRP.bat`**，首次运行会自动安装依赖并打开控制台 `http://127.0.0.1:3721`。

### Mac / Linux 用户（发布包已预构建 `dist/`）
```bash
npm install
npm start
```
*(若是从纯源码仓库克隆且没有 `dist/` 目录，先执行一次 `npm run build` 再 `npm start`。)*

### 纯安卓手机用户（Termux）
请务必先阅读 **`docs/index.html`** 中的 **第 6 节「纯手机部署（安卓 Termux）」**（内含 8 个实测避坑，特别是**绝对不要在 Download 目录解压**）。

## 保姆级详细教程
直接用浏览器打开项目中的 **`docs/index.html`**（支持深浅色切换，也可直接部署到 GitHub Pages）。

## 开源协议
本项目基于 [MIT License](./LICENSE) 开源。
