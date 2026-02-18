param(
    [string]$ConfigPath = "",
    [string]$DrawioExe = "",
    [string]$Inkscape = "",
    [string]$WatchDir = "",
    [string]$PythonExe = "",
    [switch]$KeepPdf
)

$projectRoot = Split-Path -Parent $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($ConfigPath)) {
    $ConfigPath = Join-Path $projectRoot "config\user-config.json"
}

if (-not (Test-Path $ConfigPath)) {
    throw "Config file not found: $ConfigPath"
}

$config = Get-Content -Raw $ConfigPath | ConvertFrom-Json

if ([string]::IsNullOrWhiteSpace($DrawioExe)) { $DrawioExe = $config.drawio_exe }
if ([string]::IsNullOrWhiteSpace($Inkscape)) { $Inkscape = $config.inkscape_exe }
if ([string]::IsNullOrWhiteSpace($WatchDir)) { $WatchDir = $config.watch_dir }
if ([string]::IsNullOrWhiteSpace($PythonExe)) { $PythonExe = $config.python_exe }
if ([string]::IsNullOrWhiteSpace($PythonExe)) { $PythonExe = "python" }

$drawioArgs = @("--enable-plugins")
if ($config.drawio_args -ne $null -and $config.drawio_args.Count -gt 0) {
    $drawioArgs = @($config.drawio_args)
}

$keepPdfFinal = $false
if ($config.keep_pdf -eq $true) { $keepPdfFinal = $true }
if ($KeepPdf) { $keepPdfFinal = $true }

if ([string]::IsNullOrWhiteSpace($DrawioExe) -or -not (Test-Path $DrawioExe)) {
    throw "draw.io executable not found: $DrawioExe"
}

if ([string]::IsNullOrWhiteSpace($Inkscape) -or -not (Test-Path $Inkscape)) {
    throw "Inkscape executable not found: $Inkscape"
}

if ([string]::IsNullOrWhiteSpace($WatchDir)) {
    throw "watch_dir is empty in config"
}

New-Item -ItemType Directory -Force -Path $WatchDir | Out-Null

$watcherScript = Join-Path $PSScriptRoot "pdf_to_emf_watcher.py"
if (-not (Test-Path $watcherScript)) {
    throw "Watcher script not found: $watcherScript"
}

$watchArgs = @($watcherScript, "--watch-dir", $WatchDir, "--inkscape", $Inkscape)
if (-not $keepPdfFinal) { $watchArgs += "--delete-pdf" }

$logOut = Join-Path $WatchDir "emf_watcher.log"
$logErr = Join-Path $WatchDir "emf_watcher.err.log"
$pidFile = Join-Path $WatchDir ".emf_watcher.pid"
$watcherStartedByThisRun = $false

if (Test-Path $pidFile) {
    try {
        $existingPidText = (Get-Content $pidFile -ErrorAction Stop | Select-Object -First 1).Trim()
        $existingPid = [int]$existingPidText
        $existingProc = Get-Process -Id $existingPid -ErrorAction SilentlyContinue

        if ($existingProc -and $existingProc.ProcessName -like "python*") {
            Write-Host "Watcher already running, PID=$existingPid"
        }
        else {
            Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
        }
    }
    catch {
        Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
    }
}

if (-not (Test-Path $pidFile)) {
    $watcher = Start-Process -FilePath $PythonExe -ArgumentList $watchArgs `
        -WindowStyle Hidden `
        -RedirectStandardOutput $logOut `
        -RedirectStandardError $logErr `
        -PassThru

    Set-Content -Path $pidFile -Value $watcher.Id -Encoding ASCII
    $watcherStartedByThisRun = $true
    Write-Host "Watcher started, PID=$($watcher.Id)"
}

try {
    $draw = Start-Process -FilePath $DrawioExe -ArgumentList $drawioArgs -PassThru
    Write-Host "draw.io started, PID=$($draw.Id)"

    while ($true) {
        $allDrawio = @(Get-Process -Name "draw.io" -ErrorAction SilentlyContinue)

        if ($allDrawio.Count -eq 0) {
            Start-Sleep -Milliseconds 500
            $allDrawio = @(Get-Process -Name "draw.io" -ErrorAction SilentlyContinue)

            if ($allDrawio.Count -eq 0) {
                break
            }
        }

        Start-Sleep -Seconds 1
    }
}
finally {
    if ($watcherStartedByThisRun) {
        try {
            $pid = $null

            if (Test-Path $pidFile) {
                try { $pid = [int]((Get-Content $pidFile | Select-Object -First 1).Trim()) } catch {}
            }

            if ($pid -ne $null) {
                $p = Get-Process -Id $pid -ErrorAction SilentlyContinue

                if ($p) {
                    Stop-Process -Id $pid -Force
                    Write-Host "Watcher stopped."
                }
            }

            Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
        }
        catch {
            Write-Host "Watcher cleanup warning: $($_.Exception.Message)"
        }
    }
}
