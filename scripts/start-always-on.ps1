$ErrorActionPreference = "Stop"

Write-Host "========================================="
Write-Host " Starting Hermes Always-On Mode"
Write-Host "========================================="

$port = 8766
if ($env:WAKE_PORT) { $port = $env:WAKE_PORT }

# Start Wake Daemon in background
Write-Host "[Always-On] Launching Wake Daemon..."
$daemonJob = Start-Job -ScriptBlock {
    param($scriptPath)
    # Using Call Operator inside Job
    & $scriptPath
} -ArgumentList "$PSScriptRoot\start-wake.ps1"

Write-Host "[Always-On] Waiting for Wake Daemon on port $port..."
$maxRetries = 20
$retryCount = 0
$isListening = $false

while ($retryCount -lt $maxRetries) {
    $conn = Test-NetConnection -ComputerName 127.0.0.1 -Port $port -InformationLevel Quiet -WarningAction SilentlyContinue
    if ($conn) {
        $isListening = $true
        break
    }
    
    # Check if job failed
    if ($daemonJob.State -ne 'Running' -and $daemonJob.State -ne 'NotStarted') {
        Receive-Job $daemonJob
        Write-Error "Wake Daemon stopped unexpectedly!"
    }

    Start-Sleep -Seconds 1
    $retryCount++
}

if (-not $isListening) {
    Receive-Job $daemonJob
    Write-Error "Wake Daemon failed to start or bind to port $port in time."
}

Write-Host "[Always-On] Wake Daemon is LISTENING!"
Write-Host "[Always-On] Starting Hermes Web UI..."

# Start web
# Note: In production you might use 'npm start' or 'vinext start'
Set-Location "$PSScriptRoot\.."
$env:WRANGLER_LOG_PATH = ".wrangler\wrangler.log"
& npx vinext dev

# Cleanup
Write-Host "[Always-On] Shutting down..."
Stop-Job $daemonJob
Remove-Job $daemonJob
