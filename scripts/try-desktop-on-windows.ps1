param([Parameter(Mandatory)] [ValidateSet('installer', 'scoop')] [string] $With)
$ErrorActionPreference = 'Stop'

function Assert($Condition, $Message) {
  if (-not $Condition) { throw "not true: $Message" }
  Write-Host "ok: $Message"
}

function Start-Once($App) {
  node (Join-Path $PSScriptRoot 'try-desktop-app.mjs') --app $App --picture "picture-$With.png"
  Assert ($LASTEXITCODE -eq 0) 'the app starts and stays up'
}

function Test-Command($Command) {
  $answer = & $Command --version 2>&1 | Out-String
  Write-Host "$Command ends with $LASTEXITCODE and answers: $answer"
  $file = Join-Path ([IO.Path]::GetTempPath()) 'unfold-command.txt'
  $run = Start-Process $Command -ArgumentList '--version' -NoNewWindow -Wait -PassThru -RedirectStandardOutput $file
  Write-Host "Into a file it ends with $($run.ExitCode) and answers: $(Get-Content $file -Raw)"
  Assert ($answer.Trim() -match '^\d+\.\d+\.\d+$') 'the command says a version'
}

function Wait-UntilGone($Path) {
  $deadline = (Get-Date).AddSeconds(90)
  while ((Test-Path $Path) -and (Get-Date) -lt $deadline) { Start-Sleep 2 }
  Assert (-not (Test-Path $Path)) 'removing takes the app away'
}

$file = (Resolve-Path (Join-Path $PSScriptRoot '../bucket/unfold-desktop-alpha.json')).Path
$manifest = Get-Content $file | ConvertFrom-Json
$windows = $manifest.architecture.'64bit'

if ($With -eq 'installer') {
  $installer = Join-Path ([IO.Path]::GetTempPath()) 'unfold-desktop-alpha.exe'
  curl.exe -fsSL --proto '=https' --proto-redir '=https' --retry 3 -o $installer $windows.url.Split('#')[0]
  Assert ($LASTEXITCODE -eq 0) 'the GitHub release download completes'
  Assert ((Get-FileHash $installer).Hash -eq $windows.hash) 'the installer has the checksum of the manifest'
  $install = Start-Process $installer -ArgumentList '/S' -PassThru -Wait
  Assert ($install.ExitCode -eq 0) 'the installer ends well'
  $listed = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' | Where-Object DisplayName -Like 'Unfold Desktop*'
  $listed | Format-List DisplayName, DisplayVersion, Publisher
  Assert ($listed.DisplayVersion -eq $manifest.version) 'Windows lists this version'
  $folder = Join-Path $env:LOCALAPPDATA 'Programs\Unfold'
  $app = Join-Path $folder 'Unfold.exe'
  Start-Once $app
  Test-Command (Join-Path $folder 'resources\bin\orca.exe')
  Start-Process (Join-Path $folder 'Uninstall Unfold.exe') -ArgumentList '/S' -Wait
  Wait-UntilGone $app
}

if ($With -eq 'scoop') {
  $setup = Join-Path ([IO.Path]::GetTempPath()) 'get-scoop.ps1'
  curl.exe -fsS --retry 3 -o $setup https://raw.githubusercontent.com/ScoopInstaller/Install/master/install.ps1
  & $setup -RunAsAdmin
  $scoop = Join-Path $env:USERPROFILE 'scoop'
  $env:PATH = "$scoop\shims;$env:PATH"
  $repository = Split-Path $PSScriptRoot
  git -C $repository checkout -q -B development
  scoop bucket add unfold "file:///$($repository.Replace('\', '/'))"
  scoop install unfold-desktop-alpha
  $app = "$scoop\apps\unfold-desktop-alpha\current\Unfold.exe"
  Assert (Test-Path $app) 'Scoop puts the app in its own folder'
  Start-Once $app
  Test-Command "$scoop\shims\orca.exe"
  scoop uninstall unfold-desktop-alpha
  Wait-UntilGone $app
}
