@echo off
chcp 65001 >nul
cd /d "%~dp0"
title PaperDeck - Web

rem 纯前端模式：不启动 .NET，只起一个静态服务器
rem 批注存在浏览器本地（localStorage），没有服务器文档库

where node >nul 2>nul
if errorlevel 1 (
  echo [X] 需要先安装 Node.js 18+ : https://nodejs.org
  pause
  exit /b 1
)

echo 打开 http://localhost:5173
start "" http://localhost:5173
node serve.mjs 5173
pause
