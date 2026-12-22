package online.vtuder.vcapture;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.*;
import java.util.concurrent.*;
import javax.crypto.*;

public class DiagnosticsTest {
    static final String TOKEN="secret-token-1234";
    static void check(boolean b){if(!b)throw new AssertionError(Trace.snapshot());}
    static void message(DataOutputStream out,byte[] b)throws IOException{
        check(b.length<128);
        out.writeInt(3<<24);out.writeInt(b.length*256+20);out.writeInt(0);out.write(b);out.flush();
    }
    static void fake(ServerSocket listener,int which)throws Exception{
        try(Socket client=listener.accept()){
            client.setSoTimeout(5000);
            DataInputStream in=new DataInputStream(client.getInputStream());
            DataOutputStream out=new DataOutputStream(client.getOutputStream());
            in.readFully(new byte[1537]);
            if(which==0){out.write('H');return;}
            out.writeByte(3);out.write(new byte[3072]);out.flush();in.readFully(new byte[1536]);
            if(which==1){
                for(int tx:new int[]{1,4}){
                    ByteArrayOutputStream b=new ByteArrayOutputStream();
                    DataOutputStream d=new DataOutputStream(b);
                    d.writeByte(2);d.writeUTF("_result");d.writeByte(0);d.writeDouble(tx);d.writeByte(5);
                    d.writeByte(0);d.writeDouble(1);
                    message(out,b.toByteArray());
                }
            }
            ByteArrayOutputStream b=new ByteArrayOutputStream();
            DataOutputStream d=new DataOutputStream(b);
            d.writeByte(2);d.writeUTF(which==1?"onStatus":"_error");
            d.writeByte(0);d.writeDouble(which==1?0:1);d.writeByte(5);d.writeByte(3);
            d.writeUTF("code");d.writeByte(2);d.writeUTF(which==1?"NetStream.Publish.BadName":"custom-"+TOKEN);
            d.writeUTF("description");d.writeByte(2);d.writeUTF("rtmp://private.example/"+TOKEN);
            d.writeShort(0);d.writeByte(9);message(out,b.toByteArray());
            while(in.read()!=-1){}
        }
    }
    static void protocol(int which)throws Exception{
        try(ServerSocket listener=new ServerSocket(0,1,InetAddress.getByName("127.0.0.1"))){
            FutureTask<Void> task=new FutureTask<>(()->{fake(listener,which);return null;});
            new Thread(task).start();
            Trace.clear();Trace.begin("TEST");
            try(Publisher p=new Publisher()){
                p.open(new Publisher.Endpoint("rtmp://127.0.0.1:"+listener.getLocalPort()+"/live",TOKEN));
                throw new AssertionError();
            }catch(IOException e){
                Trace.failure(e,e instanceof Publisher.Rejected?e.getMessage():null);
            }
            task.get(8,TimeUnit.SECONDS);
            String s=Trace.snapshot();
            check(!s.contains(TOKEN) && !s.contains("private.example") && !s.contains("127.0.0.1"));
            check(s.contains(which==0?"S0=72":which==1?"NetStream.Publish.BadName":"非標準"));
            check(s.contains(which==0?"ハンドシェイク":which==1?"RTMP publish":"RTMP connect"));
        }
    }
    public static void main(String[] args)throws Exception{
        SecretKey key=KeyGenerator.getInstance("AES").generateKey();
        Publisher.Endpoint ep=SealedEndpoint.resolve("rtmps://private.example/live/"+TOKEN+"?t=abc","",null);
        byte[] blob=SealedEndpoint.seal(key,ep);
        check(!new String(blob,StandardCharsets.ISO_8859_1).contains(TOKEN));
        check(!Arrays.equals(blob,SealedEndpoint.seal(key,ep)));
        Publisher.Endpoint read=SealedEndpoint.open(key,blob);
        check(read.tc.equals(ep.tc) && read.key.equals(TOKEN+"?t=abc"));
        check(SealedEndpoint.resolve("","",read)==read);
        check(SealedEndpoint.resolve("","next",read).key.equals("next"));
        check(SealedEndpoint.resolve("rtmp://new.example/new/key2","",read).key.equals("key2"));
        try{SealedEndpoint.resolve("rtmp://new.example/live","",read);throw new AssertionError();}catch(IOException ok){}
        blob[16]^=1;
        try{SealedEndpoint.open(key,blob);throw new AssertionError();}catch(GeneralSecurityException ok){}
        String[] persisted={""};Trace.attach("saved",v->persisted[0]=v);
        check(Trace.snapshot().equals("saved"));
        for(int i=0;i<3;i++)protocol(i);
        Trace.failure(new IOException("Prepare failed.: status=0x80000000"),null);
        check(persisted[0].contains("MediaPlayer 0x80000000"));
        Trace.failure(new IOException(TOKEN,new SocketException("ECONNRESET "+TOKEN)),null);
        check(persisted[0].contains("ECONNRESET") && !persisted[0].contains(TOKEN));
        Trace.begin("previous");Trace.note("previous session");Trace.begin("current");Trace.note("latest session");
        check(!Trace.latest().contains("previous") && Trace.latest().contains("latest session") && Trace.snapshot().contains("previous session"));
        for(int i=0;i<190;i++)Trace.note("line "+i);
        check(persisted[0].split("\n").length==160);Trace.clear();check(persisted[0].isEmpty());
        System.out.println("PASS encrypted record, replacement, tamper, S0, publish refusal, unknown code, redaction, log cap, clear");
    }
}
