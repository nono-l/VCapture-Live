package online.vtuder.vcapture;

import java.util.Arrays;

/**
 * 48 kHz stereo signed little-endian from the editor's audio thread.
 * The page delivers 2048-frame blocks in bursts when its main thread is busy,
 * so playback waits for TARGET of audio before it starts, and again after it runs dry.
 * The level is kept near TARGET by skipping or repeating one frame per read,
 * and the measured delay lets the picture wait the same time.
 */
final class StudioPcm {
    static final int RATE=48000;
    static final int TARGET=RATE/5;          // 200 ms
    static final int CAPACITY=RATE;           // 1 s
    private static final int BAND=RATE/40;    // 25 ms either side of TARGET
    private final short[] ring=new short[CAPACITY*2];
    private int cursor,count;                 // in frames
    private boolean waiting=true;
    private double level;                     // smoothed frames buffered
    private volatile int delayMs;
    private long underruns;
    synchronized void push(byte[] data){
        if(data.length!=8192)return;
        int frames=data.length/4;
        for(int f=0;f<frames;f++){
            if(count==CAPACITY){cursor=(cursor+1)%CAPACITY;count--;}
            int at=((cursor+count++)%CAPACITY)*2,i=f*4;
            ring[at]=(short)((data[i]&255)|(data[i+1]<<8));
            ring[at+1]=(short)((data[i+2]&255)|(data[i+3]<<8));
        }
    }
    private void drop(int frames){frames=Math.min(frames,count);cursor=(cursor+frames)%CAPACITY;count-=frames;}
    /** Fills n shorts (n/2 stereo frames). Silence while waiting for the buffer to fill. */
    synchronized void read(short[] out,int n){
        int frames=n/2;
        if(waiting){
            if(count<TARGET){Arrays.fill(out,0,n,(short)0);level=count;delayMs=count*1000/RATE;return;}
            // Silence was already going out, so jump straight to the target without an extra glitch.
            if(count>TARGET+BAND)drop(count-TARGET);
            waiting=false;level=count;
        }
        level=level*0.95+count*0.05;
        // A long stall followed by a burst: cut back to the target in one step.
        if(count>TARGET*2+frames){drop(count-TARGET);level=count;}
        int take=frames;
        if(level>TARGET+BAND && count>frames+1)take=frames+1;      // play slightly faster
        else if(level<TARGET-BAND && frames>1)take=frames-1;      // play slightly slower
        int got=Math.min(take,count);
        int src=cursor;
        if(take==frames+1 && got==take){
            // Skip one frame in the middle of the block.
            int skip=frames/2;
            for(int f=0,s=0;f<frames;f++,s++){
                if(f==skip)s++;
                int at=((src+s)%CAPACITY)*2;out[f*2]=ring[at];out[f*2+1]=ring[at+1];
            }
        }else{
            int copy=Math.min(got,frames);
            for(int f=0;f<copy;f++){int at=((src+f)%CAPACITY)*2;out[f*2]=ring[at];out[f*2+1]=ring[at+1];}
            if(copy<frames){
                if(take==frames-1 && copy==take){
                    // Repeat the last frame once.
                    out[copy*2]=out[(copy-1)*2];out[copy*2+1]=out[(copy-1)*2+1];
                }else{
                    Arrays.fill(out,copy*2,n,(short)0);
                    waiting=true;underruns++;
                }
            }
        }
        cursor=(cursor+got)%CAPACITY;count-=got;
        delayMs=(int)Math.round(level*1000/RATE);
    }
    /** Audio that is buffered ahead of the encoder, in milliseconds (smoothed). */
    int delayMs(){return delayMs;}
    synchronized long underruns(){return underruns;}
    synchronized int buffered(){return count;}
}
