package online.vtuder.vcapture;

import android.media.*;
import android.os.Bundle;
import android.view.Surface;
import com.serenegiant.opengl.renderer.RendererHolder;
import com.serenegiant.usb.Size;
import java.io.*;
import java.nio.ByteBuffer;

/** One uninterrupted encoder. A new container starts only on a sync frame. */
final class Recorder {
    private final RendererHolder renderer;
    private final Size size;
    private final Encoding encoding;
    private final int fps;
    volatile String codecName;
    private final File dir;
    private final AudioDeviceInfo source;
    private volatile boolean stopping, audioStop;
    private volatile String audioError;
    volatile long elapsed;
    volatile int parts,level;
    String warning="";
    Project project;
    private AudioRecord input;
    private Thread reader;
    private MediaMuxer mux;
    private int track,frames;
    private long base=-1,previous=-1,pcmStart,origin=-1;
    private MediaFormat format;
    private boolean requested;
    private static long now(){return System.nanoTime()/1000;}
    Recorder(RendererHolder r,Size s,File root,AudioDeviceInfo usb,Encoding options){
        renderer=r;size=s;dir=root;source=usb;encoding=options;fps=options.recordRate(size.fps);
    }
    void stop(){stopping=true;}
    private int startPcm() throws Exception{
        if(source==null) return 0;
        for(int ch:new int[]{2,1}){
            int mask=ch==2?AudioFormat.CHANNEL_IN_STEREO:AudioFormat.CHANNEL_IN_MONO;
            int min=AudioRecord.getMinBufferSize(Project.RATE,mask,AudioFormat.ENCODING_PCM_16BIT);
            if(min<=0) continue;
            try{
                input=new AudioRecord(MediaRecorder.AudioSource.MIC,Project.RATE,mask,
                        AudioFormat.ENCODING_PCM_16BIT,Math.max(32768,min*3));
                if(input.getState()!=AudioRecord.STATE_INITIALIZED || !input.setPreferredDevice(source))
                    throw new IOException();
                input.startRecording();
                if(input.getRecordingState()!=AudioRecord.RECORDSTATE_RECORDING) throw new IOException();
                byte[] warmup=new byte[1920];
                for(int i=0;i<12 && !routed();i++) input.read(warmup,0,warmup.length);
                if(!routed()) throw new IOException();
                pcmStart=now();
                return ch;
            }catch(Exception e){
                if(input!=null) input.release();
                input=null;
            }
        }
        throw new IOException("USB音声を選択できません。USBの設定を確認するか、無音でお試しください。");
    }
    private boolean routed(){
        AudioDeviceInfo d=input.getRoutedDevice();
        return d!=null && d.getId()==source.getId();
    }
    private void readPcm(){
        android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_AUDIO);
        byte[] buffer=new byte[3840];
        try(OutputStream out=new BufferedOutputStream(new FileOutputStream(project.pcm()),65536)){
            while(!audioStop){
                int n=input.read(buffer,0,buffer.length);
                if(audioStop) break;
                if(n<=0 || !routed()) throw new IOException("USB音声が途切れたため録画を終了しました");
                out.write(buffer,0,n);
                int peak=0;
                for(int k=1;k<n;k+=2)
                    peak=Math.max(peak,Math.abs((buffer[k]<<8)|(buffer[k-1]&255)));
                level=peak;
            }
        }catch(Exception e){if(!audioStop){audioError=e.getMessage(); stopping=true;}}
    }
    private void finishPart(long length) throws IOException{
        MediaMuxer m=mux; mux=null;
        try{m.stop();}finally{m.release();}
        if(frames<2 || length<100000){
            project.video(project.lengths.size()).delete();
            return;
        }
        project.add(length);
        project.checkpoint(); parts=project.lengths.size();
    }
    private void sample(MediaCodec codec,ByteBuffer data,MediaCodec.BufferInfo info) throws Exception{
        boolean sync=(info.flags&MediaCodec.BUFFER_FLAG_KEY_FRAME)!=0;
        long pts=info.presentationTimeUs;
        if(origin<0){
            if(!sync) return;
            origin=pts;
            if(input!=null){
                long current=now();
                long first=(Math.abs(pts-current)<1500000)?pts:current;
                project.audioOffset=Math.max(-300000,first-pcmStart);
            }
        }
        if(pts<=previous) return;
        if(mux!=null && pts-base>=7_500_000 && sync) finishPart(Math.min(9_950_000,pts-base));
        if(mux==null){
            base=pts;frames=0;requested=false;
            mux=new MediaMuxer(project.video(parts).getPath(),MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
            track=mux.addTrack(format); mux.start();
        }
        if(pts-base>9_750_000){warning="キーフレーム間隔が長いため終了しました";stopping=true;return;}
        if(pts-base>7_500_000 && !requested){
            Bundle b=new Bundle(); b.putInt(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME,0);
            codec.setParameters(b); requested=true;
        }
        info.presentationTimeUs=pts-base;
        mux.writeSampleData(track,data,info);
        previous=pts; elapsed=pts-origin;frames++;
    }
    void run(){
        MediaCodec codec=null; Surface surface=null;
        boolean attached=false,draining=false,started=false;
        try{
            int ch=startPcm();
            project=new Project(dir,size.width,size.height,ch);
            if(ch>0){reader=new Thread(this::readPcm,"UAC");reader.start();}
            codec=EncoderSetup.configure(encoding,size.width,size.height,fps,false);
            codecName=encoding.details(size.width,size.height,fps)+"\n"+codec.getName();
            surface=codec.createInputSurface(); codec.start(); started=true;
            renderer.addSlaveSurface(2,surface,true,-1); attached=true;
            MediaCodec.BufferInfo info=new MediaCodec.BufferInfo();
            long last=now(),deadline=0,nextCheck=last;
            while(true){
                long tick=now();
                if(!draining && tick-last>4000000){warning="映像の入力が停止しました"; stopping=true;}
                if(!draining && tick>nextCheck){
                    nextCheck=tick+1000000;
                    if(dir.getUsableSpace()<64L*1024*1024){warning="空き容量が少ないため停止しました";stopping=true;}
                    if(elapsed>=1_800_000_000L){warning="1回の録画上限（30分）に達しました";stopping=true;}
                }
                if(stopping && !draining){
                    audioStop=true;
                    renderer.removeSlaveSurface(2);attached=false;
                    codec.signalEndOfInputStream(); draining=true;deadline=now()+2000000;
                }
                if(draining && tick>deadline) break;
                int id=codec.dequeueOutputBuffer(info,20000);
                if(id==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) format=codec.getOutputFormat();
                if(id<0) continue;
                try{
                    if(info.size>0 && (info.flags&MediaCodec.BUFFER_FLAG_CODEC_CONFIG)==0){
                        // RendererHolder clears its surface on removal. Do not append that black frame.
                        if(!draining || info.presentationTimeUs<deadline-2_000_000-10_000)
                            sample(codec,codec.getOutputBuffer(id),info);
                        last=now();
                    }
                }finally{codec.releaseOutputBuffer(id,false);}
                if((info.flags&MediaCodec.BUFFER_FLAG_END_OF_STREAM)!=0) break;
            }
        }catch(Exception e){warning="録画エラー  "+e.toString();}
        finally{
            audioStop=true;
            if(input!=null){
                try{input.stop();}catch(Exception ignored){}
                try{if(reader!=null) reader.join(1500);}catch(InterruptedException ignored){}
                input.release();
            }
            if(audioError!=null) warning=audioError;
            if(attached) try{renderer.removeSlaveSurface(2);}catch(Exception ignored){}
            if(codec!=null){
                if(started) try{codec.stop();}catch(Exception ignored){}
                codec.release();
            }
            if(surface!=null)surface.release();
            if(mux!=null){
                try{finishPart(previous-base+1_000_000L/fps);}
                catch(Exception e){warning="最後の区間を保存できませんでした  "+e;}
            }
            if((project==null || project.duration==0) && warning.isEmpty()) warning="録画が短すぎます。映像を確認して再度お試しください。";
        }
    }
}
