@echo off
cd /d "%~dp0"
echo Starting Quki Messenger on http://localhost:8000 ...
start "" "http://localhost:8000"
".venv\Scripts\python.exe" -m uvicorn server.main:app --host 127.0.0.1 --port 8000 --reload
