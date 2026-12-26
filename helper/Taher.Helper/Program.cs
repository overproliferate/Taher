using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Management;
using Microsoft.Win32;
using Windows.Devices.Radios;
using Windows.Media.Control;
using Windows.UI.Notifications;
using Windows.UI.Notifications.Management;

namespace Taher.Helper;

internal static class Program
{
    private static readonly JsonSerializerOptions JsonOpts = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
    private static int _parentPid;
    private static volatile bool _running = true;
    private static volatile bool _altTab;
    private static volatile bool _startOpen;
    private static bool _winDown;
    private static bool _winCombo;
    private static bool _altDown;
    private static IntPtr _hook;
    private static readonly LowLevelKeyboardProc HookProc = OnHook;
    private static readonly object WriteLock = new();
    private static Rect _savedWork;
    private static bool _haveWork;
    private static bool _taskbarHidden;
    private static string _barEdge = "top";
    private static int _barHeight = 86;

    [STAThread]
    private static void Main(string[] args)
    {
        for (var i = 0; i < args.Length - 1; i++)
        {
            if (args[i] == "--parent" && int.TryParse(args[i + 1], out var pid)) _parentPid = pid;
        }

        Console.OutputEncoding = Encoding.UTF8;
        AppDomain.CurrentDomain.ProcessExit += (_, _) => RestoreTaskbar();
        Console.CancelKeyPress += (_, e) => { e.Cancel = true; RestoreTaskbar(); _running = false; };

        // A previous crash can leave the taskbar hidden. Put it back before doing anything else.
        LoadSavedWorkArea();
        RestoreTaskbar();

        var watch = new Thread(WatchParent) { IsBackground = true };
        watch.Start();
        AppBar.EnsureWindow();
        WindowInset.Start();
        var keepHidden = new Thread(KeepTaskbarHidden) { IsBackground = true };
        keepHidden.Start();

        var input = new Thread(ReadCommands) { IsBackground = true };
        input.Start();

        _hook = SetHook(HookProc);
        Emit(new { type = "ready", hook = _hook != IntPtr.Zero });
        NotificationWatch.Start();

        while (_running && GetMessage(out var msg, IntPtr.Zero, 0, 0) > 0)
        {
            TranslateMessage(ref msg);
            DispatchMessage(ref msg);
        }

        if (_hook != IntPtr.Zero) UnhookWindowsHookEx(_hook);
        RestoreTaskbar();
    }

    private static void WatchParent()
    {
        if (_parentPid <= 0) return;
        try
        {
            var parent = Process.GetProcessById(_parentPid);
            parent.WaitForExit();
        }
        catch
        {
            // Parent already gone.
        }
        RestoreTaskbar();
        Environment.Exit(0);
    }

    private static void ReadCommands()
    {
        try
        {
            string? line;
            while (_running && (line = Console.ReadLine()) != null)
            {
                HandleCommand(line);
            }
        }
        catch
        {
            // Stdin closed.
        }
        RestoreTaskbar();
        _running = false;
        PostQuitMessage(0);
    }

    private static void HandleCommand(string line)
    {
        try
        {
            using var doc = JsonDocument.Parse(line);
            var root = doc.RootElement;
            var cmd = root.GetProperty("cmd").GetString() ?? "";
            switch (cmd)
            {
                case "hide-taskbar":
                    HideTaskbar(root.TryGetProperty("bar", out var bar) ? bar.GetString() ?? "top" : "top",
                        root.TryGetProperty("height", out var h) ? h.GetInt32() : 48);
                    Reply(root, new { ok = true, hidden = _taskbarHidden });
                    break;
                case "show-taskbar":
                    RestoreTaskbar();
                    Reply(root, new { ok = true });
                    break;
                case "stats":
                    Reply(root, Stats.Read());
                    break;
                case "wallpaper":
                    Reply(root, new { path = Wallpaper.Path() });
                    break;
                case "windows":
                    Reply(root, new { windows = WindowList.All() });
                    break;
                case "activate":
                    WindowList.Activate(root.GetProperty("hwnd").GetString() ?? "");
                    Reply(root, new { ok = true });
                    break;
                case "volume":
                    if (root.TryGetProperty("value", out var vol)) Audio.SetVolume(vol.GetDouble());
                    Reply(root, new { volume = Audio.GetVolume(), muted = Audio.GetMute() });
                    break;
                case "mute":
                    Audio.SetMute(root.GetProperty("value").GetBoolean());
                    Reply(root, new { volume = Audio.GetVolume(), muted = Audio.GetMute() });
                    break;
                case "brightness":
                    if (root.TryGetProperty("value", out var bri)) Brightness.Set(bri.GetInt32());
                    Reply(root, new { brightness = Brightness.Get() });
                    break;
                case "toggles":
                    Reply(root, QuickToggles.Read());
                    break;
                case "toggle":
                    Reply(root, QuickToggles.Set(
                        root.TryGetProperty("name", out var toggleName) ? toggleName.GetString() ?? "" : "",
                        root.TryGetProperty("value", out var toggleValue) && toggleValue.GetBoolean()));
                    break;
                case "media":
                    Reply(root, Media.Read().GetAwaiter().GetResult());
                    break;
                case "media-control":
                    Media.Control(root.GetProperty("action").GetString() ?? "").GetAwaiter().GetResult();
                    Reply(root, Media.Read().GetAwaiter().GetResult());
                    break;
                case "apps":
                    Reply(root, new { apps = AppIndex.All() });
                    break;
                case "search-index":
                    Reply(root, SearchIndex.Find(root.TryGetProperty("query", out var sq) ? sq.GetString() ?? "" : ""));
                    break;
                case "launch":
                    AppIndex.Launch(root.GetProperty("target").GetString() ?? "");
                    Reply(root, new { ok = true });
                    break;
                case "set-wallpaper":
                    Wallpaper.Set(root.GetProperty("path").GetString() ?? "");
                    Reply(root, new { path = Wallpaper.Path() });
                    break;
                case "open":
                    AppIndex.Launch(root.GetProperty("target").GetString() ?? "");
                    Reply(root, new { ok = true });
                    break;
                case "mode":
                    _altTab = root.TryGetProperty("altTab", out var at) && at.GetBoolean();
                    _startOpen = root.TryGetProperty("start", out var st) && st.GetBoolean();
                    Reply(root, new { ok = true });
                    break;
                case "notification-access":
                    Reply(root, NotificationWatch.Status());
                    break;
                case "notification-request":
                    Reply(root, NotificationWatch.Request());
                    break;
                case "quit":
                    RestoreTaskbar();
                    _running = false;
                    PostQuitMessage(0);
                    break;
                default:
                    Reply(root, new { ok = false, error = "unknown" });
                    break;
            }
        }
        catch (Exception ex)
        {
            Emit(new { type = "error", message = ex.Message });
        }
    }

    private static void Reply(JsonElement root, object payload)
    {
        var id = root.TryGetProperty("id", out var idEl) ? idEl.GetInt32() : 0;
        Emit(new { type = "reply", id, payload });
    }

    private static void Emit(object payload)
    {
        var json = JsonSerializer.Serialize(payload, JsonOpts);
        lock (WriteLock)
        {
            Console.WriteLine(json);
        }
    }

    internal static void EmitNotification(object payload) => Emit(payload);

    private static void HideTaskbar(string bar, int height)
    {
        var tray = FindWindow("Shell_TrayWnd", null);
        var trayVisible = tray != IntPtr.Zero && IsWindowVisible(tray);

        // Only snapshot the work area while the taskbar is actually visible.
        // Saving after a crash would otherwise remember the already-shrunk area.
        if (trayVisible)
        {
            var rect = new Rect();
            if (SystemParametersInfo(SpiGetWorkArea, 0, ref rect, 0))
            {
                _savedWork = rect;
                _haveWork = true;
                SaveWorkArea(rect);
            }
        }
        else if (!_haveWork)
        {
            LoadSavedWorkArea();
        }

        _barEdge = bar == "bottom" ? "bottom" : "top";
        _barHeight = Math.Max(48, height);
        SetTaskbarVisible(false);
        _taskbarHidden = true;

        if (_haveWork)
        {
            var work = _savedWork;
            if (bar == "bottom") work.Bottom = Math.Max(work.Top + 200, work.Bottom - height);
            else work.Top = Math.Min(work.Bottom - 200, work.Top + height);
            SystemParametersInfo(SpiSetWorkArea, 0, ref work, SpifSendChange);
        }
        // Explorer rebuilds the work area from the visible taskbar and registered
        // appbars, and it ignores SPI_SETWORKAREA. Hide the taskbar first, then
        // register the appbar so that rebuild includes Taher's edge.
        AppBar.Reserve(bar, height);
        WindowInset.Edge = _barEdge;
        WindowInset.Height = _barHeight;
        WindowInset.Apply();
    }

    private static void KeepTaskbarHidden()
    {
        while (_running)
        {
            Thread.Sleep(1500);
            if (!_taskbarHidden) continue;
            var tray = FindWindow("Shell_TrayWnd", null);
            if (tray != IntPtr.Zero && IsWindowVisible(tray)) SetTaskbarVisible(false);
            AppBar.Reserve(_barEdge, _barHeight);
            WindowInset.Edge = _barEdge;
            WindowInset.Height = _barHeight;
            WindowInset.Apply();
        }
    }

    private static void RestoreTaskbar()
    {
        WindowInset.Release();
        AppBar.Release();
        SetTaskbarVisible(true);
        _taskbarHidden = false;
        if (!_haveWork) LoadSavedWorkArea();
        if (_haveWork)
        {
            var work = _savedWork;
            SystemParametersInfo(SpiSetWorkArea, 0, ref work, SpifSendChange);
        }
        else
        {
            // No saved area. Showing the taskbar is the important part; ask Windows
            // to refresh the work area from the visible taskbar on the next hide.
            var rect = new Rect();
            SystemParametersInfo(SpiGetWorkArea, 0, ref rect, 0);
        }
        // Maximize only after the work area is back. Doing it earlier would
        // snap the window to the still-reserved edge.
        WindowInset.Remaximize();
    }

    private static void LoadSavedWorkArea()
    {
        try
        {
            var path = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Taher", "workarea.txt");
            if (!File.Exists(path)) return;
            var parts = File.ReadAllText(path).Split(',');
            if (parts.Length == 4 &&
                int.TryParse(parts[0], out var l) &&
                int.TryParse(parts[1], out var t) &&
                int.TryParse(parts[2], out var r) &&
                int.TryParse(parts[3], out var b))
            {
                _savedWork = new Rect { Left = l, Top = t, Right = r, Bottom = b };
                _haveWork = true;
            }
        }
        catch
        {
            // Showing the taskbar still matters if the saved work area cannot be read.
        }
    }

    private static void SetTaskbarVisible(bool visible)
    {
        var cmd = visible ? 5 : 0;
        var tray = FindWindow("Shell_TrayWnd", null);
        if (tray != IntPtr.Zero) ShowWindow(tray, cmd);
        var secondary = IntPtr.Zero;
        while (true)
        {
            secondary = FindWindowEx(IntPtr.Zero, secondary, "Shell_SecondaryTrayWnd", null);
            if (secondary == IntPtr.Zero) break;
            ShowWindow(secondary, cmd);
        }
    }

    private static void SaveWorkArea(Rect rect)
    {
        try
        {
            var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Taher");
            Directory.CreateDirectory(dir);
            File.WriteAllText(Path.Combine(dir, "workarea.txt"), $"{rect.Left},{rect.Top},{rect.Right},{rect.Bottom}");
        }
        catch { }
    }

    private static IntPtr SetHook(LowLevelKeyboardProc proc)
    {
        using var cur = Process.GetCurrentProcess();
        using var mod = cur.MainModule!;
        return SetWindowsHookEx(13, proc, GetModuleHandle(mod.ModuleName), 0);
    }

    private static IntPtr OnHook(int nCode, IntPtr wParam, IntPtr lParam)
    {
            if (nCode >= 0)
            {
            var info = Marshal.PtrToStructure<KbdLlHook>(lParam);
            // Synthetic keys, including the Win down Taher sends for a shortcut,
            // must reach Windows. Swallowing them leaves Win logically held.
            if ((info.flags & 0x10) != 0)
                return CallNextHookEx(_hook, nCode, wParam, lParam);
            var vk = info.vkCode;
            var msg = wParam.ToInt32();
            var down = msg is 0x0100 or 0x0104;
            var up = msg is 0x0101 or 0x0105;

            if (vk is 0x5B or 0x5C)
            {
                if (down)
                {
                    _winDown = true;
                    _winCombo = false;
                    // Hold the Windows key back. Passing the down and then eating the up
                    // leaves Windows thinking Win is still held, so letters become shortcuts.
                    return (IntPtr)1;
                }
                if (up)
                {
                    var open = _winDown && !_winCombo;
                    var combo = _winCombo;
                    _winDown = false;
                    _winCombo = false;
                    if (open)
                    {
                        Emit(new { type = "win" });
                        return (IntPtr)1;
                    }
                    // A combo already sent a synthetic Win down. Send the matching up.
                    if (combo) return CallNextHookEx(_hook, nCode, wParam, lParam);
                    return (IntPtr)1;
                }
            }
            else if (_winDown && down)
            {
                // A missed Win key-up would leave Taher treating later letters as shortcuts.
                // The physical key state is the check, because the hook can miss the release.
                var winHeld = (GetAsyncKeyState(0x5B) & 0x8000) != 0 || (GetAsyncKeyState(0x5C) & 0x8000) != 0;
                if (!winHeld)
                {
                    if (_winCombo) keybd_event(0x5B, 0, 2, UIntPtr.Zero);
                    _winDown = false;
                    _winCombo = false;
                }
                else if (!_winCombo)
                {
                    _winCombo = true;
                    keybd_event(0x5B, 0, 0, UIntPtr.Zero);
                }
            }

            if (vk is 0x12 or 0xA4 or 0xA5)
            {
                if (down) _altDown = true;
                if (up)
                {
                    _altDown = false;
                    if (_altTab)
                    {
                        Emit(new { type = "alt-up" });
                        return (IntPtr)1;
                    }
                }
            }

            if (down && _altDown && vk == 0x09)
            {
                var shift = (GetAsyncKeyState(0x10) & 0x8000) != 0;
                Emit(new { type = "alt-tab", shift });
                return (IntPtr)1;
            }

            if (_altTab && down && vk is >= 0x30 and <= 0x5A)
            {
                var ch = ((char)vk).ToString().ToLowerInvariant();
                Emit(new { type = "alt-key", key = ch });
                return (IntPtr)1;
            }

            if (_altTab && down && vk == 0x08)
            {
                Emit(new { type = "alt-key", key = "backspace" });
                return (IntPtr)1;
            }

            if (_altTab && down && vk == 0x1B)
            {
                Emit(new { type = "alt-cancel" });
                return (IntPtr)1;
            }

            // Ctrl+Alt+Shift+Q emergency quit
            if (down && vk == 0x51 &&
                (GetAsyncKeyState(0x11) & 0x8000) != 0 &&
                (GetAsyncKeyState(0x12) & 0x8000) != 0 &&
                (GetAsyncKeyState(0x10) & 0x8000) != 0)
            {
                Emit(new { type = "emergency-quit" });
                return (IntPtr)1;
            }
        }
        return CallNextHookEx(_hook, nCode, wParam, lParam);
    }

    private delegate IntPtr LowLevelKeyboardProc(int nCode, IntPtr wParam, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)]
    private struct KbdLlHook
    {
        public uint vkCode;
        public uint scanCode;
        public uint flags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Rect
    {
        public int Left, Top, Right, Bottom;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Msg
    {
        public IntPtr hwnd;
        public uint message;
        public IntPtr wParam;
        public IntPtr lParam;
        public uint time;
        public int ptX;
        public int ptY;
    }

    private const uint SpiGetWorkArea = 0x0030;
    private const uint SpiSetWorkArea = 0x002F;
    private const uint SpifSendChange = 0x0002;

    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern IntPtr FindWindow(string lpClassName, string? lpWindowName);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern IntPtr FindWindowEx(IntPtr parent, IntPtr childAfter, string className, string? windowTitle);
    [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern bool SystemParametersInfo(uint uiAction, uint uiParam, ref Rect pvParam, uint fWinIni);
    [DllImport("user32.dll")] private static extern IntPtr SetWindowsHookEx(int idHook, LowLevelKeyboardProc lpfn, IntPtr hMod, uint dwThreadId);
    [DllImport("user32.dll")] private static extern bool UnhookWindowsHookEx(IntPtr hhk);
    [DllImport("user32.dll")] private static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int vKey);
    [DllImport("user32.dll")] private static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] private static extern IntPtr GetModuleHandle(string lpModuleName);
    [DllImport("user32.dll")] private static extern int GetMessage(out Msg lpMsg, IntPtr hWnd, uint min, uint max);
    [DllImport("user32.dll")] private static extern bool TranslateMessage(ref Msg lpMsg);
    [DllImport("user32.dll")] private static extern IntPtr DispatchMessage(ref Msg lpMsg);
    [DllImport("user32.dll")] private static extern void PostQuitMessage(int nExitCode);
}

internal static class Stats
{
    private static ulong _prevIdle, _prevKernel, _prevUser;
    private static long _prevRx, _prevTx;
    private static DateTime _prevNet = DateTime.MinValue;

    public static object Read()
    {
        GetSystemTimes(out var idle, out var kernel, out var user);
        var idleTicks = ToU(idle);
        var kernelTicks = ToU(kernel);
        var userTicks = ToU(user);
        double cpu = 0;
        if (_prevKernel != 0)
        {
            var idleDelta = idleTicks - _prevIdle;
            var total = (kernelTicks - _prevKernel) + (userTicks - _prevUser);
            if (total > 0) cpu = Math.Clamp(100.0 * (1.0 - (double)idleDelta / total), 0, 100);
        }
        _prevIdle = idleTicks; _prevKernel = kernelTicks; _prevUser = userTicks;

        var mem = new MemoryStatus { Length = (uint)Marshal.SizeOf<MemoryStatus>() };
        GlobalMemoryStatusEx(ref mem);

        var power = new SystemPowerStatus();
        GetSystemPowerStatus(ref power);

        var drives = DriveInfo.GetDrives()
            .Where(d => d.IsReady && d.DriveType == DriveType.Fixed)
            .Select(d => new
            {
                name = d.Name,
                freeGb = Math.Round(d.AvailableFreeSpace / 1024d / 1024d / 1024d, 1),
                totalGb = Math.Round(d.TotalSize / 1024d / 1024d / 1024d, 1)
            }).ToArray();

        var nics = System.Net.NetworkInformation.NetworkInterface.GetAllNetworkInterfaces()
            .Where(n => n.OperationalStatus == System.Net.NetworkInformation.OperationalStatus.Up &&
                        n.NetworkInterfaceType != System.Net.NetworkInformation.NetworkInterfaceType.Loopback)
            .ToArray();
        var up = nics.Length > 0;
        long rx = 0, tx = 0;
        foreach (var nic in nics)
        {
            try
            {
                var s = nic.GetIPStatistics();
                rx += s.BytesReceived;
                tx += s.BytesSent;
            }
            catch { }
        }
        double netDown = 0, netUp = 0;
        var now = DateTime.UtcNow;
        if (_prevNet != DateTime.MinValue)
        {
            var seconds = Math.Max(0.2, (now - _prevNet).TotalSeconds);
            netDown = Math.Max(0, (rx - _prevRx) / seconds / 1024d / 1024d);
            netUp = Math.Max(0, (tx - _prevTx) / seconds / 1024d / 1024d);
        }
        _prevRx = rx;
        _prevTx = tx;
        _prevNet = now;

        return new
        {
            cpu = Math.Round(cpu, 0),
            memory = mem.MemoryLoad,
            memoryUsedGb = Math.Round((mem.TotalPhys - mem.AvailPhys) / 1024d / 1024d / 1024d, 1),
            memoryTotalGb = Math.Round(mem.TotalPhys / 1024d / 1024d / 1024d, 1),
            battery = power.BatteryLifePercent == 255 ? (int?)null : power.BatteryLifePercent,
            charging = power.ACLineStatus == 1,
            batterySaver = power.SystemStatusFlag == 1,
            drives,
            network = up,
            netDown = Math.Round(netDown, 1),
            netUp = Math.Round(netUp, 1),
            volume = Audio.GetVolume(),
            muted = Audio.GetMute(),
            brightness = Brightness.Get()
        };
    }

    private static ulong ToU(FileTime ft) => ((ulong)ft.High << 32) | ft.Low;

    [StructLayout(LayoutKind.Sequential)]
    private struct FileTime { public uint Low; public uint High; }

    [StructLayout(LayoutKind.Sequential)]
    private struct MemoryStatus
    {
        public uint Length;
        public uint MemoryLoad;
        public ulong TotalPhys;
        public ulong AvailPhys;
        public ulong TotalPageFile;
        public ulong AvailPageFile;
        public ulong TotalVirtual;
        public ulong AvailVirtual;
        public ulong AvailExtendedVirtual;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct SystemPowerStatus
    {
        public byte ACLineStatus;
        public byte BatteryFlag;
        public byte BatteryLifePercent;
        public byte SystemStatusFlag;
        public int BatteryLifeTime;
        public int BatteryFullLifeTime;
    }

    [DllImport("kernel32.dll")] private static extern bool GetSystemTimes(out FileTime idle, out FileTime kernel, out FileTime user);
    [DllImport("kernel32.dll")] private static extern bool GlobalMemoryStatusEx(ref MemoryStatus lpBuffer);
    [DllImport("kernel32.dll")] private static extern bool GetSystemPowerStatus(ref SystemPowerStatus sps);
}

internal static class Wallpaper
{
    public static string Path()
    {
        var transcoded = System.IO.Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            "Microsoft", "Windows", "Themes", "TranscodedWallpaper");
        if (File.Exists(transcoded)) return transcoded;
        try
        {
            using var key = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Control Panel\Desktop");
            var value = key?.GetValue("WallPaper") as string;
            if (!string.IsNullOrWhiteSpace(value) && File.Exists(value)) return value;
        }
        catch { }
        return "";
    }

    public static void Set(string path)
    {
        if (string.IsNullOrWhiteSpace(path) || !File.Exists(path)) return;
        SystemParametersInfo(20, 0, path, 0x01 | 0x02);
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool SystemParametersInfo(uint uiAction, uint uiParam, string pvParam, uint fWinIni);
}

internal static class WindowList
{
    [StructLayout(LayoutKind.Sequential)]
    private struct Rect
    {
        public int Left, Top, Right, Bottom;
    }

    public static List<object> All()
    {
        var list = new List<object>();
        EnumWindows((hwnd, _) =>
        {
            if (!IsWindowVisible(hwnd)) return true;
            var len = GetWindowTextLength(hwnd);
            if (len == 0) return true;
            var ex = GetWindowLong(hwnd, -20);
            if ((ex & 0x80) != 0) return true; // TOOLWINDOW
            if (IsCloaked(hwnd)) return true;
            var sb = new StringBuilder(len + 1);
            GetWindowText(hwnd, sb, sb.Capacity);
            var title = sb.ToString();
            if (string.IsNullOrWhiteSpace(title)) return true;
            if (title is "Taher" or "Taher Settings" or "Program Manager") return true;
            GetWindowThreadProcessId(hwnd, out var pid);
            string proc = "";
            try { proc = Process.GetProcessById((int)pid).ProcessName; } catch { }
            // Live thumbnails for the first windows. Later cards still show the icon and title.
            var preview = list.Count < 8 ? CapturePreview(hwnd) : null;
            var icon = WindowIcon(hwnd, pid);
            list.Add(new { hwnd = hwnd.ToInt64().ToString(), title, process = proc, preview, icon, foreground = hwnd == GetForegroundWindow() });
            return true;
        }, IntPtr.Zero);
        return list;
    }

    public static void Activate(string hwndText)
    {
        if (!long.TryParse(hwndText, out var n)) return;
        var hwnd = new IntPtr(n);
        if (IsIconic(hwnd)) ShowWindow(hwnd, 9);
        var fore = GetForegroundWindow();
        var thisThread = GetCurrentThreadId();
        var foreThread = GetWindowThreadProcessId(fore, out _);
        AttachThreadInput(thisThread, foreThread, true);
        SetForegroundWindow(hwnd);
        AttachThreadInput(thisThread, foreThread, false);
    }

    private static string? CapturePreview(IntPtr hwnd)
    {
        try
        {
            if (!GetWindowRect(hwnd, out var rect)) return null;
            var width = rect.Right - rect.Left;
            var height = rect.Bottom - rect.Top;
            if (width < 40 || height < 40 || width > 8000 || height > 8000) return null;
            using var full = new Bitmap(width, height, PixelFormat.Format32bppArgb);
            using (var g = Graphics.FromImage(full))
            {
                var hdc = g.GetHdc();
                var printed = PrintWindow(hwnd, hdc, 2);
                if (!printed) printed = PrintWindow(hwnd, hdc, 0);
                g.ReleaseHdc(hdc);
                if (!printed) return null;
            }
            if (LooksBlank(full)) return null;
            var thumbW = 320;
            var thumbH = Math.Max(1, height * thumbW / width);
            if (thumbH > 200) { thumbH = 200; thumbW = Math.Max(1, width * thumbH / height); }
            using var thumb = new Bitmap(full, thumbW, thumbH);
            using var ms = new MemoryStream();
            var codec = ImageCodecInfo.GetImageEncoders().First(c => c.FormatID == ImageFormat.Jpeg.Guid);
            using var parms = new EncoderParameters(1);
            parms.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 62L);
            thumb.Save(ms, codec, parms);
            return "data:image/jpeg;base64," + Convert.ToBase64String(ms.ToArray());
        }
        catch
        {
            return null;
        }
    }

    private static string? WindowIcon(IntPtr hwnd, uint pid)
    {
        try
        {
            var handle = SendMessage(hwnd, 0x007F, (IntPtr)1, IntPtr.Zero); // WM_GETICON ICON_BIG
            if (handle == IntPtr.Zero) handle = SendMessage(hwnd, 0x007F, IntPtr.Zero, IntPtr.Zero);
            if (handle == IntPtr.Zero) handle = GetClassLongPtr(hwnd, -14); // GCL_HICON
            Icon? owned = null;
            if (handle == IntPtr.Zero)
            {
                var path = ProcessImage(pid);
                if (!string.IsNullOrWhiteSpace(path)) owned = ShellIcon(path) ?? Icon.ExtractAssociatedIcon(path);
            }
            // Icon.FromHandle does not own the window icon. Disposing it would destroy that icon.
            var borrowed = owned == null && handle != IntPtr.Zero ? Icon.FromHandle(handle) : null;
            var icon = owned ?? borrowed;
            if (icon == null) return null;
            using var bmp = icon.ToBitmap();
            owned?.Dispose();
            using var ms = new MemoryStream();
            bmp.Save(ms, ImageFormat.Png);
            return "data:image/png;base64," + Convert.ToBase64String(ms.ToArray());
        }
        catch
        {
            return null;
        }
    }

    private static string? ProcessImage(uint pid)
    {
        try
        {
            var path = Process.GetProcessById((int)pid).MainModule?.FileName;
            if (!string.IsNullOrWhiteSpace(path)) return path;
        }
        catch
        {
            // Some processes deny MainModule. Query the image path instead.
        }
        var handle = OpenProcess(0x1000, false, pid); // PROCESS_QUERY_LIMITED_INFORMATION
        if (handle == IntPtr.Zero) return null;
        try
        {
            var size = 1024;
            var sb = new StringBuilder(size);
            if (!QueryFullProcessImageName(handle, 0, sb, ref size)) return null;
            return sb.ToString();
        }
        finally
        {
            CloseHandle(handle);
        }
    }

    internal static Icon? ShellIcon(string path)
    {
        var info = new ShFileInfo();
        var result = SHGetFileInfo(path, 0, ref info, (uint)Marshal.SizeOf<ShFileInfo>(), 0x000000100); // SHGFI_ICON
        if (result == IntPtr.Zero || info.hIcon == IntPtr.Zero) return null;
        try { return (Icon)Icon.FromHandle(info.hIcon).Clone(); }
        finally { DestroyIcon(info.hIcon); }
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct ShFileInfo
    {
        public IntPtr hIcon;
        public int iIcon;
        public uint dwAttributes;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szDisplayName;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 80)] public string szTypeName;
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr SHGetFileInfo(string pszPath, uint dwFileAttributes, ref ShFileInfo psfi, uint cbFileInfo, uint uFlags);
    [DllImport("user32.dll")] private static extern bool DestroyIcon(IntPtr hIcon);
    [DllImport("kernel32.dll")] private static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] private static extern bool QueryFullProcessImageName(IntPtr process, int flags, StringBuilder name, ref int size);
    [DllImport("kernel32.dll")] private static extern bool CloseHandle(IntPtr handle);

    private static bool LooksBlank(Bitmap bmp)
    {
        var dark = 0;
        var samples = 0;
        for (var y = 4; y < bmp.Height; y += Math.Max(8, bmp.Height / 8))
        {
            for (var x = 4; x < bmp.Width; x += Math.Max(8, bmp.Width / 8))
            {
                var c = bmp.GetPixel(x, y);
                samples++;
                if (c.R < 8 && c.G < 8 && c.B < 8) dark++;
            }
        }
        return samples > 0 && dark == samples;
    }

    private static bool IsCloaked(IntPtr hwnd)
    {
        try
        {
            var cloaked = 0;
            var hr = DwmGetWindowAttribute(hwnd, 14, out cloaked, sizeof(int));
            return hr == 0 && cloaked != 0;
        }
        catch { return false; }
    }

    private delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
    [DllImport("user32.dll")] private static extern int GetWindowTextLength(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern int GetWindowLong(IntPtr hWnd, int nIndex);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    [DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] private static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
    [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr hWnd, out Rect lpRect);
    [DllImport("user32.dll")] private static extern bool PrintWindow(IntPtr hwnd, IntPtr hdcBlt, uint nFlags);
    [DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll", EntryPoint = "GetClassLongPtrW")] private static extern IntPtr GetClassLongPtr(IntPtr hWnd, int nIndex);
}

internal static class AppIndex
{
    public static List<object> All()
    {
        var apps = new List<AppEntry>();
        var roots = new[]
        {
            Environment.GetFolderPath(Environment.SpecialFolder.StartMenu),
            Environment.GetFolderPath(Environment.SpecialFolder.CommonStartMenu)
        };
        foreach (var root in roots)
        {
            if (!Directory.Exists(root)) continue;
            foreach (var file in Directory.EnumerateFiles(root, "*.lnk", SearchOption.AllDirectories))
            {
                var name = Path.GetFileNameWithoutExtension(file);
                if (name.Contains("uninstall", StringComparison.OrdinalIgnoreCase)) continue;
                apps.Add(new AppEntry(name, file));
            }
        }
        return apps
            .GroupBy(a => a.Name, StringComparer.OrdinalIgnoreCase)
            .Select(g => g.First())
            .OrderBy(a => a.Name, StringComparer.OrdinalIgnoreCase)
            .Take(400)
            .Select(a => (object)new { name = a.Name, target = a.Target, kind = "app", icon = IconData(a.Target) })
            .ToList();
    }

    private static string? IconData(string target)
    {
        try
        {
            using var icon = WindowList.ShellIcon(target);
            if (icon == null) return null;
            using var bmp = icon.ToBitmap();
            using var ms = new MemoryStream();
            bmp.Save(ms, ImageFormat.Png);
            return "data:image/png;base64," + Convert.ToBase64String(ms.ToArray());
        }
        catch
        {
            return null;
        }
    }

    private sealed record AppEntry(string Name, string Target);

    public static void SetWallpaper(string path)
    {
        Wallpaper.Set(path);
    }

    public static void Launch(string target)
    {
        if (string.IsNullOrWhiteSpace(target)) return;
        Process.Start(new ProcessStartInfo { FileName = target, UseShellExecute = true });
    }
}

internal static class Media
{
    public static async Task<object> Read()
    {
        try
        {
            var mgr = await GlobalSystemMediaTransportControlsSessionManager.RequestAsync();
            var session = mgr.GetCurrentSession();
            if (session == null) return new { playing = false };
            var props = await session.TryGetMediaPropertiesAsync();
            var info = session.GetPlaybackInfo();
            var timeline = session.GetTimelineProperties();
            return new
            {
                playing = info.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing,
                title = props.Title,
                artist = props.Artist,
                album = props.AlbumTitle,
                position = timeline.Position.TotalSeconds,
                duration = timeline.EndTime.TotalSeconds,
                app = session.SourceAppUserModelId
            };
        }
        catch (Exception ex)
        {
            return new { playing = false, error = ex.Message };
        }
    }

    public static async Task Control(string action)
    {
        try
        {
            var mgr = await GlobalSystemMediaTransportControlsSessionManager.RequestAsync();
            var session = mgr.GetCurrentSession();
            if (session == null) return;
            if (action == "playpause") await session.TryTogglePlayPauseAsync();
            else if (action == "next") await session.TrySkipNextAsync();
            else if (action == "prev") await session.TrySkipPreviousAsync();
        }
        catch { }
    }
}

internal static class Brightness
{
    public static int? Get()
    {
        try
        {
            using var searcher = new ManagementObjectSearcher("root\\WMI", "SELECT CurrentBrightness FROM WmiMonitorBrightness");
            foreach (ManagementObject obj in searcher.Get())
                return Convert.ToInt32(obj["CurrentBrightness"]);
        }
        catch { }
        return null;
    }

    public static void Set(int value)
    {
        value = Math.Clamp(value, 0, 100);
        try
        {
            using var searcher = new ManagementObjectSearcher("root\\WMI", "SELECT * FROM WmiMonitorBrightnessMethods");
            foreach (ManagementObject obj in searcher.Get())
                obj.InvokeMethod("WmiSetBrightness", new object[] { 1, value });
        }
        catch { }
    }
}

internal static class Audio
{
    public static double GetVolume()
    {
        try
        {
            var vol = Endpoint();
            vol.GetMasterVolumeLevelScalar(out var level);
            return Math.Round(level, 3);
        }
        catch { return 0.5; }
    }

    public static bool GetMute()
    {
        try
        {
            Endpoint().GetMute(out var mute);
            return mute;
        }
        catch { return false; }
    }

    public static void SetVolume(double value)
    {
        try { Endpoint().SetMasterVolumeLevelScalar((float)Math.Clamp(value, 0, 1), Guid.Empty); } catch { }
    }

    public static void SetMute(bool mute)
    {
        try { Endpoint().SetMute(mute, Guid.Empty); } catch { }
    }

    private static IAudioEndpointVolume Endpoint()
    {
        var enumerator = (IMMDeviceEnumerator)new MMDeviceEnumerator();
        enumerator.GetDefaultAudioEndpoint(0, 1, out var device);
        var iid = typeof(IAudioEndpointVolume).GUID;
        device.Activate(ref iid, 23, IntPtr.Zero, out var obj);
        return (IAudioEndpointVolume)obj;
    }

    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    private class MMDeviceEnumerator { }

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDeviceEnumerator
    {
        int NotImpl1();
        [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppDevice);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDevice
    {
        [PreserveSig] int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
    }

    [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioEndpointVolume
    {
        int RegisterControlChangeNotify(IntPtr pNotify);
        int UnregisterControlChangeNotify(IntPtr pNotify);
        int GetChannelCount(out uint pnChannelCount);
        int SetMasterVolumeLevel(float fLevelDB, Guid pguidEventContext);
        int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext);
        int GetMasterVolumeLevel(out float pfLevelDB);
        int GetMasterVolumeLevelScalar(out float pfLevel);
        int SetChannelVolumeLevel(uint nChannel, float fLevelDB, Guid pguidEventContext);
        int SetChannelVolumeLevelScalar(uint nChannel, float fLevel, Guid pguidEventContext);
        int GetChannelVolumeLevel(uint nChannel, out float pfLevelDB);
        int GetChannelVolumeLevelScalar(uint nChannel, out float pfLevel);
        int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid pguidEventContext);
        int GetMute(out bool pbMute);
    }
}

internal static class SearchIndex
{
    public static object Find(string query)
    {
        var files = new List<object>();
        var text = (query ?? "").Trim();
        if (text.Length == 0) return new { ok = false, files };
        try
        {
            var safe = text.Replace("'", "''").Replace("%", "").Replace("_", "").Replace("[", "");
            if (safe.Length == 0) return new { ok = false, files };
            var sql = "SELECT TOP 12 System.ItemPathDisplay, System.FileName, System.ItemType FROM SYSTEMINDEX WHERE System.FileName LIKE '%" + safe + "%'";
            var connType = Type.GetTypeFromProgID("ADODB.Connection");
            if (connType == null) return new { ok = false, files };
            dynamic conn = Activator.CreateInstance(connType)!;
            conn.Open("Provider=Search.CollatorDSO;Extended Properties='Application=Windows';");
            dynamic rs = conn.Execute(sql);
            while (rs != null && !rs.EOF)
            {
                string itemPath = Convert.ToString(rs.Fields["System.ItemPathDisplay"].Value) ?? "";
                string name = Convert.ToString(rs.Fields["System.FileName"].Value) ?? Path.GetFileName(itemPath);
                string itemType = Convert.ToString(rs.Fields["System.ItemType"].Value) ?? "";
                if (!string.IsNullOrWhiteSpace(itemPath))
                {
                    var kind = itemType.Contains("directory", StringComparison.OrdinalIgnoreCase) || Directory.Exists(itemPath) ? "folder" : "file";
                    files.Add(new { path = itemPath, name, kind, source = "index" });
                }
                rs.MoveNext();
                if (files.Count >= 12) break;
            }
            try { rs?.Close(); } catch { }
            try { conn.Close(); } catch { }
            return new { ok = files.Count > 0, files };
        }
        catch
        {
            return new { ok = false, files };
        }
    }
}

internal static class NotificationWatch
{
    private static readonly HashSet<uint> Seen = new();
    private static bool _primed;
    private static string _status = "unspecified";
    private static string _detail = "";

    public static void Start()
    {
        var thread = new Thread(Loop) { IsBackground = true };
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
    }

    public static object Status() => new { status = _status, detail = _detail, identity = HasIdentity() };

    private static bool HasIdentity()
    {
        var length = 0;
        var result = GetCurrentPackageFullName(ref length, null);
        return result != 15700; // APPMODEL_ERROR_NO_PACKAGE
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetCurrentPackageFullName(ref int packageFullNameLength, System.Text.StringBuilder? packageFullName);

    public static object Request()
    {
        try
        {
            var listener = UserNotificationListener.Current;
            var access = listener.RequestAccessAsync().AsTask().GetAwaiter().GetResult();
            ApplyAccess(access);
            if (access == UserNotificationListenerAccessStatus.Allowed) Sync(listener, announceNew: false);
        }
        catch (Exception ex)
        {
            _status = "denied";
            _detail = "Windows did not grant notification access. " + ex.Message;
        }
        return Status();
    }

    private static void Loop()
    {
        try
        {
            var listener = UserNotificationListener.Current;
            ApplyAccess(listener.GetAccessStatus());
            try
            {
                listener.NotificationChanged += (_, _) =>
                {
                    try { Sync(UserNotificationListener.Current, announceNew: true); }
                    catch { /* Polling below still picks up the change. */ }
                };
            }
            catch (Exception ex)
            {
                // Unpackaged processes can be refused the change event. Polling is the fallback.
                _detail = string.IsNullOrWhiteSpace(_detail) ? ex.Message : _detail;
            }

            while (true)
            {
                try
                {
                    ApplyAccess(listener.GetAccessStatus());
                    if (_status == "allowed") Sync(listener, announceNew: _primed);
                }
                catch (Exception ex)
                {
                    _detail = ex.Message;
                }
                Thread.Sleep(1200);
            }
        }
        catch (Exception ex)
        {
            _status = "denied";
            _detail = "Notification access is needed. " + ex.Message;
            ProgramEmitStatus();
        }
    }

    private static void ApplyAccess(UserNotificationListenerAccessStatus access)
    {
        _status = access switch
        {
            UserNotificationListenerAccessStatus.Allowed => "allowed",
            UserNotificationListenerAccessStatus.Denied => "denied",
            _ => "unspecified"
        };
        if (!HasIdentity())
        {
            _detail = "Notification access is needed. Taher's per-user identity package is not registered, so Windows will not give this unpackaged helper notification access.";
        }
        else if (_status != "allowed")
        {
            _detail = "Notification access is needed before Taher can show Windows notifications, including notifications mirrored from a phone.";
        }
        else if (_detail.StartsWith("Notification access is needed", StringComparison.Ordinal))
        {
            _detail = "";
        }
    }

    private static void Sync(UserNotificationListener listener, bool announceNew)
    {
        if (listener.GetAccessStatus() != UserNotificationListenerAccessStatus.Allowed) return;
        var notes = listener.GetNotificationsAsync(NotificationKinds.Toast).AsTask().GetAwaiter().GetResult();
        var items = new List<object>();
        var fresh = new List<object>();
        foreach (var note in notes)
        {
            try
            {
                var item = Read(note);
                items.Add(item);
                if (_primed && announceNew && Seen.Add(note.Id)) fresh.Add(item);
                else Seen.Add(note.Id);
            }
            catch
            {
                // One unreadable notification should not hide the rest.
            }
        }
        if (!_primed)
        {
            _primed = true;
            Program.EmitNotification(new { type = "notification-sync", items });
            return;
        }
        foreach (var item in fresh) Program.EmitNotification(new { type = "notification", item });
    }

    private static object Read(UserNotification note)
    {
        var app = "Windows";
        try { app = note.AppInfo?.DisplayInfo?.DisplayName ?? app; } catch { }
        var title = "";
        var body = "";
        try
        {
            var binding = note.Notification?.Visual?.GetBinding(KnownNotificationBindings.ToastGeneric);
            var texts = binding?.GetTextElements();
            if (texts != null && texts.Count > 0) title = texts[0].Text ?? "";
            if (texts != null && texts.Count > 1)
            {
                body = string.Join("\n", texts.Skip(1).Select(t => t.Text).Where(t => !string.IsNullOrWhiteSpace(t)));
            }
        }
        catch { }
        return new
        {
            id = note.Id.ToString(),
            app,
            title,
            body,
            at = note.CreationTime.ToUnixTimeMilliseconds(),
            time = "now"
        };
    }

    private static void ProgramEmitStatus()
    {
        Program.EmitNotification(new { type = "notification-access", status = _status, detail = _detail });
    }
}

internal static class AppBar
{
    private const uint AbmNew = 0;
    private const uint AbmRemove = 1;
    private const uint AbmQueryPos = 2;
    private const uint AbmSetPos = 3;
    private const uint AbeTop = 1;
    private const uint AbeBottom = 3;
    private const int WsPopup = unchecked((int)0x80000000);
    private const int WsExToolwindow = 0x00000080;
    private const int WsExNoactivate = 0x08000000;

    private static IntPtr _hwnd;
    private static bool _registered;
    private static string _bar = "";
    private static int _height;
    private static readonly WndProc Proc = HandleMessage;
    private static uint _uiThread;
    private static string _pendingBar = "top";
    private static int _pendingHeight = 86;
    private const uint WmReserve = 0x8001;
    private const uint WmRelease = 0x8002;
    private const int WsExLayered = 0x00080000;
    private const int WsExTransparent = 0x00000020;

    public static void EnsureWindow()
    {
        if (_hwnd != IntPtr.Zero) return;
        var wc = new WndClass
        {
            lpfnWndProc = Proc,
            hInstance = GetModuleHandle(null),
            lpszClassName = "TaherAppBar"
        };
        RegisterClass(ref wc);
        // A visible appbar is what Explorer counts when it rebuilds the work area.
        // Alpha 0 and click-through keep it from covering caption buttons.
        _hwnd = CreateWindowEx(WsExToolwindow | WsExNoactivate | WsExLayered | WsExTransparent, "TaherAppBar", "Taher", WsPopup, 0, 0, 0, 0, IntPtr.Zero, IntPtr.Zero, wc.hInstance, IntPtr.Zero);
        if (_hwnd != IntPtr.Zero)
        {
            SetLayeredWindowAttributes(_hwnd, 0, 0, 0x2);
            ShowWindow(_hwnd, 4); // SW_SHOWNOACTIVATE
            _uiThread = GetCurrentThreadId();
        }
    }

    private static IntPtr HandleMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam)
    {
        if (msg == WmReserve)
        {
            ReserveNow(_pendingBar, _pendingHeight);
            return IntPtr.Zero;
        }
        if (msg == WmRelease)
        {
            ReleaseNow();
            return IntPtr.Zero;
        }
        return DefWindowProc(hWnd, msg, wParam, lParam);
    }

    public static void Reserve(string bar, int height)
    {
        EnsureWindow();
        if (_hwnd == IntPtr.Zero) return;
        _pendingBar = bar;
        _pendingHeight = height;
        if (GetCurrentThreadId() != _uiThread)
        {
            SendMessage(_hwnd, WmReserve, IntPtr.Zero, IntPtr.Zero);
            return;
        }
        ReserveNow(bar, height);
    }

    private static void ReserveNow(string bar, int height)
    {
        if (_hwnd == IntPtr.Zero) return;
        var edge = bar == "bottom" ? "bottom" : "top";
        if (_registered && (_bar != edge || _height != height)) Release();

        var data = NewData();
        if (!_registered)
        {
            SHAppBarMessage(AbmNew, ref data);
            _registered = true;
        }
        _bar = edge;
        _height = height;

        var screenW = GetSystemMetrics(0);
        var screenH = GetSystemMetrics(1);
        data.uEdge = edge == "bottom" ? AbeBottom : AbeTop;
        data.rc = edge == "bottom"
            ? new Rect { Left = 0, Top = screenH - height, Right = screenW, Bottom = screenH }
            : new Rect { Left = 0, Top = 0, Right = screenW, Bottom = height };
        SHAppBarMessage(AbmQueryPos, ref data);
        if (edge == "bottom") data.rc.Top = data.rc.Bottom - height;
        else data.rc.Bottom = data.rc.Top + height;
        SHAppBarMessage(AbmSetPos, ref data);
        MoveWindow(_hwnd, data.rc.Left, data.rc.Top, data.rc.Right - data.rc.Left, data.rc.Bottom - data.rc.Top, true);
    }

    public static void Release()
    {
        if (_hwnd == IntPtr.Zero) return;
        if (GetCurrentThreadId() != _uiThread)
        {
            SendMessage(_hwnd, WmRelease, IntPtr.Zero, IntPtr.Zero);
            return;
        }
        ReleaseNow();
    }

    private static void ReleaseNow()
    {
        if (!_registered || _hwnd == IntPtr.Zero) return;
        var data = NewData();
        SHAppBarMessage(AbmRemove, ref data);
        _registered = false;
        _bar = "";
        _height = 0;
    }

    public static bool WorkAreaReserved(string bar, int height)
    {
        var info = new MonitorInfo { cbSize = Marshal.SizeOf<MonitorInfo>() };
        var monitor = MonitorFromPoint(new Point(), 1);
        if (!GetMonitorInfo(monitor, ref info)) return false;
        if (bar == "bottom") return info.rcWork.Bottom <= info.rcMonitor.Bottom - height + 2;
        return info.rcWork.Top >= info.rcMonitor.Top + height - 2;
    }

    private static AppBarData NewData()
    {
        return new AppBarData
        {
            cbSize = Marshal.SizeOf<AppBarData>(),
            hWnd = _hwnd
        };
    }

    private delegate IntPtr WndProc(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)]
    private struct Rect { public int Left, Top, Right, Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    private struct AppBarData
    {
        public int cbSize;
        public IntPtr hWnd;
        public uint uCallbackMessage;
        public uint uEdge;
        public Rect rc;
        public IntPtr lParam;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct WndClass
    {
        public uint style;
        public WndProc lpfnWndProc;
        public int cbClsExtra;
        public int cbWndExtra;
        public IntPtr hInstance;
        public IntPtr hIcon;
        public IntPtr hCursor;
        public IntPtr hbrBackground;
        public string? lpszMenuName;
        public string lpszClassName;
    }

    [DllImport("shell32.dll")] private static extern uint SHAppBarMessage(uint dwMessage, ref AppBarData pData);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern ushort RegisterClass(ref WndClass lpWndClass);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern IntPtr CreateWindowEx(int dwExStyle, string lpClassName, string lpWindowName, int dwStyle, int x, int y, int nWidth, int nHeight, IntPtr hWndParent, IntPtr hMenu, IntPtr hInstance, IntPtr lpParam);
    [DllImport("user32.dll")] private static extern IntPtr DefWindowProc(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] private static extern int GetSystemMetrics(int nIndex);
    [DllImport("user32.dll")] private static extern bool MoveWindow(IntPtr hWnd, int x, int y, int nWidth, int nHeight, bool bRepaint);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] private static extern IntPtr GetModuleHandle(string? lpModuleName);
    [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] private static extern bool SetLayeredWindowAttributes(IntPtr hwnd, uint crKey, byte bAlpha, uint dwFlags);
    [DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
    [DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] private static extern IntPtr MonitorFromPoint(Point pt, uint dwFlags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern bool GetMonitorInfo(IntPtr hMonitor, ref MonitorInfo lpmi);

    [StructLayout(LayoutKind.Sequential)]
    private struct Point { public int X, Y; }

    [StructLayout(LayoutKind.Sequential)]
    private struct MonitorInfo
    {
        public int cbSize;
        public Rect rcMonitor;
        public Rect rcWork;
        public uint dwFlags;
    }
}

// Windows 11 rebuilds the work area from Explorer. If a maximized window still
// covers the reserved edge, inset that window. The change is undone on quit.
internal static class WindowInset
{
    private const uint EventSystemForeground = 0x0003;
    private const uint EventObjectLocationChange = 0x800B;
    private const uint WineventOutofcontext = 0;
    private static readonly WinEventDelegate Proc = OnEvent;
    private static IntPtr _hook;
    private static bool _busy;
    private static bool _active;
    private static readonly Dictionary<long, Rect> Moved = new();
    private static readonly Dictionary<long, WindowPlacement> Placements = new();
    private static readonly HashSet<long> WasZoomed = new();
    internal static string Edge = "top";
    internal static int Height = 86;

    public static void Start()
    {
        if (_hook != IntPtr.Zero) return;
        _hook = SetWinEventHook(EventSystemForeground, EventObjectLocationChange, IntPtr.Zero, Proc, 0, 0, WineventOutofcontext);
    }

    public static void Apply()
    {
        _active = true;
        EnumWindows((hwnd, _) =>
        {
            Inset(hwnd);
            return true;
        }, IntPtr.Zero);
    }

    public static void Release()
    {
        _active = false;
        foreach (var pair in Moved)
        {
            var hwnd = new IntPtr(pair.Key);
            if (!IsWindow(hwnd)) continue;
            var rect = pair.Value;
            if (Placements.TryGetValue(pair.Key, out var placement))
            {
                placement.Length = Marshal.SizeOf<WindowPlacement>();
                SetWindowPlacement(hwnd, ref placement);
            }
            else
            {
                SetWindowPos(hwnd, IntPtr.Zero, rect.Left, rect.Top, rect.Right - rect.Left, rect.Bottom - rect.Top, 0x0014);
            }
        }
        Moved.Clear();
        Placements.Clear();
    }

    public static void Remaximize()
    {
        foreach (var key in WasZoomed)
        {
            var hwnd = new IntPtr(key);
            if (IsWindow(hwnd)) ShowWindow(hwnd, 3);
        }
        WasZoomed.Clear();
    }

    private static void OnEvent(IntPtr hook, uint eventType, IntPtr hwnd, int idObject, int idChild, uint thread, uint time)
    {
        if (!_active || hwnd == IntPtr.Zero || idObject != 0) return;
        Inset(hwnd);
    }

    private static void Inset(IntPtr hwnd)
    {
        if (_busy || !_active || Height < 40) return;
        if (!IsWindowVisible(hwnd) || IsIconic(hwnd)) return;
        var ex = GetWindowLong(hwnd, -20);
        if ((ex & 0x80) != 0) return;
        var title = Title(hwnd);
        if (title is "Taher" or "Taher Settings" or "Program Manager") return;
        if (!TryFrame(hwnd, out var frame)) return;

        var screenW = GetSystemMetrics(0);
        var screenH = GetSystemMetrics(1);
        var zoomed = IsZoomed(hwnd);
        var overlapTop = Edge != "bottom" && frame.Top < Height - 1 && frame.Bottom > Height;
        var overlapBottom = Edge == "bottom" && frame.Bottom > screenH - Height + 1 && frame.Top < screenH - Height;
        if (!overlapTop && !overlapBottom) return;
        if (!zoomed && overlapTop && frame.Top < -40) return;

        _busy = true;
        try
        {
            if (!GetWindowRect(hwnd, out var rect)) return;
            var key = hwnd.ToInt64();
            if (!Moved.ContainsKey(key)) Moved[key] = rect;
            if (!Placements.ContainsKey(key))
            {
                var placement = new WindowPlacement { Length = Marshal.SizeOf<WindowPlacement>() };
                if (GetWindowPlacement(hwnd, ref placement)) Placements[key] = placement;
            }
            if (zoomed)
            {
                WasZoomed.Add(key);
                // A maximized window ignores SetWindowPos. Restore it only long
                // enough to size it into the free area. ShowWindow(SW_MAXIMIZE)
                // would snap it back to the work area, which stays full-screen
                // when the taskbar is hidden and Explorer skips the appbar.
                ShowWindow(hwnd, 9);
            }
            if (Edge == "bottom")
            {
                if (zoomed)
                {
                    SetWindowPos(hwnd, IntPtr.Zero, 0, 0, screenW, Math.Max(120, screenH - Height), 0x0014);
                }
                else
                {
                    if (!GetWindowRect(hwnd, out rect)) return;
                    var top = Math.Max(0, rect.Top);
                    var height = Math.Min(rect.Bottom - rect.Top, Math.Max(120, screenH - Height - top));
                    SetWindowPos(hwnd, IntPtr.Zero, Math.Max(0, rect.Left), top, Math.Max(200, rect.Right - rect.Left), height, 0x0014);
                }
            }
            else if (zoomed)
            {
                SetWindowPos(hwnd, IntPtr.Zero, 0, Height, screenW, Math.Max(120, screenH - Height), 0x0014);
            }
            else
            {
                if (!GetWindowRect(hwnd, out rect)) return;
                var top = Math.Max(Height, rect.Top);
                var width = Math.Max(200, rect.Right - rect.Left);
                var height = Math.Max(120, rect.Bottom - rect.Top);
                if (top + height > screenH) height = Math.Max(120, screenH - top);
                SetWindowPos(hwnd, IntPtr.Zero, Math.Max(0, rect.Left), top, width, height, 0x0014);
            }
            if (zoomed) KeepMaximized(hwnd, key);
        }
        finally
        {
            _busy = false;
        }
    }

    private static void KeepMaximized(IntPtr hwnd, long key)
    {
        // Mark the window maximized again without asking Windows to recompute
        // the maximized rectangle. The caption button then stays Restore, and
        // dragging the title bar still restores and moves the window.
        // Keep the pre-maximize rectangle so Restore returns to that size.
        if (Placements.TryGetValue(key, out var saved))
        {
            var current = new WindowPlacement { Length = Marshal.SizeOf<WindowPlacement>() };
            if (GetWindowPlacement(hwnd, ref current))
            {
                current.Normal = saved.Normal;
                SetWindowPlacement(hwnd, ref current);
            }
        }
        var style = GetWindowLong(hwnd, -16);
        SetWindowLong(hwnd, -16, style | 0x01000000); // WS_MAXIMIZE
        var screenW = GetSystemMetrics(0);
        var screenH = GetSystemMetrics(1);
        if (Edge == "bottom") SetWindowPos(hwnd, IntPtr.Zero, 0, 0, screenW, Math.Max(120, screenH - Height), 0x0014);
        else SetWindowPos(hwnd, IntPtr.Zero, 0, Height, screenW, Math.Max(120, screenH - Height), 0x0014);
        if (TryFrame(hwnd, out var frame) && Edge != "bottom" && frame.Top < Height - 1)
        {
            ShowWindow(hwnd, 9);
            SetWindowPos(hwnd, IntPtr.Zero, 0, Height, screenW, Math.Max(120, screenH - Height), 0x0014);
            // Sizing can clear the maximized mark. Put it back so Restore and
            // a title-bar drag still behave like a maximized window.
            style = GetWindowLong(hwnd, -16);
            SetWindowLong(hwnd, -16, style | 0x01000000);
            SetWindowPos(hwnd, IntPtr.Zero, 0, Height, screenW, Math.Max(120, screenH - Height), 0x0014);
        }
        else if (TryFrame(hwnd, out frame) && Edge == "bottom" && frame.Bottom > screenH - Height + 1)
        {
            ShowWindow(hwnd, 9);
            SetWindowPos(hwnd, IntPtr.Zero, 0, 0, screenW, Math.Max(120, screenH - Height), 0x0014);
            style = GetWindowLong(hwnd, -16);
            SetWindowLong(hwnd, -16, style | 0x01000000);
            SetWindowPos(hwnd, IntPtr.Zero, 0, 0, screenW, Math.Max(120, screenH - Height), 0x0014);
        }
    }

    private static bool TryFrame(IntPtr hwnd, out Rect frame)
    {
        frame = default;
        if (DwmGetWindowAttribute(hwnd, 9, out frame, Marshal.SizeOf<Rect>()) == 0) return true;
        return GetWindowRect(hwnd, out frame);
    }

    private static string Title(IntPtr hwnd)
    {
        var len = GetWindowTextLength(hwnd);
        if (len <= 0) return "";
        var sb = new StringBuilder(len + 1);
        GetWindowText(hwnd, sb, sb.Capacity);
        return sb.ToString();
    }

    private delegate bool EnumWindowsProc(IntPtr hwnd, IntPtr lParam);
    private delegate void WinEventDelegate(IntPtr hWinEventHook, uint eventType, IntPtr hwnd, int idObject, int idChild, uint dwEventThread, uint dwmsEventTime);

    [StructLayout(LayoutKind.Sequential)]
    internal struct Rect { public int Left, Top, Right, Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    private struct WindowPlacement
    {
        public int Length;
        public int Flags;
        public int ShowCmd;
        public int MinX;
        public int MinY;
        public int MaxX;
        public int MaxY;
        public Rect Normal;
    }

    [DllImport("user32.dll")] private static extern IntPtr SetWinEventHook(uint eventMin, uint eventMax, IntPtr hmod, WinEventDelegate proc, uint idProcess, uint idThread, uint dwFlags);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern bool IsZoomed(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern bool IsWindow(IntPtr hWnd);
    [DllImport("user32.dll")] private static extern int GetWindowLong(IntPtr hWnd, int nIndex);
    [DllImport("user32.dll")] private static extern int SetWindowLong(IntPtr hWnd, int nIndex, int dwNewLong);
    [DllImport("user32.dll")] private static extern bool GetWindowPlacement(IntPtr hWnd, ref WindowPlacement lpwndpl);
    [DllImport("user32.dll")] private static extern bool SetWindowPlacement(IntPtr hWnd, ref WindowPlacement lpwndpl);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr hWnd, out Rect lpRect);
    [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr hWnd, IntPtr insertAfter, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] private static extern int GetSystemMetrics(int nIndex);
    [DllImport("user32.dll")] private static extern int GetWindowTextLength(IntPtr hWnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
    [DllImport("dwmapi.dll")] private static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out Rect pvAttribute, int cbAttribute);
}

internal static class QuickToggles
{
    private const string NightState = @"Software\Microsoft\Windows\CurrentVersion\CloudStore\Store\DefaultAccount\Current\default$windows.data.bluelightreduction.bluelightreductionstate\windows.data.bluelightreduction.bluelightreductionstate";
    private const string QuietState = @"Software\Microsoft\Windows\CurrentVersion\CloudStore\Store\DefaultAccount\Current\default$windows.data.donotdisturb.quiethourssettings\windows.data.donotdisturb.quiethourssettings";

    public static object Read()
    {
        var wifi = RadioOn(RadioKind.WiFi);
        var bluetooth = RadioOn(RadioKind.Bluetooth);
        return new
        {
            wifi,
            bluetooth,
            dnd = CloudOn(QuietState),
            night = NightLightOn(),
            detail = ""
        };
    }

    public static object Set(string name, bool on)
    {
        try
        {
            switch (name)
            {
                case "wifi":
                    SetRadio(RadioKind.WiFi, on);
                    break;
                case "bluetooth":
                    SetRadio(RadioKind.Bluetooth, on);
                    break;
                case "night":
                    SetNightLight(on);
                    break;
                case "dnd":
                    SetCloud(QuietState, on);
                    break;
                default:
                    return new { ok = false, error = "Unknown toggle", state = Read() };
            }
            return new { ok = true, state = Read() };
        }
        catch (Exception ex)
        {
            return new { ok = false, error = ex.Message, state = Read() };
        }
    }

    private static bool? RadioOn(RadioKind kind)
    {
        try
        {
            var radios = Radio.GetRadiosAsync().AsTask().GetAwaiter().GetResult();
            var radio = radios.FirstOrDefault(item => item.Kind == kind);
            if (radio == null) return null;
            return radio.State == RadioState.On;
        }
        catch
        {
            return null;
        }
    }

    private static void SetRadio(RadioKind kind, bool on)
    {
        var access = Radio.RequestAccessAsync().AsTask().GetAwaiter().GetResult();
        if (access != RadioAccessStatus.Allowed)
            throw new InvalidOperationException("Windows did not allow Taher to change this radio.");
        var radios = Radio.GetRadiosAsync().AsTask().GetAwaiter().GetResult();
        var radio = radios.FirstOrDefault(item => item.Kind == kind)
            ?? throw new InvalidOperationException("This PC has no matching radio.");
        var result = radio.SetStateAsync(on ? RadioState.On : RadioState.Off).AsTask().GetAwaiter().GetResult();
        if (result != RadioAccessStatus.Allowed)
            throw new InvalidOperationException("Windows refused the radio change.");
    }

    private static bool? NightLightOn()
    {
        var data = ReadCloud(NightState);
        if (data == null || data.Length < 19) return null;
        return data[18] == 0x15;
    }

    private static void SetNightLight(bool on)
    {
        var data = ReadCloud(NightState) ?? new byte[24];
        if (data.Length < 24) Array.Resize(ref data, 24);
        data[18] = on ? (byte)0x15 : (byte)0x13;
        WriteCloud(NightState, data);
    }

    private static bool? CloudOn(string path)
    {
        var data = ReadCloud(path);
        if (data == null || data.Length < 19) return null;
        return data[18] == 0x15;
    }

    private static void SetCloud(string path, bool on)
    {
        var data = ReadCloud(path) ?? new byte[24];
        if (data.Length < 24) Array.Resize(ref data, 24);
        data[18] = on ? (byte)0x15 : (byte)0x13;
        WriteCloud(path, data);
    }

    private static byte[]? ReadCloud(string path)
    {
        using var key = Registry.CurrentUser.OpenSubKey(path);
        return key?.GetValue("Data") as byte[];
    }

    private static void WriteCloud(string path, byte[] data)
    {
        using var key = Registry.CurrentUser.CreateSubKey(path, true)
            ?? throw new InvalidOperationException("Windows did not open this setting.");
        key.SetValue("Data", data, RegistryValueKind.Binary);
    }
}
