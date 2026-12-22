#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"/..
mkdir -p build/showroom-test
jar=build/android-json.jar
if [ ! -e "$jar" ]; then
  curl -fLsS https://repo.maven.apache.org/maven2/com/vaadin/external/google/android-json/0.0.20131108.vaadin1/android-json-0.0.20131108.vaadin1.jar -o "$jar"
fi
echo "dfb7bae2f404cfe0b72b4d23944698cb716b7665171812a0a4d0f5926c0fac79  $jar" | sha256sum -c -
java -jar build/ecj.jar -17 -proc:none -d build/showroom-test -cp "$jar" app/src/main/java/online/vtuder/vcapture/{Publisher,Trace,ShowroomAccess,SealedEndpoint}.java tests/ShowroomTest.java
java -cp "build/showroom-test:$jar" online.vtuder.vcapture.ShowroomTest
