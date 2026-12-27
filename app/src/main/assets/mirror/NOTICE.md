# VMirror — third-party notices

VMirror 0.1.0, 2026-12-26. GNU GPL version 3. See LICENSE for the full terms.
New Java UI, lifecycle, network discovery, receiver integration and rendering code.
The Java JNI binding adapts the interface of jqssun/android-airplay-server.
This is an independent project. No affiliation with Apple or upstream maintainers is implied.

The unchanged libraries libcrypto.so and libc++_shared.so
are from the arm64-v8a, armeabi-v7a and x86_64 directories of the following release.

- https://github.com/jqssun/android-airplay-server/releases/tag/v0.0.36
- app-release.apk SHA-256 b8c7c595ed93f91562feedce92c27800f08f9c84df424f6ac2045e82324cf2a4
- https://github.com/FDH2/UxPlay (GPL v3)
- https://github.com/libimobiledevice/libplist (LGPL)
- https://github.com/FFmpeg/FFmpeg (see upstream build configuration and COPYING files)
- https://github.com/viaduck/openssl-cmake
- https://github.com/openssl/openssl (3.4.4, Apache License 2.0)
- https://github.com/google/oboe (1.9.3, Apache License 2.0)
- Android NDK 27.0.12077973 libc++ (LLVM, Apache License 2.0 with LLVM Exceptions).
- Gradle wrapper from android-airplay-server, distribution set to Gradle 8.9 (Apache License 2.0).

Upstream archives retain their original copyright notices, license files, source headers and build instructions.
The four submodule archive names include their exact Git revisions. See upstream/SHA256SUMS.

V Capture Live 0.8.15, 2026-12-27. Based on the supplied VMirror 0.1.0.
The JNI bridge and libairplay_native.so were rebuilt for PCM delivery. The receiver and video decoder
were adapted for a single, audiovisual SwitchDesk input and a borrowed Surface.
VMirror UI is replaced by the V Capture pairing dialog and a gated local preview.
The combined test distribution is provided under GPL v3, subject to the original
notices and licenses of the included components. No warranty.
See VCapture-v0.8.15-source-handoff.zip for application and mirror/upstream sources.

2026-12-27: program_audio.cpp replaces the Oboe speaker output with a PCM sink.
Android NDK r27c. The FFmpeg static libraries are built from the bundled source with
AAC and ALAC decoding. See mirror/build-receiver.sh, integrate.py and codecs.sh.
The audio profile configuration comes from the original audio_decoder.h.
No FDK encoder is distributed with the app. It is used only to create synthetic test packets.
