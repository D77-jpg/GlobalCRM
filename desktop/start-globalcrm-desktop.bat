@echo off
setlocal
cd /d "%~dp0"
set "TARGET_URL=%~1"
if "%TARGET_URL%"=="" set "TARGET_URL=http://crm-preview.localhost:18138"
node "%~dp0scripts\launch.cjs" "%TARGET_URL%" --detach
if errorlevel 1 (
  echo Failed to start GlobalCRM Desktop. Please make sure Node.js is installed.
  pause
)
endlocal
