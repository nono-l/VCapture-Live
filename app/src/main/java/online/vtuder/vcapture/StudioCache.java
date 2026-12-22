package online.vtuder.vcapture;

import java.io.*;
import java.util.*;
import java.util.concurrent.*;

/**
 * JPEG pictures of the editor at the stream size, one per playback frame.
 * Kept in the app's cache folder for this editor session only, so a later
 * pass of the same work reuses them instead of drawing them again.
 * Any edit, or another size or frame rate, starts a new set.
 */
final class StudioCache implements Closeable {
    static final long MAX_BYTES=400L<<20;     // 400 MiB on disk
    static final long KEEP_FREE=300L<<20;     // leave this much free space on the device
    private final File root;
    private final ExecutorService writer=Executors.newSingleThreadExecutor(r->{Thread t=new Thread(r,"Studio cache");t.setDaemon(true);return t;});
    private final Map<Integer,byte[]> pending=new HashMap<>();
    private final Set<Integer> stored=new HashSet<>();
    private String sig="";
    private File dir;
    private int generation;
    private long bytes;
    private boolean full,closed;
    StudioCache(File parent){root=new File(parent,"studio-live");wipe(root);}
    private static void wipe(File f){
        File[] list=f.listFiles();
        if(list!=null)for(File c:list)wipe(c);
        f.delete();
    }
    /** Keeps the saved pictures when sig matches the current set, otherwise starts over. */
    synchronized boolean use(String value){
        if(closed || value==null || value.length()>80)return false;
        if(value.equals(sig))return true;
        sig=value;generation++;pending.clear();stored.clear();bytes=0;full=false;
        final File old=dir;
        dir=new File(root,Integer.toString(generation));
        writer.execute(()->{if(old!=null)wipe(old);});
        return true;
    }
    synchronized boolean has(int key){return key>=0 && (stored.contains(key) || pending.containsKey(key));}
    synchronized int size(){return stored.size()+pending.size();}
    synchronized boolean full(){return full;}
    synchronized void put(int key,byte[] jpeg){
        if(closed || dir==null || key<0 || full || has(key) || pending.size()>=12)return;
        if(bytes+jpeg.length>MAX_BYTES){full=true;return;}
        pending.put(key,jpeg);bytes+=jpeg.length;
        final int gen=generation;final File target=dir;
        writer.execute(()->write(gen,target,key,jpeg));
    }
    private void write(int gen,File target,int key,byte[] jpeg){
        boolean ok=false;
        try{
            if((target.isDirectory() || target.mkdirs()) && target.getUsableSpace()>KEEP_FREE+jpeg.length){
                try(FileOutputStream out=new FileOutputStream(new File(target,key+".jpg"))){out.write(jpeg);}
                ok=true;
            }
        }catch(IOException|SecurityException ignored){}
        synchronized(this){
            if(gen!=generation)return;
            pending.remove(key);
            if(ok)stored.add(key);else{bytes-=jpeg.length;full=true;}
        }
    }
    /** The saved picture, or null if it is gone. */
    byte[] get(int key){
        File target;
        synchronized(this){
            byte[] mem=pending.get(key);
            if(mem!=null)return mem;
            if(!stored.contains(key))return null;
            target=new File(dir,key+".jpg");
        }
        try(FileInputStream in=new FileInputStream(target)){
            long len=target.length();
            if(len<4 || len>4_000_000)throw new IOException();
            byte[] data=new byte[(int)len];int off=0;
            while(off<data.length){int r=in.read(data,off,data.length-off);if(r<0)throw new IOException();off+=r;}
            return data;
        }catch(IOException e){
            synchronized(this){stored.remove(key);}
            return null;
        }
    }
    public void close(){
        synchronized(this){closed=true;pending.clear();stored.clear();}
        writer.execute(()->wipe(root));
        writer.shutdown();
    }
}
