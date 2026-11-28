# Puts the BizDoc visitor counter online on your free Cloudflare account.
# Run from the project folder:
#   powershell -ExecutionPolicy Bypass -File counter\setup.ps1
# Needs Node.js (already used to build the site) and a free Cloudflare account.
# Safe to run again: it reuses the database once it exists.

$ErrorActionPreference = "Continue"
Set-Location $PSScriptRoot
$wrangler = @("--yes", "wrangler@4")

function Step($n, $text) { Write-Host ""; Write-Host "[$n/5] $text" -ForegroundColor Cyan }
function Stop-With($text) { Write-Host ""; Write-Host $text -ForegroundColor Red; exit 1 }

Step 1 "Signing in to Cloudflare. A browser window opens - allow access, then come back here."
npx @wrangler login
if ($LASTEXITCODE -ne 0) { Stop-With "Cloudflare sign-in didn't finish. Run this script again." }

Step 2 "Creating the database (bizdoc-counter)..."
$tomlPath = Join-Path $PSScriptRoot "wrangler.toml"
$toml = [IO.File]::ReadAllText($tomlPath)
if ($toml -match "REPLACE_WITH_DATABASE_ID") {
  $out = (npx @wrangler d1 create bizdoc-counter 2>&1 | Out-String)
  Write-Host $out
  $id = $null
  if ($out -match '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})') { $id = $Matches[1] }
  if (-not $id) {
    # Already made on an earlier run: look it up.
    $list = (npx @wrangler d1 list --json 2>$null | Out-String)
    try { $id = (($list | ConvertFrom-Json) | Where-Object { $_.name -eq "bizdoc-counter" }).uuid } catch {}
  }
  if (-not $id) { Stop-With "Couldn't find the database id. Copy it from the output above into counter\wrangler.toml (database_id = ...) and run this again." }
  # Written without a byte-order mark, which the settings file can't have.
  [IO.File]::WriteAllText($tomlPath, $toml.Replace("REPLACE_WITH_DATABASE_ID", $id))
  Write-Host "Database ready: $id"
} else {
  Write-Host "Database already set up."
}

Step 3 "Creating the tables (if asked to confirm, answer yes)..."
npx @wrangler d1 execute bizdoc-counter --remote --file=schema.sql
if ($LASTEXITCODE -ne 0) { Stop-With "Creating the tables failed. Check the message above and run this again." }

Step 4 "Putting the counter online. If Cloudflare asks you to pick a workers.dev name, choose any name."
npx @wrangler deploy
if ($LASTEXITCODE -ne 0) { Stop-With "Putting the counter online failed. Check the message above and run this again." }

Step 5 "Choose the password for the admin Visitors page. Type it when asked (it won't show)."
npx @wrangler secret put ADMIN_PASSWORD
if ($LASTEXITCODE -ne 0) { Stop-With "The password wasn't saved. Run: npx wrangler secret put ADMIN_PASSWORD (in the counter folder)" }

Write-Host ""
Write-Host "Done. Copy the address printed in step 4 - it looks like https://bizdoc-counter.<your-name>.workers.dev" -ForegroundColor Green
Write-Host "Then open the admin panel -> Visitors, paste it, and press Save and start counting."
