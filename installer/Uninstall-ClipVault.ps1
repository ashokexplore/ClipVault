<#
  Removes ClipVault for the current user: the app folder, the Start Menu
  shortcut, the "start with Windows" entry and the Settings > Apps entry.

  Clipboard history (%APPDATA%\ClipVault) is kept unless you say otherwise.

    -RemoveData   also delete the stored clipboard history
    -Quiet        ask nothing; history is kept unless -RemoveData is given
#>
[CmdletBinding()]
param(
  [switch]$RemoveData,
  [switch]$Quiet
)

$ErrorActionPreference = 'Stop'

$dest = Join-Path $env:LOCALAPPDATA 'Programs\ClipVault'
$data = Join-Path $env:APPDATA 'ClipVault'
$shortcut = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\ClipVault.lnk'
$runKeys = @(
  'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run',
  'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run'
)
$uninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\ClipVault'

if (-not $Quiet -and -not $RemoveData -and (Test-Path $data)) {
  $answer = Read-Host 'Also delete your stored clipboard history? (y/N)'
  $RemoveData = $answer -match '^\s*y'
}

# This script may live inside the folder it is about to delete.
Set-Location $env:TEMP

$running = @(Get-Process -Name ClipVault -ErrorAction SilentlyContinue)
if ($running.Count -gt 0) {
  $running | Stop-Process -Force
  $running | Wait-Process -Timeout 15 -ErrorAction SilentlyContinue
}

foreach ($key in $runKeys) {
  if (Test-Path $key) { Remove-ItemProperty -Path $key -Name 'ClipVault' -ErrorAction SilentlyContinue }
}
if (Test-Path $shortcut) { Remove-Item $shortcut -Force }
if (Test-Path $uninstallKey) { Remove-Item $uninstallKey -Recurse -Force }
if (Test-Path (Join-Path $dest 'ClipVault.exe')) { Remove-Item $dest -Recurse -Force }

if ($RemoveData) {
  if (Test-Path $data) { Remove-Item $data -Recurse -Force }
  Write-Host 'ClipVault and its clipboard history were removed.'
} elseif (Test-Path $data) {
  Write-Host "ClipVault was removed. Clipboard history was kept in $data"
} else {
  Write-Host 'ClipVault was removed.'
}
