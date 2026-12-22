#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"/..
d=build/switch
mkdir -p "$d"
java -jar build/ecj.jar -17 -proc:none -d "$d" app/src/main/java/online/vtuder/vcapture/{SourceSwitch,Standby}.java tests/StandbyTest.java
java -cp "$d" online.vtuder.vcapture.StandbyTest "$d/standby.pcm"
ffmpeg -v error -y -f s16le -ar 48000 -ac 2 -i "$d/standby.pcm" -b:a 192k "$d/VCapture-Standby.mp3"
