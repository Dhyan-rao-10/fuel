# Installs the Fuel laptop helper for the current Windows user. A scheduled task starts it within
# two minutes of signing in, and again if it ever stops.
#   Install or update:  powershell -ExecutionPolicy Bypass -File laptop\install.ps1 -Url https://fuel.<you>.workers.dev
#   Remove:             powershell -ExecutionPolicy Bypass -File laptop\install.ps1 -Remove
# Needs Node.js 22 or newer, and Claude Code signed in with your own Claude plan. No admin rights.
param([string]$Url, [switch]$Remove)
$ErrorActionPreference = 'Stop'

# Not in AppData: a packaged app (such as the Claude desktop app) that runs this script gets a private
# copy of AppData, which Task Scheduler can't see.
$dir = Join-Path $env:USERPROFILE '.fuel-laptop'
$script = Join-Path $dir 'fuel-laptop.mjs'
$configFile = Join-Path $dir 'config.json'
$task = 'Fuel laptop helper'

# Stop the task and a running copy.
Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue | Unregister-ScheduledTask -Confirm:$false
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
  Where-Object { $_.CommandLine -and $_.CommandLine.Contains($script) } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }

if ($Remove) {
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

# conhost --headless runs it without a window. The task checks every 2 minutes and does nothing while
# the helper is already running.
$action = New-ScheduledTaskAction -Execute (Join-Path $env:SystemRoot 'System32\conhost.exe') `
  -Argument "--headless `"$node`" `"$script`"" -WorkingDirectory $dir
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Minutes 2)
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive
Register-ScheduledTask -TaskName $task -Action $action -Trigger $trigger -Settings $settings -Principal $principal `
  -Description 'Lets Fuel use Claude Code on this laptop' | Out-Null
Start-ScheduledTask -TaskName $task
Start-Sleep 5
if ((Get-ScheduledTask -TaskName $task).State -ne 'Running') { throw "The helper did not start. See $dir\fuel-laptop.log" }
Write-Output "Installed in $dir and running. It starts by itself when you sign in to Windows."
