// SPDX-License-Identifier: GPL-3.0-only
// Java binding for jqssun/android-airplay-server v0.0.36, adapted 2026-12-26.
package io.github.jqssun.airplay.bridge;
import java.util.Map;
public final class NativeBridge {
    static { System.loadLibrary("airplay_native"); }
    public native long nativeInit(Object callback, byte[] id, String name, String key, boolean replace, boolean pin);
    public native int nativeStart(long h,int port);
    public native void nativeStop(long h);
    public native void nativeDestroy(long h);
    public native void nativeSetDisplaySize(long h,int w,int height,int fps);
    public native void nativeSetPlist(long h,String key,int value);
    public native void nativeSetH265Enabled(long h,boolean yes);
    public native void nativeSetCodecs(long h,boolean alac,boolean aac);
    public native void nativeSetHlsEnabled(long h,boolean yes);
    public native void nativeSetLang(long h,String lang);
    public native void nativeSetFeature(long h,int bit,boolean enabled);
    public native Map<String,String> nativeGetAirplayTxtRecords(long h);
    public native Map<String,String> nativeGetRaopTxtRecords(long h);
    public native String nativeGetRaopServiceName(long h);
    public native String nativeGetServerName(long h);
}
