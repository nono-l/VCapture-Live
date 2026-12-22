"""Only uses loopback sockets. Self-signed CA is local to the test Java process."""
import asyncio,ssl,subprocess as sp,json,pathlib
def run(*cmd):
    return sp.run(cmd,check=True)
run('openssl','req','-x509','-newkey','rsa:2048','-keyout','private.pem','-out','cert.pem','-days','1','-nodes','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1')
pathlib.Path('trust.p12').unlink(missing_ok=True)
run('keytool','-importcert','-keystore','trust.p12','-storepass','loopback','-file','cert.pem','-noprompt')
async def pipe(r,w):
    try:
        while True:
            data=await r.read(16384)
            if not data:break
            w.write(data);await w.drain()
    except (ConnectionError,ssl.SSLError):pass
    finally:w.close()
async def relay(r,w):
    reader,writer=await asyncio.open_connection('127.0.0.1',19436)
    await asyncio.gather(pipe(r,writer),pipe(reader,w))
async def test():
    ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);ctx.load_cert_chain('cert.pem','private.pem')
    server=await asyncio.start_server(relay,'127.0.0.1',19437,ssl=ctx)
    for mode,port,key in [('rtmp',19436,'demo'),('rtmps',19437,''),('stop',19436,'demo'),('mobile',19436,'demo'),('mobileLow',19436,'demo')]:
        target='rtmp://127.0.0.1:19436/live/demo'
        dest='rtmps://127.0.0.1:19437/live/demo' if mode=='rtmps' else target[:-5]
        path=mode+'.flv'
        if mode.startswith('mobile'):
            video,audio=('100k','64k') if mode=='mobile' else ('48k','32k')
            run('ffmpeg','-loglevel','error','-y','-f','lavfi','-i','testsrc2=size=640x360:rate=8:d=2','-f','lavfi','-i','sine=frequency=660:sample_rate=48000:duration=2','-ac','2','-c:v','libx264','-profile:v','main','-b:v',video,'-maxrate',video,'-bufsize',video,'-bf','0','-g','16','-c:a','aac','-b:a',audio,'input.mp4')
            run('ffmpeg','-loglevel','error','-y','-stream_loop','2','-i','input.mp4','-acodec','copy','-vn','-f','adts','audio.aac')
            run('ffmpeg','-loglevel','error','-y','-i','input.mp4','-an','-c','copy','-bsf:v','h264_mp4toannexb','-f','h264','test.h264')
        rx=await asyncio.create_subprocess_exec('ffmpeg','-loglevel','fatal','-nostdin','-y','-listen','1','-timeout','10','-i',target,'-c','copy',path)
        await asyncio.sleep(.45)
        tx=await asyncio.create_subprocess_exec('java','-Djavax.net.ssl.trustStore=trust.p12','-Djavax.net.ssl.trustStorePassword=loopback','-cp','.','online.vtuder.vcapture.LiveTest','input.mp4','audio.aac',dest,key,mode)
        assert await asyncio.wait_for(tx.wait(),20)==0
        assert await asyncio.wait_for(rx.wait(),15)==0
        result=json.loads(sp.check_output(['ffprobe','-v','error','-count_packets','-show_entries','stream=codec_name,nb_read_packets,start_time:format=duration','-of','json',path]))
        a,b=sorted(result['streams'],key=lambda st:st["codec_name"],reverse=True)
        assert a['codec_name']=='h264' and b['codec_name']=='aac'
        assert abs(float(a['start_time'])-float(b['start_time']))<0.04
        if mode=='stop':assert 0<int(a['nb_read_packets'])<60
        elif mode.startswith('mobile'):
            assert int(a['nb_read_packets'])==32 and int(b['nb_read_packets'])==188
            meta=json.loads(sp.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=width,height,profile,r_frame_rate','-of','json',path]))['streams'][0]
            assert (meta['width'],meta['height'],meta['profile'],meta['r_frame_rate'])==(640,360,'Main','8/1'),meta
            print(meta)
        else:assert int(a['nb_read_packets'])==120 and int(b['nb_read_packets'])==188
        run('ffmpeg','-loglevel','error','-xerror','-i',path,'-f','null','-')
        print(mode,result,flush=True)
    server.close()
asyncio.run(test())
