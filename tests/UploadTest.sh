#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"/..
d=build/uploads
mkdir -p "$d"
java -jar build/ecj.jar -17 -proc:none -d "$d" app/src/main/java/online/vtuder/vcapture/{Trace,Publisher,LanMux,LanStats,LanUpload,LanServer}.java tests/UploadHost.java
python3 tests/UploadTest.py
