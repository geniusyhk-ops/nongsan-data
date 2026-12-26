@echo off
chcp 65001 >nul
title 농산물 시세 - 전표·경매 자동 대조
cd /d "%~dp0"
set PYTHONUTF8=1
set PY=
where py >nul 2>nul && py -3 -c "import sys" >nul 2>nul && set PY=py -3
if not defined PY python -c "import sys; sys.exit(sys.version_info[0] != 3)" >nul 2>nul && set PY=python
if not defined PY echo 파이썬 3이 없어 실행할 수 없습니다. https://www.python.org/downloads/ && pause && exit /b 1
%PY% ops\serve.py --open journal/ --fixed %*
set RC=%ERRORLEVEL%
if not "%NONGSAN_NOPAUSE%"=="1" pause
exit /b %RC%
