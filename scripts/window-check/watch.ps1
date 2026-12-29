# Every scenario, with the shell's list for Alt+Tab and the list of windows read all the while and again after it. GitHub's machine only.
if ($env:GITHUB_ACTIONS -ne 'true') { throw 'only on GitHub' }
. "$PSScriptRoot\views.ps1"
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type 'using System; using System.Runtime.InteropServices; public static class K { [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e); }'
$out = "$env:RUNNER_TEMP\pictures"; New-Item -ItemType Directory -Force $out | Out-Null
function Shot($name) {
  # Alt held, Tab pressed once: the real switcher, then Escape so that nothing changes place.
  $z = [UIntPtr]::Zero; [K]::keybd_event(0x12,0,0,$z); [K]::keybd_event(9,0,0,$z); [K]::keybd_event(9,0,2,$z); Start-Sleep -Milliseconds 900
  try { $b = [System.Windows.Forms.SystemInformation]::VirtualScreen; $m = New-Object System.Drawing.Bitmap $b.Width, $b.Height; $g = [System.Drawing.Graphics]::FromImage($m); $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $m.Size); $m.Save("$out\$name.png"); $g.Dispose(); $m.Dispose() } catch { "  picture $name failed: $($_.Exception.Message)" }
  [K]::keybd_event(0x1B,0,0,$z); [K]::keybd_event(0x1B,0,2,$z); [K]::keybd_event(0x12,0,2,$z); Start-Sleep -Milliseconds 300
}
function Key($v) { "$($v.hwnd)" }
function Say($v) { "$(if($v.inSwitcher){'IN-SWITCHER'}else{'not-in-switcher'}) alive=$($v.alive) visible=$($v.visible) class=$($v.cls) title='$($v.title)' app=$($v.app)" }
"windows $([Environment]::OSVersion.Version) build $((Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion').CurrentBuild), session $((Get-Process -Id $PID).SessionId), interactive $([Environment]::UserInteractive), explorer in session: $(@(Get-Process explorer -EA SilentlyContinue | ForEach-Object SessionId) -join ',')"
$ok = $false
try { $first = [Views]::Shell(); $ok = $true; "the shell answers: $($first.Count) views"; $first | ForEach-Object { "  $(Say $_)" } } catch { "THE SHELL DOES NOT ANSWER: $($_.Exception.Message)" }
if (-not $ok) { exit 4 }
# The control: a plain window must be seen, and must be gone after it closes.
$cmd = "Add-Type -A System.Windows.Forms; `$f=New-Object Windows.Forms.Form; `$f.Text='CONTROL-WINDOW'; `$t=New-Object Windows.Forms.Timer; `$t.Interval=9000; `$t.Add_Tick({`$f.Close()}); `$t.Start(); [void]`$f.ShowDialog()"
$c = Start-Process powershell -ArgumentList '-NoProfile', '-EncodedCommand', ([Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($cmd))) -PassThru
Start-Sleep 5; $seen = @([Views]::Shell() | Where-Object { $_.title -eq 'CONTROL-WINDOW' -and $_.inSwitcher }).Count; Shot 'control'
$c.WaitForExit(20000) | Out-Null; Start-Sleep 2; $after = @([Views]::Shell() | Where-Object { $_.title -eq 'CONTROL-WINDOW' -or -not $_.alive }).Count
"CONTROL seen in the switcher: $seen, left after closing: $after"
if ($seen -ne 1) { 'THE CONTROL WAS NOT SEEN: nothing below proves anything'; exit 5 }
# On this throwaway machine only: Alt+Tab draws the tabs too, as it does on many computers, so that the pictures can show them.
Set-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced' MultiTaskingAltTabFilter 0 -Type DWord
$node = (Get-Command node).Source
foreach ($way in 'after','before') { $bad = 0
foreach ($s in 'plain','popups','selfpopup','dialogs','hang','stop','many','killed') {
  $before = @{}; [Views]::Shell() | ForEach-Object { $before[(Key $_)] = 1 }; $wins = @{}; [Views]::Windows() | ForEach-Object { $wins[(Key $_)] = 1 }
  $log = "$env:RUNNER_TEMP\$s.txt"; $title = "WC-$way-$s"
  $p = Start-Process $node -ArgumentList "`"$PSScriptRoot\look.js`"", $s, $title, $way -PassThru -WindowStyle Hidden -RedirectStandardOutput $log -RedirectStandardError "$log.err"
  $views = @{}; $shown = @{}; $n = 0; $end = (Get-Date).AddSeconds(150)
  while (-not $p.HasExited -and (Get-Date) -lt $end) { $n++
    [Views]::Shell() | Where-Object { -not $before[(Key $_)] } | ForEach-Object { $views[(Say $_)] = 1 + $views[(Say $_)] }
    [Views]::Windows() | Where-Object { -not $wins[(Key $_)] -and $_.visible } | ForEach-Object { $k = "class=$($_.cls) title='$($_.title)'"; $shown[$k] = 1 + $shown[$k] }
    if ($n -eq 25) { Shot "$way-$s-during" }
    Start-Sleep -Milliseconds 60 }
  if (-not $p.HasExited) { $p.Kill(); '  did not end in time' }
  Start-Sleep 6
  $left = @([Views]::Shell() | Where-Object { -not $before[(Key $_)] }); Shot "$way-$s-after"
  $procs = @(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'hw-check-' -and $_.Name -match 'chrome|msedge' }).Count
  "== $way $s ($n readings): $(Get-Content $log, "$log.err" -EA SilentlyContinue)"
  "  entries of the shell while it ran: $($views.Count)"; $views.GetEnumerator() | ForEach-Object { "    $($_.Value)x $($_.Key)" }
  "  visible windows while it ran: $($shown.Count)"; $shown.GetEnumerator() | ForEach-Object { "    $($_.Value)x $($_.Key)" }
  "  entries left after it: $($left.Count), browser processes left: $procs"; $left | ForEach-Object { "    $(Say $_)" }
  if ($views.Count -or $left.Count -or $shown.Count) { $bad++ }
}
"SCENARIOS WITH ANY ENTRY OR VISIBLE WINDOW, $way the fix: $bad" }
