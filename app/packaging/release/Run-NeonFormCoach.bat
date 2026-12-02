@echo off
setlocal
pushd "%~dp0"
NeonFormCoach.exe
set "exitCode=%ERRORLEVEL%"
popd
exit /b %exitCode%
