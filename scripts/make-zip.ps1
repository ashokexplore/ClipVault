# Builds release\ClipVault-<version>-win-x64.zip: the packaged app (as "app\")
# plus the install scripts. Run "npm run pack" first, or use "npm run dist:zip".
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = Split-Path $PSScriptRoot -Parent
$app = Join-Path $root 'release\win-unpacked'
if (-not (Test-Path (Join-Path $app 'ClipVault.exe'))) { throw 'release\win-unpacked is missing. Run "npm run pack" first.' }

$version = (Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
$zipPath = Join-Path $root "release\ClipVault-$version-win-x64.zip"
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }

$zip = [System.IO.Compression.ZipFile]::Open($zipPath, 'Create')
try {
  $add = {
    param($file, $name)
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $file, $name, 'Optimal') | Out-Null
  }
  foreach ($f in Get-ChildItem (Join-Path $root 'installer') -File) { & $add $f.FullName $f.Name }
  foreach ($f in Get-ChildItem $app -Recurse -File) {
    & $add $f.FullName ('app/' + $f.FullName.Substring($app.Length + 1).Replace('\', '/'))
  }
} finally {
  $zip.Dispose()
}
"{0}  ({1:N0} MB)" -f $zipPath, ((Get-Item $zipPath).Length / 1MB)
