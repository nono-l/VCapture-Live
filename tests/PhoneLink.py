"""Check strong symbols against the actual bundled libraries and API 29 stubs."""
import pathlib,os,re,subprocess
root=pathlib.Path(__file__).resolve().parents[1]
def read(lib,cmd):return subprocess.check_output(['readelf','-W',cmd,str(lib)],text=True)
def names(lib,undef):
 result=set()
 for line in read(lib,'--dyn-syms').splitlines():
  row=line.split()
  if len(row)>=8 and row[0].endswith(':') and row[4] in ('GLOBAL','WEAK') and (row[6]=='UND')==undef and (not undef or row[4]!='WEAK'):
   result.add(row[7].split('@')[0])
 return result
ndk=pathlib.Path(os.environ['ANDROID_NDK_HOME'])/'toolchains/llvm/prebuilt/linux-x86_64/sysroot/usr/lib'
for abi,target in [('arm64-v8a','aarch64-linux-android'),('armeabi-v7a','arm-linux-androideabi'),('x86_64','x86_64-linux-android')]:
 base=root/'app/src/main/jniLibs'/abi
 lib=base/'libairplay_native.so'
 needed=names(lib,True)
 for dll in re.findall(r'Shared library: \[(.+?)\]',read(lib,'-d')):
  file=base/dll if (base/dll).exists() else ndk/target/'29'/dll
  needed-=names(file,False)
 assert not needed,needed
 print('PASS all required receiver symbols available',abi)
