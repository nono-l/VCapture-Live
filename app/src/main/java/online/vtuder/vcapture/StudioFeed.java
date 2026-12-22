package online.vtuder.vcapture;

import android.graphics.*;
import android.os.*;
import android.util.Base64;
import android.webkit.WebView;

/**
 * The page pushes pictures on its own timer (0.4.5). The GL thread takes at most
 * one per tick, held back by the sound's buffer so both stay in step.
 * Pictures are saved per playback frame in StudioCache and reused on later passes.
 */
final class StudioFeed {
    /** A picture from the page, or a reference to a saved one. */
    private static final class Pic{final byte[] jpeg;final int key;Pic(byte[] j,int k){jpeg=j;key=k;}}
    private final Handler ui=new Handler(Looper.getMainLooper());
    private final WebView web;
    private final int w,h;
    private final boolean music;
    private final String start;
    private final StudioFrames<Pic> frames;
    private final StudioPcm audio=new StudioPcm();
    final StudioCache cache;
    private volatile boolean open,closed;
    private volatile long last;
    private volatile int level=-1,total;
    private volatile long drawn,reused;
    long limitUs;
    StudioFeed(WebView view,int width,int height,int fps,boolean sound,boolean repeat,StudioCache saved){
        web=view;w=width;h=height;music=sound;cache=saved;
        frames=new StudioFrames<>(Math.max(8,fps));
        start="window.vcStart && vcStart("+w+","+h+","+fps+","+sound+","+repeat+")";
    }
    void start(){
        if(closed)return;
        open=true;last=SystemClock.elapsedRealtime();ui.post(this::kick);
    }
    /** Starts the page's timer, and starts it again if pictures stopped for a while. */
    private void kick(){
        if(closed)return;
        if(drawn+reused==0 || SystemClock.elapsedRealtime()-last>1500)web.evaluateJavascript(start,null);
        ui.postDelayed(this::kick,1000);
    }
    /** Page thread: a new picture, saved under key when key is not negative. */
    void frame(String data,int key){
        if(!open || closed || data==null || data.length()<32 || data.length()>6000000 || !data.startsWith("/9j/"))return;
        byte[] raw;
        try{raw=Base64.decode(data,Base64.DEFAULT);}catch(IllegalArgumentException e){return;}
        frames.add(new Pic(raw,-1),SystemClock.elapsedRealtime());
        last=SystemClock.elapsedRealtime();drawn++;
        if(key>=0 && cache!=null)cache.put(key,raw);
    }
    /** Page thread: true when the picture for key is saved; it is then sent without drawing. */
    boolean cached(int key){
        if(!open || closed || cache==null || !cache.has(key))return false;
        frames.add(new Pic(null,key),SystemClock.elapsedRealtime());
        last=SystemClock.elapsedRealtime();reused++;
        return true;
    }
    void level(int value,int ms,int frames){
        total=Math.max(0,frames);
        if(value!=level){
            if(level>=0 || value>0)Trace.note("STUDIO 描画の負荷調整  段階 "+value+"  描画 "+ms+" ms");
            level=value;
        }
    }
    /** Share of this work's frames that are saved, 0–100, or -1 if unknown. */
    int saved(){
        int all=total;
        if(cache==null || all<=0)return -1;
        int have=cache.size();
        return have>=all-all/50?100:(int)Math.min(99,have*100L/all);   // 98% counts as complete, as on the page
    }
    String summary(){
        return "描画 "+drawn+" 枚 ／ 保存分の再利用 "+reused+" 枚"+(level>0?" ／ 軽量化 段階 "+level:"")
            +(music?" ／ 音の余裕 "+audio.delayMs()+" ms・途切れ "+audio.underruns()+" 回":"");
    }
    Bitmap next()throws AudioDesk.Problem{
        Pic pic=frames.take(SystemClock.elapsedRealtime(),music?audio.delayMs():0);
        if(pic!=null){
            byte[] raw=pic.jpeg!=null?pic.jpeg:cache.get(pic.key);
            if(raw!=null)try{
                BitmapFactory.Options opt=new BitmapFactory.Options();opt.inJustDecodeBounds=true;
                BitmapFactory.decodeByteArray(raw,0,raw.length,opt);
                if(opt.outWidth==w && opt.outHeight==h){
                    Bitmap b=BitmapFactory.decodeByteArray(raw,0,raw.length);
                    if(b!=null)return b;
                }
            }catch(IllegalArgumentException ignored){}
        }
        if(SystemClock.elapsedRealtime()-last>5000)throw new AudioDesk.Problem("作品映像が5秒間届かず停止しました。プレビューと端末の負荷を確認してください。");
        return null;
    }
    void sound(String s){
        if(!open || closed || s==null || s.length()!=10924)return;
        try{audio.push(Base64.decode(s,Base64.DEFAULT));}catch(IllegalArgumentException ignored){}
    }
    void read(short[] out,int n){audio.read(out,n);}
    void close(){closed=true;open=false;ui.removeCallbacksAndMessages(null);frames.clear();}
}
