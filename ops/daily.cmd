@echo off
rem 하루 한 번: 원천정보 수집, 검증, 집계, 화면 자료, 백업. 정산정보는 GitHub Actions가 따로 받는다. 기록은 %USERPROFILE%\nongsan-storage\logs
chcp 65001 >nul
set PYTHONUTF8=1
cd /d "%~dp0.."
if not exist "%USERPROFILE%\nongsan-storage\logs" mkdir "%USERPROFILE%\nongsan-storage\logs"
python scripts\daily_origin.py >> "%USERPROFILE%\nongsan-storage\logs\daily.log" 2>&1
exit /b %ERRORLEVEL%
