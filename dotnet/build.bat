@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion

rem ============================================================
rem  PaperDeck .NET 构建脚本
rem  约定：SDK、NuGet 缓存、临时目录全部在 D 盘工作区内，
rem        不往 C:\Users 写任何东西。
rem ============================================================

set "HERE=%~dp0"
set "ROOT=%HERE%.."
set "DNET=%ROOT%\..\.dotnet"
set "CACHE=%ROOT%\..\.cache"

if not exist "%DNET%\dotnet.exe" (
  echo [X] 没找到 .NET SDK：%DNET%\dotnet.exe
  echo     先运行 ..\setup-dotnet.bat 安装到 D 盘
  exit /b 1
)

set "DOTNET_ROOT=%DNET%"
set "PATH=%DNET%;%PATH%"
set "DOTNET_CLI_HOME=%CACHE%\dotnet-home"
set "NUGET_PACKAGES=%CACHE%\nuget"
set "TEMP=%CACHE%\tmp"
set "TMP=%CACHE%\tmp"
set "DOTNET_NOLOGO=1"
set "DOTNET_CLI_TELEMETRY_OPTOUT=1"
set "DOTNET_SKIP_FIRST_TIME_EXPERIENCE=1"

if not exist "%TEMP%" mkdir "%TEMP%"
if not exist "%DOTNET_CLI_HOME%" mkdir "%DOTNET_CLI_HOME%"
if not exist "%NUGET_PACKAGES%" mkdir "%NUGET_PACKAGES%"

echo.
echo  SDK   %DNET%
echo  缓存  %NUGET_PACKAGES%
echo  临时  %TEMP%
echo.

"%DNET%\dotnet.exe" build "%HERE%PaperDeck.sln" -c Release --nologo %*
if errorlevel 1 (
  echo.
  echo [X] 构建失败
  exit /b 1
)

rem ---- 部署示例插件到 data\plugins ----
set "PLUGIN_SRC=%HERE%plugins\PaperDeck.Plugin.ClassKit\bin\Release\net8.0"
set "PLUGIN_DST=%ROOT%\data\plugins\ClassKit"

if exist "%PLUGIN_SRC%\PaperDeck.Plugin.ClassKit.dll" (
  if not exist "%PLUGIN_DST%" mkdir "%PLUGIN_DST%"
  copy /y "%PLUGIN_SRC%\PaperDeck.Plugin.ClassKit.dll" "%PLUGIN_DST%\" >nul
  > "%PLUGIN_DST%\plugin.json" echo {
  >> "%PLUGIN_DST%\plugin.json" echo   "id": "classkit",
  >> "%PLUGIN_DST%\plugin.json" echo   "assembly": "PaperDeck.Plugin.ClassKit.dll",
  >> "%PLUGIN_DST%\plugin.json" echo   "enabled": true,
  >> "%PLUGIN_DST%\plugin.json" echo   "description": "课堂助手：随机点名 / 盖章 / 课堂报告"
  >> "%PLUGIN_DST%\plugin.json" echo }
  echo [√] 插件已部署：%PLUGIN_DST%
)

echo.
echo [√] 构建完成。启动：run.bat   或   run.bat classroom
