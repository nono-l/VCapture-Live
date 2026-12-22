package online.vtuder.vcapture;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.cert.Certificate;
import java.util.*;
import javax.net.ssl.*;
import javax.crypto.*;

/** JVM only. Intercept every HTTPS request inside the test process, no real account. */
public class ShowroomTest {
    static final String TOKEN="synthetic+access&secret=1/2";
    static final String SECRET="syntheticSTREAM";
    static final String URL1="rtmp://ingest.example/live/";
    static final String URL2="rtmps://second.example:443/app";
    static String body;
    static int status=200,requests;
    static boolean timeout;
    static void check(boolean yes){if(!yes)throw new AssertionError();}
    static String valid(String url){return "{\"streaming_url_rtmp\":\""+url+"\",\"streaming_key\":\""+SECRET+"?m=1\"}";}
    static class Fake extends HttpsURLConnection {
        Fake(URL u){super(u);}
        public void connect(){}
        public void disconnect(){}
        public boolean usingProxy(){return false;}
        public String getCipherSuite(){return null;}
        public Certificate[] getLocalCertificates(){return null;}
        public Certificate[] getServerCertificates(){return null;}
        public int getResponseCode()throws IOException{
            requests++;
            check("https".equals(url.getProtocol()) && "www.showroom-live.com".equals(url.getHost()));
            check(url.getPath().equals("/api/obs/streaming_info") && url.getQuery().equals("obs_key=synthetic%2Baccess%26secret%3D1%2F2"));
            check(!getInstanceFollowRedirects() && !getUseCaches() && getConnectTimeout()>0 && getReadTimeout()>0);
            check(getRequestMethod().equals("GET"));
            if(timeout)throw new SocketTimeoutException(TOKEN);
            return status;
        }
        public InputStream getInputStream(){
            check(status==200);return new ByteArrayInputStream(body.getBytes(StandardCharsets.UTF_8));
        }
    }
    static void rejected(ShowroomAccess request,String token,String expected)throws Exception{
        try{request.fetch(token);throw new AssertionError();}
        catch(Trace.Fault f){
            check(f.getMessage().contains(expected));check(f.getCause()==null);
            String s=Trace.failure(f,null)+Trace.latest();
            check(!s.contains("synthetic") && !s.contains("ingest.example") && !s.contains("obs_key="));
        }
    }
    public static void main(String[] args)throws Exception{
        URL.setURLStreamHandlerFactory(protocol->protocol.equals("https")?new URLStreamHandler(){
            protected URLConnection openConnection(URL url){return new Fake(url);}
        }:null);
        Trace.begin("test");
        ShowroomAccess request=new ShowroomAccess();
        body=valid(URL1);
        Publisher.Endpoint a=request.fetch("  "+TOKEN+"  ");
        check(a.host.equals("ingest.example") && a.app.equals("live") && a.key.equals(SECRET+"?m=1") && !a.tls);
        body=valid(URL2);
        Publisher.Endpoint b=request.fetch(TOKEN);
        check(b.tls && b.host.equals("second.example") && b.app.equals("app") && requests==2);
        for(int code:new int[]{301,302,400,401,403,429,500,503}){
            status=code;rejected(request,TOKEN,"HTTP "+code);
        }
        status=200;timeout=true;rejected(request,TOKEN,"タイムアウト");timeout=false;
        for(String bad:Arrays.asList("", "{}", "[1]", "{\"streaming_key\":\""+SECRET+"\"}",
            valid("https://ingest.example/live"),valid("rtmp://user@ingest.example/live"),
            valid(URL1).replace("\""+SECRET+"?m=1\"","null"),valid(URL1).replace(SECRET+"?m=1",""),
            valid(URL1).replace("\""+SECRET+"?m=1\"","55")," ".repeat(65537))){
            body=bad;rejected(request,TOKEN,"取得できません");
        }
        int before=requests;
        rejected(request,"","アクセスキー");rejected(request,"rtmp://ingest.example/"+TOKEN,"アクセスキー");
        rejected(request,"foo\nbar","アクセスキー");request.cancel();rejected(request,TOKEN,"中止");
        check(requests==before);
        SecretKey aes=KeyGenerator.getInstance("AES").generateKey();
        byte[] plain=TOKEN.getBytes(StandardCharsets.UTF_8);
        byte[] sealed=SealedEndpoint.sealRecord(aes,plain);
        check(Arrays.equals(plain,SealedEndpoint.openRecord(aes,sealed)));
        check(!new String(sealed,StandardCharsets.ISO_8859_1).contains(TOKEN));
        sealed[sealed.length-1]^=1;
        try{SealedEndpoint.openRecord(aes,sealed);throw new AssertionError();}catch(AEADBadTagException good){}
        System.out.println("PASS OBS fresh lookup, both protocols, URL encoding, no redirect/cache, invalid key, malformed response, errors, timeout, cancel, redaction, vault");
    }
}
