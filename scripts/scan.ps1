<#
  Public-safety scan. Looks for secrets, tokens, API keys, email addresses,
  personal paths / names, Vault contents and private data files.
  Usage:  scan.ps1 [-Files <paths>]   (default: every file under plugins/ and the repo root files)
  Exit 0 = clean, 1 = something found (each finding printed as "path:line: rule: excerpt").
#>
param([string[]]$Files)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot

if (-not $Files -or $Files.Count -eq 0) {
  # Everything git would publish: tracked + untracked, minus .gitignore'd files.
  $Files = & git.exe -C $repo ls-files -co --exclude-standard | ForEach-Object { Join-Path $repo ($_ -replace '/', '\') }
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
  'personal-name'   = '(?i)(?!)'
  'personal-path'   = ('(?i)(C:[\\/]+Users|/Users|/home)[\\/]+{0}\b' -f [regex]::Escape("$env:USERNAME"))
  'vault-path'      = '(?i)[A-Z]:[\\/]+Users[\\/]+[^\\/''"`]+[\\/]+Obsidian'
}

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
  # The scanner's own rule list is expected to contain these words.
  if ($rel -match '^scripts[\\/]scan\.ps1$') { continue }
  if ($rel -match $badNames) { $findings.Add("${rel}:0: private-data-file: this file type must not be published"); continue }
  if ($rel -match $binExt) { continue }
  $n = 0
  foreach ($line in [System.IO.File]::ReadLines($f)) {
    $n++
    foreach ($k in $rules.Keys) {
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
