package online.vtuder.vcapture;

/** Shared real-time scheduler. Video DTS, AAC sample count and preview share a monotonic clock. */
final class Show {
    interface Audio {
        int rate();
        void rewind()throws Exception;
        void feed(int frames)throws Exception;
        byte[] poll(boolean drain)throws Exception;
        void end()throws Exception;
    }
    interface Monitor {void position(long us,int cycle);}
    final Publisher net=new Publisher();
    volatile boolean stopped;
    private long start,packets,delay;
    private volatile Thread worker;
    private long time(){return (System.nanoTime()-start)/1000;}
    void cancel(){
        stopped=true;
        Thread t=worker;if(t!=null)t.interrupt();
        Thread c=new Thread(net::close,"RTMP stop");c.setDaemon(true);c.start();
    }
    private void pace(long target)throws Exception{
        if(stopped)throw new InterruptedException();
        long delta=target-time();
        if(delta< -6000000L)throw new Trace.Fault("送信が6秒以上遅れました。動画のビットレートと回線を確認してください。");
        if(delta>0)Thread.sleep(delta/1000,(int)(delta%1000)*1000);
    }
    private void audio(Audio a,boolean drain)throws Exception{
        byte[] bytes;
        while((bytes=a.poll(drain))!=null){
            long pts=delay+packets++*1024000000L/a.rate();
            net.packet(false,true,false,pts/1000,0,bytes);
        }
    }
    void run(Publisher.Endpoint address,Movie m,Audio a,Commentary mix,Monitor monitor)throws Exception{
        worker=Thread.currentThread();
        try{
            if(stopped)return;
            int rate=a.rate(), idx=rate==44100?4:3;
            byte[] config={(byte)(0x10|(idx>>1)),(byte)(((idx&1)<<7)|0x10)};
            net.open(address);
            net.headers(m.width,m.height,m.fps,m.avc,config,rate,2,0);
            delay=m.delayUs;
            long base=0,samples=0,nextPreview=0;
            int cycle=0;
            start=System.nanoTime();
            do {
                long limit=Math.round((base+m.durationUs)*rate/1e6);
                if(cycle>0){m.reset();a.rewind();}
                while(m.has() || samples<limit){
                    long v=m.has()?base+m.timestamp():Long.MAX_VALUE;
                    long s=samples<limit?samples*1000000L/rate:Long.MAX_VALUE;
                    long due=Math.min(v,s);
                    pace(due);
                    if(due>=nextPreview){
                        monitor.position(Math.max(0,due-base),cycle);nextPreview=due+1000000;
                    }
                    if(v<=s){
                        boolean key=m.sync();int offset=m.composition();
                        net.packet(true,key,false,v/1000,offset,m.take());
                    }else{
                        int n=(int)Math.min(1024,limit-samples);
                        a.feed(n);samples+=n;
                        audio(a,false);
                    }
                    mix.elapsed=due;
                }
                base+=m.durationUs;nextPreview=base;cycle++;
            }while(mix.loop && !stopped);
            pace(base);
            a.end();audio(a,true);pace(base+delay);
            net.finish();
        }finally{net.close();worker=null;}
    }
}
