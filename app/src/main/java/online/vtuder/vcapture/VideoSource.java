package online.vtuder.vcapture;

import android.content.Context;
import android.media.*;
import android.net.Uri;
import android.view.Surface;
import java.util.concurrent.ArrayBlockingQueue;

/** File I/O, player preparation and audio decoding never block the publisher. */
final class VideoSource implements Runnable {
    private final Context app;
    private final Uri file;
    private final Surface surface;
    private final boolean sound;
    private final Thread thread;
    private final ArrayBlockingQueue<short[]> pcm=new ArrayBlockingQueue<>(10);
    volatile int width,height;
    volatile boolean failed,closed,audioError;
    private long skipped;
    VideoSource(Context context,Uri uri,Surface output,boolean audio){
        app=context;file=uri;surface=output;sound=audio;
        thread=new Thread(this,"Switch movie");thread.start();
    }
    public void run(){
        MediaPlayer player=null;
        try(AudioDesk track=new AudioDesk(new Commentary(false))){
            player=new MediaPlayer();
            player.setOnErrorListener((mp,what,extra)->{failed=true;return true;});
            player.setDataSource(app,file);player.setSurface(surface);
            player.setVolume(0,0);player.setLooping(true);player.prepare();
            width=player.getVideoWidth();height=player.getVideoHeight();
            int duration=player.getDuration();
            if(width<=0 || height<=0 || duration<=0)throw new IllegalStateException();
            boolean has=false;
            if(sound && !closed)try{has=track.openTrack(app,file);}catch(Exception e){audioError=true;}
            if(closed)return;
            player.start();
            if(has)try{produce(track,player,duration);}catch(Exception e){if(!closed)audioError=true;}
            while(!closed && !failed)Thread.sleep(120);
        }catch(Exception e){if(!closed)failed=true;}
        finally{if(player!=null)player.release();}
    }
    private void produce(AudioDesk track,MediaPlayer player,int ms)throws Exception{
        long count=0,loop=(long)ms*48;
        int phase=0,index=1024;
        short[] input=null;
        int monitor=0;
        while(!closed && !failed){
            short[] data=new short[2048];
            for(int i=0;i<2048;i+=2){
                if(count==loop){count=0;phase=0;track.rewind();index=1024;}
                if(index>=1024){input=track.sourcePcm(1024);index=0;}
                data[i]=input[2*index];data[i+1]=input[2*index+1];
                phase+=track.rate();
                if(phase>=48000){index++;phase-=48000;}
                count++;
            }
            pcm.put(data);
            if(++monitor==48){
                monitor=0;
                long target=((count-pcm.size()*1024L)%loop+loop)%loop/48;
                if(target>350 && target<ms-350 && Math.abs(player.getCurrentPosition()-target)>350)
                    player.seekTo(target,MediaPlayer.SEEK_CLOSEST);
            }
        }
    }
    void read(short[] out,int n){
        short[] block=pcm.poll();
        while(block!=null && skipped>0 && pcm.size()>0){block=pcm.poll();skipped--;}
        if(block!=null)System.arraycopy(block,0,out,0,n);
        else skipped=Math.min(30,skipped+1);
    }
    void close(){closed=true;thread.interrupt();}
}
