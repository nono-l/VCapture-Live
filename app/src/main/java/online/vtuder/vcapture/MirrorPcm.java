package online.vtuder.vcapture;

import java.util.Arrays;

/** Per-connection stereo audio. Producer is the receiver, consumer is the 48 kHz AAC clock. */
final class MirrorPcm {
    private static final int RATE=48000, CAP=RATE/3, PRE=RATE*60/1000;
    private final short[] fifo=new short[2*CAP];
    private boolean live,ended,priming=true,previous;
    private int head,count,rate,phase,left,right,skip;
    private long lastData,lastSignal,lastFail,tailPts,videoPts,videoAt;
    private int errors;
    private boolean enabled=true;
    private int volume=100;
    private float sender=1f;
    private void clear(){
        head=count=phase=0;previous=false;priming=true;tailPts=0;
    }
    synchronized void reset(){clear();lastData=lastSignal=lastFail=0;errors=0;}
    synchronized void close(){live=false;ended=true;reset();}
    synchronized void start(){
        if(ended || live)return;
        live=true;clear();skip=2; // discard the AAC overlap with the private preview
    }
    synchronized void enable(boolean on){
        if(enabled==on || ended)return;
        enabled=on;clear();skip=2;
    }
    synchronized boolean enabled(){return enabled;}
    synchronized int level(){return volume;}
    synchronized void level(int v){
        volume=Math.max(0,Math.min(100,v));
        if(volume==0){clear();skip=2;}
    }
    synchronized void gain(float v){
        if(Float.isNaN(v))return;
        sender=Math.min(1f,Math.max(0f,v));
        if(sender==0){clear();skip=2;}
    }
    synchronized void video(long pts,long now){videoPts=pts;videoAt=now;}
    synchronized String status(long now){
        if(!enabled || volume==0)return "音声オフ";
        if(sender==0)return "iPhone 側で消音";
        if(errors>=4 && now-lastFail<1500000000L)return "音声を復号できません";
        if(lastData==0 || now-lastData>1500000000L)return "音声待ち";
        return lastSignal!=0 && now-lastSignal<900000000L?"音声あり "+volume+"%":"音声受信・無音";
    }
    synchronized void push(short[] stereo,int hz,long pts,long now){
        if(ended)return;
        if(stereo==null || stereo.length<2 || stereo.length>16384 || (stereo.length&1)!=0 || hz<8000 || hz>96000){
            if(hz==-1){reset();return;}
            lastFail=now;if(++errors>=4)clear();return;
        }
        errors=0;
        if(lastData!=0 && now-lastData>300000000L)clear();
        lastData=now;
        for(short v:stereo)if(v>16 || v< -16){lastSignal=now;break;}
        if(!live || !enabled || sender==0 || volume==0)return;
        if(skip>0){skip--;return;}
        if(hz!=rate || (pts>0 && tailPts>0 && Math.abs(pts-tailPts)>150000000L))clear();
        rate=hz;
        tailPts=pts>0?pts+(stereo.length/2)*1000000000L/hz:0;
        // Carry fractional source position across packet boundaries.
        for(int i=0;i<stereo.length;i+=2){
            int l=stereo[i],r=stereo[i+1];
            if(previous){
                while(phase<RATE){
                    if(count==CAP)drop(1);
                    int at=((head+count++)%CAP)*2;
                    fifo[at]=(short)(left+(long)(l-left)*phase/RATE);
                    fifo[at+1]=(short)(right+(long)(r-right)*phase/RATE);
                    phase+=hz;
                }
                phase-=RATE;
            }
            previous=true;left=l;right=r;
        }
    }
    private void drop(int n){head=(head+n)%CAP;count-=n;}
    synchronized void read(short[] out,int n,long now){
        Arrays.fill(out,0,n,(short)0);
        if(!live || ended || !enabled || count==0)return;
        if(now-lastData>350000000L){clear();return;}
        int frames=n/2;
        // Match the latest decoded video when both tracks have comparable sender timestamps.
        int target=PRE;
        if(videoPts>0 && tailPts>0 && now-videoAt<500000000L){
            long ahead=tailPts-videoPts-(now-videoAt);
            if(ahead>0 && ahead<200000000L)target=Math.max(PRE,(int)(ahead*RATE/1000000000L));
        }
        if(priming){
            if(count<target)return;
            priming=false;
        }
        if(count>target+RATE/12)drop(count-target);
        int got=Math.min(frames,count);
        float gain=sender*volume*.01f;
        for(int i=0;i<got;i++){
            int index=((head+i)%CAP)*2;
            out[2*i]=(short)Math.round(fifo[index]*gain);
            out[2*i+1]=(short)Math.round(fifo[index+1]*gain);
        }
        drop(got);
        if(got<frames)clear();
    }
}
