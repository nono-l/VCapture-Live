#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"/..
sdk="${ANDROID_JAR:-$ANDROID_HOME/platforms/android-35/android.jar}"
mkdir -p build/settings-test
cp="build/settings-test:build/classes:$sdk"
java -jar build/ecj.jar -1.8 -bootclasspath "$sdk" -proc:none -d build/settings-test -cp "$cp" tests/doubles/android/media/MediaFormat.java tests/EncodingTest.java
java -cp "$cp" online.vtuder.vcapture.EncodingTest
