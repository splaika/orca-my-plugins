<#
  Copy every dev folder listed in plugins.json into plugins/<name>, validate each,
  run the public-safety scan on what changed, then commit "sync: <date>", push main and
  fast-forward one branch per plugin (plugin at the branch root). Non-interactive.

  Exit codes: 0 = pushed or nothing changed, 1 = scan found something (nothing pushed),
              2 = a dev folder is missing / copy or validate failed / git failed (nothing pushed).
  Log: %LOCALAPPDATA%\orca-my-plugins-sync.log

  -NoPush : copy + validate + scan only (no commit, no push).
#>
param([switch]$NoPush)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$log  = Join-Path $env:LOCALAPPDATA 'orca-my-plugins-sync.log'

function Log([string]$msg) {
  $line = '{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg
  Add-Content -LiteralPath $log -Value $line -Encoding utf8
  Write-Output $line
}
function G { & git.exe -C $repo @args 2>&1; if ($LASTEXITCODE -ne 0) { throw "git $($args -join ' ') failed ($LASTEXITCODE)" } }
function Quit([int]$code, [string]$msg) { Log $msg; exit $code }

try {
  Log "start (NoPush=$NoPush)"
  $cfg = Get-Content (Join-Path $repo 'plugins.json') -Raw -Encoding utf8 | ConvertFrom-Json
  $orca = (Get-Command orca -ErrorAction SilentlyContinue).Source
  if (-not $orca) { Quit 2 'error: orca CLI not found on PATH' }

  if (-not $NoPush) {
    # Pick up anything pushed from elsewhere; never rewrites history.
    G pull --ff-only --quiet origin main | Out-Null
  }

  # Private redactions live in redact.local.json (git-ignored, this PC only). Without it the scan still blocks leaks.
  $redactFile = Join-Path $repo 'redact.local.json'
  $redact = if (Test-Path -LiteralPath $redactFile) { @((Get-Content $redactFile -Raw -Encoding utf8 | ConvertFrom-Json).redact) } else { Log 'warning: redact.local.json missing'; @() }

  $xd = @($cfg.exclude.dirs)
  $xf = @($cfg.exclude.files)
  foreach ($p in $cfg.plugins) {
    $dst = Join-Path $repo "plugins\$($p.name)"
    # No devFolder: plugins/<name> is itself the source, changed through pull requests. Nothing to copy.
    $src = if ($p.devFolder) { [Environment]::ExpandEnvironmentVariables($p.devFolder) } else { $dst }
    if (-not (Test-Path -LiteralPath (Join-Path $src 'orca-plugin.json'))) { Quit 2 "error: $($p.name): no orca-plugin.json in $src" }
    if ($p.devFolder) {
      # /MIR keeps plugins/<name> an exact copy of the dev folder minus the excludes (git keeps history).
      & robocopy $src $dst /MIR /XD @xd /XF @xf /R:1 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
      if ($LASTEXITCODE -ge 8) { Quit 2 "error: $($p.name): robocopy failed ($LASTEXITCODE)" }
    }
    # Redactions from plugins.json (literal text), so the public copy never carries them.
    foreach ($r in $redact) {
      $glob = $r.files
      $targets = if ($glob -like "$($p.name)/*") { @(Join-Path $dst ($glob.Substring($p.name.Length + 1) -replace '/', '\')) | Where-Object { Test-Path -LiteralPath $_ } }
                 elseif ($glob -match '/') { @() }
                 else { Get-ChildItem $dst -Recurse -File -Filter $glob | Where-Object { $_.Extension -notmatch '(?i)^\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|wasm)$' } | ForEach-Object FullName }
      foreach ($t in $targets) {
        $bytes = [IO.File]::ReadAllBytes($t)
        $bom = $bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF
        $text = [IO.File]::ReadAllText($t)
        if ($text.Contains($r.from)) { [IO.File]::WriteAllText($t, $text.Replace($r.from, $r.to), (New-Object Text.UTF8Encoding($bom))) }
      }
    }
    $v = & $orca plugin validate $dst 2>&1 | Out-String
    $vc = $LASTEXITCODE
    # 0 = ok; 3 = valid but loading needs --approve (normal for code plugins).
    if ($vc -ne 0 -and $vc -ne 3) { Quit 2 "error: $($p.name): validate failed ($vc): $($v.Trim())" }
  }

  G add -A | Out-Null
  $changed = @(G diff --cached --name-only) | Where-Object { $_ -and $_ -notmatch '^(warning|fatal):' }
  $committed = $false
  if ($changed.Count -gt 0) {
    Log ("changed files: {0}" -f $changed.Count)
    # Public-safety scan on every changed file (deleted files are skipped by the scanner).
    $paths = $changed | ForEach-Object { Join-Path $repo ($_ -replace '/', '\') }
    $scan = & (Join-Path $PSScriptRoot 'scan.ps1') -Files $paths
    if ($LASTEXITCODE -ne 0) {
      G reset --quiet | Out-Null
      $scan | ForEach-Object { Log "scan: $_" }
      Quit 1 'blocked: public-safety scan found something; nothing committed or pushed'
    }
    if ($NoPush) { G reset --quiet | Out-Null; Quit 0 'NoPush: copy, validate and scan passed; not committed' }
    $msg = 'sync: ' + (Get-Date -Format 'yyyy-MM-dd HH:mm')
    G commit --quiet -m $msg | Out-Null
    $committed = $true
  }
  if ($NoPush) { Quit 0 'no changes' }

  # main: push if ahead (also retries a push that failed on an earlier run).
  G fetch --quiet origin | Out-Null
  $ahead = [int](@(G rev-list --count origin/main..main) | Select-Object -Last 1)
  if ($ahead -gt 0) { G push --quiet origin main | Out-Null; Log "pushed main ($ahead commit(s))" }

  # One branch per plugin with the plugin at its root: `orca plugin install splaika/orca-my-plugins@<name>`
  # installs it and `orca plugin update --all` follows that branch. subtree split is deterministic,
  # so each push is a fast-forward (never forced).
  $moved = @()
  foreach ($p in $cfg.plugins) {
    $split = @(G subtree split --prefix="plugins/$($p.name)" main) | ForEach-Object { "$_".Trim() } | Where-Object { $_ -match '^[0-9a-f]{40}$' } | Select-Object -Last 1
    if (-not $split) { Quit 2 "error: $($p.name): subtree split gave no commit" }
    $remote = & git.exe -C $repo rev-parse -q --verify "refs/remotes/origin/$($p.name)" 2>$null
    if ($remote -ne $split) { G push --quiet origin "${split}:refs/heads/$($p.name)" | Out-Null; $moved += $p.name }
  }
  if ($moved.Count -gt 0) { Log ("pushed plugin branches: {0}" -f ($moved -join ', ')) }

  if ($committed -or $ahead -gt 0 -or $moved.Count -gt 0) { Quit 0 'done: changes pushed' }
  Quit 0 'no changes'
}
catch {
  Quit 2 "error: $($_.Exception.Message)"
}
