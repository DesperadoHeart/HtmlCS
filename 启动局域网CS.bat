@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在启动 HTML CS 运输船局域网房主服务...
start "" cmd /c "timeout /t 1 >nul && start http://localhost:3000/?action=host"
node server.js
pause
