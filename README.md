# 🌳 WorldTree RP · 酒馆 + 世界树 Agent 知识网关

零侵入 SillyTavern（酒馆）的本地 Agent 知识网关与世界树仓库：保留你原本的角色卡、预设、MVU 变量、正则美化与全部插件，把世界书升级为 AI 自主的 **「短概括 → 长概括分块目录 → 精准取块与按需看图」** 三级下钻检索。

## 懒人安装（Windows，全程不碰命令行）

**前提**：装过 [Node.js](https://nodejs.org/) 18 或更高版本（一路默认下一步即可）。

1. 点本页右上角绿色 **`Code`** → **`Download ZIP`**
2. 把压缩包解压到任意位置（**不要放在 C 盘根目录或全中文路径下**）
3. 双击解压出来的 **`启动WorldTreeRP.bat`**
4. 等它自动装依赖、建前端（首次约 1~3 分钟），浏览器会自动打开 `http://127.0.0.1:3721`

之后每次使用只要双击同一个 bat 就行。

> 如果报「未检测到 Node.js」，说明 Node 没装好；如果卡在 `npm install`，多半是网络问题，按提示换国内镜像重试。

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
