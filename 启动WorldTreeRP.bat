@echo off
chcp 65001 >nul
cd /d "%~dp0"
title WorldTree RP
echo ============================================
echo    WorldTree RP 正在启动...
echo ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 未检测到 Node.js
  echo.
  echo   请先安装 Node.js 18 或更高版本：https://nodejs.org/
  echo   安装时一路保持默认选项，装完重新双击本文件即可。
  echo.
  pause
  exit /b 1
)

node -e "process.exit(process.versions.node.split('.')[0]>=18?0:1)" >nul 2>nul
if errorlevel 1 (
  echo [错误] Node.js 版本过低，需要 18 或更高。当前版本：
  node -v
  echo   请到 https://nodejs.org/ 升级后重试。
  echo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [首次运行] 正在安装依赖，大约 1~3 分钟，请勿关闭窗口...
  echo.
  call npm install
  if errorlevel 1 (
     echo.
     echo [错误] 依赖安装失败。
     echo   常见原因：网络访问不到 npm 官方源。
     echo   可以先执行下面这条换国内镜像，再重新双击本文件：
     echo       npm config set registry https://registry.npmmirror.com
     echo.
     pause
     exit /b 1
  )
)

if not exist "dist\index.html" (
  echo.
  echo [首次运行] 正在构建前端控制台...
  call npm run build
  if errorlevel 1 (
     echo.
     echo [错误] 前端构建失败，请把上面的报错信息发出来。
     pause
     exit /b 1
  )
)

echo.
echo   ✔ 启动成功
echo   控制台地址: http://127.0.0.1:3721
echo   （关闭本窗口即停止服务）
echo.
start "" http://127.0.0.1:3721
node server/index.js
pause
