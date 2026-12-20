# Sobe o servidor local do Fazenda Pixel (http://127.0.0.1:8000).
# Uso (na raiz do projeto):
#   powershell -ExecutionPolicy Bypass -File scripts/run_local.ps1
# Parametros opcionais: -Port 8000 -BindHost 127.0.0.1 -Reload
# Se o Python nao estiver no PATH, defina a variavel de ambiente PYTHON com o caminho do python.exe.
# (Arquivo mantido em ASCII para funcionar em qualquer versao do PowerShell.)
param(
    [int]$Port = 8000,
    [string]$BindHost = "127.0.0.1",
    [switch]$Reload
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

function Test-Python([string]$exe) {
    if (-not $exe) { return $false }
    if (Test-Path $exe) { return $true }
    try {
        $out = & $exe -c "import sys; print(sys.version_info[0])" 2>$null
        return ($LASTEXITCODE -eq 0 -and "$out".Trim() -match '^\d+$')
    } catch { return $false }
}

# Ordem: PYTHON explicito, venv local, python do PATH (se nao for o atalho falso da Microsoft Store), python3.
$candidates = @()
if ($env:PYTHON) { $candidates += $env:PYTHON }
$candidates += (Join-Path $root ".venv\Scripts\python.exe")
$candidates += "python"
$candidates += "python3"
$python = $null
foreach ($c in $candidates) {
    if ($c -like "*\*" -and -not (Test-Path $c)) { continue }
    if (Test-Python $c) { $python = $c; break }
}
if (-not $python) {
    throw "Python 3.12+ nao encontrado. Crie um venv (.venv) ou defina a variavel PYTHON com o caminho do python.exe."
}

if (-not (Test-Path (Join-Path $root ".env"))) {
    Write-Host "[Fazenda Pixel] .env ausente: usando padroes de desenvolvimento (ALLOW_DEV_AUTH=true)." -ForegroundColor Yellow
}

$uvicornArgs = @("-m", "uvicorn", "backend.main:app", "--host", $BindHost, "--port", "$Port")
if ($Reload) { $uvicornArgs += "--reload" }

Write-Host "[Fazenda Pixel] usando $python"
Write-Host "[Fazenda Pixel] http://${BindHost}:${Port}  (Ctrl+C para parar)"
& $python @uvicornArgs
