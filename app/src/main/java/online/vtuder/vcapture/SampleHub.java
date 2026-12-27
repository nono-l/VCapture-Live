package online.vtuder.vcapture;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import javax.net.ssl.HttpsURLConnection;
import org.json.*;

/** Per-editor catalog. External URLs and server responses never become executable editor resources. */
final class SampleHub {
    static final String DEFAULT="https://rosemary.vtuder.online/";
    static final String PREFIX="/official/";
    static final long LIMIT=512L*1024*1024;
    static final class Project {
        final String title,url;
        Project(String title,String url){this.title=title;this.url=url;}
    }
    private final LinkedHashSet<String> hubs=new LinkedHashSet<>();
    private String active=DEFAULT;
    private long generation;
    private Map<String,Project> projects=new HashMap<>();
    private String approved="";
    SampleHub(String saved){
        hubs.add(DEFAULT);
        try{
            JSONObject cfg=new JSONObject(saved);
            JSONArray values=cfg.getJSONArray("bases");
            for(int i=0;i<values.length() && hubs.size()<20;i++){
                String base=normalize(values.optString(i,""));if(!base.isEmpty())hubs.add(base);
            }
            String base=cfg.optString("active","");
            if(hubs.contains(base))active=base;
        }catch(Exception ignored){}
    }
    static String normalize(String input){
        if(input==null || input.length()>1024)return "";
        try{
            URI u=new URI(input.trim());
            if(!"https".equalsIgnoreCase(u.getScheme()) || u.getHost()==null || u.getRawUserInfo()!=null ||
                (u.getPort()!=-1 && u.getPort()!=443) || u.getRawFragment()!=null ||
                (u.getRawQuery()!=null && !"api=samples".equals(u.getRawQuery())))return "";
            String host=u.getHost().toLowerCase(Locale.ROOT);
            if(!host.matches("[a-z0-9.-]+[.][a-z]{2,}") || host.endsWith(".local") || host.endsWith(".localhost") ||
                host.endsWith(".androidplatform.net"))return "";
            String path=u.getPath();
            if(!path.matches("[\\p{L}\\p{M}0-9_./~-]*") || path.contains("..") || path.contains("/./") || path.endsWith("/."))return "";
            return new URI("https",host,path.replaceAll("/+$","")+"/",null).toASCIIString();
        }catch(Exception e){return "";}
    }
    synchronized String config(String error){
        try{return new JSONObject().put("bases",new JSONArray(hubs)).put("active",active).put("error",error).toString();}
        catch(JSONException e){throw new IllegalStateException(e);}
    }
    synchronized String change(String op,String value){
        String base=normalize(value);
        if(base.isEmpty())return "公開ハブの https:// から始まるURLを指定してください。";
        if("add".equals(op)){
            if(hubs.size()>=20 && !hubs.contains(base))return "登録できるハブは20件までです。";
            hubs.add(base);active=base;
        }else if("use".equals(op) && hubs.contains(base))active=base;
        else if("remove".equals(op) && !DEFAULT.equals(base) && hubs.remove(base)){
            if(active.equals(base))active=DEFAULT;
        }else return "この操作はできません。";
        generation++;projects.clear();approved="";return "";
    }
    static String resolve(String base,String raw){
        if(raw==null || raw.length()>2048)return "";
        try{
            URI uri=URI.create(base).resolve(raw.replace(" ","%20"));
            if(!uri.toASCIIString().startsWith(base+"projects/") || uri.getRawFragment()!=null || uri.getRawQuery()!=null)return "";
            String path=uri.getPath(),prefix=URI.create(base).getPath()+"projects/";
            if(!path.startsWith(prefix))return "";
            String name=path.substring(prefix.length());
            if(name.length()>400 || !name.toLowerCase(Locale.ROOT).endsWith(".zip") || name.contains("/") || name.contains("\\") ||
                name.contains("%") || name.matches("(?s).*\\p{Cc}.*"))return "";
            return uri.toASCIIString();
        }catch(Exception ignored){return "";}
    }
    static HttpsURLConnection get(String url,int timeout)throws IOException{
        URI u=URI.create(url);
        for(InetAddress a:InetAddress.getAllByName(u.getHost())){
            if(a.isLoopbackAddress() || a.isSiteLocalAddress() || a.isAnyLocalAddress() || a.isLinkLocalAddress() ||
                a.isMulticastAddress() || (a instanceof Inet6Address && (a.getAddress()[0]&254)==252))throw new IOException();
        }
        HttpsURLConnection c=(HttpsURLConnection)u.toURL().openConnection();
        c.setInstanceFollowRedirects(false);c.setUseCaches(false);
        c.setConnectTimeout(8500);c.setReadTimeout(timeout);
        c.setRequestProperty("Accept-Encoding","identity");
        c.setRequestProperty("User-Agent","VCaptureLive/0.8.15 StudioSamples");
        try{
            if(c.getResponseCode()!=200)throw new IOException();
            return c;
        }catch(IOException e){c.disconnect();throw e;}
    }
    byte[] list()throws Exception{
        String base;long request;
        synchronized(this){base=active;request=++generation;}
        HttpsURLConnection c=get(base+"?api=samples",15000);
        try(InputStream in=c.getInputStream()){
            return parse(base,request,new JSONObject(StudioArchive.readText(in,2*1024*1024)));
        }finally{c.disconnect();}
    }
    private static String safe(String raw,int limit){
        String clean=raw.replaceAll("[\\p{Cc}\\u202a-\\u202e\\u2066-\\u2069]"," ").trim();
        return clean.substring(0,Math.min(limit,clean.length()));
    }
    private byte[] parse(String base,long request,JSONObject data)throws Exception{
        if(data.optInt("version",0)!=1)throw new IOException();
        JSONArray src=data.getJSONArray("samples"),out=new JSONArray();
        Map<String,Project> next=new HashMap<>();
        for(int i=0;i<src.length() && out.length()<1000;i++){
            JSONObject r=src.optJSONObject(i);if(r==null)continue;
            String url=resolve(base,r.optString("url",""));
            String file=safe(r.optString("file",""),255);
            if(url.isEmpty() || file.contains("/") || file.contains("\\") || !file.toLowerCase(Locale.ROOT).endsWith(".zip"))continue;
            String title=safe(r.optString("title",""),140);
            if(title.isEmpty())title=file;
            String token=UUID.randomUUID().toString()+".zip";
            next.put(token,new Project(title,url));
            out.put(new JSONObject().put("title",title).put("file",file).put("url",token)
                .put("size",Math.max(0,r.optLong("size",0))).put("updated",safe(r.optString("updated",""),64)));
        }
        if(src.length()>0 && out.length()==0)throw new IOException();
        synchronized(this){
            if(generation!=request || !active.equals(base))throw new IOException();
            projects=next;approved="";
        }
        return new JSONObject().put("version",1).put("samples",out).toString().getBytes(StandardCharsets.UTF_8);
    }
    synchronized Project find(String token){return projects.get(token);}
    synchronized boolean approve(String token){
        if(!projects.containsKey(token))return false;
        approved=token;return true;
    }
    synchronized void revoke(){approved="";}
    Download open(String token)throws IOException{
        Project p;
        synchronized(this){
            p=projects.get(token);
            if(p==null || !token.equals(approved))throw new IOException();
        }
        HttpsURLConnection c=get(p.url,30000);
        try{
            long n=c.getContentLengthLong();
            if(n>LIMIT || n==0)throw new IOException();
            BufferedInputStream in=new BufferedInputStream(c.getInputStream(),65536);
            in.mark(4);
            if(in.read()!='P' || in.read()!='K' || in.read()!=3 || in.read()!=4){in.close();throw new IOException();}
            in.reset();return new Download(in,c,n);
        }catch(IOException e){c.disconnect();throw e;}
    }
    static final class Download extends FilterInputStream {
        final long length;
        private final HttpsURLConnection connection;
        private long bytes;
        Download(InputStream input,HttpsURLConnection c,long n){super(input);connection=c;length=n;}
        private void count(int n)throws IOException{
            if(n>0)bytes+=n;
            if(bytes>LIMIT || (n<0 && length>=0 && bytes!=length)){close();throw new IOException();}
        }
        public int read()throws IOException{int b=in.read();count(b<0?-1:1);return b;}
        public int read(byte[] data,int off,int len)throws IOException{int n=in.read(data,off,len);count(n);return n;}
        public long skip(long n){return 0;}
        public void close()throws IOException{try{super.close();}finally{connection.disconnect();}}
    }
}
