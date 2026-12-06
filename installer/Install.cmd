@echo off
rem Double-click to install ClipVault for the current user.
powershell.exe -NoProfile -File "%~dp0Install-ClipVault.ps1" %*
if errorlevel 1 (
  echo.
  echo Installation failed. If the message mentions scripts being blocked,
  echo right-click the downloaded zip, choose Properties, tick Unblock,
  echo extract it again and retry.
)
pause
