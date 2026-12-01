@echo off
rem Starts the Three-Way Match app on this PC only (http://localhost:8765) and opens it in the browser.
rem Data stays in this browser. Close this window to stop the app.
cd /d "%~dp0"
set PY=%LOCALAPPDATA%\Programs\Python\Python312\python.exe
if not exist "%PY%" set PY=python
"%PY%" --version >nul 2>&1
if errorlevel 1 (
  echo Python not found - opening the app directly from the file instead.
  start "" "%~dp0index.html"
  exit /b
)
start "" http://localhost:8765/index.html
"%PY%" -m http.server 8765 --bind 127.0.0.1
