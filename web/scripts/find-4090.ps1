# DXGI adapter enumeration, equivalent to the adapter listing in chrome://gpu.
# It only reads descriptors, without launching a browser or creating a GPU device.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class CaptureDxgi {
    [DllImport("dxgi.dll")]
    static extern int CreateDXGIFactory1(ref Guid iid, out IntPtr factory);

    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    delegate int EnumAdapters1(IntPtr factory, uint index, out IntPtr adapter);

    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    delegate int GetDesc1(IntPtr adapter, out AdapterDesc desc);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct AdapterDesc {
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
        public string Description;
        public uint VendorId, DeviceId, SubSysId, Revision;
        public UIntPtr DedicatedVideoMemory, DedicatedSystemMemory, SharedSystemMemory;
        public uint LuidLow, LuidHigh, Flags;
    }

    static IntPtr Method(IntPtr instance, int index) {
        return Marshal.ReadIntPtr(Marshal.ReadIntPtr(instance), index * IntPtr.Size);
    }

    public static string Luid() {
        var iid = new Guid("770aae78-f26f-4dba-a829-253c83d1b387");
        IntPtr factory;
        Marshal.ThrowExceptionForHR(CreateDXGIFactory1(ref iid, out factory));
        try {
            var enumerate = (EnumAdapters1)Marshal.GetDelegateForFunctionPointer(Method(factory, 12), typeof(EnumAdapters1));
            for (uint index = 0; ; index++) {
                IntPtr adapter;
                int hr = enumerate(factory, index, out adapter);
                if (hr == unchecked((int)0x887A0002)) break;
                Marshal.ThrowExceptionForHR(hr);
                try {
                    var getDesc = (GetDesc1)Marshal.GetDelegateForFunctionPointer(Method(adapter, 10), typeof(GetDesc1));
                    AdapterDesc desc;
                    Marshal.ThrowExceptionForHR(getDesc(adapter, out desc));
                    if (desc.VendorId == 0x10de && desc.DeviceId == 0x2684)
                        return desc.LuidHigh + "," + desc.LuidLow;
                } finally { Marshal.Release(adapter); }
            }
        } finally { Marshal.Release(factory); }
        throw new InvalidOperationException("No DXGI adapter 10DE:2684.");
    }
}
'@
[CaptureDxgi]::Luid()
