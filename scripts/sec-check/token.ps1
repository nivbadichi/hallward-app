param([int]$browser)
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class T {
  [DllImport("kernel32.dll", SetLastError=true)] static extern IntPtr OpenProcess(uint a, bool i, int p);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool IsProcessInJob(IntPtr p, IntPtr j, out bool r);
  [DllImport("advapi32.dll", SetLastError=true)] static extern bool OpenProcessToken(IntPtr p, uint a, out IntPtr t);
  [DllImport("advapi32.dll", SetLastError=true)] static extern bool GetTokenInformation(IntPtr t, int c, IntPtr b, int l, out int r);
  [DllImport("advapi32.dll")] static extern bool IsTokenRestricted(IntPtr t);
  [DllImport("advapi32.dll")] static extern IntPtr GetSidSubAuthority(IntPtr s, uint n);
  [DllImport("advapi32.dll")] static extern IntPtr GetSidSubAuthorityCount(IntPtr s);
  public static string Look(int pid) {
    IntPtr p = OpenProcess(0x1000, false, pid); if (p == IntPtr.Zero) return "-1 False False";
    IntPtr t; if (!OpenProcessToken(p, 8, out t)) { CloseHandle(p); return "-2 False False"; }
    int n; GetTokenInformation(t, 25, IntPtr.Zero, 0, out n);
    IntPtr b = Marshal.AllocHGlobal(n); GetTokenInformation(t, 25, b, n, out n);
    IntPtr sid = Marshal.ReadIntPtr(b); byte c = Marshal.ReadByte(GetSidSubAuthorityCount(sid));
    int level = Marshal.ReadInt32(GetSidSubAuthority(sid, (uint)(c - 1)));
    bool r = IsTokenRestricted(t); bool j; IsProcessInJob(p, IntPtr.Zero, out j);
    Marshal.FreeHGlobal(b); CloseHandle(t); CloseHandle(p);
    return level + " " + r + " " + j;
  }
}
'@
$out = @(Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -eq $browser -or $_.ParentProcessId -eq $browser } | ForEach-Object {
  $kind = if ($_.CommandLine -match '--type=([a-z-]+)') { $Matches[1] } else { 'browser' }
  if ($_.CommandLine -match '--utility-sub-type=([\w.]+)') { $kind = $Matches[1] }
  $w = [T]::Look($_.ProcessId).Split(' ')
  [pscustomobject]@{ kind = $kind; level = [int]$w[0]; restricted = ($w[1] -eq 'True'); job = ($w[2] -eq 'True'); open = [bool]($_.CommandLine -match '--no-sandbox') }
})
ConvertTo-Json -Compress -InputObject $out
