@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo   메모장에 적은 키 5개를 GitHub 저장소(nongsan-data)의 비밀 칸에 넣습니다.
echo   값은 화면에 나오지 않습니다. 그만두려면 이 창을 닫으세요.
echo.
echo   넣으려면 스페이스 키를 누르세요.
pause >nul
python ops\github_secrets.py
echo.
echo   "넣음"이 다섯 줄이면 끝났습니다. 아무 키나 누르면 창이 닫힙니다.
pause >nul
