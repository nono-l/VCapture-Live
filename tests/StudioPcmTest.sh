#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"/..
mkdir -p build/pcm
s=app/src/main/java/online/vtuder/vcapture
java -jar build/ecj.jar -17 -proc:none -d build/pcm "$s/StudioPcm.java" "$s/StudioFrames.java" "$s/StudioCache.java" tests/StudioPcmTest.java tests/StudioFramesTest.java tests/StudioCacheTest.java
for t in StudioPcmTest StudioFramesTest StudioCacheTest; do java -cp build/pcm online.vtuder.vcapture.$t; done
