@echo off
chcp 65001 > nul
cd /d "%~dp0"

echo [1/2] FastAPI バックエンドを起動中...
start "FAQ-Backend" /min cmd /c "cd faq-generator && python web_app.py"

timeout /t 2 /nobreak > nul

echo [2/2] Next.js フロントエンドを起動中...
start "FAQ-Frontend" cmd /c "cd faq-frontend && npm run dev"

timeout /t 4 /nobreak > nul
start "" "microsoft-edge:http://localhost:3000"

echo.
echo アプリを起動しました: http://localhost:3000
echo バックエンド API:     http://127.0.0.1:8000
pause
