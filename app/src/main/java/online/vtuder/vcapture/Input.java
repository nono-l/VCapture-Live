package online.vtuder.vcapture;

import android.content.Context;
import android.hardware.usb.UsbDevice;
import android.os.*;
import android.view.Surface;
import com.serenegiant.usb.*;
import com.serenegiant.opengl.renderer.*;
import java.util.*;
import java.util.concurrent.*;

final class Input implements USBMonitor.OnDeviceConnectListener {
    interface Listener {void ready(Input input);void failed(Input input,String reason);}
    private final Listener listener;
    private final UsbDevice device;
    private final int width,desiredFps;
    private final HandlerThread loop=new HandlerThread("UVC");
    private final Handler worker,ui=new Handler(Looper.getMainLooper());
    private final USBMonitor monitor;
    private UVCCamera camera;
    private volatile boolean closed;
    volatile long lastFrame;
    RendererHolder renderer;
    Size size;

    Input(Context context,UsbDevice chosen,Encoding settings,Listener callback){
        device=chosen;width=settings.longEdge();desiredFps=settings.fps;listener=callback;
        loop.start();worker=new Handler(loop.getLooper());
        monitor=new USBMonitor(context.getApplicationContext(),this,worker);
        worker.post(()->{
            try{monitor.register();monitor.requestPermission(device);}
            catch(Exception e){error(e.toString());}
        });
    }
    public void onAttach(UsbDevice d){}
    public void onDetach(UsbDevice d){if(device.equals(d))error("USB機器が外れました");}
    public void onDeviceClose(UsbDevice d,USBMonitor.UsbControlBlock c){onDetach(d);}
    public void onCancel(UsbDevice d){error("USBへのアクセスが許可されませんでした");}
    public void onError(UsbDevice d,USBMonitor.USBException e){error(e.toString());}
    private void error(String msg){ui.post(()->{if(!closed)listener.failed(this,msg);});}
    private int score(Size s){
        return Math.abs(s.width-width)+Math.abs(s.height-width*9/16)
            +(s.type==UVCCamera.UVC_VS_FRAME_MJPEG?0:170)+Math.abs(s.fps-desiredFps)*10;
    }
    public void onDeviceOpen(UsbDevice d,USBMonitor.UsbControlBlock ctrl,boolean first){
        if(closed || !device.equals(d) || camera!=null)return;
        try{
            Size prefer=new Size(7,width,width*9/16,desiredFps,new ArrayList<>());
            camera=new UVCCamera(new UVCParam(prefer,UVCCamera.getRecommendedPlatformQuirks()));
            int rc=camera.open(ctrl);
            if(rc!=0)throw new Exception("UVCを開けません ("+rc+")。他のカメラアプリを閉じて再接続してください。");
            List<Size> modes=camera.getSupportedSizeList();
            for(Size s:modes){
                if(s.fpsList!=null)for(int f:s.fpsList)
                    if(f>0 && Math.abs(f-desiredFps)<Math.abs(s.fps-desiredFps))s.fps=f;
            }
            modes.sort(Comparator.comparingInt(this::score));
            for(Size s:modes){
                if(s.width>1920 || s.height>1080 || s.fps<1)continue;
                try{camera.setPreviewSize(s);size=s;break;}catch(IllegalArgumentException ignored){}
            }
            if(size==null)throw new Exception("1080p以下のMJPEG / YUY2モードが見つかりません");
            CountDownLatch latch=new CountDownLatch(1);
            renderer=new RendererHolder(size.width,size.height,new RendererHolderCallback(){
                public void onPrimarySurfaceCreate(Surface s){latch.countDown();}
                public void onFrameAvailable(){lastFrame=SystemClock.elapsedRealtime();}
                public void onPrimarySurfaceDestroy(){}
            });
            if(!latch.await(4,TimeUnit.SECONDS))throw new Exception("プレビュー起動がタイムアウトしました");
            if(closed)return;
            camera.setPreviewDisplay(renderer.getPrimarySurface());camera.startPreview();
            ui.post(()->{if(!closed) listener.ready(this);});
        }catch(Exception|LinkageError e){error(e.toString());}
    }
    void preview(Surface s){
        worker.post(()->{
            if(closed || renderer==null)return;
            renderer.removeSlaveSurface(1);
            if(s!=null && s.isValid())renderer.addSlaveSurface(1,s,false);
        });
    }
    void close(){
        if(closed)return;
        closed=true;
        worker.post(()->{
            try{if(camera!=null)camera.destroy(true);}catch(Exception ignored){}
            if(renderer!=null)renderer.release();
            monitor.destroy();loop.quitSafely();
        });
    }
}
