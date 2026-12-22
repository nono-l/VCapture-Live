package online.vtuder.vcapture;
import java.io.*;
import java.nio.*;
import java.nio.channels.FileChannel;
import java.util.*;

/** Read non-fragmented MP4 AVC packets in decode order, preserving B-frame composition offsets. */
final class Movie implements Closeable {
    private final FileInputStream file;
    private final FileChannel ch;
    private static final int LIMIT=24*1024*1024;
    int width,height,count,scale;
    long durationUs,delayUs;
    double fps;
    byte[] avc;
    private int defaultSize;
    private ByteBuffer sizes,offsets,chunks,durations,cts,keys;
    private int index,chunk,row,remaining,clockCount,compositionCount,unit,shift,nextKey;
    private boolean wide;
    private long cursor,clock;
    static final class Unsupported extends IOException {
        private static final long serialVersionUID=1;
        Unsupported(){super("通常のMP4（H.264）を指定してください。分割MP4・HEVCは未対応です。");}
    }
    static void check(boolean ok)throws Unsupported{if(!ok)throw new Unsupported();}
    private static int code(String s){return (s.charAt(0)<<24)|(s.charAt(1)<<16)|(s.charAt(2)<<8)|s.charAt(3);}
    private static ByteBuffer slice(ByteBuffer b,int off,int n)throws Unsupported{
        check(off>=0 && n>=0 && off<=b.limit()-n);
        ByteBuffer d=b.duplicate();d.position(off);d.limit(off+n);return d.slice();
    }
    private static List<ByteBuffer> boxes(ByteBuffer parent,int off,String type)throws Unsupported{
        List<ByteBuffer> found=new ArrayList<>();
        while(off<=parent.limit()-8){
            long len=parent.getInt(off)&0xffffffffL;int head=8;
            if(len==1){len=parent.getLong(off+8);head=16;}
            if(len==0)len=parent.limit()-off;
            check(len>=head && len<=parent.limit()-off);
            if(parent.getInt(off+4)==code(type)){
                check(found.size()<128);found.add(slice(parent,off+head,(int)len-head));
            }
            off+=(int)len;
        }
        return found;
    }
    private static ByteBuffer opt(ByteBuffer b,int pos,String name)throws Unsupported{
        List<ByteBuffer> l=boxes(b,pos,name);return l.isEmpty()?null:l.get(0);
    }
    private static ByteBuffer need(ByteBuffer b,String name)throws Unsupported{
        ByteBuffer v=opt(b,0,name);check(v!=null);return v;
    }
    private ByteBuffer load(long pos,int n)throws IOException{
        check(n>=0 && n<=LIMIT && pos>=0);
        ByteBuffer b=ByteBuffer.allocate(n);
        ch.position(pos);
        while(b.hasRemaining())if(ch.read(b)<=0)throw new EOFException();
        b.flip();return b;
    }
    Movie(FileInputStream input)throws IOException{
        file=input;ch=input.getChannel();
        try{parse();}catch(Exception e){
            close();if(e instanceof IOException)throw (IOException)e;throw new Unsupported();
        }
    }
    private void parse()throws IOException{
        long size=ch.size(),pos=0;
        ByteBuffer moov=null;
        for(int i=0;pos<=size-8 && i<4096;i++){
            ByteBuffer head=load(pos,8);long n=head.getInt()&0xffffffffL;int type=head.getInt(),skip=8;
            if(n==1){n=load(pos+8,8).getLong();skip=16;}
            check(n>=skip && n<=size-pos);
            if(type==code("moov")){check(n<=LIMIT);moov=load(pos+skip,(int)n-skip);break;}
            pos+=n;
        }
        check(moov!=null && opt(moov,0,"mvex")==null);
        for(ByteBuffer track:boxes(moov,0,"trak")){
            ByteBuffer media=need(track,"mdia");
            if(need(media,"hdlr").getInt(8)!=code("vide"))continue;
            ByteBuffer mdhd=need(media,"mdhd");
            scale=mdhd.getInt(mdhd.get(0)==1?20:12);check(scale>0);
            ByteBuffer table=need(need(media,"minf"),"stbl");
            ByteBuffer desc=need(table,"stsd");
            ByteBuffer avc1=opt(desc,8,"avc1");if(avc1==null)avc1=opt(desc,8,"avc3");
            check(avc1!=null);
            width=avc1.getShort(24)&65535;height=avc1.getShort(26)&65535;
            ByteBuffer cfg=opt(avc1,78,"avcC");check(cfg!=null && cfg.remaining()>6 && cfg.remaining()<65536);
            avc=new byte[cfg.remaining()];cfg.get(avc);
            durations=need(table,"stts");cts=opt(table,0,"ctts");keys=opt(table,0,"stss");
            chunks=need(table,"stsc");offsets=opt(table,0,"stco");wide=offsets==null;
            if(wide)offsets=need(table,"co64");
            sizes=need(table,"stsz");defaultSize=sizes.getInt(4);count=sizes.getInt(8);
            check(count>0 && count<=10000000 && (defaultSize>0 || count<=(sizes.limit()-12)/4));
            long total=0,samples=0;
            for(int i=0;i<durations.getInt(4);i++){
                int n=durations.getInt(8+i*8),delta=durations.getInt(12+i*8);
                check(n>0 && delta>=0);total+=(long)n*delta;samples+=n;
            }
            check(samples==count && total>0 && total<=(long)scale*86400);
            durationUs=micros(total);check(durationUs>=100000);
            fps=count*1e6/durationUs;reset();
            check(sync() && width>0 && height>0 && Math.abs(composition())<10000);
            delayUs=Math.max(0,micros(shift));return;
        }
        throw new Unsupported();
    }
    private long micros(long ticks){return Math.round(ticks*1000000.0/scale);}
    public void close()throws IOException{file.close();}
    void reset()throws IOException{
        index=0;chunk=0;row=0;remaining=0;clock=0;clockCount=0;compositionCount=0;shift=0;
        durations.position(8);if(cts!=null)cts.position(8);
        if(keys!=null)keys.position(8);
        nextKey=keys!=null && keys.hasRemaining()?keys.getInt():-1;
        prepare();
    }
    private void prepare()throws IOException{
        if(!has())return;
        if(remaining==0){
            chunk++;
            while(row+1<chunks.getInt(4) && chunks.getInt(8+12*(row+1))<=chunk)row++;
            remaining=chunks.getInt(12+row*12);check(remaining>0 && chunks.getInt(16+row*12)==1);
            cursor=wide?offsets.getLong(8+(chunk-1)*8):offsets.getInt(8+(chunk-1)*4)&0xffffffffL;
        }
        if(clockCount==0){clockCount=durations.getInt();unit=durations.getInt();}
        if(cts!=null && compositionCount==0){compositionCount=cts.getInt();shift=cts.getInt();check(compositionCount>0);}
    }
    boolean has(){return index<count;}
    boolean sync(){return keys==null || nextKey==index+1;}
    long timestamp(){return micros(clock);}
    int composition(){return (int)Math.round(shift*1000.0/scale);}
    byte[] take()throws IOException{
        int n=defaultSize==0?sizes.getInt(12+index*4):defaultSize;check(n>0 && n<0xfffffa);
        byte[] packet=load(cursor,n).array();
        if(sync() && keys!=null)nextKey=keys.hasRemaining()?keys.getInt():-1;
        cursor+=n;index++;clock+=unit;remaining--;clockCount--;if(cts!=null)compositionCount--;prepare();
        return packet;
    }
}
