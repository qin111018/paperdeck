@echo off
chcp 65001 >nul
setlocal

rem ============================================================
rem  启动 PaperDeck .NET
rem     run.bat              办公场景（浏览器）
rem     run.bat classroom    教室场景（大屏讲台）
rem     run.bat lan          局域网可访问，便于平板/手机连讲台
rem ============================================================

set "HERE=%~dp0"
set "ROOT=%HERE%.."
set "DNET=%ROOT%\..\.dotnet"
set "CACHE=%ROOT%\..\.cache"

set "DOTNET_ROOT=%DNET%"
set "PATH=%DNET%;%PATH%"
set "DOTNET_CLI_HOME=%CACHE%\dotnet-home"
set "NUGET_PACKAGES=%CACHE%\nuget"
set "TEMP=%CACHE%\tmp"
set "TMP=%CACHE%\tmp"
set "DOTNET_NOLOGO=1"

set "SCENE=office"
set "EXTRA="

if /i "%~1"=="classroom" set "SCENE=classroom"
if /i "%~1"=="lan" set "EXTRA=--lan"

"%DNET%\dotnet.exe" run --project "%HERE%PaperDeck.App\PaperDeck.App.csproj" -c Release --no-launch-profile ^
  -- --open --scene %SCENE% %EXTRA% %2 %3 %4 %5
