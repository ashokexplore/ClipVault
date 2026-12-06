<#
  Installs ClipVault for the current user. No administrator rights needed.

  Copies the app to %LOCALAPPDATA%\Programs\ClipVault, adds a Start Menu
  shortcut and an entry under Settings > Apps, then starts ClipVault.
  ClipVault registers itself to start with Windows the first time it runs.

  Running it again over an existing install upgrades it; history is kept.

    -NoLaunch   install only, do not start ClipVault afterwards
    -Source     folder holding ClipVault.exe (default: the "app" folder next
                to this script, or release\win-unpacked in the source tree)
#>
[CmdletBinding()]
param(
  [string]$Source,
  [switch]$NoLaunch
)

$ErrorActionPreference = 'Stop'

$dest = Join-Path $env:LOCALAPPDATA 'Programs\ClipVault'
$exe = Join-Path $dest 'ClipVault.exe'
$shortcut = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\ClipVault.lnk'
$uninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\ClipVault'

if (-not $Source) {
  $candidates = @(
    (Join-Path $PSScriptRoot 'app'),
    (Join-Path $PSScriptRoot '..\release\win-unpacked')
  )
  $Source = $candidates | Where-Object { Test-Path (Join-Path $_ 'ClipVault.exe') } | Select-Object -First 1
}
if (-not $Source -or -not (Test-Path (Join-Path $Source 'ClipVault.exe'))) {
  throw 'ClipVault.exe was not found. Keep this script next to the "app" folder, or pass -Source.'
}
$Source = (Resolve-Path $Source).Path

# A running copy locks its files (and holds the single-instance lock).
$running = @(Get-Process -Name ClipVault -ErrorAction SilentlyContinue)
if ($running.Count -gt 0) {
  Write-Host 'Stopping the running ClipVault...'
  $running | Stop-Process -Force
  $running | Wait-Process -Timeout 15 -ErrorAction SilentlyContinue
}

Write-Host "Installing to $dest"
New-Item -ItemType Directory -Force -Path $dest | Out-Null
& robocopy.exe $Source $dest /MIR /R:2 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Copying the files failed (robocopy exit code $LASTEXITCODE)." }
$global:LASTEXITCODE = 0
Copy-Item (Join-Path $PSScriptRoot 'Uninstall-ClipVault.ps1') $dest -Force

$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut($shortcut)
$link.TargetPath = $exe
$link.WorkingDirectory = $dest
$link.Description = 'Local clipboard history'
$link.Save()

$version = (Get-Item $exe).VersionInfo.ProductVersion -replace '^(\d+\.\d+\.\d+)\.0$', '$1'
$sizeKb = [int]((Get-ChildItem $dest -Recurse -File | Measure-Object Length -Sum).Sum / 1KB)
$uninstaller = Join-Path $dest 'Uninstall-ClipVault.ps1'
New-Item -Path $uninstallKey -Force | Out-Null
Set-ItemProperty $uninstallKey -Name DisplayName -Value 'ClipVault'
Set-ItemProperty $uninstallKey -Name DisplayVersion -Value $version
Set-ItemProperty $uninstallKey -Name Publisher -Value 'ClipVault'
Set-ItemProperty $uninstallKey -Name DisplayIcon -Value $exe
Set-ItemProperty $uninstallKey -Name InstallLocation -Value $dest
Set-ItemProperty $uninstallKey -Name UninstallString -Value "powershell.exe -NoProfile -File `"$uninstaller`""
Set-ItemProperty $uninstallKey -Name QuietUninstallString -Value "powershell.exe -NoProfile -File `"$uninstaller`" -Quiet"
Set-ItemProperty $uninstallKey -Name EstimatedSize -Value $sizeKb -Type DWord
Set-ItemProperty $uninstallKey -Name NoModify -Value 1 -Type DWord
Set-ItemProperty $uninstallKey -Name NoRepair -Value 1 -Type DWord

Write-Host "ClipVault $version is installed."
if (-not $NoLaunch) {
  Start-Process -FilePath $exe -WorkingDirectory $dest
  Write-Host 'ClipVault is running. Press Ctrl+Shift+V or use the tray icon to open it.'
}
