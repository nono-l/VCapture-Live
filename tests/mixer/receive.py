import subprocess as sp, json, time
rx=sp.Popen(['ffmpeg','-nostdin','-v','fatal','-y','-listen','1','-timeout','12','-i','rtmp://127.0.0.1:19458/live/switch','-c','copy','received.flv'])
try:
    time.sleep(.6)
    sp.run(['java','-cp','.','online.vtuder.vcapture.SwitchTest','send'],check=True,timeout=20)
    assert rx.wait(timeout=15)==0
finally:
    if rx.poll() is None:rx.kill()
packets=json.loads(sp.check_output(['ffprobe','-v','error','-show_entries','packet=codec_type,dts','-of','json','received.flv']))['packets']
for track,spacing,count in [('video',125,64),('audio',22,375)]:
    ts=[int(p['dts']) for p in packets if p['codec_type']==track]
    assert len(ts)==count and all(0<y-x<=spacing for x,y in zip(ts,ts[1:])),(len(ts),track)
    print(track,len(ts),'packets, monotone timestamps')
raw=sp.check_output(['ffmpeg','-v','error','-xerror','-i','received.flv','-vf','scale=1:1','-pix_fmt','rgb24','-f','rawvideo','-'])
for i,color in enumerate([0x202040,0xee2020,0xeeee20,0x2020ee,0x20ee20,0x202040,0x202040,0xee2020]):
    offset=3*(i*8+4)
    assert all(abs(x-y)<15 for x,y in zip(raw[offset:offset+3],color.to_bytes(3,'big')))
print('PASS one loopback RTMP connection, 8 scenes, no gaps')
