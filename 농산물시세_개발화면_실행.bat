@echo off
chcp 65001 >nul
title 농산물 시세 개발 화면
cd /d "%~dp0"
set PYTHONUTF8=1
set PY=
where py >nul 2>nul && py -3 -c "import sys" >nul 2>nul && set PY=py -3
if not defined PY python -c "import sys; sys.exit(sys.version_info[0] != 3)" >nul 2>nul && set PY=python
if not defined PY goto nopy
if not exist "precise\data\index.json" goto nodata
%PY% ops\serve.py %*
if errorlevel 1 pause
exit /b
:nopy
echo.
echo  파이썬 3이 설치되어 있지 않아 실행할 수 없습니다.
echo  https://www.python.org/downloads/ 에서 내려받아 설치할 때
echo  "Add python.exe to PATH" 칸을 꼭 체크한 뒤 다시 실행해 주세요.
echo.
pause
exit /b 1
:nodata
echo.
echo  화면 자료가 없습니다 (precise\data\index.json).
echo  python scripts\build_public.py 를 먼저 실행해 주세요.
echo.
pause
exit /b 1
