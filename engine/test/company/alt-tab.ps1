# What Windows itself holds for Alt+Tab: the shell's own list of application views, not a list of windows.
# A window that has ended can stay in it, and EnumWindows never shows that. Reads only.
# Undocumented interfaces of Windows; when they do not answer the script fails, and the test says so. One line for each entry: window, class, title.
Add-Type @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
[ComImport, Guid("6D5140C1-7436-11CE-8034-00AA006009FA"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IServiceProvider10 { [return: MarshalAs(UnmanagedType.IUnknown)] object QueryService(ref Guid service, ref Guid riid); }
[ComImport, Guid("92CA9DCD-5622-4BBA-A805-5E9F541BD8C9"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IObjectArray { void GetCount(out int n); void GetAt(int i, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out object o); }
[ComImport, Guid("372E1D3B-38D3-42E4-A15B-8AB2B178F513"), InterfaceType(ComInterfaceType.InterfaceIsIInspectable)]
public interface IApplicationView {
 [PreserveSig] int SetFocus(); [PreserveSig] int SwitchTo(); [PreserveSig] int TryInvokeBack(IntPtr a); [PreserveSig] int GetThumbnailWindow(out IntPtr h); [PreserveSig] int GetMonitor(out IntPtr m);
 [PreserveSig] int GetVisibility(out int v); [PreserveSig] int SetCloak(int a, int b); [PreserveSig] int GetPosition(ref Guid g, out IntPtr p); [PreserveSig] int SetPosition(ref IntPtr p); [PreserveSig] int InsertAfterWindow(IntPtr h);
 [PreserveSig] int GetExtendedFramePosition(IntPtr r); [PreserveSig] int GetAppUserModelId([MarshalAs(UnmanagedType.LPWStr)] out string id); [PreserveSig] int SetAppUserModelId([MarshalAs(UnmanagedType.LPWStr)] string id); [PreserveSig] int IsEqualByAppUserModelId([MarshalAs(UnmanagedType.LPWStr)] string id, out int r);
 [PreserveSig] int GetViewState(out uint s); [PreserveSig] int SetViewState(uint s); [PreserveSig] int GetNeediness(out int n); [PreserveSig] int GetLastActivationTimestamp(out ulong t); [PreserveSig] int SetLastActivationTimestamp(ulong t);
 [PreserveSig] int GetVirtualDesktopId(out Guid g); [PreserveSig] int SetVirtualDesktopId(ref Guid g); [PreserveSig] int GetShowInSwitchers(out int s); }
[ComImport, Guid("1841C6D7-4F9D-42C0-AF41-8747538F10E5"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IApplicationViewCollection { [PreserveSig] int GetViews(out IObjectArray a); [PreserveSig] int GetViewsByZOrder(out IObjectArray a); }
public class View { public long hwnd; public string title; public string cls; public string app; public bool alive; public bool visible; public bool inSwitcher; public uint pid; }
public static class Views {
 [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h); [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h); [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
 [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n); [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);

 static View Of(IntPtr h){ var v=new View{hwnd=h.ToInt64(),alive=IsWindow(h),visible=IsWindowVisible(h)}; var s=new StringBuilder(300); GetWindowText(h,s,300); v.title=s.ToString(); var c=new StringBuilder(100); GetClassName(h,c,100); v.cls=c.ToString(); GetWindowThreadProcessId(h,out v.pid); return v; }
 public static List<View> Shell(){ var r=new List<View>(); var sh=(IServiceProvider10)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("C2F03A33-21F5-47FA-B4BB-156362A2F239")));
  var g=typeof(IApplicationViewCollection).GUID; var col=(IApplicationViewCollection)sh.QueryService(ref g, ref g); IObjectArray a; Marshal.ThrowExceptionForHR(col.GetViews(out a)); int n; a.GetCount(out n); var iid=typeof(IApplicationView).GUID;
  for(int i=0;i<n;i++){ object o; try{ a.GetAt(i, ref iid, out o); }catch{ continue; } var w=(IApplicationView)o; IntPtr h; w.GetThumbnailWindow(out h); var v=Of(h); int sw; v.inSwitcher = w.GetShowInSwitchers(out sw)==0 && sw!=0; string id; w.GetAppUserModelId(out id); v.app=id; r.Add(v); } return r; } }
'@
[Console]::OutputEncoding = [Text.Encoding]::UTF8
'the shell answers'
[Views]::Shell() | Where-Object { $_.inSwitcher } | ForEach-Object { "$($_.hwnd)|$($_.cls)|$($_.title)" }
