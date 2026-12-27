$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
$before = $env:DANQING_API_KEY
try {
  if (!$before) {
    $secret = Read-Host 'OpenAI API Key' -AsSecureString
    $env:DANQING_API_KEY = [System.Net.NetworkCredential]::new('', $secret).Password
  }
  if (Test-Path studio/screening/service.mjs) {
    node studio/screening/service.mjs
  } else {
    node studio/vision.mjs
  }
} finally {
  $env:DANQING_API_KEY = $before
}
