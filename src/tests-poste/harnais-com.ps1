param([string]$Dll)
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System; using System.Reflection; using System.Runtime.InteropServices;
public static class H {
 [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int Conn(IntPtr t, IntPtr app, int mode, IntPtr inst, ref IntPtr sa);
 [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int Arr(IntPtr t, ref IntPtr sa);
 [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int Dis(IntPtr t, int mode, ref IntPtr sa);
 [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int Ui(IntPtr t, IntPtr id, out IntPtr xml);
 [DllImport("oleaut32.dll")] static extern IntPtr SafeArrayCreateVector(ushort vt,int lb,uint n);
 static T Slot<T>(IntPtr p,int i){ return (T)(object)Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(Marshal.ReadIntPtr(p),i*IntPtr.Size),typeof(T)); }
 static IntPtr Qi(object o,string g){ IntPtr u=Marshal.GetIUnknownForObject(o),p; Guid id=new Guid(g); int hr=Marshal.QueryInterface(u,ref id,out p); Console.WriteLine("QI "+g.Substring(0,8)+" 0x"+hr.ToString("X8")); return p; }
 public static void Run(string dll){
  Type t=Assembly.LoadFrom(dll).GetType("Loriot.AddIn.Connect",true); object o=Activator.CreateInstance(t);
  IntPtr x=Qi(o,"B65AD801-ABAF-11D0-BB8B-00A0C90F2744"), r=Qi(o,"000C0396-0000-0000-C000-000000000046");
  object fake=Activator.CreateInstance(Type.GetTypeFromProgID("Scripting.Dictionary")); IntPtr d=Marshal.GetIDispatchForObject(fake);
  IntPtr sa=SafeArrayCreateVector(12,1,0);
  Console.WriteLine("OnConnection 0x"+Slot<Conn>(x,7)(x,d,1,d,ref sa).ToString("X8"));
  IntPtr xml; int hr=Slot<Ui>(r,7)(r,Marshal.StringToBSTR("Microsoft.PowerPoint.Presentation"),out xml);
  string s=Marshal.PtrToStringBSTR(xml)??""; new System.Xml.XmlDocument().LoadXml(s); Console.WriteLine("GetCustomUI 0x"+hr.ToString("X8")+" longueur "+s.Length);
  Console.WriteLine("OnStartupComplete 0x"+Slot<Arr>(x,10)(x,ref sa).ToString("X8"));
  object img=t.GetMethod("LoadImage").Invoke(o,new object[]{"accueil"}); Console.WriteLine("Image "+(img==null?"null":"ok"));
  Console.WriteLine("OnDisconnection 0x"+Slot<Dis>(x,8)(x,0,ref sa).ToString("X8"));
  Console.WriteLine("HARNAIS OK");
 } }
'@ -ReferencedAssemblies System.Xml
[H]::Run($Dll)
