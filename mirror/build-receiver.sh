#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
ndk="${ANDROID_NDK_HOME:?Use NDK r27c}"
(cd upstream && sha256sum -c SHA256SUMS)
if [ ! -d build/native-src ];then bash unpack-upstream.sh;fi
if [ ! -f build/integrated ];then python3 integrate.py; touch build/integrated;fi
export PATH="$ndk/toolchains/llvm/prebuilt/linux-x86_64/bin:$PATH"
for abi in arm64-v8a armeabi-v7a x86_64;do
 case $abi in
  arm64-v8a) ssl=android-arm64;;
  armeabi-v7a) ssl=android-arm;;
  x86_64) ssl=android-x86_64;;
 esac
 if [ ! -e "build/ssl-$abi/done" ]; then
  mkdir -p "build/ssl-$abi"
  tar -xzf upstream/openssl-3.4.4.tar.gz -C "build/ssl-$abi" --strip-components=1
  (cd "build/ssl-$abi"; ANDROID_NDK_ROOT="$ndk" perl Configure "$ssl" -D__ANDROID_API__=29; make -j4 build_generated;touch done)
 fi
 if [ ! -e "build/ff-$abi/install/lib/libavcodec.a" ];then bash codecs.sh "$abi";fi
 dest="$PWD/build/receiver-$abi"
 cmake -G Ninja -S build/native-src/app/src/main/cpp -B "$dest" -DVCM="$PWD" -DCMAKE_TOOLCHAIN_FILE="$ndk/build/cmake/android.toolchain.cmake" -DANDROID_ABI="$abi" -DANDROID_PLATFORM=android-29 -DANDROID_STL=c++_shared -DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON -DCMAKE_BUILD_TYPE=Release
 cmake --build "$dest" -j6
 "$ndk/toolchains/llvm/prebuilt/linux-x86_64/bin/llvm-strip" --strip-unneeded "$dest/libairplay_native.so" -o "../app/src/main/jniLibs/$abi/libairplay_native.so"
done
