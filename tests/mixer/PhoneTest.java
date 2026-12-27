package online.vtuder.vcapture;

import java.util.*;

class PhoneTest {
    static void ok(boolean b){if(!b)throw new AssertionError();}
    static long now=1000000000L;
    static short[] samples(int n,int v){
        short[] pcm=new short[2*n];
        for(int i=0;i<pcm.length;i+=2){pcm[i]=(short)v;pcm[i+1]=(short)-v;}
        return pcm;
    }
    static void send(MirrorPcm a,int v){
        for(int i=0;i<10;i++){
            a.push(samples(480,v),44100,now,now);
            now+=480000000000L/44100;
        }
    }
    static void check(MirrorPcm a,int level){
        short[] out=samples(1024,3030);
        a.read(out,out.length,now);
        ok(Arrays.equals(out,samples(1024,level)));
    }
    static void run() throws Exception {
        MirrorPcm a=new MirrorPcm();
        send(a,6000);check(a,0);ok(a.status(now).contains("音声あり"));
        a.start();check(a,0);
        send(a,12000);check(a,12000);
        a.level(50);check(a,6000);a.enable(false);check(a,0);
        send(a,9000);a.enable(true);check(a,0);
        a.gain(.5f);send(a,8000);check(a,2000);
        a.gain(0f);check(a,0);a.gain(1f);check(a,0);
        a.level(100);send(a,12000);a.level(0);a.level(100);check(a,0);
        send(a,5000);a.push(null,-1,0,now);check(a,0);
        send(a,10000);now+=600000000L;check(a,0);
        for(int i=0;i<5;i++)a.push(null,0,0,now);
        ok(a.status(now).contains("復号"));
        a.reset();send(a,12000);check(a,12000);
        a.close();a.start();send(a,10000);check(a,0);
        System.out.println("PASS private preview, volume, mute, unmute without backlog, sender gain, flush, gap, failure, reconnect guard");
        a=new MirrorPcm();a.start();send(a,5000);
        Commentary mix=new Commentary(true);mix.music=100;mix.duck=false;
        mix.mic.attach(()->new LiveMic.Source(){
            public int read(short[] data)throws Exception{Thread.sleep(2);Arrays.fill(data,(short)1200);return data.length;}
            public void close(){}
        });
        try{
            for(int i=0;i<500 && !mix.mic.sending();i++)Thread.sleep(2);
            ok(mix.mic.sending());
            short[] out=new short[2048],mono=new short[1024];
            a.read(out,out.length,now);
            mix.mic.pull(mono,1024);mix.mix(out,mono,1024,48000);ok(out[0]==6200 && out[1]==-3800);
            a.enable(false);a.read(out,out.length,now);
            Arrays.fill(mono,(short)1200);mix.mix(out,mono,1024,48000);ok(out[0]==1200 && out[1]==1200);
        }finally{mix.mic.close();}
        System.out.println("PASS microphone mixed independently with iPhone sound, voice retained when iPhone muted");
    }
}
