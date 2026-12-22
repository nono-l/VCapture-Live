package android.media;
// Test-only replacement for android.jar's non-executable MediaFormat stub.
import java.util.HashMap;
public class MediaFormat {
    public final HashMap<String,Number> values=new HashMap<>();
    public static MediaFormat createVideoFormat(String mime,int width,int height){
        if(!"video/avc".equals(mime))throw new AssertionError();
        MediaFormat m=new MediaFormat();m.setInteger("width",width);m.setInteger("height",height);return m;
    }
    public void setInteger(String key,int value){values.put(key,value);}
    public void setFloat(String key,float value){values.put(key,value);}
    public void setLong(String key,long value){values.put(key,value);}
    public int getInteger(String key){return values.get(key).intValue();}
    public boolean containsKey(String key){return values.containsKey(key);}
}
