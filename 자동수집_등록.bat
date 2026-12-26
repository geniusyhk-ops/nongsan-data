@echo off
chcp 65001 >nul
title 자동 수집 등록
cd /d "%~dp0"
set PYTHONUTF8=1
set PY=
where py >nul 2>nul && py -3 -c "import sys" >nul 2>nul && set PY=py -3
if not defined PY python -c "import sys; sys.exit(sys.version_info[0] != 3)" >nul 2>nul && set PY=python
if not defined PY echo 파이썬 3이 없어 실행할 수 없습니다. https://www.python.org/downloads/ && pause && exit /b 1
echo 날마다 아침 6시 10분에 원천정보를 받는 작업을 윈도우에 등록합니다.
echo 하루 약 250회, 일요일은 약 1,000회 API를 부릅니다. 컴퓨터가 꺼져 있었으면 켜진 뒤 실행합니다.
set /p OK=등록하려면 Y 를 누르고 Enter: 
if /i not "%OK%"=="Y" echo 등록하지 않았습니다. && goto end
powershell -NoProfile -ExecutionPolicy Bypass -File ops\register-task.ps1 -Register
:end
set RC=%ERRORLEVEL%
if not "%NONGSAN_NOPAUSE%"=="1" pause
exit /b %RC%
