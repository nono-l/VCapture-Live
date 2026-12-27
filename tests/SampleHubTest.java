package online.vtuder.vcapture;

import java.net.*;
import java.io.*;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import javax.net.ssl.HttpsURLConnection;
import org.json.*;

public final class SampleHubTest {
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    static byte[] index,zip;
    static final List<String> urls=new ArrayList<>();
    static void denied(SampleHub hub,String token)throws Exception{
        try{hub.open(token);throw new AssertionError();}catch(IOException expected){}
    }
    public static void main(String[] args)throws Exception{
        String root=SampleHub.DEFAULT;
        String custom="https://example.org/hub/";
        check(SampleHub.normalize(" https://Rosemary.vtuder.online/?api=samples ").equals(root));
        check(SampleHub.normalize("https://example.org/hub").equals(custom));
        for(String bad:new String[]{"http://example.org/","https://user@host.example/","https://localhost/","https://10.0.0.5/","javascript:alert(1)","https://x.example/../","https://x.example/?secret=a"})
            check(SampleHub.normalize(bad).isEmpty());
        for(String bad:new String[]{"https://example.net/projects/test.zip","//example.net/projects/test.zip","../test.zip","projects/../test.zip","projects/%2e%2e%2fx.zip","projects/x.zip?q=x","projects/x.html","projects/sub/x.zip"})
            check(SampleHub.resolve(custom,bad).isEmpty());
        SampleHub hub=new SampleHub("");
        check(new JSONObject(hub.config("")).getString("active").equals(root));
        check(hub.change("add",custom).isEmpty());check(hub.change("add",custom).isEmpty());
        hub=new SampleHub(hub.config(""));
        JSONObject state=new JSONObject(hub.config(""));
        check(state.getJSONArray("bases").length()==2 && state.getString("active").equals(custom));
        check(hub.change("remove",custom).isEmpty());check(!hub.change("remove",root).isEmpty());
        check(new JSONObject(hub.config("")).getString("active").equals(root));
        System.out.println("PASS built-in default, custom hub, deduplication, persistence, removal, URL and origin checks");
        index=args.length>0?Files.readAllBytes(Path.of(args[0])):("{\"version\":1,\"samples\":[{\"title\":\"テスト\",\"file\":\"テスト.zip\",\"url\":\"projects/test.zip\"}]}").getBytes(StandardCharsets.UTF_8);
        zip=Files.readAllBytes(Path.of("build/test/VCapture-Sample.zip"));
        URL.setURLStreamHandlerFactory(proto->!"https".equals(proto)?null:new URLStreamHandler(){
            protected URLConnection openConnection(URL u){
                urls.add(u.toString());
                return new HttpsURLConnection(u){
                    public int getResponseCode(){return 200;}
                    public void connect(){}public void disconnect(){}public boolean usingProxy(){return false;}
                    public String getCipherSuite(){return "";}
                    public java.security.cert.Certificate[] getLocalCertificates(){return null;}
                    public java.security.cert.Certificate[] getServerCertificates(){return null;}
                    public long getContentLengthLong(){return zip.length;}
                    public InputStream getInputStream(){return new ByteArrayInputStream(url.getQuery()==null?zip:index);}
                };
            }
        });
        byte[] body=hub.list();
        check(urls.size()==1 && urls.get(0).equals(root+"?api=samples"));
        JSONArray list=new JSONObject(new String(body,StandardCharsets.UTF_8)).getJSONArray("samples");
        check(list.length()==new JSONObject(new String(index,StandardCharsets.UTF_8)).getJSONArray("samples").length());
        String token=list.getJSONObject(0).getString("url");
        check(hub.find(token)!=null);denied(hub,token);
        check(hub.approve(token));
        try(SampleHub.Download in=hub.open(token)){check(Arrays.equals(zip,in.readAllBytes()));}
        check(urls.get(1).startsWith(root+"projects/"));
        hub.revoke();denied(hub,token);
        hub.change("add",custom);check(!hub.approve(token));
        Files.write(Path.of("build/hub.json"),body);
        System.out.println("PASS catalog entries "+list.length()+", explicit selection, sample ZIP bytes, revoked and stale tokens");
    }
}
