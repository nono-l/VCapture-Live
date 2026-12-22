package android.app;
public class Activity {
    public int permission=-1,asked;
    public boolean isFinishing(){return false;}
    public boolean isDestroyed(){return false;}
    public int checkSelfPermission(String p){return permission;}
    public void requestPermissions(String[] p,int code){asked=code;}
}
