<#
이어온 PC 설치(한 번만). 이 파일을 실행하면 나머지는 웹 화면에서 한다(설계 WEB_FIRST W6).
  pwsh scripts/install.ps1              설치·업데이트: 부품 설치, 설정 준비(토큰은 내부 생성), 로그온 시 자동 시작 등록, 지금 시작, 브라우저 열기
  pwsh scripts/install.ps1 -Uninstall   자동 시작·바로 가기 제거, 이어온 서버 종료(설정·대화 기록은 남김)
  pwsh scripts/install.ps1 -DryRun      바꿀 내용만 보여 주고 아무것도 바꾸지 않음
  pwsh scripts/install.ps1 -AiOff       처음 설치할 때 AI 응답을 꺼 둔 채로 만들기(나중에 웹 화면에서 켬)
AI 응답은 켠 채로 시작한다(규칙 점검 5). Codex 대화 허용·허브 연결·봇 토큰은 모두 웹 화면에서 한다. 포트는 28760부터 비어 있는 것을 고르고, 이미 설치돼 있으면 쓰던 포트 그대로다.
받기부터 한 번에 하려면 scripts/setup.ps1(한 줄 설치)을 쓴다.
#>
param([switch]$Uninstall, [switch]$DryRun, [switch]$NoBrowser, [switch]$AiOff, [int]$Port, [ValidatePattern('^[A-Za-z0-9._-]{1,40}$')][string]$Name = 'ieon-gateway')
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Local = Join-Path $Root '.local'
$Run = Join-Path $Local 'run'
$Task = $Name
# 설치 폴더 안에 받아 둔 Node·PowerShell이 있으면 그것을 먼저 쓴다(scripts/setup.ps1이 이 PC에 없을 때만 받음)
$Tools = @('node', 'pwsh') | ForEach-Object { Join-Path $Root ".tools\$_" } | Where-Object { Test-Path $_ }
if ($Tools) { $env:PATH = (@($Tools) + $env:PATH) -join ';' }
$ServerJson = Join-Path $Local 's2\server.json'
function Test-Free([int]$P) { -not (Get-NetTCPConnection -State Listen -LocalPort $P -ErrorAction SilentlyContinue) }
if (Test-Path $ServerJson) { $Port = (Get-Content $ServerJson -Raw | ConvertFrom-Json).port ?? 28760 }
elseif (-not $Port) { $Port = 28760..28950 | Where-Object { $_ % 10 -eq 0 -and (Test-Free $_) -and (Test-Free ($_ + 2)) } | Select-Object -First 1 }
$Url = "http://127.0.0.1:$Port/"
$Label = $Name -eq 'ieon-gateway' ? '이어온' : "이어온 ($Name)"
$Vbs = Join-Path $Run 'start-hidden.vbs'
$Startup = Join-Path ([Environment]::GetFolderPath('Startup')) "$Name.lnk" # 예약 작업을 만들 수 없는 PC에서만 쓴다
$Desktop = [Environment]::GetFolderPath('Desktop')
$Shortcut = Join-Path $Desktop "$Label.url"
# U7(UD5): Edge가 있으면 바로 가기를 Edge 앱 창(자기 창·작업 표시줄 아이콘)으로 연다. 없으면 지금처럼 브라우저 탭(.url).
$AppLink = Join-Path $Desktop "$Label.lnk"
$Edge = @(${env:ProgramFiles(x86)}, $env:ProgramFiles) | Where-Object { $_ } | ForEach-Object { Join-Path $_ 'Microsoft\Edge\Application\msedge.exe' } |
  Where-Object { Test-Path $_ } | Select-Object -First 1

function Step([string]$Text) { Write-Output "· $Text" }
function Test-Up { try { (Invoke-WebRequest -Uri ($Url + 'health') -TimeoutSec 2 -UseBasicParsing).StatusCode -eq 200 } catch { $false } }
function Stop-Ieon {
  # 이어온 서버(이 포트를 연 node, 명령줄에 server.mjs)만 끈다. 서버가 띄운 연결부·메신저는 부모가 사라지면 5초 안에 스스로 끝난다.
  $pids = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique
  foreach ($p in $pids) {
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$p" -ErrorAction SilentlyContinue
    if ($proc -and $proc.Name -eq 'node.exe' -and $proc.CommandLine -match 'server\.mjs') { Stop-Process -Id $p -Confirm:$false -ErrorAction SilentlyContinue }
  }
}

if ($Uninstall) {
  if ($DryRun) { Step "자동 시작 '$Task' 제거, 바로 가기 제거, 서버 종료(설정·기록 유지)"; return }
  Unregister-ScheduledTask -TaskName $Task -Confirm:$false -ErrorAction SilentlyContinue
  Remove-Item $Startup -ErrorAction SilentlyContinue -Confirm:$false
  Remove-Item $Shortcut -ErrorAction SilentlyContinue -Confirm:$false
  Remove-Item $AppLink -ErrorAction SilentlyContinue -Confirm:$false
  Stop-Ieon
  Write-Output '이어온 자동 시작을 없앴습니다. 설정과 대화 기록(.local)은 남겨 두었습니다.'
  return
}

# 1) Node.js 24
$node = (Get-Command node -ErrorAction SilentlyContinue)?.Source
$ver = if ($node) { node --version } else { '' }
if ($ver -notlike 'v24.*') {
  Write-Output "Node.js 24가 필요합니다(지금: $(if ($ver) { $ver } else { '없음' })). nodejs.org에서 24를 설치한 뒤 이 설치를 다시 실행하거나, scripts/setup.ps1로 설치하세요(Node까지 알아서 준비)."
  exit 1
}
Step "Node.js $ver"

# 2) 부품
$deps = "$(node (Join-Path $Root 'scripts\deps-check.mjs') $Root)".Trim()
if ($deps -eq 'ok') { Step '부품 최신' }
elseif ($DryRun) { Step '부품 설치(npm ci) 필요' }
else {
  # 실행 중인 서버가 부품 파일을 잡고 있으면 교체가 실패하므로 먼저 끈다(연결부·메신저는 부모가 사라지면 5초 안에 끝난다).
  if (Test-Up) { Step '부품을 바꾸려고 서버를 잠시 끕니다'; Stop-Ieon; Start-Sleep -Seconds 6 }
  Step '부품 설치 중(npm ci)…'
  Push-Location $Root; try { npm.cmd ci --no-audit --no-fund | Out-Null; $npmCode = $LASTEXITCODE } finally { Pop-Location }
  if ($npmCode -ne 0) { Write-Output '부품 설치에 실패했습니다. 인터넷 연결을 확인하고 이 설치를 다시 실행하세요.'; exit 1 }
}

# 3) 설정 준비(처음이면 만들고, 있으면 필요한 것만 보탬. 토큰은 내부 생성, 값은 출력하지 않음)
if ($DryRun) { Step '설정 준비(.local): 서버·연결부·메신저 설정, 내부 토큰, 웹 입력용 봇 토큰 파일' }
else { $initArgs = @('--web-first', $Root, "--port=$Port"); if ($AiOff) { $initArgs += '--ai-off' }; Step (node (Join-Path $Root 'scripts\ieon-init.mjs') @initArgs) }

# 4) 로그온 시 창 없이 서버 시작(서버가 연결부·메신저를 함께 띄운다)
New-Item -ItemType Directory -Force $Run | Out-Null
# 서버 실행은 .cmd 파일에 두고, VBS는 그 파일을 창 없이 실행만 한다(경로에 빈칸이 있어도 되게 따옴표를 문자로 붙인다).
$CmdFile = Join-Path $Run 'start-server.cmd'
$pathLine = if ($Tools) { "set `"PATH=$($Tools -join ';');%PATH%`"`r`n" } else { '' }
$cmdText = "@echo off`r`n${pathLine}cd /d `"$Root`"`r`nnode src\pilot\server.mjs .local\s2\server.json 2>> .local\run\server.log`r`n"
$q = '"'
$vbsText = 'CreateObject("WScript.Shell").Run ' + $q + $q + $q + $CmdFile + $q + $q + $q + ', 0, False'
if ($DryRun) { Step "자동 시작 등록: 작업 '$Task'(로그온할 때, 창 없음)"; Step ("바로 가기: " + ($(if ($Edge) { "$AppLink (Edge 앱 창)" } else { "$Shortcut (브라우저 탭)" }))); return }
Set-Content -Path $CmdFile -Value $cmdText -Encoding oem -NoNewline
Set-Content -Path $Vbs -Value $vbsText -Encoding unicode
$action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument """$Vbs"""
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero)
$byTask = $true
try { Register-ScheduledTask -TaskName $Task -Action $action -Trigger $trigger -Settings $settings -Description "이어온 서버(127.0.0.1:$Port)" -Force -ErrorAction Stop | Out-Null; Step "자동 시작 등록: 작업 '$Task'" }
catch {
  # 회사 PC처럼 예약 작업이 막혀 있으면 시작프로그램 폴더로
  $byTask = $false; $s = (New-Object -ComObject WScript.Shell).CreateShortcut($Startup); $s.TargetPath = 'wscript.exe'; $s.Arguments = '"' + $Vbs + '"'; $s.Save()
  Step "자동 시작 등록: 시작프로그램 '$Name'"
}

# 5) 지금 시작(이미 떠 있으면 다시 시작해 새 설정을 읽게 함)
if (Test-Up) { Stop-Ieon; Start-Sleep -Seconds 2 }
if ($byTask) { Start-ScheduledTask -TaskName $Task } else { Start-Process wscript.exe -ArgumentList ('"' + $Vbs + '"') }
# 2026-11-14: 이 PC에서 서버가 뜨는 데 1분 넘게 걸린 적이 있어(10초 대기로는 "시작되지 않았습니다"로 잘못 알림) 최대 2분까지 기다린다.
$ok = $false; foreach ($i in 1..240) { Start-Sleep -Milliseconds 500; if (Test-Up) { $ok = $true; break } }
if (-not $ok) { Write-Output "서버가 시작되지 않았습니다. $Run\server.log 를 확인하세요."; exit 1 }
# 실제 AI 응답 상태를 그대로 알린다(처음 설치는 꺼짐, 운영 중 켜 둔 PC는 켜짐 그대로 — 설치가 바꾸지 않음).
$liveOn = $false; try { $liveOn = (Get-Content (Join-Path $Local 's2\connector.json') -Raw | ConvertFrom-Json).live -eq $true } catch { $liveOn = $false }
Step ("서버 시작됨(AI 응답 " + $(if ($liveOn) { '켜짐' } else { '꺼짐 — 처음 질문할 때 켤지 물어봐요' }) + ')')

# 이 PC에 이미 있는 로그인을 그대로 쓴다. 있는지만 보고 내용은 읽지 않는다
$codexHome = $env:CODEX_HOME ? $env:CODEX_HOME : (Join-Path $HOME '.codex')
Step ('Codex 로그인: ' + ((Test-Path (Join-Path $codexHome 'auth.json')) ? '찾음(그대로 씀)' : '없음 — 이어온 화면 설정 → 계정에서 한 번'))
Step ('Claude 로그인: ' + ((Test-Path (Join-Path $HOME '.claude\.credentials.json')) ? '찾음(그대로 씀)' : '없음 — 쓰려면 이어온 화면 설정 → 계정에서 한 번'))

# 6) 바로 가기와 브라우저
# 바로 가기에 이어온 아이콘을 붙인다(브라우저 기본 아이콘 대신)
$Icon = Join-Path $Root 'src\pilot\web\ieon.ico'
if ($Edge) {
  $lnk = (New-Object -ComObject WScript.Shell).CreateShortcut($AppLink)
  $lnk.TargetPath = $Edge; $lnk.Arguments = "--app=$Url"; $lnk.IconLocation = "$Icon,0"; $lnk.Description = '이어온'
  $lnk.Save()
  Remove-Item $Shortcut -ErrorAction SilentlyContinue -Confirm:$false  # 예전 브라우저 탭 바로 가기는 지운다(바탕화면에 둘이 생기지 않게)
  Step '바로 가기: 바탕화면 이어온(Edge 앱 창)'
} else {
  Set-Content -Path $Shortcut -Value "[InternetShortcut]`r`nURL=$Url`r`nIconFile=$Icon`r`nIconIndex=0`r`n" -Encoding ascii
  Step '바로 가기: 바탕화면 이어온(브라우저 탭 — Edge가 없음)'
}
if (-not $NoBrowser) { if ($Edge) { Start-Process $Edge "--app=$Url" } else { Start-Process $Url } }
Write-Output "설치를 마쳤습니다. 바탕화면의 '$Label'을 열면 됩니다($Url). 가장 최근 Codex 대화가 저절로 연결되고, 나머지는 화면의 '설정'(톱니)에서 바꿀 수 있습니다."