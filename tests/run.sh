#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"/..
s=app/src/main/java/online/vtuder/vcapture
d=build/test
mkdir -p "$d"
java -jar build/ecj.jar -17 -proc:none -d "$d" "$s/Project.java" "$s/Demo.java" tests/Fixture.java
java -cp "$d" online.vtuder.vcapture.Fixture "$d" app/src/main/assets
python3 tests/verify.py "$d"
