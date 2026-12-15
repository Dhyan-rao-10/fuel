# Installs the Fuel laptop helper for the current Windows user and starts it at every sign-in.
#   Install or update:  powershell -ExecutionPolicy Bypass -File laptop\install.ps1 -Url https://fuel.<you>.workers.dev
#   Remove:             powershell -ExecutionPolicy Bypass -File laptop\install.ps1 -Remove
# Needs Node.js 22 or newer, and Claude Code signed in with your own Claude plan. No admin rights.
param([string]$Url, [switch]$Remove)
$ErrorActionPreference = 'Stop'

$dir = Join-Path $env:LOCALAPPDATA 'FuelLaptop'
$script = Join-Path $dir 'fuel-laptop.mjs'
$configFile = Join-Path $dir 'config.json'
$link = Join-Path ([Environment]::GetFolderPath('Startup')) 'Fuel laptop helper.lnk'

# Stop a running copy.
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
  Where-Object { $_.CommandLine -and $_.CommandLine.Contains($script) } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }

if ($Remove) {
  if (Test-Path $link) { Remove-Item $link }
  if (Test-Path $dir) { Remove-Item $dir -Recurse -Force }
  Write-Output 'Removed. Fuel now uses its other AI providers.'
  return
}

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { throw 'Node.js is not installed. Get it from https://nodejs.org' }

# Keep the address and token from an earlier install when updating.
$old = if (Test-Path $configFile) { Get-Content $configFile -Raw | ConvertFrom-Json }
if (-not $Url) { $Url = $old.url }
if (-not $Url) { throw 'Give your Fuel address: -Url https://fuel.<you>.workers.dev' }

$tokenFile = Join-Path $PSScriptRoot '..\worker\APP_TOKEN.txt'
if (Test-Path $tokenFile) { $token = (Get-Content $tokenFile -Raw).Trim() }
elseif ($old.token) { $token = $old.token }
else {
  $secure = Read-Host 'Paste your app token (the one in the app''s Settings)' -AsSecureString
  $token = [Net.NetworkCredential]::new('', $secure).Password.Trim()
}

New-Item -ItemType Directory -Force $dir | Out-Null
Copy-Item (Join-Path $PSScriptRoot 'fuel-laptop.mjs') $script -Force
[IO.File]::WriteAllText($configFile, (@{ url = $Url; token = $token } | ConvertTo-Json))

# conhost --headless runs it without a window.
$shell = New-Object -ComObject WScript.Shell
$s = $shell.CreateShortcut($link)
$s.TargetPath = Join-Path $env:SystemRoot 'System32\conhost.exe'
$s.Arguments = "--headless `"$node`" `"$script`""
$s.WorkingDirectory = $dir
$s.Description = 'Lets Fuel use Claude Code on this laptop'
$s.Save()
# Started by Windows itself, so it keeps running when the window that installed it closes.
$run = Invoke-CimMethod Win32_Process Create -Arguments @{ CommandLine = "`"$($s.TargetPath)`" $($s.Arguments)"; CurrentDirectory = $dir }
if ($run.ReturnValue -ne 0) { Start-Process $link }
Write-Output "Installed in $dir and running. It starts by itself when you sign in to Windows."
