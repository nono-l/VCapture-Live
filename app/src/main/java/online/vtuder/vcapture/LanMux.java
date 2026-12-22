package online.vtuder.vcapture;

import java.io.*;
import java.nio.*;
import java.util.*;

/** Single producer. Only finished, immutable segments are visible to HTTP clients. */
final class LanMux {
    private static final int MAX=6*1024*1024;
    private final ByteArrayOutputStream ts=new ByteArrayOutputStream(65536);
    private final byte[] block=new byte[188];
    private final int[] cc=new int[8192];
    private byte[] extra;
    private int nal,frequency,seq,bytes;
    private long start=-1;
    private final int target;
    private final ArrayDeque<Segment> ring=new ArrayDeque<>();
    static final class Segment {
        final String path;final byte[] data;final long duration;
        Segment(int n,byte[] b,long ms){path=n+".ts";data=b;duration=ms;}
    }
    LanMux(int interval){target=interval+1;}
    void setup(byte[] avc,int rate)throws IOException{
        frequency=rate==48000?3:4;
        ByteBuffer buf=ByteBuffer.wrap(avc);buf.position(4);nal=1+(buf.get()&3);
        ByteArrayOutputStream tmp=new ByteArrayOutputStream();
        for(int group=0;group<2;group++){
            int count=buf.get()&(group==0?31:255);
            for(int k=0;k<count;k++){
                int n=buf.getShort()&65535;
                if(n>buf.remaining())throw new Trace.Fault("H.264 初期情報が不足しています");
                tmp.write(START);tmp.write(avc,buf.position(),n);buf.position(buf.position()+n);
            }
        }
        extra=tmp.toByteArray();
    }
    synchronized int count(){return ring.size();}
    synchronized byte[] get(String path){
        for(Segment s:ring)if(s.path.equals(path))return s.data;
        return null;
    }
    synchronized String playlist(){
        if(ring.isEmpty())return null;
        StringBuilder b=new StringBuilder("#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-INDEPENDENT-SEGMENTS\n#EXT-X-TARGETDURATION:");
        b.append(target).append("\n#EXT-X-MEDIA-SEQUENCE:").append(seq-ring.size()).append('\n');
        for(Segment s:ring)b.append(String.format(Locale.US,"#EXTINF:%.3f,\n%s\n",s.duration/1000.,s.path));
        return b.toString();
    }
    private synchronized void publish(byte[] data,long ms){
        ring.add(new Segment(seq++,data,ms));bytes+=data.length;
        while(ring.size()>7 || (bytes>18*1024*1024 && ring.size()>3))bytes-=ring.removeFirst().data.length;
    }
    private void head(int pid,boolean first,boolean adapt){
        block[0]=0x47;block[1]=(byte)((first?64:0)|(pid>>8));block[2]=(byte)pid;
        block[3]=(byte)((adapt?48:16)|(cc[pid]++&15));
    }
    private void table(int pid,int... data){
        head(pid,true,false);block[4]=0;
        int crc=-1,i=5;
        for(int a:data){
            block[i++]=(byte)a;crc^=a<<24;
            for(int k=0;k<8;k++)crc=(crc<<1)^(crc<0?0x04c11db7:0);
        }
        for(int k=24;k>=0;k-=8)block[i++]=(byte)(crc>>>k);
        Arrays.fill(block,i,188,(byte)255);ts.write(block,0,188);
    }
    private static final byte[] START={0,0,0,1},AUD={0,0,0,1,9,(byte)240};
    private static void stamp(ByteArrayOutputStream out,int tag,long t){
        out.write((tag<<4)|((int)(t>>29)&14)|1);out.write((int)(t>>22));
        out.write((int)(t>>14)|1);out.write((int)(t>>7));out.write((int)(t<<1)|1);
    }
    void sample(boolean video,boolean key,long ms,int offset,byte[] data)throws IOException{
        if(video && key && (start<0 || ms-start>=750)){
            if(start>=0){publish(ts.toByteArray(),ms-start);ts.reset();}
            start=ms;
            table(0,0,0xb0,13,0,1,193,0,0,0,1,240,0);
            table(4096,2,0xb0,23,0,1,193,0,0,225,0,240,0,27,225,0,240,0,15,225,1,240,0);
        }
        if(start<0)return;
        if(data.length>MAX || ms-start>1000L*(target+2))
            throw new Trace.Fault("Wi-Fi 用のキーフレームが不足しています。GOP を短くしてください");
        long ticks=(ms+1500)*90;
        int len=video?0:data.length+15;
        ByteArrayOutputStream p=new ByteArrayOutputStream(64+data.length);
        p.write(0);p.write(0);p.write(1);p.write(video?224:192);p.write(len>>8);p.write(len);
        p.write(128);p.write(offset==0?128:192);p.write(offset==0?5:10);
        stamp(p,offset==0?2:3,ticks+90L*offset);
        if(offset!=0)stamp(p,1,ticks);
        if(video){
            p.write(AUD);if(key)p.write(extra);
            for(int i=0;i<data.length;){
                if(data.length-i<nal)throw new Trace.Fault("映像データが不足しています");
                int n=0;for(int k=0;k<nal;k++)n=(n<<8)|(data[i++]&255);
                if(n<1 || n>data.length-i)throw new Trace.Fault("映像の長さが不正です");
                if((data[i]&31)!=9){p.write(START);p.write(data,i,n);}
                i+=n;
            }
        }else{
            int n=data.length+7;
            p.write(255);p.write(241);p.write(64|(frequency<<2));p.write(128|(n>>11));
            p.write(n>>3);p.write((n<<5)|31);p.write(252);p.write(data);
        }
        byte[] payload=p.toByteArray();
        for(int i=0;i<payload.length;){
            boolean clock=video && i==0;
            int n=Math.min(clock?176:184,payload.length-i),pad=184-n;
            head(video?256:257,i==0,pad>0);
            if(pad>0)block[4]=(byte)(pad-1);
            if(pad>1){
                block[5]=(byte)(clock?(key?80:16):0);
                if(clock){
                    long t=ticks-9000;
                    block[6]=(byte)(t>>25);block[7]=(byte)(t>>17);block[8]=(byte)(t>>9);
                    block[9]=(byte)(t>>1);block[10]=(byte)((t<<7)|126);block[11]=0;
                }
                Arrays.fill(block,clock?12:6,4+pad,(byte)255);
            }
            System.arraycopy(payload,i,block,188-n,n);i+=n;ts.write(block,0,188);
            if(ts.size()>MAX)throw new Trace.Fault("Wi-Fi テストのメモリ上限です。GOP またはビットレートを下げてください");
        }
    }
}
