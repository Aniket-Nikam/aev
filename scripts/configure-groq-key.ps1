# Secure Local Groq API Key Vault (Windows DPAPI CurrentUser)
# Stores key strictly outside the repository at %LOCALAPPDATA%\ThePursuit\secrets\groq_api_key.dpapi.
# Usage:
#   powershell -ExecutionPolicy Bypass -File scripts/configure-groq-key.ps1            # Interactive prompt & DPAPI save
#   powershell -ExecutionPolicy Bypass -File scripts/configure-groq-key.ps1 -Check     # Check availability (never prints key)
#   powershell -ExecutionPolicy Bypass -File scripts/configure-groq-key.ps1 -Clear     # Delete stored key cleanly

param(
  [switch]$Check,
  [switch]$Clear
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security

$secretDir = Join-Path $env:LOCALAPPDATA 'ThePursuit\secrets'
$secretPath = Join-Path $secretDir 'groq_api_key.dpapi'

if ($Check) {
  $exists = Test-Path $secretPath
  Write-Output "GROQ_DPAPI_KEY_STORED=$exists Path=$secretPath"
  exit 0
}

if ($Clear) {
  if (Test-Path $secretPath) {
    Remove-Item $secretPath -Force
    Write-Output "Cleared DPAPI secret at $secretPath"
  } else {
    Write-Output "No DPAPI secret present."
  }
  exit 0
}

$secure = Read-Host -Prompt 'Enter Groq API key (input hidden, encrypted via Windows DPAPI CurrentUser)' -AsSecureString
$bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
  $plain = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
  if ([string]::IsNullOrWhiteSpace($plain)) {
    throw 'Empty key provided; nothing written.'
  }
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($plain.Trim())
  $cipher = [System.Security.Cryptography.ProtectedData]::Protect(
    $bytes,
    $null,
    [System.Security.Cryptography.DataProtectionScope]::CurrentUser
  )
  New-Item -ItemType Directory -Force -Path $secretDir | Out-Null
  [System.IO.File]::WriteAllBytes($secretPath, $cipher)
  [Array]::Clear($bytes, 0, $bytes.Length)
  Write-Output "Saved encrypted Groq API key cleanly outside repo at $secretPath ($($cipher.Length) bytes)."
} finally {
  [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}
