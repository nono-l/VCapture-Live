package online.vtuder.vcapture;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import static online.vtuder.vcapture.LiveMic.State.*;

public final class MicTest {
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    static void await(LiveMic m,LiveMic.State expected)throws Exception{
        long limit=System.nanoTime()+3000000000L;
        while(m.state()!=expected && System.nanoTime()<limit)Thread.sleep(2);
        if(m.state()!=expected)throw new AssertionError(m.state()+" != "+expected);
    }
    static short sample(Commentary m,int rate){
        short[] stereo=new short[2048],v=new short[1024];Arrays.fill(stereo,(short)5000);Arrays.fill(v,(short)30000);
        m.mic.pull(v,1024);m.mix(stereo,v,1024,rate);
        for(int i=0;i<1024;i++)check(stereo[2*i]==stereo[2*i+1]);
        return stereo[0];
    }
    static void hear(Commentary m,int rate, int expected)throws Exception{
        for(int i=0;i<500;i++){
            int n=sample(m,rate);if(n==expected)return;
            check(n==4000);Thread.sleep(3);
        }
        throw new AssertionError("voice not received");
    }
    static void run(int rate)throws Exception{
        Commentary mix=new Commentary(false);mix.duck=false;LiveMic m=mix.mic;
        AtomicInteger attempts=new AtomicInteger(),releases=new AtomicInteger(),level=new AtomicInteger(2000);
        AtomicBoolean lost=new AtomicBoolean();
        m.attach(()->{
            if(attempts.incrementAndGet()==2)throw new SecurityException("synthetic");
            return new LiveMic.Source(){
                public int read(short[] data)throws Exception{
                    if(lost.get())return -1;
                    Thread.sleep(3);Arrays.fill(data,(short)level.get());return data.length;
                }
                public void close(){releases.incrementAndGet();}
            };
        });
        try{
            check(sample(mix,rate)==4000 && attempts.get()==0);
            check(m.enable());check(!m.enable());await(m,ON);hear(mix,rate,6000);
            m.mute(true);await(m,MUTED);
            Thread.sleep(20);check(sample(mix,rate)==4000 && mix.peak==0);
            level.set(3100);m.mute(false);hear(mix,rate,7100);
            m.disable();check(sample(mix,rate)==4000);await(m,OFF);check(releases.get()==1);
            check(m.enable());await(m,FAILED);check(sample(mix,rate)==4000);
            check(m.enable());await(m,ON);hear(mix,rate,7100);
            lost.set(true);await(m,FAILED);check(releases.get()==2 && sample(mix,rate)==4000);
            lost.set(false);check(m.enable());await(m,ON);m.fail();await(m,FAILED);
            check(releases.get()==3);check(m.enable());await(m,ON);
            for(int i=0;i<20;i++){
                m.disable();await(m,OFF);check(sample(mix,rate)==4000);
                check(m.enable());await(m,ON);
            }
        }finally{m.close();}
        await(m,OFF);check(!m.enable() && releases.get()==attempts.get()-1);
        System.out.println("PASS "+rate+" Hz: off -> on, mute, resume, release, denial, retry, loss, 20 cycles, no residual voice");
    }
    public static void main(String[] args)throws Exception{
        run(44100);run(48000);
        CountDownLatch opening=new CountDownLatch(1),ready=new CountDownLatch(1);
        LiveMic m=new LiveMic(false);
        AtomicInteger released=new AtomicInteger();
        m.attach(()->{
            opening.countDown();
            for(;;)try{ready.await();break;}catch(InterruptedException ignored){}
            return new LiveMic.Source(){
                public int read(short[] d){throw new AssertionError("cancelled mic read");}
                public void close(){released.incrementAndGet();}
            };
        });
        m.enable();check(opening.await(2,TimeUnit.SECONDS));
        short[] out=new short[1024];
        for(int i=0;i<500;i++){m.pull(out,1024);check(out[0]==0);}
        m.disable();check(!m.enable());ready.countDown();await(m,OFF);check(released.get()==1);m.close();
        System.out.println("PASS cancelled delayed mic open, 500 nonblocking audio blocks, release exactly once");
    }
}
