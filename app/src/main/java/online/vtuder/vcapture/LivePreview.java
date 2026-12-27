package online.vtuder.vcapture;

import java.io.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

/** Optional local preview. The publisher never waits for HLS, HTTP or the browser. */
final class LivePreview implements Publisher.Tap {
    private final int interval;
    private volatile byte[] avc;
    private int rate;
    private volatile Feed feed;
    private volatile boolean failed;
    LivePreview(int seconds){interval=Math.max(1,seconds);}
    public void configure(int w,int h,double fps,byte[] data,int audioRate){
        rate=audioRate;avc=data.clone();
    }
    private static final class Frame {
        final boolean video,key;final long ms;final int offset;final byte[] data;
        Frame(boolean v,boolean k,long t,int o,byte[] bytes){video=v;key=k;ms=t;offset=o;data=bytes;}
    }
    private final class Feed implements Runnable {
        final LanMux mux=new LanMux(interval);
        final ArrayBlockingQueue<Frame> queue=new ArrayBlockingQueue<>(160);
        final AtomicInteger bytes=new AtomicInteger();
        volatile long until=LanStats.now()+14000;
        volatile boolean overflow;
        final Thread thread=new Thread(this,"Local HLS");
        public void run(){
            try{
                mux.setup(avc,rate);
                while(feed==this && !overflow && LanStats.now()<until){
                    Frame f=queue.poll(500,TimeUnit.MILLISECONDS);
                    if(f==null)continue;
                    bytes.addAndGet(-f.data.length);
                    mux.sample(f.video,f.key,f.ms,f.offset,f.data);
                }
            }catch(InterruptedException ignored){}
            catch(IOException | RuntimeException e){overflow=true;}
            finally{
                synchronized(LivePreview.this){
                    if(feed==this){failed=overflow;feed=null;}
                }
                queue.clear();
            }
        }
    }
    public void sample(boolean video,boolean key,long ms,int offset,byte[] data){
        Feed f=feed;
        if(f==null || f.overflow)return;
        // Publisher already owns immutable, per-packet data.
        if(f.bytes.addAndGet(data.length)>3145728 || !f.queue.offer(new Frame(video,key,ms,offset,data)))
            f.overflow=true;
    }
    synchronized int enable(){
        if(avc==null || failed)return -1;
        if(feed==null){
            Feed f=new Feed();feed=f;f.thread.start();
        }
        return refresh();
    }
    synchronized int refresh(){
        if(feed==null)return -1;
        feed.until=LanStats.now()+14000;
        return feed.mux.count();
    }
    synchronized void stop(){
        Feed f=feed;feed=null;failed=false;
        if(f!=null)f.thread.interrupt();
    }
    LanMux current(){Feed f=feed;return f==null?null:f.mux;}
}
