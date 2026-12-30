@echo off
setlocal
title Editor de video
cd /d "%~dp0"
set "NV=v22.21.1"
set "OK="
where node >nul 2>nul && node -e "process.exit(+process.versions.node.split('.')[0]>=20?0:1)" >nul 2>nul && set "OK=1"
if defined OK goto deps
if exist ".node\node-%NV%-win-x64\node.exe" goto portable
echo.
echo   Primera vez: preparando el editor. Tarda unos minutos.
echo.
if not exist ".node" mkdir ".node"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ProgressPreference='SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol='Tls12'; Invoke-WebRequest 'https://nodejs.org/dist/%NV%/node-%NV%-win-x64.zip' -OutFile '.node\n.zip'; Expand-Archive '.node\n.zip' '.node' -Force; Remove-Item '.node\n.zip'"
if not exist ".node\node-%NV%-win-x64\node.exe" goto fail
:portable
set "PATH=%~dp0.node\node-%NV%-win-x64;%PATH%"
:deps
if not exist "node_modules\.package-lock.json" (
  echo   Instalando las piezas del editor...
  call npm ci --omit=dev --no-audit --no-fund
  if errorlevel 1 goto fail
)
node server\prepare.js
if errorlevel 1 goto fail
node server\index.js --abrir
if errorlevel 1 goto fail
exit /b 0
:fail
echo.
echo   Algo ha fallado. Haz una captura de esta ventana y ensenasela a Claude.
pause
exit /b 1
