package online.vtuder.vcapture;

import java.io.*;
import java.net.*;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.Pattern;
import javax.net.ssl.HttpsURLConnection;

/** Only public gift artwork. No room, viewer or session data in the cache. */
final class GiftImages<T> implements AutoCloseable {
    static final String SAMPLE="local:bouquet";
    static final String BASE="https://static.showroom-live.com/image/gift/";
    private static final Pattern FILE=Pattern.compile("[a-zA-Z0-9_-]{1,120}\\.(?:png|webp|jpe?g|gif)(?:[?]v=[a-zA-Z0-9._-]{1,48})?");
    static String url(Object value){
        if(!(value instanceof String))return "";
        String name=((String)value).trim();
        if(name.startsWith("//"))name="https:"+name;
        if(name.startsWith("/image/gift/"))name="https://static.showroom-live.com"+name;
        if(name.startsWith(BASE))name=name.substring(BASE.length());
        return FILE.matcher(name).matches()?BASE+name:"";
    }
    interface Decoder<T> { T decode(byte[] data) throws Exception; }
    interface Fetch { byte[] get(String address) throws Exception; }
    private final File dir;
    private final Decoder<T> decoder;
    private final Runnable notifyReady;
    private final Fetch fetch;
    private static final int MAX=1024*1024;
    static final long LIFE=7L*86400000;
    private final ExecutorService pool=Executors.newSingleThreadExecutor(r->new Thread(r,"Gift thumbnails"));
    private final Map<String,T> memory=new LinkedHashMap<String,T>(80,.75f,true){
        private static final long serialVersionUID=1L;
        protected boolean removeEldestEntry(Map.Entry<String,T> e){return size()>64;}
    };
    private final Map<String,Long> failed=new LinkedHashMap<String,Long>(){
        private static final long serialVersionUID=1L;
        protected boolean removeEldestEntry(Map.Entry<String,Long> e){return size()>128;}
    };
    private final Set<String> pending=new HashSet<>();
    private boolean stopped;
    GiftImages(File folder,Decoder<T> d,Runnable ready,Fetch source){
        dir=folder;decoder=d;notifyReady=ready;fetch=source;
    }
    synchronized T lookup(String key){
        if(key.isEmpty())return null;
        T found=memory.get(key);
        if(found!=null || stopped || pending.contains(key) || pending.size()>=32 ||
            failed.getOrDefault(key,Long.MIN_VALUE)>System.nanoTime()/1000000L)return found;
        if(!SAMPLE.equals(key) && !key.equals(url(key)))return null;
        pending.add(key);
        pool.execute(()->{
            T loaded=null;
            try{loaded=SAMPLE.equals(key)?decoder.decode(null):load(key);}
            catch(Exception ignored){} // Keep the name and count even on a bad response.
            synchronized(GiftImages.this){
                pending.remove(key);
                if(stopped)return;
                if(loaded==null){failed.put(key,System.nanoTime()/1000000L+60000L);return;}
                failed.remove(key);memory.put(key,loaded);
            }
            notifyReady.run();
        });
        return null;
    }
    public synchronized void close(){stopped=true;pool.shutdownNow();pending.clear();}
    private static byte[] read(InputStream in)throws IOException{
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        byte[] buf=new byte[8192];
        for(int n;(n=in.read(buf))!=-1;){
            if(Thread.currentThread().isInterrupted() || out.size()+n>MAX)throw new IOException();
            out.write(buf,0,n);
        }
        return out.toByteArray();
    }
    static byte[] download(String address)throws IOException{
        if(address.isEmpty() || !address.equals(url(address)))throw new IOException();
        HttpsURLConnection c=(HttpsURLConnection)URI.create(address).toURL().openConnection();
        try{
            c.setUseCaches(false);c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(6500);c.setReadTimeout(7500);
            c.setRequestProperty("Accept","image/png,image/webp,image/jpeg,image/gif");
            if(c.getResponseCode()!=200 || c.getContentLength()>MAX)throw new IOException();
            try(InputStream in=c.getInputStream()){return read(in);}
        }finally{c.disconnect();}
    }
    private T load(String key)throws Exception{
        byte[] hash=MessageDigest.getInstance("SHA-256").digest(key.getBytes("UTF-8"));
        File file=new File(dir,new java.math.BigInteger(1,hash).toString(16)+".img");
        long age=System.currentTimeMillis()-file.lastModified();
        if(age>=0 && age<LIFE && file.isFile()){
            try(InputStream stream=new FileInputStream(file)){
                T image=decoder.decode(read(stream));
                if(image!=null)return image;
            }catch(Exception ignored){}
            file.delete();
        }
        if(Thread.currentThread().isInterrupted())return null;
        byte[] bytes=fetch.get(key);
        if(bytes==null || bytes.length==0 || bytes.length>MAX)return null;
        T image=decoder.decode(bytes);
        if(image!=null && !Thread.currentThread().isInterrupted()){
            try{
                dir.mkdirs();
                File tmp=File.createTempFile("gift-",".tmp",dir);
                try{
                    try(OutputStream out=new FileOutputStream(tmp)){out.write(bytes);}
                    tmp.renameTo(file);
                }finally{tmp.delete();}
                trim();
            }catch(IOException | SecurityException ignored){}
        }
        return image;
    }
    private void trim(){
        File[] all=dir.listFiles((d,n)->n.endsWith(".img"));
        if(all==null)return;
        Arrays.sort(all,Comparator.comparingLong(File::lastModified).reversed());
        long size=0,now=System.currentTimeMillis();
        for(int i=0;i<all.length;i++){
            File f=all[i];
            if(i>=256 || now-f.lastModified()>=LIFE || (size+=f.length())>16L*MAX)f.delete();
        }
    }
}
