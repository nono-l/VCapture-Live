package online.vtuder.vcapture;
import java.io.*;
import java.util.*;
public class LiveTest {
    static class Aac implements Show.Audio {
        final DataInputStream in;
        final File file;
        int frames;
        boolean sent;
        Aac(File f)throws Exception{file=f;in=new DataInputStream(new FileInputStream(f));}
        public void rewind(){}
        public int rate(){return 48000;}
        public void feed(int n){frames+=n;sent=false;}
        public void end(){}
        public byte[] poll(boolean drain)throws Exception{
            if(sent || in.available()==0)return null;
            byte[] h=new byte[7];in.readFully(h);
            if((h[0]&255)!=255)throw new IOException();
            int n=((h[3]&3)<<11)+((h[4]&255)<<3)+((h[5]&255)>>>5)-7;
            byte[] data=new byte[n];in.readFully(data);sent=true;return data;
        }
    }
    public static void main(String[] args)throws Exception{
        byte[] nals=java.nio.file.Files.readAllBytes(java.nio.file.Paths.get("test.h264"));
        byte[] avc=Avc.config(nals);
        if(avc[0]!=1 || avc.length<20)throw new AssertionError();
        java.nio.ByteBuffer pkt=java.nio.ByteBuffer.wrap(Avc.packet(nals));int nalsSeen=0;
        while(pkt.hasRemaining()){
            int n=pkt.getInt();if(n<=0 || n>pkt.remaining())throw new AssertionError();pkt.position(pkt.position()+n);nalsSeen++;
        }
        if(nalsSeen<16)throw new AssertionError();
        Commentary mix=new Commentary(true);
        short[] stereo=new short[2048],mic=new short[1024];
        Arrays.fill(stereo,(short)10000);Arrays.fill(mic,(short)6000);
        mix.mic.attach(()->new LiveMic.Source(){
            public int read(short[] data)throws Exception{Thread.sleep(5);Arrays.fill(data,(short)6000);return data.length;}
            public void close(){}
        });
        for(int i=0;i<400 && !mix.mic.sending();i++)Thread.sleep(5);
        mix.duck=false;mix.mix(stereo,mic,1024,48000);
        if(stereo[0]!=14000)throw new AssertionError();
        mix.mic.mute(true);mix.mix(stereo,mic,1024,48000);
        if(stereo[100]!=11200 || mix.peak!=0)throw new AssertionError();
        mix.mic.mute(false);mix.duck=true;
        for(int i=0;i<20;i++){Arrays.fill(stereo,(short)10000);mix.mix(stereo,mic,1024,48000);}
        if(Math.abs(stereo[2047]-8400)>4)throw new AssertionError("duck");
        mix.mic.close();System.out.println("Mixer passed");
        try(Movie m=new Movie(new FileInputStream(args[0]))){
            System.out.println(m.width+" x "+m.height+" "+m.count+" frames "+m.durationUs+" us delay="+m.delayUs);
            Publisher.Endpoint endpoint=new Publisher.Endpoint(args[2],args[3]);
            Show show=new Show();boolean sr=args[4].startsWith("mobile");
            show.net.setShowroom(sr,args[4].equals("mobile"));
            boolean low=args[4].equals("mobileLow");
            show.net.uplink.enabled=sr && !low;
            show.net.setEncodingRates(sr?(low?48:100):0,sr?(low?32:64):128);mix.loop=true;
            boolean cancel="stop".equals(args[4]);
            if(cancel)new Thread(()->{try{Thread.sleep(1300);}catch(Exception ignored){}show.cancel();}).start();
            try{show.run(endpoint,m,new Aac(new File(args[1])),mix,(us,c)->{if(c==1)mix.loop=false;});}catch(Exception e){if(!cancel || !show.stopped)throw e;}
            System.out.println("Finished "+mix.elapsed+" "+show.net.totals());
            if(args[4].equals("mobile") && !Trace.snapshot().contains("送信前の待機を完了"))throw new AssertionError();
        }
    }
}
