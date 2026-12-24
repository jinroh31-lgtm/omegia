using System;
using System.Collections.Generic;
using System.Globalization;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using TYPEATTR = System.Runtime.InteropServices.ComTypes.TYPEATTR;
using FUNCDESC = System.Runtime.InteropServices.ComTypes.FUNCDESC;
using TYPEKIND = System.Runtime.InteropServices.ComTypes.TYPEKIND;
using IMPLTYPEFLAGS = System.Runtime.InteropServices.ComTypes.IMPLTYPEFLAGS;

namespace Loriot.AddIn
{
    /// <summary>
    /// Abonnement aux événements de l'Application de l'hôte sans assembly d'interopérabilité :
    /// l'interface source et les DISPID sont lus à l'exécution dans la bibliothèque de types de l'hôte
    /// (coclass « Application », interface [source, default]) ; le puits répond à IDispatch::Invoke via IReflect
    /// (le CLR transmet « [DISPID=n] ») et à QueryInterface(IID source) via ICustomQueryInterface.
    /// </summary>
    [ComVisible(true)]
    [ClassInterface(ClassInterfaceType.None)]
    public sealed class HostEventSink : IReflect, ICustomQueryInterface
    {
        private readonly Action<string, object?[]> _onEvent;
        private readonly Dictionary<int, string> _names = new Dictionary<int, string>();
        private Guid _sourceIid;
        private IConnectionPoint? _cp;
        private int _cookie;

        public HostEventSink(Action<string, object?[]> onEvent) { _onEvent = onEvent; }

        public bool Advise(object application)
        {
            try
            {
                var disp = (IDispatchInfo)application;
                disp.GetTypeInfo(0, 0, out var ti);
                ti.GetContainingTypeLib(out var tlb, out _);
                if (!FindSource(tlb, out var srcInfo)) return false;
                srcInfo.GetTypeAttr(out var pAttr);
                try
                {
                    var attr = (TYPEATTR)Marshal.PtrToStructure(pAttr, typeof(TYPEATTR));
                    _sourceIid = attr.guid;
                    for (var i = 0; i < attr.cFuncs; i++)
                    {
                        srcInfo.GetFuncDesc(i, out var pf);
                        try
                        {
                            var fd = (FUNCDESC)Marshal.PtrToStructure(pf, typeof(FUNCDESC));
                            var names = new string[1];
                            srcInfo.GetNames(fd.memid, names, 1, out _);
                            _names[fd.memid] = names[0];
                        }
                        finally { srcInfo.ReleaseFuncDesc(pf); }
                    }
                }
                finally { srcInfo.ReleaseTypeAttr(pAttr); }
                var cpc = (IConnectionPointContainer)application;
                cpc.FindConnectionPoint(ref _sourceIid, out _cp);
                _cp.Advise(this, out _cookie);
                Log.Write("events: abonné (" + _names.Count + " événements)");
                return true;
            }
            catch (Exception ex) { Log.Write("events: abonnement impossible " + ex.GetType().Name); return false; }
        }

        public void Unadvise()
        {
            try { if (_cp != null && _cookie != 0) _cp.Unadvise(_cookie); } catch { }
            _cp = null; _cookie = 0;
        }

        private static bool FindSource(ITypeLib tlb, out ITypeInfo src)
        {
            src = null!;
            var n = tlb.GetTypeInfoCount();
            for (var i = 0; i < n; i++)
            {
                tlb.GetTypeInfoType(i, out var kind);
                if (kind != TYPEKIND.TKIND_COCLASS) continue;
                tlb.GetTypeInfo(i, out var co);
                co.GetDocumentation(-1, out var name, out _, out _, out _);
                if (name != "Application") continue;
                co.GetTypeAttr(out var pa);
                int count;
                try { count = ((TYPEATTR)Marshal.PtrToStructure(pa, typeof(TYPEATTR))).cImplTypes; }
                finally { co.ReleaseTypeAttr(pa); }
                for (var j = 0; j < count; j++)
                {
                    co.GetImplTypeFlags(j, out var flags);
                    if ((flags & IMPLTYPEFLAGS.IMPLTYPEFLAG_FSOURCE) != 0 && (flags & IMPLTYPEFLAGS.IMPLTYPEFLAG_FDEFAULT) != 0)
                    {
                        co.GetRefTypeOfImplType(j, out var href);
                        co.GetRefTypeInfo(href, out src);
                        return true;
                    }
                }
            }
            return false;
        }

        public CustomQueryInterfaceResult GetInterface(ref Guid iid, out IntPtr ppv)
        {
            if (iid == _sourceIid && _sourceIid != Guid.Empty)
            {
                ppv = Marshal.GetIDispatchForObject(this);
                return CustomQueryInterfaceResult.Handled;
            }
            ppv = IntPtr.Zero;
            return CustomQueryInterfaceResult.NotHandled;
        }

        // ---- IReflect : seul InvokeMember est utile (appel « [DISPID=n] ») ----
        public object? InvokeMember(string name, BindingFlags invokeAttr, Binder? binder, object? target, object?[]? args,
            ParameterModifier[]? modifiers, CultureInfo? culture, string[]? namedParameters)
        {
            try
            {
                var ev = name;
                if (name.StartsWith("[DISPID=", StringComparison.Ordinal))
                {
                    var id = int.Parse(name.Substring(8, name.Length - 9), CultureInfo.InvariantCulture);
                    ev = _names.TryGetValue(id, out var n) ? n : name;
                }
                _onEvent(ev, args ?? new object?[0]);
            }
            catch (Exception ex) { Log.Write("events: " + ex.GetType().Name); }
            finally
            {
                // Les arguments sont des références COM : on les libère pour ne pas retenir une présentation fermée.
                if (args != null) foreach (var a in args) Late.Release(a);
            }
            return null;
        }

        public Type UnderlyingSystemType => typeof(HostEventSink);
        public FieldInfo? GetField(string name, BindingFlags bindingAttr) => null;
        public FieldInfo[] GetFields(BindingFlags bindingAttr) => new FieldInfo[0];
        public MemberInfo[] GetMember(string name, BindingFlags bindingAttr) => new MemberInfo[0];
        public MemberInfo[] GetMembers(BindingFlags bindingAttr) => new MemberInfo[0];
        public MethodInfo? GetMethod(string name, BindingFlags bindingAttr) => null;
        public MethodInfo? GetMethod(string name, BindingFlags bindingAttr, Binder? binder, Type[] types, ParameterModifier[]? modifiers) => null;
        public MethodInfo[] GetMethods(BindingFlags bindingAttr) => new MethodInfo[0];
        public PropertyInfo[] GetProperties(BindingFlags bindingAttr) => new PropertyInfo[0];
        public PropertyInfo? GetProperty(string name, BindingFlags bindingAttr) => null;
        public PropertyInfo? GetProperty(string name, BindingFlags bindingAttr, Binder? binder, Type? returnType, Type[] types, ParameterModifier[]? modifiers) => null;
    }

    /// <summary>IDispatch minimal (GetTypeInfo) pour atteindre la bibliothèque de types de l'hôte.</summary>
    [ComImport, Guid("00020400-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IDispatchInfo
    {
        void GetTypeInfoCount(out uint pctinfo);
        void GetTypeInfo(uint iTInfo, int lcid, out ITypeInfo info);
    }
}
