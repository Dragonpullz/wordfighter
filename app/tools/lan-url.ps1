$port = if ($env:WORD_FIGHTER_PORT) { $env:WORD_FIGHTER_PORT } else { "8080" }
$ipconfig = ipconfig | Out-String
$blocks = $ipconfig -split "(?:\r?\n){2,}"
$connected = $blocks | Where-Object {
    $_ -match "IPv4 Address[^:]*:\s*(\d+\.\d+\.\d+\.\d+)" -and
    $_ -match "Default Gateway"
} | Select-Object -First 1
if ($connected -and $connected -match "IPv4 Address[^:]*:\s*(\d+\.\d+\.\d+\.\d+)") {
    Write-Output "http://$($Matches[1]):${port}/"
} else {
    Write-Error "No connected LAN adapter found."
}
