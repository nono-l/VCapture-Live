package online.vtuder.vcapture;

import android.content.Context;
import android.graphics.Bitmap;
import android.media.MediaMetadataRetriever;
import android.view.*;
import android.widget.*;
import java.util.Locale;
import java.util.concurrent.*;

final class TrimPreview extends LinearLayout {
    private final Project p;
    private final ImageView image;
    private final TextView time;
    private final ExecutorService decoder=Executors.newSingleThreadExecutor();
    private volatile int generation;
    private long position;
    private int dp(int value){return Math.round(getResources().getDisplayMetrics().density*value);}
    private void addButton(String label,OnClickListener click,LinearLayout row){
        Button b=new Button(getContext()); b.setText(label); b.setTextSize(13);b.setTextColor(0xff75e7c5);
        b.setBackgroundColor(0xff25292f);b.setOnClickListener(click);
        LayoutParams lp=new LayoutParams(0,dp(43),1);lp.setMargins(dp(2),0,dp(2),0);row.addView(b,lp);
    }
    TrimPreview(Context c,Project p,EditText head,EditText tail){
        super(c);this.p=p;setOrientation(VERTICAL);
        image=new ImageView(c);image.setScaleType(ImageView.ScaleType.FIT_CENTER);image.setBackgroundColor(0xff08090a);
        addView(image,-1,dp(135));
        time=new TextView(c);time.setGravity(Gravity.CENTER);time.setTextSize(12);time.setTextColor(0xffe7e7ef);addView(time,-1,dp(25));
        SeekBar seek=new SeekBar(c);seek.setMax((int)(p.duration/1000));seek.setKeyProgressIncrement(100);addView(seek,-1,dp(40));
        seek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener(){
            public void onProgressChanged(SeekBar s,int ms,boolean user){show(ms*1000L);}
            public void onStartTrackingTouch(SeekBar s){}
            public void onStopTrackingTouch(SeekBar s){}
        });
        LinearLayout row=new LinearLayout(c);row.setOrientation(HORIZONTAL);addView(row,-1,-2);
        addButton("ここから",v->head.setText(String.format(Locale.US,"%.3f",position/1e6)),row);
        addButton("ここまで",v->tail.setText(String.format(Locale.US,"%.3f",(p.duration-position)/1e6)),row);
        show(0);
    }
    private void show(long us){
        position=us;int id=++generation;
        time.setText(String.format(Locale.US,"位置  %02d:%06.3f",us/60000000,(us%60000000)/1e6));
        decoder.execute(()->{
            if(generation!=id)return;
            int i=0;long at=us;
            while(i<p.lengths.size()-1 && at>=p.lengths.get(i)){at-=p.lengths.get(i);i++;}
            try(MediaMetadataRetriever m=new MediaMetadataRetriever()){
                m.setDataSource(p.video(i).getPath());
                Bitmap frame=m.getScaledFrameAtTime(Math.min(at,Math.max(0,p.lengths.get(i)-40000)),MediaMetadataRetriever.OPTION_CLOSEST,640,480);
                if(frame!=null)post(()->{if(id==generation)image.setImageBitmap(frame);else frame.recycle();});
            }catch(Exception ignored){}

        });
    }
    void dispose(){generation++;decoder.shutdownNow();}
}
