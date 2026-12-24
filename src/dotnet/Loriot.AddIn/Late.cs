using System;
using System.Collections.Generic;
using System.Reflection;
using System.Runtime.InteropServices;

namespace Loriot.AddIn
{
    /// <summary>Liaison tardive (IDispatch via InvokeMember) : indépendance vis-à-vis de la version de l'hôte, aucune PIA.</summary>
    internal static class Late
    {
        public static object? Get(object? o, string name, params object[] args)
        {
            if (o == null) return null;
            return o.GetType().InvokeMember(name, BindingFlags.GetProperty, null, o, args.Length == 0 ? null : args);
        }

        public static object? Call(object? o, string name, params object[] args)
        {
            if (o == null) return null;
            return o.GetType().InvokeMember(name, BindingFlags.InvokeMethod | BindingFlags.GetProperty, null, o, args.Length == 0 ? null : args);
        }

        public static T Safe<T>(Func<T> f, T fallback)
        {
            try { return f(); } catch { return fallback; }
        }

        public static void Release(object? o)
        {
            if (o != null && Marshal.IsComObject(o)) { try { Marshal.ReleaseComObject(o); } catch { } }
        }

        /// <summary>Identifiants (SlideID) d'une collection de diapositives (Slides ou SlideRange).</summary>
        public static List<long> SlideIds(object? range)
        {
            var ids = new List<long>();
            if (range == null) return ids;
            var n = Convert.ToInt32(Get(range, "Count"));
            for (var i = 1; i <= n; i++)
            {
                var s = Call(range, "Item", i);
                try { ids.Add(Convert.ToInt64(Get(s, "SlideID"))); } finally { Release(s); }
            }
            return ids;
        }

        public static List<long> ShapeIds(object? range)
        {
            var ids = new List<long>();
            if (range == null) return ids;
            var n = Convert.ToInt32(Get(range, "Count"));
            for (var i = 1; i <= n; i++)
            {
                var s = Call(range, "Item", i);
                try { ids.Add(Convert.ToInt64(Get(s, "Id"))); } finally { Release(s); }
            }
            return ids;
        }
    }

    internal static class Native
    {
        [DllImport("user32.dll")] internal static extern bool AllowSetForegroundWindow(int dwProcessId);
        [DllImport("user32.dll")] internal static extern uint GetDpiForWindow(IntPtr hwnd);
        private delegate bool EnumProc(IntPtr h, IntPtr l);
        [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc f, IntPtr l);
        [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr h);
        [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr h, System.Text.StringBuilder s, int n);

        /// <summary>Fenêtre principale de l'hôte. Application.HWND n'est pas exposé par IDispatch (constat sur le poste, 16.0.17925).</summary>
        internal static IntPtr HostWindow()
        {
            var me = (uint)System.Diagnostics.Process.GetCurrentProcess().Id; var found = IntPtr.Zero;
            EnumWindows((h, l) =>
            {
                GetWindowThreadProcessId(h, out var pid);
                if (pid != me || !IsWindowVisible(h)) return true;
                var c = new System.Text.StringBuilder(64); GetClassName(h, c, 64);
                if (c.ToString() != "PPTFrameClass") return true;
                found = h; return false;
            }, IntPtr.Zero);
            return found;
        }

        /// <summary>Thème de départ, avant le premier `ui.state` : réglage clair/sombre des applications Windows.</summary>
        internal static bool AppsDark()
        {
            try { using (var k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize")) return k?.GetValue("AppsUseLightTheme") is int v && v == 0; }
            catch { return false; }
        }
    }

    /// <summary>Journal local du complément (sans données personnelles : types d'événements et erreurs seulement, F-195).</summary>
    internal static class Log
    {
        private static readonly object Gate = new object();

        public static void Write(string msg)
        {
            try
            {
                var dir = System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "loriot", "logs");
                System.IO.Directory.CreateDirectory(dir);
                var f = System.IO.Path.Combine(dir, "addin.log");
                lock (Gate)
                {
                    var fi = new System.IO.FileInfo(f);
                    if (fi.Exists && fi.Length > 1024 * 1024) System.IO.File.Delete(f);
                    System.IO.File.AppendAllText(f, DateTime.UtcNow.ToString("o") + " " + msg + Environment.NewLine);
                }
            }
            catch { }
        }
    }
}
