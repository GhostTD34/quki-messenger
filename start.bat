@echo off
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
    echo [ERROR] Python venv not found at .venv\Scripts\python.exe
    pause
    exit /b 1
)

if not exist "client\dist\index.html" (
    echo [ERROR] Frontend is not built yet. Build it first:
    echo   cd client ^&^& npm run build
    pause
    exit /b 1
)

echo Starting Quki Messenger on http://127.0.0.1:8000 ...
start "" /b cmd /c "timeout /t 2 /nobreak >nul & start "" http://127.0.0.1:8000"
".venv\Scripts\python.exe" -m uvicorn server.main:app --host 127.0.0.1 --port 8000 --reload --reload-dir server --ws-max-size 524288
