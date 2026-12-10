@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo   WorldTree RP 正在启动...
echo ============================================
if not exist "node_modules" (
  echo [首次运行] 正在安装依赖...
  call npm install
)
if not exist "dist\index.html" (
  echo [首次运行] 正在构建前端控制台...
  call npm run build
)
echo   控制台地址: http://127.0.0.1:3721
start "" http://127.0.0.1:3721
node server/index.js
pause
