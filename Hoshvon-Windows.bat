@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0"
title Hoshvon

if not exist "package.json" goto not_extracted
if not exist "scripts\setup.cjs" goto not_extracted

set "NODE_VERSION=v22.24.0"
set "NODE_ARCH=x64"
set "NODE_SHA=4263b6f719b291ceec663d4416100e745429f3981e76eb97d362409e635e3366"
if /i "%PROCESSOR_ARCHITECTURE%"=="ARM64" set "NODE_ARCH=arm64"
if /i "%PROCESSOR_ARCHITECTURE%"=="ARM64" set "NODE_SHA=05f458a6f16a9f035b1ee8e007416892b081fc3e3ce89f8f60feba99a8efae61"
set "NODE_NAME=node-%NODE_VERSION%-win-%NODE_ARCH%"
set "NODE_DIR=%~dp0.runtime\%NODE_NAME%"

rem Use the installed Node.js when it is new enough, otherwise a private copy in this folder.
where node >nul 2>nul
if errorlevel 1 goto private_node
node scripts\check-node.cjs >nul 2>nul
if not errorlevel 1 goto setup

:private_node
if exist "%NODE_DIR%\node.exe" goto use_private
echo.
echo   Downloading Node.js %NODE_VERSION%...
echo.
if not exist ".runtime" mkdir ".runtime"
curl.exe -fL --retry 3 -o ".runtime\node.zip" "https://nodejs.org/dist/%NODE_VERSION%/%NODE_NAME%.zip"
if errorlevel 1 goto download_failed
certutil.exe -hashfile ".runtime\node.zip" SHA256 | findstr.exe /i "%NODE_SHA%" >nul
if errorlevel 1 goto bad_download
"%SystemRoot%\System32\tar.exe" -xf ".runtime\node.zip" -C ".runtime"
if errorlevel 1 goto bad_download
del ".runtime\node.zip"
if not exist "%NODE_DIR%\node.exe" goto bad_download

:use_private
set "PATH=%NODE_DIR%;%PATH%"

:setup
node scripts\setup.cjs
if not "%errorlevel%"=="0" goto failed
node src\start.js
if not "%errorlevel%"=="0" goto failed
goto end

:not_extracted
echo.
echo   The files are still inside the ZIP.
echo   Close this window, right-click the ZIP file, choose "Extract All",
echo   and run Hoshvon-Windows again from the extracted folder.
goto stop

:download_failed
echo.
echo   Could not download Node.js. Check the internet connection and try again.
goto stop

:bad_download
if exist ".runtime\node.zip" del ".runtime\node.zip"
echo.
echo   The Node.js download was damaged. Run Hoshvon-Windows again.
goto stop

:failed
echo.
echo   Something went wrong. Take a screenshot of this window and send it to Claude.

:stop
echo.
pause

:end
endlocal
