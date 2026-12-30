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

function Show-Diagnosis($Folder) {
  $app = Join-Path $Folder 'Unfold.exe'
  $cli = Join-Path $Folder 'resources\app.asar.unpacked\out\cli\index.js'
  $stock = Join-Path ([IO.Path]::GetTempPath()) 'stock-electron'
  if (-not (Test-Path $stock)) {
    curl.exe -fsSL --retry 3 -o "$stock.zip" https://github.com/electron/electron/releases/download/v45.8.2/electron-v45.8.2-win32-x64.zip
    Expand-Archive "$stock.zip" $stock
  }
  $env:ELECTRON_RUN_AS_NODE = '1'
  foreach ($program in $app, "$stock\electron.exe") {
    foreach ($arguments in @('-p', 'process.versions.electron'), @($cli, '--version')) {
      $answer = & $program @arguments 2>&1 | Out-String
      Write-Host "diagnosis: $program $arguments ends with $LASTEXITCODE and answers: $answer"
    }
  }
  Remove-Item Env:ELECTRON_RUN_AS_NODE
  Start-Sleep 5
  Get-WinEvent -FilterHashtable @{ LogName = 'Application'; Id = 1000, 1001 } -MaxEvents 6 -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "diagnosis: $($_.Message)" }
}

function Test-Command($Command, $Version) {
  $answer = & $Command --version 2>&1 | Out-String
  Write-Host "$Command ends with $LASTEXITCODE and answers: $answer"
  $file = Join-Path ([IO.Path]::GetTempPath()) 'unfold-command.txt'
  $run = Start-Process $Command -ArgumentList '--version' -NoNewWindow -Wait -PassThru -RedirectStandardOutput $file
  Write-Host "Into a file it ends with $($run.ExitCode) and answers: $(Get-Content $file -Raw)"
  Assert ($answer.Trim() -eq $Version) 'the command says its version'
}

function Wait-UntilGone($Path) {
  $deadline = (Get-Date).AddSeconds(90)
  while ((Test-Path $Path) -and (Get-Date) -lt $deadline) { Start-Sleep 2 }
  Assert (-not (Test-Path $Path)) 'removing takes the app away'
}

$file = (Resolve-Path (Join-Path $PSScriptRoot '../bucket/unfold-desktop.json')).Path
$manifest = Get-Content $file | ConvertFrom-Json
$windows = $manifest.architecture.'64bit'
$version = $manifest.version.Split('-')[0]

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
  Show-Diagnosis $folder
  Test-Command (Join-Path $folder 'resources\bin\orca.exe') $version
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
  Test-Command "$scoop\shims\orca.exe" $version
  scoop uninstall unfold-desktop
  Wait-UntilGone $app
}
