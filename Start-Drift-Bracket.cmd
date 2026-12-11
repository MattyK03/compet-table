@echo off
setlocal
pushd "%~dp0" || exit /b 1
if not exist package-lock.json (
  echo Extract the entire project archive before running this file.
  goto failed
)

set "ELECTRON_SKIP_BINARY_DOWNLOAD=1"
node -e "const [major, minor] = process.versions.node.split('.').map(Number); process.exit(major === 20 && minor >= 19 || major === 22 && minor >= 12 || major >= 24 ? 0 : 1)" >nul 2>nul
if errorlevel 1 goto bootstrap
where npm.cmd >nul 2>nul
if not errorlevel 1 goto dependencies

:bootstrap
set "NODE_VERSION=24.24.0"
set "NODE_ARCH=x64"
set "NODE_SHA256=97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc"
if /i "%PROCESSOR_ARCHITECTURE%"=="ARM64" goto arm64
if /i "%PROCESSOR_ARCHITEW6432%"=="ARM64" goto arm64
goto portable_node

:arm64
set "NODE_ARCH=arm64"
set "NODE_SHA256=e182bd1026a6811c5ef22d8380dcc0bbb78006f752ee911f830f9b418e0da22f"

:portable_node
set "NODE_PACKAGE=node-v%NODE_VERSION%-win-%NODE_ARCH%"
set "NODE_CACHE=%LOCALAPPDATA%\DriftBracket\runtime"
set "NODE_HOME=%NODE_CACHE%\%NODE_PACKAGE%"
if exist "%NODE_HOME%\node.exe" if exist "%NODE_HOME%\npm.cmd" goto use_portable_node

echo Downloading Node.js for this Windows account...
powershell.exe -NoLogo -NoProfile -Command ^
  "$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue';" ^
  "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12;" ^
  "$staging = Join-Path $env:NODE_CACHE ([guid]::NewGuid().ToString());" ^
  "New-Item -ItemType Directory -Path $staging -Force | Out-Null;" ^
  "try {" ^
  "  $zip = Join-Path $staging 'node.zip';" ^
  "  $url = 'https://nodejs.org/dist/v' + $env:NODE_VERSION + '/' + $env:NODE_PACKAGE + '.zip';" ^
  "  Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $zip;" ^
  "  $stream = [IO.File]::OpenRead($zip); $sha = [Security.Cryptography.SHA256]::Create();" ^
  "  try { $hash = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '') } finally { $stream.Dispose(); $sha.Dispose() }" ^
  "  if ($hash -ne $env:NODE_SHA256) { throw 'Unexpected Node.js archive checksum.' }" ^
  "  Add-Type -AssemblyName System.IO.Compression.FileSystem;" ^
  "  [IO.Compression.ZipFile]::ExtractToDirectory($zip, $staging);" ^
  "  $node = Join-Path $staging $env:NODE_PACKAGE;" ^
  "  try { Move-Item -LiteralPath $node -Destination $env:NODE_CACHE -ErrorAction Stop }" ^
  "  catch { if (!(Test-Path -LiteralPath (Join-Path $env:NODE_HOME 'npm.cmd'))) { throw } }" ^
  "} finally { Remove-Item -LiteralPath $staging -Recurse -Force }"
if errorlevel 1 goto failed
if not exist "%NODE_HOME%\node.exe" goto failed
if not exist "%NODE_HOME%\npm.cmd" goto failed

:use_portable_node
set "PATH=%NODE_HOME%;%PATH%"

:dependencies
node -e "const fs = require('node:fs'); const hash = require('node:crypto').hash('sha256', fs.readFileSync('package-lock.json')); const stamp = 'node_modules/.drift-bracket-lock'; process.exit(fs.existsSync('node_modules/.bin/vite.cmd') && fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === hash ? 0 : 1)" >nul 2>nul
if not errorlevel 1 goto launch

echo Installing project dependencies...
call npm.cmd ci --no-fund --no-audit --prefer-offline
if errorlevel 1 goto failed
node -e "const fs = require('node:fs'); fs.writeFileSync('node_modules/.drift-bracket-lock', require('node:crypto').hash('sha256', fs.readFileSync('package-lock.json')))"
if errorlevel 1 goto failed

:launch
call npm.cmd run build
if errorlevel 1 goto failed
echo Keep this window open while using Drift Bracket at http://127.0.0.1:4173/
call npm.cmd run preview -- --host 127.0.0.1 --port 4173 --strictPort --open
if errorlevel 1 goto failed
popd
exit /b 0

:failed
echo.
echo Drift Bracket could not start. See the error above.
popd
if not defined CI pause
exit /b 1
