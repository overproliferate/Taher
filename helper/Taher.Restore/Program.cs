using System.Runtime.InteropServices;

namespace Taher.Restore;

internal static class Program
{
    [STAThread]
    private static void Main()
    {
        Taskbar.Show();
    }
}

internal static class Taskbar
{
    private const int SwShow = 5;
    private const uint SpiGetWorkArea = 0x0030;
    private const uint SpiSetWorkArea = 0x002F;
    private const uint SpifSendChange = 0x0002;

    public static void Show()
    {
        ShowClass("Shell_TrayWnd");
        ShowClass("Shell_SecondaryTrayWnd");
        var secondary = IntPtr.Zero;
        while (true)
        {
            secondary = FindWindowEx(IntPtr.Zero, secondary, "Shell_SecondaryTrayWnd", null);
            if (secondary == IntPtr.Zero) break;
            ShowWindow(secondary, SwShow);
        }

        var path = WorkAreaPath();
        if (File.Exists(path))
        {
            try
            {
                var parts = File.ReadAllText(path).Split(',');
                if (parts.Length == 4 &&
                    int.TryParse(parts[0], out var l) &&
                    int.TryParse(parts[1], out var t) &&
                    int.TryParse(parts[2], out var r) &&
                    int.TryParse(parts[3], out var b))
                {
                    var rect = new Rect { Left = l, Top = t, Right = r, Bottom = b };
                    SystemParametersInfo(SpiSetWorkArea, 0, ref rect, SpifSendChange);
                }
            }
            catch
            {
                // Taskbar visibility matters more than the saved work area.
            }
        }
        else
        {
            // Showing the taskbar is the recovery. Without a saved work area,
            // leave the current area alone rather than guessing a full-screen rect.
        }
    }

    private static void ShowClass(string className)
    {
        var hwnd = FindWindow(className, null);
        if (hwnd != IntPtr.Zero) ShowWindow(hwnd, SwShow);
    }

    private static string WorkAreaPath()
    {
        var root = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        return Path.Combine(root, "Taher", "workarea.txt");
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Rect
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr FindWindow(string lpClassName, string? lpWindowName);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr FindWindowEx(IntPtr parent, IntPtr childAfter, string className, string? windowTitle);

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    private static extern bool SystemParametersInfo(uint uiAction, uint uiParam, ref Rect pvParam, uint fWinIni);
}
