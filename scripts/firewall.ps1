# Windows Firewall helper for the game. Without a switch it only reports. Changes need an administrator PowerShell.
#   powershell -ExecutionPolicy Bypass -File scripts\firewall.ps1               show the current rules
#   ... -Allow       let devices on the local network reach the game's port, and nothing else
#   ... -LimitNode   also switch off rules that let ANY address reach ANY Node.js program on this PC
#   ... -Undo        remove the game's rule and switch those rules back on
param([switch]$Allow, [switch]$LimitNode, [switch]$Undo, [int]$Port = 7777)
$ErrorActionPreference = 'Stop'
$ruleName = 'SquadCommand-LAN'
$state = Join-Path $env:ProgramData 'SquadCommand-disabled-rules.txt'

if ($Allow -or $LimitNode -or $Undo) {
  $me = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
  if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { Write-Host 'Open PowerShell with "Run as administrator" to change the firewall.'; exit 1 }
}
function Get-BroadNodeRule {
  Get-NetFirewallApplicationFilter | Where-Object { $_.Program -match '\\node\.exe$' } | ForEach-Object { $_ | Get-NetFirewallRule } |
    Where-Object { $_.Name -ne $ruleName -and $_.Direction -eq 'Inbound' -and $_.Action -eq 'Allow' -and $_.Enabled -eq 'True' -and (($_ | Get-NetFirewallAddressFilter).RemoteAddress -contains 'Any') }
}

if ($Undo) {
  Get-NetFirewallRule -Name $ruleName -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  if (Test-Path $state) { Get-Content $state | Where-Object { $_ } | ForEach-Object { Get-NetFirewallRule -Name $_ -ErrorAction SilentlyContinue | Enable-NetFirewallRule }; Remove-Item $state }
}
if ($Allow -or $LimitNode) {
  Get-NetFirewallRule -Name $ruleName -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  New-NetFirewallRule -Name $ruleName -DisplayName "Squad Command (local network only, TCP $Port)" -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Port -RemoteAddress LocalSubnet -Profile Any | Out-Null
}
if ($LimitNode) {
  $broad = @(Get-BroadNodeRule); if ($broad.Count) { $broad | ForEach-Object { $_.Name } | Out-File $state -Append -Encoding utf8; $broad | Disable-NetFirewallRule }
}

Write-Host "`nNetwork:"; Get-NetConnectionProfile | ForEach-Object { Write-Host "  $($_.Name) on $($_.InterfaceAlias): $($_.NetworkCategory)" }
$own = Get-NetFirewallRule -Name $ruleName -ErrorAction SilentlyContinue
Write-Host "`nGame rule: $(if ($own) { $own.DisplayName } else { 'none' })"
$broad = @(Get-BroadNodeRule)
Write-Host "`nRules letting any address reach any Node.js program: $($broad.Count)"
$broad | ForEach-Object { Write-Host "  $($_.DisplayName) [$($_.Profile)] $(($_ | Get-NetFirewallPortFilter).Protocol)" }
if ($broad.Count) { Write-Host '  The game itself only answers your local network, but other Node.js programs may not be as strict. -LimitNode switches these off.' }
