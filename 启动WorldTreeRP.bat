@echo off
cd /d "%~dp0"
title WorldTree RP

set "NODE_EXE="
set "NPM_CMD="

echo ============================================
echo   WorldTree RP 正在启动...
echo ============================================
echo.

if not exist "server\index.js" (
  echo [错误] 没找到 server\index.js
  echo        请确认本文件就在 WorldTree RP 的根目录里。
  echo.
  pause
  exit /b 1
)

REM ========== 第 1 步：找 Node (>= 18) ==========
echo [1/3] 查找 Node 运行环境 (需要 v18+)...

call :find_node
if defined NODE_EXE call :check_node_version

if not defined NODE_EXE (
  echo       未找到可用的 Node v18+，准备自动下载便携版（约 34 MB，仅首次需要）
  call :download_node
)

if not defined NODE_EXE (
  echo.
  echo   [失败] 无法获取 Node 运行环境。
  echo.
  echo   请手动安装 Node.js （v18 或更高版本） 后重新双击本文件：
  echo     国内镜像  https://npmmirror.com/mirrors/node/
  echo     官网      https://nodejs.org/
  echo.
  pause
  exit /b 1
)

for /f "tokens=*" %%v in ('"%NODE_EXE%" -v') do set "NODE_VER=%%v"
echo       已找到: %NODE_EXE%
echo       版本  : %NODE_VER%

REM 配套的 npm
for %%F in ("%NODE_EXE%") do set "NODE_DIR=%%~dpF"
if exist "%NODE_DIR%npm.cmd" (
  set "NPM_CMD=%NODE_DIR%npm.cmd"
) else (
  where npm >nul 2>nul && set "NPM_CMD=npm"
)

REM ========== 第 2 步：装依赖 ==========
if exist "node_modules\express\package.json" goto :deps_ok

echo.
echo [2/3] 首次运行，正在安装依赖（约 10 秒）...
if not defined NPM_CMD (
  echo       [警告] 找不到 npm，跳过依赖安装。
  echo              如果启动失败，请安装完整版 Node.js。
  goto :deps_ok
)
call "%NPM_CMD%" install --omit=dev --no-audit --no-fund
if errorlevel 1 (
  echo.
  echo   [失败] 依赖安装出错。
  echo   如果是网络问题，可以先执行：
  echo      "%NPM_CMD%" config set registry https://registry.npmmirror.com
  echo.
  pause
  exit /b 1
)

:deps_ok

REM ========== 第 3 步：检查前端 ==========
if exist "dist\index.html" goto :ready

echo.
echo [3/3] 未找到前端产物，正在构建...
if not defined NPM_CMD goto :ready
call "%NPM_CMD%" run build
if errorlevel 1 echo       [警告] 前端构建失败，控制台界面可能打不开。

:ready
echo.
echo ============================================
echo   启动中... 控制台地址: http://127.0.0.1:3721
echo   关闭本窗口即停止服务
echo ============================================
echo.

start "" http://127.0.0.1:3721
"%NODE_EXE%" server\index.js

echo.
echo 服务已停止。
pause
exit /b 0


REM ============================================================
REM  子过程：查找 Node
REM ============================================================
:find_node
REM ① PATH 里
for /f "delims=" %%i in ('where node 2^>nul') do (
  if not defined NODE_EXE set "NODE_EXE=%%i"
)
if defined NODE_EXE exit /b 0

REM ② 常见安装位置
for %%P in (
  "%ProgramFiles%\nodejs\node.exe"
  "%ProgramFiles(x86)%\nodejs\node.exe"
  "%LOCALAPPDATA%\Programs\nodejs\node.exe"
  "%LOCALAPPDATA%\nvs\node.exe"
  "%APPDATA%\npm\node.exe"
  "%SystemDrive%\nodejs\node.exe"
  "%~dp0runtime\node.exe"
) do (
  if not defined NODE_EXE if exist %%P set "NODE_EXE=%%~P"
)
if defined NODE_EXE exit /b 0

REM ③ 酒馆一键包自带的 node（Windows 版 SillyTavern 常见结构）
for %%D in (
  "%USERPROFILE%\Desktop"
  "%USERPROFILE%\Downloads"
  "%USERPROFILE%\Documents"
) do (
  for /d %%S in ("%%~D\SillyTavern*") do (
    if not defined NODE_EXE if exist "%%~S\node\node.exe" set "NODE_EXE=%%~S\node\node.exe"
  )
)
exit /b 0


REM ============================================================
REM  子过程：校验 Node 版本 >= 18
REM ============================================================
:check_node_version
set "NODE_MAJOR=0"
for /f "tokens=1 delims=." %%a in ('"%NODE_EXE%" -v 2^>nul') do (
  set "RAW_MAJ=%%a"
)
set "NODE_MAJOR=%RAW_MAJ:v=%"
if %NODE_MAJOR% LSS 18 (
  echo       [提示] 检测到旧版 Node （%RAW_MAJ%.x），需要 v18+，将改用内置便携版。
  set "NODE_EXE="
)
exit /b 0


REM ============================================================
REM  子过程：下载便携版 Node
REM ============================================================
:download_node
set "WT_NODE_VER=22.20.0"
set "WT_ZIP=%TEMP%\worldtree-node.zip"
set "WT_DIR=%TEMP%\worldtree-node-extract"
set "WT_URL=https://npmmirror.com/mirrors/node/v%WT_NODE_VER%/node-v%WT_NODE_VER%-win-x64.zip"

echo       下载地址: %WT_URL%
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $ProgressPreference='SilentlyContinue'; Invoke-WebRequest -Uri '%WT_URL%' -OutFile '%WT_ZIP%' -UseBasicParsing } catch { exit 1 }"
if not exist "%WT_ZIP%" (
  echo       [失败] 下载未完成
  exit /b 1
)

echo       正在解压...
if exist "%WT_DIR%" rmdir /s /q "%WT_DIR%"
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { Expand-Archive -Path '%WT_ZIP%' -DestinationPath '%WT_DIR%' -Force } catch { exit 1 }"

if not exist "runtime" mkdir "runtime"
xcopy /E /I /Y /Q "%WT_DIR%\node-v%WT_NODE_VER%-win-x64\*" "runtime\" >nul 2>nul

del "%WT_ZIP%" >nul 2>nul
rmdir /s /q "%WT_DIR%" >nul 2>nul

if exist "%~dp0runtime\node.exe" (
  set "NODE_EXE=%~dp0runtime\node.exe"
  echo       已安装到本目录 runtime\ （不污染系统环境）
)
exit /b 0