package online.vtuder.vcapture;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.*;
import java.util.concurrent.*;

/** Short-lived, address-bound, token-scoped local preview. No disk access, proxy or RTMP credentials. */
final class LanServer implements Publisher.Tap,Closeable {
    interface Assets {InputStream read(String name)throws IOException;}
    private final InetAddress ip;
    private final int prefix;
    final LanStats stats=new LanStats();
    private final ThreadPoolExecutor pool=new ThreadPoolExecutor(0,6,8,TimeUnit.SECONDS,new SynchronousQueue<Runnable>());
    private final Set<Socket> connections=ConcurrentHashMap.newKeySet();
    private ServerSocket listener;
    private volatile boolean stopped;
    volatile String url;
    private String host,root;
    private LanMux mux;
    private byte[] html,js;
    LanServer(InetAddress address,int bits){
        if(!(address instanceof Inet4Address) || !(address.isSiteLocalAddress() || address.isLoopbackAddress()) || bits<1 || bits>32)
            throw new IllegalArgumentException();
        ip=address;prefix=bits;
    }
    private byte[] load(Assets a,String file)throws IOException{
        try(InputStream in=a.read("lan/"+file)){
            ByteArrayOutputStream b=new ByteArrayOutputStream();byte[] buffer=new byte[8192];
            int n;while((n=in.read(buffer))!=-1)b.write(buffer,0,n);
            return b.toByteArray();
        }
    }
    synchronized void open(Assets assets,int interval)throws IOException{
        if(stopped)throw new EOFException();
        html=load(assets,"index.html");js=load(assets,"hls.js");mux=new LanMux(interval);
        byte[] secret=new byte[16];new SecureRandom().nextBytes(secret);
        StringBuilder token=new StringBuilder("/");
        for(byte x:secret)token.append(String.format(Locale.US,"%02x",x&255));
        root=token.append('/').toString();
        listener=new ServerSocket();
        try{listener.bind(new InetSocketAddress(ip,0),6);}
        catch(IOException e){close();throw new Trace.Fault("Wi-Fi テストを開始できません。接続先を確認してください");}
        host=ip.getHostAddress()+":"+listener.getLocalPort();
        url="http://"+host+root;
        new Thread(this::accept,"V Capture LAN").start();
    }
    public void configure(int w,int h,double fps,byte[] avc,int rate)throws IOException{
        mux.setup(avc,rate);stats.configure(w,h,(int)Math.round(fps),rate,LanStats.now());
    }
    public void sample(boolean video,boolean key,long ms,int offset,byte[] data)throws IOException{
        stats.sample(video,data.length,LanStats.now());mux.sample(video,key,ms,offset,data);
    }
    boolean local(InetAddress peer){
        if(!(peer instanceof Inet4Address) || (!peer.isSiteLocalAddress() && !peer.isLoopbackAddress()) || (peer.isLoopbackAddress()!=ip.isLoopbackAddress()))return false;
        byte[] x=ip.getAddress(),y=peer.getAddress();
        for(int i=0;i<prefix;i++)if(((x[i/8]^y[i/8])&(128>>(i%8)))!=0)return false;
        return true;
    }
    private static void shut(Closeable c){try{c.close();}catch(IOException ignored){}}
    private void accept(){
        try{
            while(!stopped){
                Socket s=listener.accept();connections.add(s);
                if(stopped || !local(s.getInetAddress())){shut(s);connections.remove(s);continue;}
                try{pool.execute(()->{
                    try(Socket socket=s){serve(socket);}catch(IOException ignored){}
                    finally{connections.remove(s);}
                });}catch(RejectedExecutionException busy){shut(s);connections.remove(s);}
            }
        }catch(IOException e){if(!stopped)Trace.note("Wi-Fi 接続の受付が終了しました");}
        finally{close();}
    }
    private void serve(Socket s)throws IOException{
        s.setSoTimeout(3000);InputStream in=new BufferedInputStream(s.getInputStream());
        ByteArrayOutputStream b=new ByteArrayOutputStream();int last=0;
        long end=LanStats.now()+4000;
        while(b.size()<8192 && LanStats.now()<end){
            int c=in.read();if(c<0)return;
            b.write(c);last=(last<<8)|c;if(last==0x0d0a0d0a)break;
        }
        if(last!=0x0d0a0d0a)return;
        String[] lines=b.toString("US-ASCII").split("\r\n"),req=lines[0].split(" ");
        if(req.length!=3)return;
        int valid=0;
        for(String line:lines)if(line.regionMatches(true,0,"Host:",0,5)){
            if(!host.equals(line.substring(5).trim()))return;
            valid++;
        }
        boolean head=req[0].equals("HEAD");
        String path=valid==1 && (head || req[0].equals("GET")) && req[1].startsWith(root)?req[1].substring(root.length()):"-";
        String type="text/plain";byte[] body=null;
        switch(path){
        case "":type="text/html; charset=utf-8";body=html;break;
        case "hls.js":type="application/javascript";body=js;break;
        case "status":
            type="text/plain; charset=utf-8";
            body=(mux.count()+"\n"+stats.report(LanStats.now())).getBytes(StandardCharsets.UTF_8);break;
        case "live.m3u8":
            type="application/vnd.apple.mpegurl";String list=mux.playlist();
            if(list!=null)body=list.getBytes(StandardCharsets.UTF_8);break;
        default:body=mux.get(path);type="video/mp2t";
        }
        String status=body==null?"404 Not Found":"200 OK";if(body==null)body=new byte[0];
        String header="HTTP/1.1 "+status+"\r\nConnection: close\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\n"+
            "X-Frame-Options: DENY\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: default-src 'self'; media-src 'self' blob:; style-src 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'\r\n"+
            "Content-Type: "+type+"\r\nContent-Length: "+body.length+"\r\n\r\n";
        OutputStream out=s.getOutputStream();out.write(header.getBytes(StandardCharsets.US_ASCII));
        if(!head)out.write(body);out.flush();
    }
    String report(){return stats.report(LanStats.now());}
    public synchronized void close(){
        if(stopped)return;
        stopped=true;url=null;
        if(listener!=null)shut(listener);
        for(Socket s:connections)shut(s);
        pool.shutdownNow();
    }
}
