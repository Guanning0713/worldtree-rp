# 🌳 WorldTree RP · 酒馆 + 世界树 Agent 知识网关

零侵入 SillyTavern（酒馆）的本地 Agent 知识网关与世界树仓库：保留你原本的角色卡、预设、MVU 变量、正则美化与全部插件，把世界书升级为 AI 自主的 **「短概括 → 长概括分块目录 → 精准取块与按需看图」** 三级下钻检索。

---

## 方式一：酒馆服务端插件（🔥 推荐·30 秒懒人安装，免 `npm install`，随酒馆自动启停）

1. 在酒馆的 `plugins` 目录执行一行命令：
   ```bash
   cd 酒馆目录/plugins
   git clone https://github.com/Guanning0713/worldtree-rp
   ```
2. 打开酒馆根目录的 `config.yaml`，把服务端插件开关改为 `true`：
   ```yaml
   enableServerPlugins: true
   ```
3. 重启酒馆！以后**永远只需要开酒馆这一个程序**，WorldTree 网关会自动随酒馆启动、退出并自动更新（控制台：`http://127.0.0.1:3721`，酒馆 Custom Endpoint：`http://127.0.0.1:3721/v1`）。

---

## 方式二：独立运行（不改酒馆 `config.yaml`）

- **Windows**：双击根目录 `启动WorldTreeRP.bat`。
- **Mac / Linux**：执行 `npm install && npm start`（仓库已预构建 `dist/`，无需编译）。
- **纯安卓手机（Termux）**：请看在线教程 **第 6 节「纯手机部署」**（含 8 个实测避坑）。

---

## 配套酒馆实时状态栏插件（一键粘贴安装）
在 SillyTavern 顶部 **扩展 → 安装扩展程序** 中直接粘贴：
```
https://github.com/Guanning0713/worldtree-bridge
```

## 保姆级详细教程
- 在线网页手册：https://guanning0713.github.io/worldtree-rp/
- 本地离线阅读：直接用浏览器打开 `docs/index.html`

## 开源协议
本项目基于 [MIT License](./LICENSE) 开源 · Author: Guanning0713
