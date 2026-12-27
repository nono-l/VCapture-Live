#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"/..
d=build/room-test
jar=build/android-json.jar
java -jar build/ecj.jar -17 -proc:none -d "$d" -cp "$jar:$d" app/src/main/java/online/vtuder/vcapture/RoomDirectory.java tests/DirectoryTest.java
java -cp "$d:$jar" online.vtuder.vcapture.DirectoryTest "$@"
python3 tests/DirectoryTest.py "$@"
