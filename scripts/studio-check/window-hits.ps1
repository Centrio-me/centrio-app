# Windows nonclient hit-test of the test window only. No mouse movement or input injection.
$ErrorActionPreference = 'Stop'
$data = [Console]::In.ReadToEnd() | ConvertFrom-Json
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class CentrioWindowProbe {
    [StructLayout(LayoutKind.Sequential)] public struct Point { public int x, y; }
    [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr hwnd, ref Point p);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] public static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint msg, IntPtr wp, IntPtr lp, uint flags, uint timeout, out IntPtr result);
    public static int Hit(long handle,uint pid,int x,int y) {
        IntPtr hwnd = new IntPtr(handle);
        uint owner;
        GetWindowThreadProcessId(hwnd, out owner);
        if (owner != pid) throw new Exception("Test window owner changed");
        Point p = new Point{x=x,y=y};
        if(!ClientToScreen(hwnd, ref p)) throw new Exception("Missing client area");
        IntPtr result;
        if(SendMessageTimeout(hwnd, 0x84, IntPtr.Zero, new IntPtr((p.x & 65535) | (p.y << 16)), 2, 2000, out result)==IntPtr.Zero)
             throw new Exception("Test window not responding");
        return result.ToInt32();
    }
}
'@
[void][CentrioWindowProbe]::SetThreadDpiAwarenessContext([IntPtr](-4))
foreach ($point in $data.points) {
    [CentrioWindowProbe]::Hit($data.handle,$data.pid,$point.x,$point.y)
}
