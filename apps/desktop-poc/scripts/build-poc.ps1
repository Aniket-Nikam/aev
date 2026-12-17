$ErrorActionPreference = 'Stop'
$pocRoot = Split-Path -Parent $PSScriptRoot
$repoRoot = Split-Path -Parent (Split-Path -Parent $pocRoot)
$bin = Join-Path $pocRoot 'bin'
$vendor = Join-Path $pocRoot 'vendor\webview2'
$lock = Get-Content (Join-Path $pocRoot 'webview2-lock.json') -Raw | ConvertFrom-Json

# Restore official Microsoft.Web.WebView2 NuGet binaries if missing and verify exact hashes
if (-not (Test-Path (Join-Path $vendor 'Microsoft.Web.WebView2.Core.dll'))) {
  New-Item -ItemType Directory -Force -Path $vendor | Out-Null
  $tmpZip = Join-Path $env:TEMP 'Microsoft.Web.WebView2.restore.zip'
  $tmpExt = Join-Path $env:TEMP 'wv2-restore-extract'
  Remove-Item $tmpZip, $tmpExt -Recurse -Force -ErrorAction SilentlyContinue
  Invoke-WebRequest -Uri $lock.sourceUrl -OutFile $tmpZip
  $sha512 = [Convert]::ToBase64String([System.Security.Cryptography.SHA512]::Create().ComputeHash([System.IO.File]::ReadAllBytes($tmpZip)))
  if ($sha512 -ne $lock.nupkgSha512Base64) { throw "WebView2 NuGet SHA-512 mismatch!" }
  Expand-Archive -Path $tmpZip -DestinationPath $tmpExt
  Copy-Item (Join-Path $tmpExt 'lib\net462\Microsoft.Web.WebView2.Core.dll') $vendor -Force
  Copy-Item (Join-Path $tmpExt 'lib\net462\Microsoft.Web.WebView2.WinForms.dll') $vendor -Force
  Copy-Item (Join-Path $tmpExt 'runtimes\win-x64\native\WebView2Loader.dll') $vendor -Force
  Copy-Item (Join-Path $tmpExt 'LICENSE.txt') $vendor -Force -ErrorAction SilentlyContinue
  Remove-Item $tmpZip, $tmpExt -Recurse -Force -ErrorAction SilentlyContinue
}

npx tsc -p (Join-Path $pocRoot 'ui\tsconfig.json') --noEmit
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm --prefix $pocRoot run build:ui
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

New-Item -ItemType Directory -Force -Path $bin | Out-Null
Copy-Item (Join-Path $vendor 'Microsoft.Web.WebView2.Core.dll'), (Join-Path $vendor 'Microsoft.Web.WebView2.WinForms.dll'), (Join-Path $vendor 'WebView2Loader.dll') $bin -Force
& 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe' /nologo /target:winexe /platform:x64 /optimize+ /out:"$bin\PursuitHost.exe" `
  /r:System.dll /r:System.Core.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Security.dll /r:System.Net.Http.dll `
  /r:"$bin\Microsoft.Web.WebView2.Core.dll" /r:"$bin\Microsoft.Web.WebView2.WinForms.dll" (Join-Path $pocRoot 'host\PursuitHost.cs')
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Output "Built Option A Desktop PoC cleanly at $bin\PursuitHost.exe"
