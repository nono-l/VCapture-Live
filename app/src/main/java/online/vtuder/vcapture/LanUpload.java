package online.vtuder.vcapture;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** One browser offer per LAN session at a time. No file is opened until the host accepts. */
final class LanUpload implements Closeable {
    static final long LIMIT=1024L*1024*1024;
    interface Storage {
        Target open(String name,long size)throws IOException;
        void notice(String message);
    }
    interface Target extends Closeable {
        OutputStream output()throws IOException;
        void commit()throws IOException;
    }
    static final class Offer {
        final String name,peer,token=UUID.randomUUID().toString();
        final long size;
        long expires=LanStats.now()+90000;
        volatile long received;
        volatile String phase="waiting";
        Offer(String n,long length,String address){name=n;size=length;peer=address;}
        boolean active(){return phase.equals("waiting")||phase.equals("ready")||phase.equals("sending")||phase.equals("saving");}
    }
    static final class Reply {
        final String status,body;
        Reply(String s,String text){status=s;body=text;}
    }
    private static Reply ok(String text){return new Reply("200 OK",text);}
    private static Reply reject(){return new Reply("400 Bad Request","invalid");}
    private final Storage storage;
    private Offer current;
    private boolean stopped;
    private Socket transfer;
    LanUpload(Storage s){storage=s;}
    synchronized Offer state(){
        if(current!=null && (current.phase.equals("waiting")||current.phase.equals("ready")) &&
            LanStats.now()>=current.expires)current.phase="expired";
        return current;
    }
    synchronized void approve(Offer item){
        if(!stopped && item!=null && item==state() && item.phase.equals("waiting")){
            item.phase="ready";item.expires=LanStats.now()+30000;
        }
    }
    synchronized void cancel(Offer item){
        if(item==null || item!=current || !item.active() || item.phase.equals("saving"))return;
        item.phase="cancelled";
        Socket old=transfer;transfer=null;
        if(old!=null)new Thread(()->{try{old.close();}catch(IOException ignored){}},"Stop upload").start();
    }
    public synchronized void close(){stopped=true;cancel(current);}
    static String filename(String encoded)throws IOException{
        if(encoded==null || encoded.length()>1024)return null;
        String s;
        try{s=URLDecoder.decode(encoded,"UTF-8");}catch(IllegalArgumentException e){return null;}
        if(s.isEmpty() || s.startsWith(".") || s.endsWith(".") || !s.equals(s.trim()) ||
           s.getBytes(StandardCharsets.UTF_8).length>200 || s.matches(".*[\\p{Cc}\\p{Cf}\\p{Zl}\\p{Zp}\\uFFFD/\\\\:*?\"<>|].*") ||
           s.contains("\n") || s.contains("\r") || s.contains("\u2028") || s.contains("\u2029") || s.contains("\u0085"))return null;
        return s;
    }
    private static long number(String v){
        if(v==null || !v.matches("[0-9]{1,10}"))return -1;
        return Long.parseLong(v);
    }
    private synchronized Reply offer(String name,long size,String peer){
        if(stopped || storage==null)return new Reply("403 Forbidden","off");
        if(state()!=null && current.active())return new Reply("409 Conflict","busy");
        if(name==null || size<=0)return reject();
        if(size>LIMIT)return new Reply("413 Payload Too Large","large");
        current=new Offer(name,size,peer);
        storage.notice("Wi-Fi でファイルの受信依頼があります。QR 画面で確認してください");
        return ok(current.token);
    }
    Reply handle(String action,String host,String[] headers,Socket socket,InputStream in)throws IOException{
        Map<String,String> h=new HashMap<>();
        for(int i=1;i<headers.length;i++){
            int p=headers[i].indexOf(':');if(p<1)return reject();
            String key=headers[i].substring(0,p).toLowerCase(Locale.ROOT);
            if(!key.equals(key.trim()) || h.put(key,headers[i].substring(p+1).trim())!=null)return reject();
        }
        if(!("http://"+host).equals(h.get("origin")) || !"1".equals(h.get("x-vcapture")) ||
           h.containsKey("transfer-encoding") || h.containsKey("content-encoding"))return reject();
        String peer=socket.getInetAddress().getHostAddress();
        long bytes=number(h.getOrDefault("content-length","0"));
        if(!action.equals("send") && bytes!=0)return reject();
        if(action.equals("offer"))return offer(filename(h.get("x-file-name")),number(h.get("x-file-size")),peer);
        Offer item;
        synchronized(this){
            item=state();
            if(stopped || item==null || !item.peer.equals(peer) || !item.token.equals(h.get("x-transfer")))
                return new Reply("404 Not Found","expired");
            if(action.equals("check"))return ok(item.phase);
            if(action.equals("cancel")){cancel(item);return ok(item.phase);}
            if(!action.equals("send") || !item.phase.equals("ready") || bytes!=item.size ||
               !"application/octet-stream".equalsIgnoreCase(h.get("content-type")))return reject();
            item.phase="sending";transfer=socket;
        }
        try{
            socket.setSoTimeout(20000);
            if("100-continue".equalsIgnoreCase(h.get("expect"))){
                socket.getOutputStream().write("HTTP/1.1 100 Continue\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
                socket.getOutputStream().flush();
            }
            long deadline=LanStats.now()+1800000;
            try(Target file=storage.open(item.name,item.size)){
                try(OutputStream out=file.output()){
                    byte[] chunk=new byte[65536];
                    while(item.received<item.size){
                        if(!item.phase.equals("sending") || LanStats.now()>deadline)throw new IOException();
                        int n=in.read(chunk,0,(int)Math.min(chunk.length,item.size-item.received));
                        if(n<0)throw new EOFException();
                        out.write(chunk,0,n);item.received+=n;
                    }
                }
                synchronized(this){
                    if(stopped || item!=current || !item.phase.equals("sending"))throw new IOException();
                    item.phase="saving";
                }
                file.commit();
            }
            synchronized(this){if(transfer==socket)transfer=null;item.phase="done";}
            storage.notice("ダウンロード / VCapture に保存しました");
            return ok("done");
        }catch(IOException | RuntimeException e){
            synchronized(this){
                if(transfer==socket)transfer=null;
                if(item.active())item.phase="failed";
            }
            return new Reply("500 Internal Server Error","failed");
        }
    }
}
