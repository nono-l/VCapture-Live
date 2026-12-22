package online.vtuder.vcapture;
import static online.vtuder.vcapture.SourceSwitch.*;
import android.graphics.Bitmap;
import android.hardware.display.VirtualDisplay;
import android.media.projection.MediaProjection;
import android.net.Uri;
import android.os.SystemClock;
import java.io.*;
import java.util.*;

class Broadcast {
    int width=640,height=360,density=320;
    final boolean program=true;
    final Object app=null;
    final Main main=new Main();
    static class Main {void post(Runnable r){r.run();}}
}
class SwitchService {static void release(Broadcast b,MediaProjection token){}}
class StudioGL {
    int color;
    Object input;
    void hold(int label){color=0x202040;}
    void resetInput(int w,int h){}
    void put(Bitmap b){color=0x20ee20;}
    boolean externalFrame(int w,int h){color=w==360?0x2020ee:w==640?0xee2020:0xeeee20;return true;}
}
class StudioFeed {
    boolean bad,delayed,closed;
    short value=333;
    void start(){}
    void close(){closed=true;}
    void read(short[] out,int n){Arrays.fill(out,value);}
    Bitmap next()throws IOException{if(bad)throw new IOException();return delayed?null:new Bitmap();}
}
class AudioDesk {
    AudioDesk(Commentary m){}
    void openScreen(MediaProjection p){}
    void screenPcm(short[] out,int n){Arrays.fill(out,(short)444);}
    void close(){}
}
class VideoSource {
    int width,height=360;
    boolean failed,audioError;
    VideoSource(Object a,Uri uri,Object s,boolean sound){width=uri.id;failed=width==0;}
    void close(){}
    void read(short[] out,int n){Arrays.fill(out,(short)(width==640?111:222));}
}
public class SwitchTest {
    static void changeProjects(){
        SwitchDesk d=new SwitchDesk(new Broadcast(),3);
        d.melody=false;
        StudioGL gl=new StudioGL();
        short[] audio=new short[2048];
        StudioFeed previous=null;
        for(int i=0;i<4;i++){
            d.select(HOLD,null);
            Pick<Object> hold=d.route.current();
            d.render(gl);
            if(d.holding(hold) || gl.color!=0x202040 || (previous!=null && !previous.closed))throw new AssertionError("early picker");
            d.submitted();
            if(!d.holding(hold))throw new AssertionError("missing standby");
            d.read(audio,audio.length);
            for(short sample:audio)if(sample!=0)throw new AssertionError("leaked audio");
            d.select(HOLD,null);
            if(d.holding(hold) || d.holding(d.route.current()))throw new AssertionError("stale confirmation");
            d.render(gl);d.submitted();
            StudioFeed next=new StudioFeed();
            next.delayed=true;next.value=(short)(510+i);
            d.select(STUDIO,next);d.render(gl);d.submitted();d.read(audio,audio.length);
            if(d.route.live()!=HOLD || gl.color!=0x202040 || audio[0]!=0)throw new AssertionError("before first frame");
            next.delayed=false;
            d.render(gl);d.submitted();d.read(audio,audio.length);
            if(d.route.live()!=STUDIO || gl.color!=0x20ee20 || audio[0]!=next.value)throw new AssertionError("wrong project");
            previous=next;
        }
        d.close();
        System.out.println("PASS four project changes, standby frame gate, audio isolation, delayed first frame");
    }
    public static void main(String[] args)throws Exception{
        if(args.length>0){
            try(Movie movie=new Movie(new FileInputStream("switch.mp4"))){
                Show show=new Show();
                show.net.setEncodingRates(100,64);
                show.run(new Publisher.Endpoint("rtmp://127.0.0.1:19458/live","switch"),movie,new LiveTest.Aac(new File("switch.aac")),new Commentary(false),(t,c)->{});
                System.out.println(show.net.totals());
            }
            return;
        }
        changeProjects();
        SwitchDesk desk=new SwitchDesk(new Broadcast(),0);
        StudioGL gl=new StudioGL();StudioFeed studio=new StudioFeed();MediaProjection screen=new MediaProjection();
        short[] data=new short[2048];
        int[] expected={0,111,222,444,333,0,0,111};
        int[] colors={0x202040,0xee2020,0xeeee20,0x2020ee,0x20ee20,0x202040,0x202040,0xee2020};
        try(DataOutputStream out=new DataOutputStream(new BufferedOutputStream(new FileOutputStream("switch.pcm")));
            OutputStream raw=new BufferedOutputStream(new FileOutputStream("switch.rgb"))){
            long frames=0;
            for(int t=0;t<64;t++){
                SystemClock.t=125*t;
                switch(t){
                    case 8:desk.select(VIDEO,new Uri(640));break;
                    case 16:desk.select(VIDEO,new Uri(1280));break;
                    case 24:desk.select(SCREEN,new SwitchDesk.Share(screen,360,640,true));break;
                    case 32:desk.select(STUDIO,studio);break;
                    case 40:studio.bad=true;break;
                    case 48:desk.select(VIDEO,new Uri(0));break;
                    case 56:desk.select(VIDEO,new Uri(640));break;
                }
                desk.render(gl);
                if(gl.color!=colors[t/8])throw new AssertionError("picture at "+t);
                for(int p=0;p<160*90;p++){raw.write(gl.color>>16);raw.write(gl.color>>8);raw.write(gl.color);}
                while(frames<(t+1)*6000L){
                    desk.read(data,2048);
                    if(t%8==5 && expected[t/8]!=0 && data[0]!=expected[t/8])throw new AssertionError("audio at "+t);
                    for(short sample:data)out.writeShort(Short.reverseBytes(sample));
                    frames+=1024;
                }
            }
        }
        desk.close();
        if(screen.calls!=1 || !VirtualDisplay.released)throw new AssertionError();
        System.out.println("PASS real SwitchDesk, simulated Android inputs, two failures recovered");
    }
}
