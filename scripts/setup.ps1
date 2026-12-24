<#
Ieon one-line setup for Windows (PowerShell 5.1 or 7). No questions, no administrator rights.
  irm https://raw.githubusercontent.com/cyhuh7950/ieon-gateway/main/scripts/setup.ps1 | iex
Finds an existing Ieon first, otherwise installs into $HOME\ieon-gateway. Missing Node.js 24 / PowerShell 7 are placed
inside that folder (.tools) only. Existing settings and records are kept. Run it again to update.
Optional overrides: $env:IEON_DIR, IEON_REF (branch, tag or commit), IEON_NAME, IEON_PORT, IEON_NO_BROWSER=1
Keep this file ASCII: Windows PowerShell 5.1 reads it without a BOM.
#>
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  $repo = 'https://github.com/cyhuh7950/ieon-gateway'
  $ref = if ($env:IEON_REF) { $env:IEON_REF } else { 'main' }
  $name = if ($env:IEON_NAME) { $env:IEON_NAME } else { 'ieon-gateway' }
  $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') { 'arm64' } else { 'x64' }
  $tar = Join-Path $env:SystemRoot 'System32\tar.exe'
  if (-not (Test-Path $tar)) { throw 'Windows 10 1803 or later is required (System32\tar.exe not found).' }

  function Get-Web([string]$Url, [string]$File) {
    foreach ($try in 1..3) {
      try { Invoke-WebRequest -Uri $Url -OutFile $File -UseBasicParsing; return } catch { if ($try -eq 3) { throw "Download failed: $Url - $($_.Exception.Message)" }; Start-Sleep -Seconds 2 }
    }
  }
  function Expand-To([string]$Zip, [string]$To, [int]$Strip) {
    New-Item -ItemType Directory -Force $To | Out-Null
    & $tar -xf $Zip -C $To --strip-components $Strip
    if ($LASTEXITCODE -ne 0) { throw "Could not unpack $Zip" }
  }
  function Install-Tool([string]$Base, [string]$Asset, [string]$Sums, [string]$To, [int]$Strip) {
    $zip = Join-Path $tmp $Asset; $list = Join-Path $tmp "$Asset.sums"
    Get-Web "$Base/$Sums" $list
    $line = @(Get-Content $list | Where-Object { $_ -match ([regex]::Escape($Asset) + '\s*$') })[0]
    if ($line -notmatch '\b([0-9A-Fa-f]{64})\b') { throw "No checksum for $Asset" }
    $want = $Matches[1]
    Get-Web "$Base/$Asset" $zip
    if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $want) { throw "Checksum mismatch: $Asset" }
    if (Test-Path $To) { Remove-Item $To -Recurse -Force -Confirm:$false }
    Expand-To $zip $To $Strip
  }
  function Get-Tool([string]$Exe, [string]$Local, [string]$Pattern) {
    foreach ($c in @($Local) + @(Get-Command $Exe -CommandType Application -ErrorAction SilentlyContinue | ForEach-Object { $_.Source })) {
      if ($c -and (Test-Path $c)) { try { if ("$(& $c --version 2>$null)" -match $Pattern) { return $c } } catch { } }
    }
  }

  # 1) Where: the folder of the Ieon that already starts at logon, otherwise the home folder
  $dir = $env:IEON_DIR
  if (-not $dir) {
    $task = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
    if ($task -and "$($task.Actions[0].Arguments)" -match '"?([^"]+)\\\.local\\run\\start-hidden\.vbs') { $dir = $Matches[1] }
  }
  if (-not $dir -or -not ((Test-Path (Join-Path $dir 'scripts\install.ps1')) -or $env:IEON_DIR)) { $dir = Join-Path $HOME 'ieon-gateway' }
  $dir = [IO.Path]::GetFullPath($dir)
  $known = Test-Path (Join-Path $dir 'scripts\install.ps1')
  if (-not $known -and (Test-Path $dir) -and @(Get-ChildItem $dir -Force | Where-Object { $_.Name -ne '.tools' }).Count) { throw "$dir already has other files. Set `$env:IEON_DIR to another folder." }
  Write-Output "Ieon folder: $dir"

  $tmp = Join-Path ([IO.Path]::GetTempPath()) ('ieon-setup-' + [Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force $tmp | Out-Null
  try {
    # 2) Program files. A git checkout is the owner's own copy: leave its files alone
    if (Test-Path (Join-Path $dir '.git')) { Write-Output 'Program files: git checkout, kept as is' }
    else {
      $zip = Join-Path $tmp 'ieon.zip'
      Get-Web "$repo/archive/$ref.zip" $zip
      Expand-To $zip $dir 1
      Write-Output "Program files: ready ($ref)"
    }

    # 3) Node.js 24 and PowerShell 7: use what this PC has, otherwise put them in .tools
    $node = Get-Tool 'node' (Join-Path $dir '.tools\node\node.exe') '^v24\.'
    if (-not $node) {
      $base = 'https://nodejs.org/dist/latest-v24.x'; $sums = Join-Path $tmp 'node.sums'
      Get-Web "$base/SHASUMS256.txt" $sums
      if ((Get-Content $sums -Raw) -notmatch "(node-v24\.[\d.]+-win-$arch\.zip)") { throw 'Node.js 24 download not found' }
      Install-Tool $base $Matches[1] 'SHASUMS256.txt' (Join-Path $dir '.tools\node') 1
      $node = Join-Path $dir '.tools\node\node.exe'
    }
    Write-Output "Node.js: $node"
    $pwsh = Get-Tool 'pwsh' (Join-Path $dir '.tools\pwsh\pwsh.exe') 'PowerShell 7\.'
    if (-not $pwsh) {
      $req = [Net.WebRequest]::Create('https://github.com/PowerShell/PowerShell/releases/latest'); $req.AllowAutoRedirect = $false; $req.UserAgent = 'setup'
      $res = $req.GetResponse(); $to = $res.Headers['Location']; $res.Close()
      if ("$to" -notmatch '/tag/v(7\.[\d.]+)$') { throw 'PowerShell 7 download not found' }
      $v = $Matches[1]
      Install-Tool "https://github.com/PowerShell/PowerShell/releases/download/v$v" "PowerShell-$v-win-$arch.zip" 'hashes.sha256' (Join-Path $dir '.tools\pwsh') 0
      $pwsh = Join-Path $dir '.tools\pwsh\pwsh.exe'
    }
    Write-Output "PowerShell: $pwsh"
  } finally { Remove-Item $tmp -Recurse -Force -Confirm:$false -ErrorAction SilentlyContinue }

  # 4) Settings, start at logon, start now, desktop shortcut
  $a = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $dir 'scripts\install.ps1'), '-Name', $name)
  if ($env:IEON_PORT) { $a += @('-Port', $env:IEON_PORT) }
  if ($env:IEON_NO_BROWSER) { $a += '-NoBrowser' }
  $enc = [Console]::OutputEncoding
  try { [Console]::OutputEncoding = New-Object Text.UTF8Encoding $false } catch { } # install.ps1 prints Korean as UTF-8
  try { & $pwsh @a } finally { try { [Console]::OutputEncoding = $enc } catch { } }
  if ($LASTEXITCODE -ne 0) { throw "Ieon setup did not finish (code $LASTEXITCODE). See the lines above." }
  Write-Output "Ieon is ready: http://127.0.0.1:$((Get-Content (Join-Path $dir '.local\s2\server.json') -Raw | ConvertFrom-Json).port)/"
}
