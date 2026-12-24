using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
using Loriot.App.Ai;

namespace Loriot.App;

/// <summary>Clés d'API dans le gestionnaire d'identification de Windows (F-158), chiffrées par Windows pour cet utilisateur : visibles et supprimables dans le Panneau de configuration.</summary>
internal sealed class CredentialStore : ISecretStore
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct CREDENTIAL { public uint Flags, Type; public IntPtr TargetName, Comment; public long LastWritten; public uint CredentialBlobSize; public IntPtr CredentialBlob; public uint Persist, AttributeCount; public IntPtr Attributes, TargetAlias, UserName; }
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] private static extern bool CredReadW(string target, uint type, uint flags, out IntPtr cred);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] private static extern bool CredWriteW(ref CREDENTIAL cred, uint flags);
    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] private static extern bool CredDeleteW(string target, uint type, uint flags);
    [DllImport("advapi32.dll")] private static extern void CredFree(IntPtr p);
    private const uint Generic = 1, LocalMachine = 2; private const int NotFound = 1168;

    public string? Get(string name)
    {
        if (!CredReadW(name, Generic, 0, out var p)) return null;
        try { var c = Marshal.PtrToStructure<CREDENTIAL>(p); return c.CredentialBlobSize == 0 ? null : Marshal.PtrToStringUni(c.CredentialBlob, (int)c.CredentialBlobSize / 2); } finally { CredFree(p); }
    }
    public void Set(string name, string? value)
    {
        if (string.IsNullOrEmpty(value)) { if (!CredDeleteW(name, Generic, 0) && Marshal.GetLastWin32Error() is var e && e != NotFound) throw new Win32Exception(e); return; }
        var b = Encoding.Unicode.GetBytes(value); IntPtr blob = Marshal.AllocHGlobal(b.Length), target = Marshal.StringToHGlobalUni(name), user = Marshal.StringToHGlobalUni("Eapsilon");
        try { Marshal.Copy(b, 0, blob, b.Length); var c = new CREDENTIAL { Type = Generic, TargetName = target, UserName = user, CredentialBlob = blob, CredentialBlobSize = (uint)b.Length, Persist = LocalMachine }; if (!CredWriteW(ref c, 0)) throw new Win32Exception(Marshal.GetLastWin32Error()); }
        finally { for (var i = 0; i < b.Length; i++) Marshal.WriteByte(blob, i, 0); Marshal.FreeHGlobal(blob); Marshal.FreeHGlobal(target); Marshal.FreeHGlobal(user); }
    }
}
