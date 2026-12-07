@echo off
chcp 65001 > nul
echo ====================================================
echo   MyNoteBlocks - Empacotar para Chrome Web Store
echo ====================================================
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0publicar.ps1"
if %ERRORLEVEL% NEQ 0 (
  echo.
  echo [FALHA] Nao foi possivel gerar o pacote.
  pause
  exit /b %ERRORLEVEL%
)
echo.
pause
