# Runs the Ask test set (eval/run.js) with a Claude API key typed in hidden.
# The key is only kept for this run: it isn't saved anywhere or shown.
# From the worker folder:
#   powershell -ExecutionPolicy Bypass -File eval\run-with-key.ps1
$secure = Read-Host "Paste your Claude API key (it stays hidden), then press Enter" -AsSecureString
$env:ANTHROPIC_API_KEY = [System.Net.NetworkCredential]::new("", $secure).Password
try {
  node "$PSScriptRoot\run.js" @args
} finally {
  Remove-Item Env:ANTHROPIC_API_KEY -ErrorAction SilentlyContinue
}
