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

function Wait-UntilGone($Path) {
  $deadline = (Get-Date).AddSeconds(90)
  while ((Test-Path $Path) -and (Get-Date) -lt $deadline) { Start-Sleep 2 }
  Assert (-not (Test-Path $Path)) 'removing takes the app away'
}

$file = (Resolve-Path (Join-Path $PSScriptRoot '../bucket/unfold-desktop.json')).Path
$manifest = Get-Content $file | ConvertFrom-Json
$windows = $manifest.architecture.'64bit'

if ($With -eq 'installer') {
  $installer = Join-Path ([IO.Path]::GetTempPath()) 'unfold-desktop.exe'
  curl.exe -fsS --retry 3 -o $installer $windows.url.Split('#')[0]
  Assert ((Get-FileHash $installer).Hash -eq $windows.hash) 'the installer has the checksum of the manifest'
  $install = Start-Process $installer -ArgumentList '/S' -PassThru -Wait
  Assert ($install.ExitCode -eq 0) 'the installer ends well'
  $listed = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' | Where-Object DisplayName -Like 'Unfold Desktop*'
  $listed | Format-List DisplayName, DisplayVersion, Publisher
  Assert ($listed.DisplayVersion -eq $manifest.version) 'Windows lists this version'
  $folder = Join-Path $env:LOCALAPPDATA 'Programs\Unfold'
  $app = Join-Path $folder 'Unfold.exe'
  Start-Once $app
  Start-Process (Join-Path $folder 'Uninstall Unfold.exe') -ArgumentList '/S' -Wait
  Wait-UntilGone $app
}

if ($With -eq 'scoop') {
  $setup = Join-Path ([IO.Path]::GetTempPath()) 'get-scoop.ps1'
  curl.exe -fsS --retry 3 -o $setup https://raw.githubusercontent.com/ScoopInstaller/Install/master/install.ps1
  & $setup -RunAsAdmin
  $scoop = Join-Path $env:USERPROFILE 'scoop'
  $env:PATH = "$scoop\shims;$env:PATH"
  scoop install $file
  $app = "$scoop\apps\unfold-desktop\current\Unfold.exe"
  Assert (Test-Path $app) 'Scoop puts the app in its own folder'
  Start-Once $app
  Write-Host "the command answers: $(& "$scoop\shims\orca.exe" --version)"
  scoop uninstall unfold-desktop
  Wait-UntilGone $app
}
