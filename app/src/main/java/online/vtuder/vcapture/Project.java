package online.vtuder.vcapture;

import java.io.*;
import java.util.*;
import java.nio.*;
import java.nio.charset.StandardCharsets;
import java.util.zip.*;

/** Android-independent VERMILION STUDIO archive writer. All positions in microseconds. */
final class Project {
    static final int RATE=48000;
    final File dir;
    final int w,h,channels;
    final List<Long> lengths=new ArrayList<>();
    long audioOffset; // positive if PCM started before the first video frame
    long duration;
    Project(File root,int width,int height,int ch){
        dir=root; w=width; h=height; channels=ch;
    }
    File video(int n){return new File(dir,"seg"+n+".mp4");}
    File pcm(){return new File(dir,"take.pcm");}
    void add(long us){
        if(us<1 || us>10_000_000) throw new IllegalArgumentException("分割した動画の長さが範囲外です");
        lengths.add(us); duration+=us;
    }
    void checkpoint() throws IOException {
        File pending=new File(dir,"index.tmp");
        try(DataOutputStream out=new DataOutputStream(new FileOutputStream(pending))){
            out.writeInt(w); out.writeInt(h); out.writeInt(channels); out.writeLong(audioOffset);
            out.writeInt(lengths.size()); for(long n:lengths) out.writeLong(n);
        }
        if(!pending.renameTo(new File(dir,"index"))) throw new IOException("下書きを保存できません");
    }
    static Project read(File dir) throws IOException {
        try(DataInputStream in=new DataInputStream(new FileInputStream(new File(dir,"index")))){
            Project p=new Project(dir,in.readInt(),in.readInt(),in.readInt());
            p.audioOffset=in.readLong();
            int count=in.readInt();
            if(count<=0 || count>10000) throw new IOException("下書きが不正です");
            for(int i=0;i<count;i++){
                p.add(in.readLong());
                if(!p.video(i).isFile()) throw new IOException("映像が見つかりません");
            }
            return p;
        }
    }
    static String seconds(long us){return String.format(Locale.US,"%.6f",us/1e6);}
    static String name(int i){return String.format(Locale.US,"capture_%03d",i+1);}
    String json(long from,long to,boolean cover){
        StringJoiner assets=new StringJoiner(","), clips=new StringJoiner(",");
        long pos=0;
        for(int i=0;i<lengths.size();i++){
            long n=lengths.get(i), a=Math.max(pos,from), b=Math.min(pos+n,to);
            if(b>a){
                String id=name(i);
                assets.add("{\"id\":\""+id+"\",\"name\":\""+id+"\",\"file\":\"assets/"+id+".mp4\","
                    +"\"width\":"+w+",\"height\":"+h+",\"duration\":"+seconds(n)+",\"mediaType\":\"video\",\"isVideo\":true}");
                clips.add("{\"id\":\"clip-"+id+"\",\"assetId\":\""+id+"\",\"lane\":0,\"startTime\":"+seconds(a-from)
                    +",\"endTime\":"+seconds(b-from)+",\"videoTrimStart\":"+seconds(a-pos)+",\"videoTrimEnd\":"+seconds(b-pos)
                    +",\"fitMode\":\""+(cover?"cover":"contain")+"\",\"videoLoopMode\":\"fit\",\"transitionIn\":\"cut\",\"volume\":0}");
            }
            pos+=n;
        }
        return "{\"format\":\"vermilion-studio-project\",\"version\":\"2.2.0\","
            +"\"stage\":{\"width\":720,\"height\":1280,\"fps\":30,\"background\":{\"c1\":\"#000000\",\"c2\":\"#000000\"}},"
            +"\"timing\":{\"bpm\":120,\"beatOffset\":0,\"quantizeEnabled\":false},"
            +"\"audio\":{\"name\":\"main.wav\",\"file\":\"assets/main.wav\",\"duration\":"+seconds(to-from)+"},"
            +"\"assets\":["+assets+"],\"clips\":["+clips+"]}";
    }
    private static void copy(InputStream in,OutputStream out,long n) throws IOException{
        byte[] buf=new byte[131072];
        while(n>0){
            int k=in.read(buf,0,(int)Math.min(n,buf.length));
            if(k<0) throw new EOFException("素材が途中で切れています");
            out.write(buf,0,k); n-=k;
        }
    }
    private static void zeros(OutputStream out,long n) throws IOException{
        byte[] buf=new byte[8192];
        while(n>0){int k=(int)Math.min(buf.length,n); out.write(buf,0,k); n-=k;}
    }
    void wave(OutputStream out,long from,long to,int shiftMs) throws IOException{
        int ch=Math.max(channels,1), block=2*ch;
        long total=Math.round((to-from)*0.048)*block;
        if(total>Integer.MAX_VALUE-44) throw new IOException("音声が長すぎます");
        ByteBuffer b=ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN);
        b.putInt(0x46464952).putInt(36+(int)total).putInt(0x45564157).putInt(0x20746d66);
        b.putInt(16).putShort((short)1).putShort((short)ch).putInt(RATE).putInt(RATE*block);
        b.putShort((short)block).putShort((short)16).putInt(0x61746164).putInt((int)total);
        out.write(b.array());
        long off=Math.round((from+audioOffset-1000L*shiftMs)*0.048)*block;
        long lead=Math.min(total,Math.max(0,-off)); zeros(out,lead); total-=lead;
        if(channels>0){
            try(FileInputStream in=new FileInputStream(pcm())){
                off=Math.max(off,0);
                long n=Math.min(total,Math.max(0,pcm().length()-off));
                in.getChannel().position(off); copy(in,out,n); total-=n;
            }
        }
        zeros(out,total);
    }
    private interface Writer {void put(OutputStream out) throws IOException;}
    private static void entry(ZipOutputStream z,String path,Writer data) throws IOException{
        // STORE with known CRC/size lets the Studio loader seek directly to each file.
        class Counter extends OutputStream {
            CRC32 crc=new CRC32(); long size;
            public void write(int b){crc.update(b);size++;}
            public void write(byte[] b,int off,int n){crc.update(b,off,n);size+=n;}
        }
        Counter c=new Counter(); data.put(c);
        ZipEntry e=new ZipEntry(path);
        e.setMethod(ZipEntry.STORED); e.setSize(c.size); e.setCompressedSize(c.size); e.setCrc(c.crc.getValue());
        z.putNextEntry(e);data.put(z);z.closeEntry();
    }
    void export(OutputStream out,long from,long to,boolean cover,int shiftMs) throws IOException{
        if(from<0 || to>duration || to-from<100000) throw new IOException("範囲は0.1秒以上にしてください");
        try(ZipOutputStream zip=new ZipOutputStream(new BufferedOutputStream(out,131072))){
            entry(zip,"project.json",s->s.write(json(from,to,cover).getBytes(StandardCharsets.UTF_8)));
            entry(zip,"assets/main.wav",s->wave(s,from,to,shiftMs));
            long pos=0;
            for(int i=0;i<lengths.size();i++){
                long end=pos+lengths.get(i); File f=video(i);
                if(pos<to && end>from) entry(zip,"assets/"+name(i)+".mp4",s->{
                    try(FileInputStream in=new FileInputStream(f)){copy(in,s,f.length());}
                });
                pos=end;
            }
        }
    }
}
