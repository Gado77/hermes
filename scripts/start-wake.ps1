$ErrorActionPreference = "Stop"
$model = "hey_jarvis"
if ($env:WAKE_MODEL) { $model = $env:WAKE_MODEL }

$port = 8766
if ($env:WAKE_PORT) { $port = $env:WAKE_PORT }

Write-Host "[start-wake] Checking python environment..."
if (!(Get-Command "python" -ErrorAction SilentlyContinue)) {
    Write-Error "Python not found. Please install Python and ensure it's in your PATH."
}

Write-Host "[start-wake] Checking openwakeword installation..."
$owwCheck = python -c "import openwakeword; print('OK')" 2>&1
if ($owwCheck -notmatch "OK") {
    Write-Error "openwakeword is not installed or has DLL issues. Please check your environment.`n$owwCheck"
}

Write-Host "[start-wake] Starting wake-detector.py on port $port with model $model"
python scripts/wake-detector.py --model $model --port $port
