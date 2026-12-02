@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

set "ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/"
set "ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/"

if not exist "node_modules\electron\package.json" (
  echo [GlobalCRM 桌面端] 首次运行，正在安装依赖，请稍候...
  call npm install
  if errorlevel 1 (
    echo 依赖安装失败，请检查网络连接后重试。
    pause
    exit /b 1
  )
)

if not exist "node_modules\electron\dist\electron.exe" (
  echo [GlobalCRM 桌面端] 正在下载内置浏览器内核，请稍候...
  call node node_modules\electron\install.js
  if errorlevel 1 (
    echo 内核下载失败，请检查网络连接后重试。
    pause
    exit /b 1
  )
)

set "TARGET_URL=%~1"
if "%TARGET_URL%"=="" set "TARGET_URL=http://crm-preview.localhost:18138"

echo [GlobalCRM 桌面端] 正在启动，连接地址：%TARGET_URL%
call node scripts/launch.cjs "%TARGET_URL%"
endlocal
