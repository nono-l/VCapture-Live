"""Run after build.sh with SDK build-tools on PATH. Optional arg: signed test APK."""
import re, subprocess, sys, zipfile, pathlib, tarfile
root=pathlib.Path(__file__).resolve().parents[1]
apk=pathlib.Path(sys.argv[1]) if len(sys.argv)>1 else root/'build/aligned.apk'
dex=subprocess.check_output(['dexdump',str(apk)],text=True)
def methods(name):
    part=dex.split("Class descriptor  : 'L"+name+";'")[1].split("Class descriptor  : ")[0]
    return dict(re.findall(r"name\s+: '([^']+)'\s+type\s+: '([^']+)'",part))
receiver=methods('online/vtuder/vcapture/Receiver')
native=methods('io/github/jqssun/airplay/bridge/NativeBridge')
with tarfile.open(root/'mirror/upstream/android-airplay-server-v0.0.36.tar.gz') as tar:
    files=[tar.extractfile(s).read().decode() for s in tar.getnames() if s.endswith(('/android_raop_callbacks.c','/log_sink.h'))]
    callbacks=re.findall(r'GetMethodID\([^\n]*?"(on\w+)",\s*"([^"]+)"','\n'.join(files))
callbacks.append(("onMirrorPcm","([SIJ)V"))
assert len(callbacks)==22
for k,v in callbacks:assert receiver.get(k)==v,(k,v)
native=[k for k in native if k.startswith("native")]
assert len(native)==15
with zipfile.ZipFile(apk) as z:
    assert z.testzip() is None
    for abi in ['arm64-v8a','armeabi-v7a','x86_64']:
        paths=list((root/'app/src/main/jniLibs'/abi).glob('*.so'))
        assert len(paths)==3
        for p in paths: assert p.read_bytes()==z.read('lib/'+abi+'/'+p.name)
        assert z.read('lib/'+abi+'/libUVCCamera.so')
        lib=root/'app/src/main/jniLibs'/abi/'libairplay_native.so'
        symbols=subprocess.check_output(['readelf','--dyn-syms','-W',str(lib)],text=True)
        assert b"onMirrorPcm" in lib.read_bytes() and b"([SIJ)V" in lib.read_bytes() and b"liboboe.so" not in lib.read_bytes()
        for k in native:assert 'Java_io_github_jqssun_airplay_bridge_NativeBridge_'+k in symbols,k
        print(abi,len(native),'entry points,',len(callbacks),'callback signatures, UVC + 3 mirror libraries OK')
    assert z.read('assets/mirror/LICENSE')==(root/'mirror/LICENSE').read_bytes()
for perm in ('INTERNET','CHANGE_WIFI_MULTICAST_STATE','ACCESS_WIFI_STATE','ACCESS_NETWORK_STATE'):
    assert 'android.permission.'+perm in subprocess.check_output(['aapt','dump','permissions',str(apk)],text=True)
print('PASS Wi-Fi and multicast permissions, GPL notice')
