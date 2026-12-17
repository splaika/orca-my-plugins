<#
  Public-safety scan. Looks for secrets, tokens, API keys, email addresses,
  personal paths / names, Vault contents and private data files.
  Usage:  scan.ps1 [-Files <paths>]   (default: every file under plugins/ and the repo root files)
  Names to look for: %LOCALAPPDATA%\orca-my-plugins-names.txt, one per line. They are kept out of this
  public repository; without that file the name check is skipped with a warning, the rest still runs.
  Called from sync.ps1 it also undoes old copies of plugins that are edited on GitHub (see below).
  Exit 0 = clean, 1 = something found (each finding printed as "path:line: rule: excerpt").
#>
param([string[]]$Files)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot

if (-not $Files -or $Files.Count -eq 0) {
  # Everything git would publish: tracked + untracked, minus .gitignore'd files.
  $Files = & git.exe -C $repo ls-files -co --exclude-standard | ForEach-Object { Join-Path $repo ($_ -replace '/', '\') }
}

# A sync.ps1 from before artifact-list moved to GitHub keeps running once after it pulls this file, and
# has already copied its old dev folder over plugins/<name>. Put those folders back to the pulled
# version and let the rest of the sync go on. Only for sync.ps1: run by hand, this script changes nothing.
$caller = (Get-PSCallStack)[1].ScriptName
if ($caller -and (Split-Path -Leaf $caller) -eq 'sync.ps1') {
  $cfg = Get-Content -LiteralPath (Join-Path $repo 'plugins.json') -Raw -Encoding utf8 | ConvertFrom-Json
  $undone = $false
  foreach ($p in @($cfg.plugins | Where-Object { -not $_.devFolder })) {
    $own = "plugins/$($p.name)"
    if (-not (& git.exe -C $repo diff --cached --name-only -- $own)) { continue }
    & git.exe -C $repo restore --source=HEAD --staged --worktree -- $own
    if ($LASTEXITCODE -ne 0) { Write-Output "${own}: edited on GitHub, and its old copy could not be undone"; exit 1 }
    $undone = $true
    $dir = (Join-Path $repo ($own -replace '/', '\')) + '\'
    $Files = @($Files | Where-Object { -not $_.StartsWith($dir, [StringComparison]::OrdinalIgnoreCase) })
  }
  if ($undone -and -not (& git.exe -C $repo diff --cached --name-only)) {
    Write-Output 'not a leak: only old copies of plugins edited on GitHub had changed, and they were undone. The next sync runs normally.'
    exit 1
  }
}

# Rules: name -> regex. Kept deliberately broad; false positives block the push and get fixed by hand.
$rules = [ordered]@{
  'github-token'    = 'gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,}'
  'anthropic/openai-key' = 'sk-(ant-)?[A-Za-z0-9_\-]{20,}'
  'aws-key'         = 'AKIA[0-9A-Z]{16}'
  'google-key'      = 'AIza[0-9A-Za-z_\-]{35}'
  'slack-token'     = 'xox[abprs]-[A-Za-z0-9\-]{10,}'
  'private-key'     = '-----BEGIN [A-Z ]*PRIVATE KEY-----'
  'bearer'          = '(?i)bearer\s+[A-Za-z0-9\-_\.=]{24,}'
  'assigned-secret' = '(?i)(api[_-]?key|secret|password|passwd|access[_-]?token|auth[_-]?token)["'']?\s*[:=]\s*["''][^"''\s]{12,}["'']'
  'email'           = '[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}'
  'personal-path'   = ('(?i)(C:[\\/]+Users|/Users|/home)[\\/]+{0}\b' -f [regex]::Escape("$env:USERNAME"))
  'vault-path'      = '(?i)[A-Z]:[\\/]+Users[\\/]+[^\\/''"`]+[\\/]+Obsidian'
}

$nameFile = Join-Path $env:LOCALAPPDATA 'orca-my-plugins-names.txt'
$names = if (Test-Path -LiteralPath $nameFile) { @([IO.File]::ReadAllLines($nameFile) | ForEach-Object { $_.Trim() } | Where-Object { $_ }) } else { @() }
if ($names.Count -gt 0) { $rules['personal-name'] = '(?i)' + (($names | ForEach-Object { [regex]::Escape($_) }) -join '|') }
else { Write-Output "warning: personal names are NOT checked: $nameFile is missing or empty (one name per line)" }

# Matches that are known to be harmless.
$allow = @(
  '(?i)noreply@',
  '(?i)@example\.(com|org|net)',
  '(?i)users\.noreply\.github\.com',
  '(?i)git@github\.com',
  '(?i)@(types|orca|stablyai|anthropic-ai|testing-library|vitest|esbuild|babel|rollup|typescript-eslint)/',
  '(?i)@[0-9]+\.[0-9]+',  # package@1.2.3
  'https?://[^\s/@]*:[^\s/@]*@'   # user:pass@host test URLs
)

# Files that must never be published, whatever is in them.
$badNames = '(?i)(^|[\\/])(queue\.jsonl|dashboard\.html|\.env(\..*)?|.*\.sqlite|.*\.db|artifacts?\.json)$'
$binExt   = '(?i)\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|wasm)$'

$findings = New-Object System.Collections.Generic.List[string]
foreach ($f in $Files) {
  if (-not (Test-Path -LiteralPath $f -PathType Leaf)) { continue }
  $rel = $f
  if ($f.StartsWith($repo, [StringComparison]::OrdinalIgnoreCase)) { $rel = $f.Substring($repo.Length + 1) }
  # The scanner's own rule list can match the rules; only names and email addresses are checked there.
  $use = if ($rel -match '^scripts[\\/]scan\.ps1$') { @($rules.Keys) -match '^(personal-name|email)$' } else { @($rules.Keys) }
  if ($rel -match $badNames) { $findings.Add("${rel}:0: private-data-file: this file type must not be published"); continue }
  if ($rel -match $binExt) { continue }
  $n = 0
  foreach ($line in [System.IO.File]::ReadLines($f)) {
    $n++
    foreach ($k in $use) {
      foreach ($m in [regex]::Matches($line, $rules[$k])) {
        $ctx = $line.Substring([Math]::Max(0, $m.Index - 20), [Math]::Min($line.Length - [Math]::Max(0, $m.Index - 20), $m.Length + 40))
        $ok = $false
        foreach ($a in $allow) { if ($ctx -match $a) { $ok = $true; break } }
        if (-not $ok) {
          $show = if ($k -match 'token|key|secret|bearer') { $m.Value.Substring(0, [Math]::Min(6, $m.Value.Length)) + '…' } else { $m.Value }
          $findings.Add("${rel}:${n}: ${k}: $show")
        }
      }
    }
  }
}

$findings | ForEach-Object { Write-Output $_ }
if ($findings.Count -gt 0) { exit 1 } else { exit 0 }
