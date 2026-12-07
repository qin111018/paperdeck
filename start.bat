@echo off
chcp 65001 >nul
cd /d "%~dp0"
title PaperDeck

rem ============================================================
rem  一键启动：优先走 .NET 应用（文档库 + 批注同步 + C# 插件）
rem  没有 SDK 时自动退化为纯前端模式
rem  用法： start.bat              办公场景
rem         start.bat classroom    教室讲台
rem         start.bat lan          局域网可访问
rem ============================================================

if not exist "..\.dotnet\dotnet.exe" (
  echo [i] 没检测到 D 盘的 .NET SDK，改用纯前端模式
  echo     ^(想用完整功能：先运行 setup-dotnet.bat^)
  echo.
  call "%~dp0start-web.bat"
  exit /b
)

if not exist "dotnet\PaperDeck.App\bin\Release\net8.0\PaperDeck.App.dll" (
  echo [1/2] 首次运行，先编译 ...
  call "dotnet\build.bat"
  if errorlevel 1 (
    echo [X] 编译失败，改为纯前端模式
    call "%~dp0start-web.bat"
    exit /b
  )
)

echo [2/2] 启动 .NET 应用 ...
call "dotnet\run.bat" %1 %2 %3
