package online.vtuder.vcapture;
import java.io.*;
import java.nio.*;
import java.util.*;

/** MediaCodec typically emits start-code delimited NALs. FLV needs length prefixes. */
final class Avc {
    private static int prefix(byte[] b,int i){
        if(i+2>=b.length || b[i]!=0 || b[i+1]!=0)return 0;
        if(b[i+2]==1)return 3;
        return i+3<b.length && b[i+2]==0 && b[i+3]==1?4:0;
    }
    private static List<byte[]> split(byte[] b)throws IOException{
        List<byte[]> result=new ArrayList<>();
        if(prefix(b,0)==0){
            ByteBuffer data=ByteBuffer.wrap(b);
            while(data.hasRemaining()){
                if(data.remaining()<4)throw new Trace.Fault("H.264 NAL 長の情報が不足しています");
                int n=data.getInt();if(n<1||n>data.remaining())throw new Trace.Fault("H.264 NAL サイズが不正です");
                byte[] a=new byte[n];data.get(a);result.add(a);
            }
        }else{
            int i=0;
            while(i<b.length){
                int start=i+prefix(b,i);i=start;
                while(i<b.length && prefix(b,i)==0)i++;
                if(i>start)result.add(Arrays.copyOfRange(b,start,i));
            }
        }
        return result;
    }
    static byte[] config(byte[]... parts)throws IOException{
        byte[] s=null,p=null;
        for(byte[] part:parts){
            if(part==null || part.length==0)continue;
            if(part[0]==1 && part.length>6)return part;
            List<byte[]> list=(part[0]&31)==7 || (part[0]&31)==8?Collections.singletonList(part):split(part);
            for(byte[] a:list){
                if((a[0]&31)==7)s=a;
                if((a[0]&31)==8)p=a;
            }
        }
        if(s==null || p==null || s.length<4)throw new Trace.Fault("H.264 の SPS / PPS が不足しています");
        ByteArrayOutputStream buf=new ByteArrayOutputStream();
        try(DataOutputStream out=new DataOutputStream(buf)){
            out.writeByte(1);out.write(s,1,3);out.writeByte(255);out.writeByte(225);
            out.writeShort(s.length);out.write(s);out.writeByte(1);out.writeShort(p.length);out.write(p);
        }
        return buf.toByteArray();
    }
    static byte[] packet(byte[] data)throws IOException{
        if(prefix(data,0)==0)return data;
        ByteArrayOutputStream buf=new ByteArrayOutputStream(data.length);
        try(DataOutputStream out=new DataOutputStream(buf)){
            for(byte[] a:split(data)){out.writeInt(a.length);out.write(a);}
        }
        return buf.toByteArray();
    }
}
