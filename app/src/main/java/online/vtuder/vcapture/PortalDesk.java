package online.vtuder.vcapture;

import android.content.Context;
import android.view.*;
import android.webkit.WebView;
import android.widget.FrameLayout;

/** Fixed PC layout with a separately scaled, pannable Android view. */
final class PortalDesk extends FrameLayout {
    interface Pick {void at(float x,float y);}
    private final WebView page;
    private final int slop;
    private final float density;
    private float scale=1,base=1,tx,ty,lastX,lastY,lastSpan,downX,downY;
    private boolean wide,scaling,tracking,consume;
    private int oldWidth,oldHeight,oldContentWidth,oldContentHeight;
    private Pick picker;
    private final Runnable hold=this::choose;
    private void choose(){
        if(!tracking || picker==null)return;
        tracking=false;performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
        picker.at(downX/page.getWidth(),downY/page.getHeight());
    }
    PortalDesk(Context context,WebView web){
        super(context);
        density=context.getResources().getDisplayMetrics().density;
        slop=ViewConfiguration.get(context).getScaledTouchSlop();
        page=web;page.setPivotX(0);page.setPivotY(0);
        addView(page);
    }
    boolean wide(){return wide;}
    // A wide page may have been panned away from the corner holding the raised panel.
    void showFront(){
        if(wide){tx=ty=0;position();}
    }
    void toggle(){
        wide=!wide;oldWidth=0;scaling=false;
        page.getSettings().setSupportZoom(!wide);
        page.getSettings().setBuiltInZoomControls(!wide);
        page.getSettings().setUseWideViewPort(!wide);
        page.getSettings().setLoadWithOverviewMode(!wide);
        requestLayout();
    }
    void pick(Pick p){stopHold();picker=p;}
    private void stopHold(){tracking=false;removeCallbacks(hold);}
    private void position(){
        float extraX=getWidth()-page.getWidth()*scale,extraY=getHeight()-page.getHeight()*scale;
        tx=extraX>=0?extraX/2:Math.max(extraX,Math.min(tx,0));
        ty=extraY>=0?extraY/2:Math.max(extraY,Math.min(ty,0));
        page.setScaleX(scale);page.setScaleY(scale);
        page.setTranslationX(tx);page.setTranslationY(ty);
    }
    protected void onMeasure(int widthSpec,int heightSpec){
        int w=MeasureSpec.getSize(widthSpec),h=MeasureSpec.getSize(heightSpec);
        setMeasuredDimension(w,h);
        int pw=wide?Math.max(w,Math.round(1440*density)):w;
        int ph=wide?Math.max(h,Math.round(1024*density)):h;
        page.measure(MeasureSpec.makeMeasureSpec(pw,MeasureSpec.EXACTLY),MeasureSpec.makeMeasureSpec(ph,MeasureSpec.EXACTLY));
    }
    protected void onLayout(boolean changed,int l,int t,int r,int b){
        int w=r-l,h=b-t,pw=page.getMeasuredWidth(),ph=page.getMeasuredHeight();
        page.layout(0,0,pw,ph);
        if(pw<1 || ph<1 || w<1 || h<1)return;
        if(w!=oldWidth || h!=oldHeight || pw!=oldContentWidth || ph!=oldContentHeight){
            oldWidth=w;oldHeight=h;oldContentWidth=pw;oldContentHeight=ph;
            base=scale=Math.min(w/(float)pw,h/(float)ph);tx=ty=0;
            stopHold();position();
        }
    }
    private void pinch(MotionEvent e){
        if(e.getPointerCount()<2)return;
        float x=(e.getX(0)+e.getX(1))/2,y=(e.getY(0)+e.getY(1))/2;
        float span=(float)Math.hypot(e.getX(0)-e.getX(1),e.getY(0)-e.getY(1));
        if(scaling && lastSpan>2 && e.getActionMasked()==MotionEvent.ACTION_MOVE){
            float next=Math.max(base,Math.min(1.8f,scale*span/lastSpan));
            tx=x-(lastX-tx)*next/scale;ty=y-(lastY-ty)*next/scale;scale=next;position();
        }
        lastX=x;lastY=y;lastSpan=span;scaling=true;
    }
    public boolean dispatchTouchEvent(MotionEvent e){
        int action=e.getActionMasked();
        if(action==MotionEvent.ACTION_DOWN){
            consume=picker!=null;scaling=false;
            if(consume){
                downX=(e.getX()-tx)/scale;downY=(e.getY()-ty)/scale;
                tracking=downX>=0 && downY>=0 && downX<page.getWidth() && downY<page.getHeight();
                if(tracking)postDelayed(hold,ViewConfiguration.getLongPressTimeout());
            }
        }
        if(consume){
            if(action==MotionEvent.ACTION_UP || action==MotionEvent.ACTION_CANCEL || e.getPointerCount()>1 ||
               Math.hypot(e.getX()-tx-downX*scale,e.getY()-ty-downY*scale)>slop*1.6f)stopHold();
            return true;
        }
        if(wide && (scaling || e.getPointerCount()>=2)){
            if(!scaling){
                MotionEvent cancel=MotionEvent.obtain(e);cancel.setAction(MotionEvent.ACTION_CANCEL);
                super.dispatchTouchEvent(cancel);cancel.recycle();
            }
            pinch(e);
            if(action==MotionEvent.ACTION_UP || action==MotionEvent.ACTION_CANCEL)scaling=false;
            return true;
        }
        return super.dispatchTouchEvent(e);
    }
    protected void onDetachedFromWindow(){stopHold();super.onDetachedFromWindow();}
}
