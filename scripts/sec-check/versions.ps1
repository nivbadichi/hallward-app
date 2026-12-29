$ErrorActionPreference = 'SilentlyContinue'
foreach ($p in "$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Mozilla Firefox\firefox.exe") { if (Test-Path $p) { "$(Split-Path $p -Leaf) $((Get-Item $p).VersionInfo.ProductVersion)" } }
"administrator: $(([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole('Administrators'))"
exit 0
