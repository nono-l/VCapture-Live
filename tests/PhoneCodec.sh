#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"/..
# Host test dependencies: compiler, FFmpeg CLI, FDK AAC development package, numpy.
d="$PWD/build/phone"
m="$PWD/mirror"
ff="$m/build/ff-host/install"
[ -f "$ff/lib/libavcodec.a" ] || bash mirror/codecs.sh host
mkdir -p "$d"
g++ -std=c++17 -O2 tests/PhoneCodec.cpp mirror/program_audio.cpp -I"$m" -I"$m/build/native-src/app/src/main/cpp" -I"$ff/include" "$ff/lib/libavcodec.a" "$ff/lib/libavutil.a" -I"${FDK_INCLUDE:-/usr/include}" "${FDK_LIBRARY:--lfdk-aac}" -lm -lpthread -o "$d/codec"
cd "$d"
ffmpeg -v error -y -f lavfi -i 'aevalsrc=0.25*sin(550*2*PI*t)|0.21*sin(880*2*PI*t):s=44100:d=1.4' -sample_fmt s16p -c:a alac alac.m4a
python3 - <<'PY'
import json,struct,subprocess
data=open("alac.m4a","rb").read()
with open("alac.bin","wb") as f:
 for p in json.loads(subprocess.check_output(['ffprobe','-v','error','-show_packets','-of','json','alac.m4a']))['packets']:
  if p["duration"]!=4096:continue
  n=int(p['size']);start=int(p['pos'])
  f.write(struct.pack('<i',n)+data[start:start+n])
PY
./codec
python3 - <<'PY'
import numpy as np
for name in ('eld','eld512','lc','alac'):
 a=np.fromfile(name+'.pcm',dtype='<i2').reshape(-1,2)[8000:52100]
 assert len(a)==44100
 assert np.max(np.abs(a),axis=0).min()>4500
 peak=np.abs(np.fft.rfft(a,axis=0)).argmax(axis=0)
 assert tuple(peak)==(550,880),peak
 print('PASS',name,'channel peaks',*peak,'Hz')
PY
