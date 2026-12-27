#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
base="$PWD/build"
src="$base/native-src/app/src/main/cpp/third_party/ffmpeg"
abi=$1
case $abi in
 arm64-v8a) arch=aarch64; triple=aarch64-linux-android;;
 armeabi-v7a) arch=arm; triple=armv7a-linux-androideabi;;
 x86_64) arch=x86_64; triple=x86_64-linux-android;;
 host) ;;
 *) exit 1;;
esac
mkdir -p "$base/ff-$abi"; cd "$base/ff-$abi"
args=()
if [ "$abi" != host ]; then
 tc="$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/linux-x86_64"
 args=(--target-os=android --arch="$arch" --enable-cross-compile --cc="$tc/bin/${triple}29-clang" --cxx="$tc/bin/${triple}29-clang++" --ar="$tc/bin/llvm-ar" --nm="$tc/bin/llvm-nm" --ranlib="$tc/bin/llvm-ranlib" --strip="$tc/bin/llvm-strip" --sysroot="$tc/sysroot")
 if [ "$arch" = arm ]; then args+=(--cpu=armv7-a);fi
fi
"$src/configure" "${args[@]}" --prefix="$PWD/install" --enable-pic --disable-asm --disable-x86asm --disable-all --disable-debug --disable-network --disable-autodetect --enable-avcodec --enable-decoder=alac,aac --enable-static --disable-shared
make -j"${JOBS:-3}"
make install
