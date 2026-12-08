# Empacotamento limpo do MyNoteBlocks para Chrome Web Store
$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

Write-Host "[1/4] Executando testes automatizados..." -ForegroundColor Cyan
node --test tests\*.test.js
if ($LASTEXITCODE -ne 0) {
  throw "Testes falharam! Empacotamento abortado."
}

Write-Host "[2/4] Validando sintaxe JS e manifest.json..." -ForegroundColor Cyan
@("sync-service.js", "local-backup.js", "background.js", "options.js", "popup.js", "i18n.js") | ForEach-Object {
  node --check $_
  if ($LASTEXITCODE -ne 0) { throw "Erro de sintaxe em $_" }
}
$manifest = Get-Content "manifest.json" -Raw -Encoding UTF8 | ConvertFrom-Json
$version = $manifest.version
if (-not $version) { throw "Versão não encontrada em manifest.json" }

if ($manifest.oauth2 -and $manifest.oauth2.client_id -like "SEU_*") {
  Write-Warning "manifest.json ainda usa placeholder em oauth2.client_id (normal para o 1o upload de rascunho; substitua antes da publicacao final)."
}

Write-Host "[3/4] Montando pacote limpo..." -ForegroundColor Cyan
$distDir = Join-Path $root "dist"
if (-not (Test-Path $distDir)) {
  New-Item -ItemType Directory -Path $distDir | Out-Null
}

$stagingDir = Join-Path $distDir "_staging"
if (Test-Path $stagingDir) {
  Remove-Item -Path $stagingDir -Recurse -Force
}
New-Item -ItemType Directory -Path $stagingDir | Out-Null

# Apenas arquivos de runtime da extensão
$runtimeFiles = @(
  "manifest.json",
  "background.js",
  "sync-service.js",
  "local-backup.js",
  "i18n.js",
  "popup.html",
  "popup.js",
  "sidepanel.html",
  "options.html",
  "options.js",
  "styles.css"
)

foreach ($file in $runtimeFiles) {
  if (-not (Test-Path $file)) { throw "Arquivo obrigatorio ausente: $file" }
  Copy-Item -Path $file -Destination (Join-Path $stagingDir $file) -Force
}

Copy-Item -Path "icons" -Destination (Join-Path $stagingDir "icons") -Recurse -Force
Copy-Item -Path "_locales" -Destination (Join-Path $stagingDir "_locales") -Recurse -Force

Write-Host "[4/4] Gerando arquivo .zip..." -ForegroundColor Cyan
$zipPath = Join-Path $distDir "MyNoteBlocks-v$version.zip"
if (Test-Path $zipPath) {
  Remove-Item -Path $zipPath -Force
}

Compress-Archive -Path "$stagingDir\*" -DestinationPath $zipPath -CompressionLevel Optimal
Remove-Item -Path $stagingDir -Recurse -Force

Write-Host ""
Write-Host "[OK] Pacote gerado com sucesso:" -ForegroundColor Green
Write-Host "     $zipPath" -ForegroundColor White
