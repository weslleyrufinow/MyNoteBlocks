@echo off
chcp 65001 > nul
echo ==========================================
echo   MyNoteBlocks - Executando Testes
echo ==========================================
node --test tests\*.test.js
if %ERRORLEVEL% NEQ 0 (
  echo.
  echo [FALHA] Alguns testes falharam.
  pause
  exit /b %ERRORLEVEL%
)
echo.
echo [OK] Todos os testes passaram com sucesso!
pause
