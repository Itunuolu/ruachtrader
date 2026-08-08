param(
    [string]$Serial
)

$ErrorActionPreference = 'Stop'

$adbCommand = Get-Command adb -ErrorAction SilentlyContinue
if ($null -ne $adbCommand) {
    $adbPath = $adbCommand.Source
}
else {
    $androidSdkRoot = $env:ANDROID_SDK_ROOT
    if ([string]::IsNullOrWhiteSpace($androidSdkRoot)) {
        $androidSdkRoot = $env:ANDROID_HOME
    }
    if ([string]::IsNullOrWhiteSpace($androidSdkRoot)) {
        $androidSdkRoot = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
    }

    $adbPath = Join-Path $androidSdkRoot 'platform-tools\adb.exe'
}

if (-not (Test-Path -LiteralPath $adbPath -PathType Leaf)) {
    throw "Android Debug Bridge was not found at '$adbPath'. Install Android SDK Platform Tools."
}

try {
    $health = Invoke-RestMethod -Uri 'http://127.0.0.1:3001/health/live' -TimeoutSec 5
}
catch {
    throw 'The RuachTrader API is not running on http://127.0.0.1:3001. Start it before connecting the phone.'
}

if ($health.status -ne 'live') {
    throw "The RuachTrader API health check returned '$($health.status)' instead of 'live'."
}

$connectedDevices = @(
    & $adbPath devices |
        Select-Object -Skip 1 |
        ForEach-Object {
            if ($_ -match '^([^\s]+)\s+device$') {
                $Matches[1]
            }
        }
)

if ([string]::IsNullOrWhiteSpace($Serial)) {
    if ($connectedDevices.Count -eq 0) {
        throw 'No authorized Android device was found. Connect the phone by USB, enable USB debugging, and accept the authorization prompt.'
    }
    if ($connectedDevices.Count -gt 1) {
        throw "Multiple Android devices are connected. Run this command again with -Serial and one of: $($connectedDevices -join ', ')"
    }
    $Serial = $connectedDevices[0]
}
elseif ($Serial -notin $connectedDevices) {
    throw "Android device '$Serial' is not connected and authorized."
}

& $adbPath -s $Serial reverse tcp:3001 tcp:3001
if ($LASTEXITCODE -ne 0) {
    throw 'Failed to forward the RuachTrader API port to the Android device.'
}

& $adbPath -s $Serial reverse tcp:9000 tcp:9000
if ($LASTEXITCODE -ne 0) {
    throw 'Failed to forward the private artifact-storage port to the Android device.'
}

& $adbPath -s $Serial reverse tcp:8025 tcp:8025
if ($LASTEXITCODE -ne 0) {
    throw 'Failed to forward the local verification-inbox port to the Android device.'
}

$forwarding = & $adbPath -s $Serial reverse --list
Write-Output "Android test connection is ready for device '$Serial'."
Write-Output $forwarding
