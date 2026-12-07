@echo off
chcp 65001 >nul
setlocal

rem ============================================================
rem  把 .NET 8 SDK 装到 D 盘工作区（不碰 C 盘）
rem  %~dp0 = 本文件所在目录（paperdeck）
rem ============================================================

set "ROOT=%~dp0"
set "DNET=%ROOT%..\.dotnet"
set "ZIP=%ROOT%..\.cache\dotnet-sdk.zip"
set "URL=https://builds.dotnet.microsoft.com/dotnet/Sdk/8.0.404/dotnet-sdk-8.0.404-win-x64.zip"

if exist "%DNET%\dotnet.exe" (
  echo [i] 已安装：
  "%DNET%\dotnet.exe" --version
  goto :done
)

if not exist "%ROOT%..\.cache" mkdir "%ROOT%..\.cache"

if not exist "%ZIP%" (
  echo [1/3] 下载 .NET 8 SDK 到 D 盘 ...
  where curl >nul 2>nul || (echo [X] 缺少 curl.exe & exit /b 1)
  curl -L --retry 3 -o "%ZIP%" "%URL%"
  if errorlevel 1 (echo [X] 下载失败 & exit /b 1)
)

echo [2/3] 解压到 %DNET% ...
if not exist "%DNET%" mkdir "%DNET%"
tar -xf "%ZIP%" -C "%DNET%"
if errorlevel 1 (echo [X] 解压失败 & exit /b 1)

echo [3/3] 校验 ...
"%DNET%\dotnet.exe" --version

:done
echo.
echo [√] SDK 位置：%DNET%
echo     下一步：cd dotnet ^&^& build.bat
