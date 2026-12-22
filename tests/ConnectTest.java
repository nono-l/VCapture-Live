package online.vtuder.vcapture;

import java.io.*;
import java.net.*;
import java.util.concurrent.*;
import java.nio.charset.StandardCharsets;

/** Local only. Replays synthetic protocol variants, not a recording of a user's server. */
public class ConnectTest {
    static final String TOKEN="TEST_KEY_DO_NOT_LOG";
    static void check(boolean ok){if(!ok)throw new AssertionError(Trace.snapshot());}
    static void expect(DataInputStream in,int type,String name)throws IOException{
        check(in.readUnsignedByte()<64);
        in.readUnsignedByte();in.readUnsignedShort();
        int n=(in.readUnsignedByte()<<16)+in.readUnsignedShort();
        check(n<4096 && in.readUnsignedByte()==type);
        in.readInt();
        byte[] b=new byte[n];in.readFully(b);
        String s=new String(b,StandardCharsets.ISO_8859_1);
        check(s.contains(name));
        if(name.equals("connect"))check(!s.contains(TOKEN));
    }
    static void header(DataOutputStream out,int fmt,int cid)throws IOException{
        if(cid<64)out.writeByte(fmt*64+cid);
        else if(cid<320){out.writeByte(fmt*64);out.writeByte(cid-64);}
        else{out.writeByte(fmt*64+1);out.writeByte(cid-64);out.writeByte((cid-64)>>8);}
    }
    static void chunk(DataOutputStream out,int fmt,int cid,int type,byte[] body,int limit)throws IOException{
        header(out,fmt,cid);
        out.writeByte(0);out.writeShort(0);out.writeByte(0);out.writeShort(body.length);out.writeByte(type);
        if(fmt==0)out.writeInt(0);
        for(int pos=0;pos<body.length;pos+=limit){
            if(pos!=0)header(out,3,cid);
            out.write(body,pos,Math.min(limit,body.length-pos));
        }
        out.flush();
    }
    static byte[] response(int tx)throws IOException{
        ByteArrayOutputStream b=new ByteArrayOutputStream();
        DataOutputStream out=new DataOutputStream(b);
        out.writeByte(2);out.writeUTF(tx==0?"onStatus":"_result");out.writeByte(0);out.writeDouble(tx);out.writeByte(5);
        if(tx==4){out.writeByte(0);out.writeDouble(1);}
        else{
            out.writeByte(3);out.writeUTF("code");out.writeByte(2);
            out.writeUTF(tx==0?"NetStream.Publish.Start":"NetConnection.Connect.Success");
            out.writeUTF("description");out.writeByte(2);out.writeUTF(TOKEN);
            out.writeShort(0);out.writeByte(9);
        }
        return b.toByteArray();
    }
    static void fake(ServerSocket ss,String mode)throws Exception{
        try(Socket s=ss.accept()){
            s.setSoTimeout(3000);
            DataInputStream in=new DataInputStream(s.getInputStream());
            DataOutputStream out=new DataOutputStream(new BufferedOutputStream(s.getOutputStream()));
            in.readFully(new byte[1537]);out.writeByte(3);out.write(new byte[3072]);out.flush();in.readFully(new byte[1536]);
            expect(in,1,"");expect(in,20,"connect");
            if(mode.startsWith("bad")){
                header(out,mode.equals("bad2")?2:3,77);out.flush();return;
            }
            if(mode.equals("limit")){
                for(int id=2;id<=34;id++)chunk(out,0,id,3,new byte[4],128);
                return;
            }
            if(mode.equals("truncated")){header(out,0,3);out.writeShort(0);out.flush();return;}
            if(mode.equals("unknown")){chunk(out,1,3,9,new byte[4],128);return;}
            int f=mode.equals("standard")?0:1;
            chunk(out,f,2,5,new byte[]{0,38,37,(byte)160},128);
            chunk(out,1,2,1,new byte[]{0,0,0,32},128);
            chunk(out,f,3,20,response(1),32);
            expect(in,20,"releaseStream");expect(in,20,"FCPublish");expect(in,20,"createStream");
            chunk(out,1,3,20,response(4),32);
            expect(in,20,"publish");
            chunk(out,0,420,20,response(0),32);
            if(mode.equals("earlyEOF"))return;
            if(mode.equals("mediaEOF")){
                expect(in,18,"onMetaData");
                expect(in,8,"");expect(in,9,"");expect(in,9,"");
                return;
            }
            while(in.read()!=-1){}
        }
    }
    static void test(String mode,String marker)throws Exception{
        Trace.clear();Trace.begin("loopback");
        try(ServerSocket ss=new ServerSocket(0,1,InetAddress.getByName("127.0.0.1"))){
            ss.setSoTimeout(3500);
            FutureTask<Void> f=new FutureTask<>(()->{fake(ss,mode);return null;});
            new Thread(f).start();
            boolean opened=false;
            try(Publisher p=new Publisher()){
                p.setShowroom(mode.endsWith("EOF"),mode.equals("earlyEOF"));
                p.open(new Publisher.Endpoint("rtmp://127.0.0.1:"+ss.getLocalPort()+"/live",TOKEN));
                if(mode.equals("mediaEOF")){
                    p.headers(640,360,8,new byte[]{1,77,0,30,-1,-31,0},new byte[]{17,-112},48000,2,0);
                    p.packet(true,true,false,0,0,new byte[]{0,0,0,1,101});
                    for(int i=0;i<100 && !Trace.snapshot().contains("RTMP EOF");i++)Thread.sleep(10);
                    check(Trace.snapshot().contains("RTMP EOF"));
                }
                opened=true;
            }catch(IOException e){Trace.failure(e,null);}
            String log=Trace.snapshot();
            check(!log.contains(TOKEN) && !log.contains("127.0.0.1"));
            check(log.contains(marker));
            if(mode.equals("old")){check(!opened);System.out.println(log);return;}
            f.get(5,TimeUnit.SECONDS);
            check(opened==(mode.equals("standard")||mode.equals("compat")||mode.equals("mediaEOF")));
            if(opened)check(log.contains("NetStream.Publish.Start") && log.contains("inSize=32"));
            System.out.println("PASS "+mode);
        }
    }
    public static void main(String[] args)throws Exception{
        if(args.length>0){test("old","先頭ヘッダーまたはチャンネル数");return;}
        test("compat","初回 fmt=1 互換処理");
        test("standard","fmt=0 csid=2");
        test("bad2","fmt=2 csid=77");
        test("bad3","fmt=3 csid=77");
        test("unknown","初回 fmt=1 非対応");
        test("limit","チャンネル上限");
        test("truncated","fmt=0 csid=3");
        test("earlyEOF","最後の書込完了 配信許可後・メタデータ送信前");
        test("mediaEOF","最後の書込完了 H.264 0 ms");
    }
}
