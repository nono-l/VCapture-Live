package online.vtuder.vcapture;

import android.hardware.display.*;
import android.media.*;
import android.media.projection.MediaProjection;
import android.os.SystemClock;
import android.view.Surface;
import java.nio.ByteBuffer;

/** Compose a movie, the screen or UVC with a caption before encoding. */
final class Realtime {
    private static byte[] bytes(ByteBuffer b){
        if(b==null)return null;
        byte[] a=new byte[b.remaining()];b.get(a);return a;
    }
    static void run(Broadcast job,AudioDesk audio)throws Exception{
        int w=job.width,h=job.height,density=job.density;
        Show show=job.show;Input usb=job.usb;MediaProjection screen=job.projection;
        Commentary mix=job.mix;
        StudioGL gl=new StudioGL(w,h,job.inputWidth,job.inputHeight);
        MediaPlayer player=job.mode==Broadcast.FILE?new MediaPlayer():null;
        long duration=0;
        int rate=audio.rate();
        java.util.concurrent.atomic.AtomicBoolean completed=new java.util.concurrent.atomic.AtomicBoolean();
        java.util.concurrent.atomic.AtomicBoolean error=new java.util.concurrent.atomic.AtomicBoolean();
        Publisher net=show.net;
        Encoding options=job.encoding;
        int fps=options.fps;
        long frameNs=options.frameNs();
        MediaCodec video=null;
        Surface surface=null;VirtualDisplay display=null;
        boolean attached=false;
        try{
            Trace.step("H.264 エンコーダー選択・設定");
            video=EncoderSetup.configure(options,w,h,fps,screen!=null);
            job.encodingInfo=options.details(w,h,fps)+"\n"+video.getName()+"   /   AAC "+options.aac+" kbps";
            Trace.step("H.264 起動 "+video.getName());
            surface=video.createInputSurface();video.start();
            Publisher.Uplink uplink=net.uplink;
            if(uplink.enabled){
                try{
                    int min=video.getCodecInfo().getCapabilitiesForType("video/avc").getVideoCapabilities().getBitrateRange().getLower();
                    job.minimum=Math.max(48,(min+999)/1000);
                }catch(RuntimeException ignored){}
                Trace.note("上り自動調整 ON  映像 "+options.kbps+" kbps  下限 "+job.minimum+" kbps");
            }
            if(show.stopped)return;
            Trace.step("GPU 初期化 EGL / OpenGL");gl.init(surface);
            if(player!=null){
                Trace.step("動画を開く MediaPlayer.setDataSource");player.setDataSource(job.app,job.uri);player.setSurface(gl.input);
                player.setLooping(mix.loop);
                player.setOnCompletionListener(mp->completed.set(true));
                player.setOnErrorListener((mp,what,extra)->{Trace.note("MediaPlayer what="+what+" extra="+extra);error.set(true);return true;});
                Trace.step("動画の再生準備 MediaPlayer.prepare");player.prepare();duration=player.getDuration()*1000L;
                if(duration<=0)throw new AudioDesk.Problem("動画の長さを取得できません");
            }
            net.open(job.address);
            if(show.stopped)return;
            if(player!=null){
                Trace.step("動画の再生開始");float volume=job.listen?1:0;player.setVolume(volume,volume);player.start();
            }else if(screen!=null){
                Trace.step("画面キャプチャ開始");display=screen.createVirtualDisplay("V Capture",job.inputWidth,job.inputHeight,density,DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,gl.input,null,null);
                if(display==null)throw new AudioDesk.Problem("画面の共有を開始できませんでした");
            }else if(job.desk!=null){
                Trace.step("切替配信・待機画面");
            }else if(job.mode==Broadcast.STUDIO){
                Trace.step("STUDIO 作品プレビュー開始");
                job.studio.start();
            }else{Trace.step("USB 映像入力開始");usb.renderer.addSlaveSurface(3,gl.input,true,-1);attached=true;}
            Trace.step("H.264 最初のキーフレーム待ち");
            MediaCodec.BufferInfo info=new MediaCodec.BufferInfo();
            long start=0,first=0,last=-1,samples=0,packets=0,signal=System.nanoTime();
            byte[] avc=null;
            long nextFrame=0,loopAt=duration,monitorAt=0;
            while(!show.stopped){
                long now=System.nanoTime();
                if(start!=0 && ((job.studio!=null && job.studio.limitUs>0 && (now-start)/1000>=job.studio.limitUs) || (job.desk!=null && job.desk.limitUs>0 && (now-start)/1000>=job.desk.limitUs))){
                    Trace.note("タイマーで停止");show.cancel();return;
                }
                if(uplink.enabled && uplink.suggested>0 && !job.retryLower){
                    int next=Math.max(job.minimum,uplink.suggested);
                    if(next<uplink.target){
                        int before=uplink.target;
                        job.rememberLimit(next);
                        android.os.Bundle params=new android.os.Bundle();
                        params.putInt(MediaCodec.PARAMETER_KEY_VIDEO_BITRATE,next*1000);
                        try{
                            video.setParameters(params);
                            uplink.changed(next,now/1000000);
                            Trace.note("送信遅延  実測 "+uplink.rate+" kbps  映像目標 "+before+" → "+next+" kbps");
                            job.encodingInfo=options.limited(next).details(w,h,fps)+"\n上り自動調整  ／  AAC "+options.aac+" kbps";
                        }catch(RuntimeException unsupported){
                            Trace.note("動的変更に失敗  次回 "+next+" kbps  "+Trace.details(unsupported));
                            job.retryLower=true;
                            job.encodingInfo="動的変更不可  次回の映像上限 "+next+" kbps";
                        }
                    }else{
                        uplink.enabled=false;
                        Trace.note("エンコーダーの映像下限 "+job.minimum+" kbps に到達");
                    }
                }
                if(now>=nextFrame){
                    if(nextFrame==0 || now-nextFrame>=frameNs)nextFrame=now;
                    gl.render(job,nextFrame);nextFrame+=frameNs;
                }
                if(usb!=null && SystemClock.elapsedRealtime()-usb.lastFrame>4000)
                    throw new AudioDesk.Problem("USB映像が途切れたため配信を終了しました");
                if(error.get())throw new AudioDesk.Problem("動画を再生できません。H.264 / AAC の MP4 をお試しください。");
                if(player!=null && start!=0){
                    if(completed.get() || (!mix.loop && mix.elapsed>=loopAt)){
                        audio.end();byte[] tail;
                        while((tail=audio.poll(true))!=null)net.packet(false,true,false,packets++*1024000L/rate,0,tail);
                        net.finish();return;
                    }
                    if(mix.elapsed>=loopAt){
                        loopAt+=duration;audio.rewind();job.cycle++;
                    }
                    if(mix.elapsed>=monitorAt){
                        float volume=job.listen?1:0;player.setVolume(volume,volume);
                        long target=(mix.elapsed%duration)/1000;
                        if(Math.abs(player.getCurrentPosition()-target)>350 && target>300 && target<duration/1000-300)
                            player.seekTo(target,MediaPlayer.SEEK_CLOSEST);
                        monitorAt=mix.elapsed+500000;
                    }
                }
                int id=video.dequeueOutputBuffer(info,Math.min(5000L,Math.max(0L,(nextFrame-System.nanoTime())/1000)));
                if(id==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED){
                    MediaFormat f=video.getOutputFormat();
                    avc=Avc.config(bytes(f.getByteBuffer("csd-0")),bytes(f.getByteBuffer("csd-1")));
                }else if(id>=0){
                    byte[] b;
                    try{
                        ByteBuffer data=video.getOutputBuffer(id);
                        data.position(info.offset);data.limit(info.offset+info.size);b=bytes(data);
                    }finally{video.releaseOutputBuffer(id,false);}
                    boolean sync=(info.flags&MediaCodec.BUFFER_FLAG_KEY_FRAME)!=0;
                    if(b.length>0 && (info.flags&MediaCodec.BUFFER_FLAG_CODEC_CONFIG)==0 && (start!=0 || sync)){
                        signal=System.nanoTime();
                        if(start==0){
                            if(avc==null)throw new Trace.Fault("H.264 の初期化情報を取得できませんでした");
                            net.headers(w,h,fps,avc,rate==48000?new byte[]{0x11,(byte)0x90}:new byte[]{0x12,0x10},rate,2,0);
                            start=System.nanoTime();first=info.presentationTimeUs;job.status=job.lan!=null?"Wi-Fi テスト中":"配信中";job.onAir();
                        }
                        long ms=(info.presentationTimeUs-first)/1000;
                        long clock=(signal-start)/1000000L;
                        if(ms<=last || Math.abs(ms-clock)>1000)ms=clock;
                        ms=Math.max(last+1,ms);
                        net.packet(true,sync,false,ms,0,Avc.packet(b));last=ms;
                    }
                }
                if(System.nanoTime()-signal>7000000000L)throw new AudioDesk.Problem("映像信号が届かないため配信を停止しました");
                if(start!=0){
                    mix.elapsed=(System.nanoTime()-start)/1000;
                    if(mix.elapsed-samples*1000000L/rate>3000000L)throw new AudioDesk.Problem(job.lan!=null?"音声処理が追い付かないため停止しました":"送信が追い付かないため停止しました。回線を確認してください。");
                    while(!show.stopped && samples*1000000L/rate<=mix.elapsed){
                        audio.feed(1024);samples+=1024;
                        byte[] a;
                        while((a=audio.poll(false))!=null)net.packet(false,true,false,packets++*1024000L/rate,0,a);
                    }
                }
            }
        }finally{
            if(job.desk!=null)job.desk.close();
            if(job.studio!=null)job.studio.close();
            net.close();
            if(player!=null)player.release();
            if(display!=null)display.release();
            if(attached)usb.renderer.removeSlaveSurface(3);
            gl.close();
            if(video!=null){try{video.stop();}catch(Exception ignored){}video.release();}if(surface!=null)surface.release();
        }
    }
}
