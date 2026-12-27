#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"/..
d=build/hubs
mkdir -p "$d"
jar=build/android-json.jar
java -jar build/ecj.jar -17 -proc:none -d "$d" -cp "$jar" app/src/main/java/online/vtuder/vcapture/{StudioArchive,SampleHub}.java tests/SampleHubTest.java
echo "203.0.113.1 rosemary.vtuder.online" > "$d/hosts"
java -Djdk.net.hosts.file="$d/hosts" -cp "$d:$jar" online.vtuder.vcapture.SampleHubTest "$@"
