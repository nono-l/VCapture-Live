#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"/..
d=build/diagnostics
mkdir -p "$d"
java -jar build/ecj.jar -17 -proc:none -d "$d" app/src/main/java/online/vtuder/vcapture/{Trace,Publisher,SealedEndpoint}.java tests/DiagnosticsTest.java tests/ConnectTest.java tests/UplinkTest.java
java -cp "$d" online.vtuder.vcapture.DiagnosticsTest
java -cp "$d" online.vtuder.vcapture.ConnectTest
java -cp "$d" online.vtuder.vcapture.UplinkTest
