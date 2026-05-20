@echo off
chcp 65001 > nul
cd /d "%~dp0"
echo FAQ自動生成ツールを起動しています...
start "" "microsoft-edge:http://127.0.0.1:8000"
timeout /t 2 /nobreak > nul
python web_app.py
