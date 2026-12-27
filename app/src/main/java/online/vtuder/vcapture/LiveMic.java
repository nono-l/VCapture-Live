package online.vtuder.vcapture;

import java.util.Arrays;

/** One recording worker per active mic. The AAC clock never waits for a device or permission. */
final class LiveMic {
    interface Source extends AutoCloseable {
        int read(short[] samples)throws Exception;
        void close();
    }
    interface Factory {Source open()throws Exception;}
    enum State {OFF,STARTING,ON,MUTED,STOPPING,FAILED}
    private volatile State state;
    private int version;
    synchronized int revision(){return version;}
    private volatile Runnable listener;
    private Factory factory;
    private Thread worker;
    private boolean closed,failed;
    private int epoch,head,size;
    private final short[] ring=new short[3072];
    LiveMic(boolean requested){state=requested?State.STARTING:State.OFF;}
    State state(){return state;}
    boolean wanted(){State s=state;return s==State.STARTING || s==State.ON || s==State.MUTED;}
    boolean capturing(){State s=state;return s==State.ON || s==State.MUTED;}
    boolean sending(){return state==State.ON;}
    String label(){
        switch(state){
            case ON:return "マイク入";
            case STARTING:return "準備中";
            case MUTED:return "消音中";
            case STOPPING:return "解除中";
            case FAILED:return "再試行";
            default:return "マイク切";
        }
    }
    String status(){
        switch(state){
            case ON:return "マイク ON";
            case STARTING:return "マイク準備中";
            case MUTED:return "マイク消音中";
            case STOPPING:return "マイク解除中";
            case FAILED:return "マイク接続失敗・タップで再試行";
            default:return "マイク OFF";
        }
    }
    void listen(Runnable callback){listener=callback;}
    private void change(State next){
        state=next;version++;
        Runnable r=listener;if(r!=null)r.run();
    }
    private void discard(){head=size=0;epoch++;Arrays.fill(ring,(short)0);}
    synchronized void attach(Factory f){
        if(closed || factory!=null)return;
        factory=f;
        if(state==State.STARTING)launch();
    }
    synchronized boolean enable(){
        if(closed || worker!=null || wanted())return false;
        failed=false;discard();change(State.STARTING);
        if(factory!=null)launch();
        return true;
    }
    private void launch(){
        worker=new Thread(this::capture,"V Capture microphone");worker.setDaemon(true);
        try{worker.start();}catch(RuntimeException e){worker=null;change(State.FAILED);}
    }
    synchronized void disable(){stop(false);}
    synchronized void fail(){stop(true);}
    private void stop(boolean fault){
        if(!wanted())return;
        discard();failed=fault;
        change(worker==null?(fault?State.FAILED:State.OFF):State.STOPPING);
        if(worker!=null)worker.interrupt();
    }
    synchronized void mute(boolean value){
        if(state!=(value?State.ON:State.MUTED))return;
        discard();change(value?State.MUTED:State.ON);
    }
    synchronized void close(){
        closed=true;listener=null;stop(false);discard();
    }
    private void capture(){
        short[] block=new short[512];
        try{
            if(!wanted())return;
            try(Source source=factory.open()){
                long last=System.nanoTime();
                while(wanted()){
                    int token;
                    synchronized(this){token=epoch;}
                    int n=source.read(block);
                    if(n<0 || n>block.length)break;
                    if(n==0){
                        if(System.nanoTime()-last>2000000000L)break;
                        Thread.sleep(4);continue;
                    }
                    last=System.nanoTime();
                    synchronized(this){
                        if(token!=epoch || !wanted() || state==State.MUTED)continue;
                        if(state==State.STARTING)change(State.ON);
                        // Drop the oldest PCM when the network stalls. Never build up a voice backlog.
                        int overflow=Math.max(0,size+n-ring.length);
                        head=(head+overflow)%ring.length;size-=overflow;
                        int tail=(head+size)%ring.length,first=Math.min(n,ring.length-tail);
                        System.arraycopy(block,0,ring,tail,first);
                        System.arraycopy(block,first,ring,0,n-first);
                        size+=n;
                    }
                }
            }
        }catch(Exception ignored){
            // Android routing, permission and device errors are local to this microphone.
        }finally{
            Arrays.fill(block,(short)0);
            synchronized(this){
                boolean lost=failed || wanted();
                worker=null;discard();change(!closed && lost?State.FAILED:State.OFF);
            }
        }
    }
    synchronized void pull(short[] out,int n){
        int count=state==State.ON?Math.min(n,size):0;
        int first=Math.min(count,ring.length-head);
        System.arraycopy(ring,head,out,0,first);
        System.arraycopy(ring,0,out,first,count-first);
        Arrays.fill(out,count,n,(short)0);
        head=(head+count)%ring.length;size-=count;
    }
}
