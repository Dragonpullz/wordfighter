$ErrorActionPreference = "Stop"
$port = if ($env:WORD_FIGHTER_PORT) { $env:WORD_FIGHTER_PORT } else { "8080" }
$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw "Run this script from an Administrator PowerShell."
}

$ipconfig = ipconfig | Out-String
$blocks = $ipconfig -split "(?:\r?\n){2,}"
$connected = $blocks | Where-Object {
    $_ -match "IPv4 Address[^:]*:\s*(\d+\.\d+\.\d+\.\d+)" -and
    $_ -match "Default Gateway"
} | Select-Object -First 1
if (-not $connected -or $connected -notmatch "IPv4 Address[^:]*:\s*(\d+\.\d+\.\d+\.\d+)") {
    throw "No connected IPv4 LAN adapter with a default gateway was found."
}
$lanIp = $Matches[1]

$wslIp = ((wsl.exe hostname -I) -split "\s+" | Where-Object { $_ -match "^\d+\.\d+\.\d+\.\d+$" } | Select-Object -First 1)
if (-not $wslIp) { throw "No WSL IPv4 address was found." }

netsh interface portproxy delete v4tov4 listenaddress=$lanIp listenport=$port | Out-Null
netsh interface portproxy add v4tov4 listenaddress=$lanIp listenport=$port connectaddress=$wslIp connectport=$port | Out-Null
netsh advfirewall firewall delete rule name="Word Fighter LAN" | Out-Null
netsh advfirewall firewall add rule name="Word Fighter LAN" dir=in action=allow protocol=TCP localport=$port profile=private | Out-Null

Write-Output ""
Write-Output "Word Fighter is available at http://${lanIp}:${port}/"
Write-Output "Forwarding ${lanIp}:${port} -> WSL ${wslIp}:${port}"
Write-Output "Re-run after a WSL restart if the WSL address changes."
