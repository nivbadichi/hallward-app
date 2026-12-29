param([string]$what, [int]$browser)
$kids = @(Get-CimInstance Win32_Process -Filter "ParentProcessId=$browser")
if ($what -eq 'renderer') { $some = @($kids | Where-Object { $_.CommandLine -match '--type=renderer' }); foreach ($p in $some) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }; "ended $($some.Count) page processes" }
elseif ($what -eq 'gpu') { $some = @($kids | Where-Object { $_.CommandLine -match '--type=gpu-process' }); foreach ($p in $some) { Stop-Process -Id $p.ProcessId -Force }; "ended $($some.Count) gpu processes" }
elseif ($what -eq 'network') { $some = @($kids | Where-Object { $_.CommandLine -match 'network.mojom.NetworkService' }); foreach ($p in $some) { Stop-Process -Id $p.ProcessId -Force }; "ended $($some.Count) network processes" }
elseif ($what -eq 'browser') { Stop-Process -Id $browser -Force; 'ended the browser' }
elseif ($what -eq 'freeze') {
  Add-Type -Namespace N -Name P -MemberDefinition '[DllImport("ntdll.dll")] public static extern int NtSuspendProcess(IntPtr h);'
  $p = Get-Process -Id $browser; $r = [N.P]::NtSuspendProcess($p.Handle); "frozen, code $r"
}
