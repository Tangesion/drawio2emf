param(
    [string]$ConfigPath = "",
    [string]$WatchDir = "",
    [string]$Inkscape = "",
    [string]$PythonExe = "",
    [switch]$KeepPdf,
    [switch]$Once
)

$projectRoot = Split-Path -Parent $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($ConfigPath)) {
    $ConfigPath = Join-Path $projectRoot "config\user-config.json"
}

if (-not (Test-Path $ConfigPath)) {
    throw "Config file not found: $ConfigPath"
}

$config = Get-Content -Raw $ConfigPath | ConvertFrom-Json

if ([string]::IsNullOrWhiteSpace($WatchDir)) { $WatchDir = $config.watch_dir }
if ([string]::IsNullOrWhiteSpace($Inkscape)) { $Inkscape = $config.inkscape_exe }
if ([string]::IsNullOrWhiteSpace($PythonExe)) { $PythonExe = $config.python_exe }
if ([string]::IsNullOrWhiteSpace($PythonExe)) { $PythonExe = "python" }

$keepPdfFinal = $false
if ($config.keep_pdf -eq $true) { $keepPdfFinal = $true }
if ($KeepPdf) { $keepPdfFinal = $true }

if ([string]::IsNullOrWhiteSpace($WatchDir)) {
    throw "watch_dir is empty in config"
}

if ([string]::IsNullOrWhiteSpace($Inkscape) -or -not (Test-Path $Inkscape)) {
    throw "Inkscape executable not found: $Inkscape"
}

New-Item -ItemType Directory -Force -Path $WatchDir | Out-Null

$watcherScript = Join-Path $PSScriptRoot "pdf_to_emf_watcher.py"
if (-not (Test-Path $watcherScript)) {
    throw "Watcher script not found: $watcherScript"
}

$args = @($watcherScript, "--watch-dir", $WatchDir, "--inkscape", $Inkscape)
if (-not $keepPdfFinal) { $args += "--delete-pdf" }
if ($Once) { $args += "--once" }

& $PythonExe @args
