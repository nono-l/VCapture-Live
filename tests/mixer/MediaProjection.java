package android.media.projection;
import android.hardware.display.VirtualDisplay;
public class MediaProjection {
    public int calls;
    public VirtualDisplay createVirtualDisplay(String name,int w,int h,int dpi,int f,Object surface,Object a,Object b){
        if(++calls>1)throw new AssertionError("reused consent");
        return new VirtualDisplay();
    }
}
