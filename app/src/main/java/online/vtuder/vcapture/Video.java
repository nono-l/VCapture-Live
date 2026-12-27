// SPDX-License-Identifier: GPL-3.0-only
// Adapted for V Capture Live on 2026-12-27.
package online.vtuder.vcapture;

import android.media.*;
import android.view.Surface;
import android.os.*;
import android.util.Log;
import java.nio.ByteBuffer;
import java.util.concurrent.atomic.AtomicInteger;

// Decode complete Annex B access units on a single worker. Drain even on a still screen.
final class Video {
    interface Events {
        void picture(int w,int h);
        void videoError();
        void videoTime(long pts);
    }
    private final HandlerThread thread=new HandlerThread("VMirror-video");
    private final Handler worker;
    private final Events events;
    private final AtomicInteger queued=new AtomicInteger();
    private final MediaCodec.BufferInfo info=new MediaCodec.BufferInfo();
    private Surface screen;
    private MediaCodec codec;
    private int width,height,actualW,actualH,frames,failures;
    private boolean hevc;
    private volatile boolean closed;
    Video(Surface screen,int w,int h,Events events) {
        this.screen=screen; this.events=events; width=w; height=h;
        thread.start(); worker=new Handler(thread.getLooper());
    }
    void size(int w,int h) {
        if (w<16||h<16||w>4096||h>4096) return;
        worker.post(()->{if(width!=w||height!=h){release(); width=w; height=h;}});
    }
    void input(byte[] bytes,long time,boolean h265) {
        if(closed||bytes==null||bytes.length<5)return;
        if(queued.incrementAndGet()>18){queued.decrementAndGet();return;}
        worker.post(()->{
            try{if(!closed) feed(bytes,time,h265);}
            catch(Exception ex){failed(ex);}
            finally{queued.decrementAndGet();}
        });
    }
    void close(){
        closed=true;
        worker.post(()->{release();thread.quitSafely();});
    }
    private void release() {
        worker.removeCallbacks(tick);
        if(codec!=null){
            try{codec.stop();}catch(Exception ignored){}
            try{codec.release();}catch(Exception ignored){}
            codec=null;
        }
        frames=0;
    }
    private void failed(Exception e){
        Log.w("VMirror","Video decoder",e);
        release();
        if(++failures<=2&&!closed)events.videoError();
    }
    private final Runnable tick=new Runnable(){
        public void run(){
            if(closed||codec==null)return;
            try{drain();worker.postDelayed(this,12);}catch(Exception e){failed(e);}
        }
    };
    private void start(boolean h265)throws Exception{
        hevc=h265;actualW=width;actualH=height;
        String mime=hevc?"video/hevc":"video/avc";
        MediaFormat f=MediaFormat.createVideoFormat(mime,width,height);
        f.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE,Math.max(width*height,1048576));
        f.setInteger(MediaFormat.KEY_FRAME_RATE,30);
        Exception failure=null;
        for(MediaCodecInfo c:new MediaCodecList(MediaCodecList.REGULAR_CODECS).getCodecInfos()){
            if(c.isEncoder())continue;
            for(String t:c.getSupportedTypes()){
                if(!t.equalsIgnoreCase(mime))continue;
                try{
                    codec=MediaCodec.createByCodecName(c.getName());
                    codec.configure(f,screen,null,0);codec.start();
                    worker.post(tick);
                    return;
                }catch(Exception ex){failure=ex;release();}
            }
        }
        throw new IllegalStateException("No working decoder",failure);
    }
    private void feed(byte[] data,long ns,boolean h265)throws Exception{
        if(!screen.isValid())return;
        if(codec!=null&&h265!=hevc)release();
        if(codec==null){
            if(!StreamMath.canStart(data,h265))return;
            start(h265);
        }
        for(int i=0;i<24;i++){
            drain();
            int index=codec.dequeueInputBuffer(4000);
            if(index<0)continue;
            ByteBuffer b=codec.getInputBuffer(index);
            b.clear();b.put(data);
            codec.queueInputBuffer(index,0,data.length,ns/1000L,0);
            drain();return;
        }
        throw new IllegalStateException("Decoder stalled");
    }
    @SuppressWarnings("deprecation")
    private void drain(){
        while(true){
            int i=codec.dequeueOutputBuffer(info,0);
            if(i==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED){
                MediaFormat f=codec.getOutputFormat();
                int w=f.getInteger("crop-right",f.getInteger(MediaFormat.KEY_WIDTH,width)-1)-f.getInteger("crop-left",0)+1;
                int h=f.getInteger("crop-bottom",f.getInteger(MediaFormat.KEY_HEIGHT,height)-1)-f.getInteger("crop-top",0)+1;
                if(w>0&&h>0){actualW=w;actualH=h;frames=0;}
                continue;
            }
            if(i==MediaCodec.INFO_OUTPUT_BUFFERS_CHANGED)continue;
            if(i<0)return;
            boolean display=(info.flags&MediaCodec.BUFFER_FLAG_CODEC_CONFIG)==0;
            codec.releaseOutputBuffer(i,display);
            if(display&&!closed)events.videoTime(info.presentationTimeUs*1000L);
            if(display&&frames++==0&&!closed){failures=0;events.picture(actualW,actualH);}
        }
    }
}
