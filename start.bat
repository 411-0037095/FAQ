@echo off
chcp 65001 > nul
echo ====================================================
echo   Voice Analytics AI - 起動中...
echo ====================================================
echo.

cd /d "%~dp0"

REM 仮想環境がなければ作成
if not exist ".venv" (
    echo [1/3] 仮想環境を作成中...
    python -m venv .venv
)

REM 依存ライブラリのインストール
echo [2/3] 依存ライブラリをインストール中...
call .venv\Scripts\pip install -r requirements.txt -q

REM サーバー起動
echo [3/3] サーバーを起動します...
echo.
echo  ブラウザで以下のURLを開いてください:
echo  http://localhost:5000
echo.
echo  終了するには Ctrl+C を押してください。
echo ====================================================
call .venv\Scripts\python app.py

pause
