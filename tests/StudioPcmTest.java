package online.vtuder.vcapture;
import java.util.Arrays;
public final class StudioPcmTest {
    // One 2048-frame block; left = v, right = -v.
    private static byte[] block(int v){
        byte[] data=new byte[8192];
        for(int i=0;i<data.length;i+=4){
            data[i]=(byte)v;data[i+1]=(byte)(v>>8);data[i+2]=(byte)-v;data[i+3]=(byte)(-v>>8);
        }
        return data;
    }
    private static boolean silent(short[] a){for(short s:a)if(s!=0)return false;return true;}
    private static void check(boolean ok,String what){if(!ok)throw new AssertionError(what);}
    public static void main(String[] args){
        short[] out=new short[2048];   // 1024 frames, as AudioDesk reads
        // 1. Waits for 200 ms before playing, then plays in order without loss.
        StudioPcm pcm=new StudioPcm();
        pcm.push(block(1000));pcm.push(block(2000));pcm.push(block(3000));pcm.push(block(4000)); // 170 ms
        pcm.read(out,out.length);check(silent(out),"silence while filling");
        pcm.push(block(5000));                                                       // 213 ms
        pcm.read(out,out.length);
        check(out[0]==1000 && out[1]==-1000 && out[2046]==1000,"first block plays first");
        // 2. Bursty delivery with steady reads: no gaps and no drops.
        pcm=new StudioPcm();
        int pushed=0;int expect=-1;
        for(int i=0;i<5;i++)pcm.push(block(++pushed));
        for(int step=0;step<4000;step++){
            // Producer: 2048 frames per 42.7 ms on average, but in bursts of up to 4 blocks.
            if(step%8==0)for(int b=0;b<4;b++)pcm.push(block(++pushed));
            pcm.read(out,out.length);
            check(!silent(out),"no gap at read "+step);
            for(int j=0;j<out.length;j+=2){
                int v=out[j];
                // The first read may start later in the queue (trimmed to 200 ms); after that, no jumps.
                check(expect<0 || v==expect || v==expect+1,"order at "+step+": "+v+" after "+expect);
                expect=v;
            }
        }
        check(pcm.underruns()==0,"no underrun");
        // 3. Producer slightly faster than the reader: the level stays bounded.
        pcm=new StudioPcm();
        for(int step=0;step<20000;step++){
            if(step%2==0)pcm.push(block(7));
            pcm.read(out,out.length);pcm.read(out,out.length);
            if(step%997==0)pcm.push(block(7)); // about 0.05% extra
        }
        check(pcm.delayMs()<=260 && pcm.delayMs()>=140,"drift kept near 200 ms: "+pcm.delayMs());
        // 4. A long stall: plays out, waits, then the burst is cut back to the target.
        pcm=new StudioPcm();
        for(int i=0;i<5;i++)pcm.push(block(9));
        for(int i=0;i<30;i++)pcm.read(out,out.length);
        check(silent(out) && pcm.underruns()==1,"runs dry once");
        for(int i=0;i<20;i++)pcm.push(block(9));                      // 850 ms at once
        pcm.read(out,out.length);
        check(!silent(out),"plays after refill");
        check(pcm.buffered()<=StudioPcm.TARGET,"cut back to target: "+pcm.buffered());
        // 5. Malformed blocks are ignored.
        pcm=new StudioPcm();pcm.push(new byte[42]);pcm.read(out,out.length);
        check(Arrays.equals(out,new short[out.length]),"malformed ignored");
        System.out.println("Studio stereo jitter buffer: start delay, bursts, drift, stall and malformed block OK");
    }
}
