package online.vtuder.vcapture;
import static online.vtuder.vcapture.SourceSwitch.*;
import android.graphics.Bitmap;
import android.hardware.display.VirtualDisplay;
import android.media.projection.MediaProjection;
import android.net.Uri;
import android.view.Surface;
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
class Receiver {
    static int open;
    Receiver(Object app,Object input,MirrorSession m){}
    void start(){open++;}
    void close(){open--;}
}
class StudioGL {
    boolean incoming;
    boolean latchExternal(){boolean b=incoming;incoming=false;return b;}
    void showExternal(int w,int h,boolean fresh){color=w<h?0xcc22ee:0x20eedd;}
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
    static void check(boolean b){if(!b)throw new AssertionError();}
    static void mirrorTests(){
        SwitchDesk d=new SwitchDesk(new Broadcast(),0);
        StudioGL gl=new StudioGL();short[] audio=new short[2048];d.melody=false;
        MirrorSession m=new MirrorSession(1280,720);
        d.select(IPHONE,m);d.render(gl);d.submitted();
        check(Receiver.open==1 && d.route.live()==HOLD && !m.take());
        m.code("0103");m.disconnect();check(m.error==null && m.pin.equals("0103") && !d.status().contains("0103"));
        SystemClock.t+=20000;
        d.render(gl);check(d.route.current().kind==IPHONE && d.route.live()==HOLD);
        m.connect();m.picture(720,1280);m.preview=new Surface();check(m.pin.isEmpty() && !m.take());
        gl.incoming=true;d.render(gl);check(d.privatePreview()==m && gl.color==0x202040 && !m.take());
        m.previewed(m.preview);m.preview=new Surface();check(!m.take());
        m.previewed(m.preview);check(m.take());
        d.render(gl);check(d.route.live()==IPHONE && d.privatePreview()==null && gl.color==0xcc22ee);
        d.read(audio,audio.length);for(short v:audio)check(v==0);
        SystemClock.t+=200000;d.render(gl);check(d.route.live()==IPHONE && gl.color==0xcc22ee);
        m.picture(1280,720);gl.incoming=true;d.render(gl);check(gl.color==0x20eedd);
        m.disconnect();d.render(gl);check(d.route.current().kind==HOLD && gl.color==0x202040 && Receiver.open==0 && !m.take());
        m=new MirrorSession(720,1280);d.select(IPHONE,m);d.render(gl);SystemClock.t+=180001;d.render(gl);
        check(d.route.current().kind==HOLD && Receiver.open==0);
        m=new MirrorSession(720,1280);d.select(IPHONE,m);d.render(gl);m.stop("bind failure");d.render(gl);
        check(d.route.current().kind==HOLD && Receiver.open==0);
        m=new MirrorSession(720,1280);d.select(IPHONE,m);d.render(gl);Pick<Object> old=d.route.current();
        d.select(VIDEO,new Uri(640));d.render(gl);m.picture(720,1280);m.disconnect();
        check(d.route.live()==VIDEO && !m.take() && !d.route.take(old) && Receiver.open==0);
        check(StreamMath.canStart(new byte[]{0,0,0,1,0x67,1},false));
        check(StreamMath.canStart(new byte[]{0,0,1,0x65,0},false));
        check(!StreamMath.canStart(new byte[]{0,0,1,0x41,0},false));
        check(Arrays.equals(Encoding.contain(720,1280,1280,720),new int[]{437,0,406,720}));
        check(Arrays.equals(Encoding.contain(1280,720,720,1280),new int[]{0,437,720,406}));
        d.close();SystemClock.t=0;
        System.out.println("PASS simulated iPhone: PIN privacy, delayed pairing, local preview gate, still frame, rotation, no program audio, disconnect, timeout, failed start, stale callbacks, aspect ratio");
    }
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
        PhoneTest.run();mirrorTests();changeProjects();
        File file=new File("../phone/eld.pcm");
        short[] source=new short[480*2*180];
        if(file.exists()){
            byte[] bytes=java.nio.file.Files.readAllBytes(file.toPath());
            java.nio.ByteBuffer.wrap(bytes).order(java.nio.ByteOrder.LITTLE_ENDIAN).asShortBuffer().get(source);
            System.out.println("Using native AAC-ELD decoder test output");
        }else for(int j=0;j<source.length;j++)source[j]=(short)(7500*Math.sin(2*Math.PI*(j%2==0?550:880)*(j/2)/44100));
        int packets=0;
        MirrorSession phone=new MirrorSession(1280,720);
        SwitchDesk desk=new SwitchDesk(new Broadcast(),0);
        StudioGL gl=new StudioGL();StudioFeed studio=new StudioFeed();MediaProjection screen=new MediaProjection();
        short[] data=new short[2048];
        int[] expected={0,111,222,444,333,0,0,111,0,0,0,333};
        int[] colors={0x202040,0xee2020,0xeeee20,0x2020ee,0x20ee20,0x202040,0x202040,0xee2020,0x202040,0xcc22ee,0x202040,0x20ee20};
        try(DataOutputStream out=new DataOutputStream(new BufferedOutputStream(new FileOutputStream("switch.pcm")));
            OutputStream raw=new BufferedOutputStream(new FileOutputStream("switch.rgb"))){
            long frames=0;
            for(int t=0;t<96;t++){
                SystemClock.t=125*t;
                switch(t){
                    case 8:desk.select(VIDEO,new Uri(640));break;
                    case 16:desk.select(VIDEO,new Uri(1280));break;
                    case 24:desk.select(SCREEN,new SwitchDesk.Share(screen,360,640,true));break;
                    case 32:desk.select(STUDIO,studio);break;
                    case 40:studio.bad=true;break;
                    case 48:desk.select(VIDEO,new Uri(0));break;
                    case 56:desk.select(VIDEO,new Uri(640));break;
                    case 64:desk.select(IPHONE,phone);phone.preview=new Surface();phone.picture(720,1280);gl.incoming=true;break;
                    case 72:phone.previewed(phone.preview);check(phone.take());break;
                    case 80:phone.disconnect();break;
                    case 88:desk.select(STUDIO,new StudioFeed());break;
                }
                desk.render(gl);
                if(gl.color!=colors[t/8])throw new AssertionError("picture at "+t);
                for(int p=0;p<160*90;p++){raw.write(gl.color>>16);raw.write(gl.color>>8);raw.write(gl.color);}
                while(frames<(t+1)*6000L){
                    if(t>=64 && t<88){
                        while(packets*480L*48000 < (frames-8*48000+1024)*44100){
                            int off=packets%180*960;
                            phone.audio.push(Arrays.copyOfRange(source,off,off+960),44100,packets*480000000000L/44100,System.nanoTime());
                            packets++;
                        }
                    }
                    desk.read(data,2048);
                    if(t==77)check(Arrays.stream(new int[]{data[0],data[1],data[200]}).anyMatch(v->Math.abs(v)>500));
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
