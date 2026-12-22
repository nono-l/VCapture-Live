package online.vtuder.vcapture;
import java.io.File;
import java.nio.file.Files;
import java.util.Arrays;
public final class StudioCacheTest {
    private static void check(boolean ok,String what){if(!ok)throw new AssertionError(what);}
    public static void main(String[] args)throws Exception{
        File tmp=Files.createTempDirectory("vc-cache").toFile();
        StudioCache c=new StudioCache(tmp);
        check(!c.has(3),"empty");
        c.put(3,new byte[]{1});check(!c.has(3),"needs a set first");
        check(c.use("360x640@8#1"),"set");
        byte[] jpeg=new byte[]{(byte)0xff,(byte)0xd8,1,2,3,4};
        c.put(3,jpeg);c.put(4,jpeg);
        check(c.has(3) && c.size()==2,"pending counts");
        check(Arrays.equals(c.get(3),jpeg),"read while pending");
        Thread.sleep(300);
        check(new File(tmp,"studio-live/1/3.jpg").isFile(),"written");
        check(Arrays.equals(c.get(4),jpeg),"read from disk");
        check(c.use("360x640@8#1") && c.size()==2,"same set kept");
        c.use("360x640@8#2");
        check(c.size()==0 && c.get(3)==null,"edit starts over");
        Thread.sleep(300);
        check(!new File(tmp,"studio-live/1").exists(),"old set removed");
        c.close();Thread.sleep(300);
        check(!new File(tmp,"studio-live").exists(),"closed and removed");
        System.out.println("Studio picture cache OK");
    }
}
