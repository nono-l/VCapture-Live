package online.vtuder.vcapture;
import java.io.*;
import java.util.Arrays;
import static online.vtuder.vcapture.SourceSwitch.*;
public class StandbyTest {
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    public static void main(String[] args)throws Exception{
        SourceSwitch<String> s=new SourceSwitch<>();
        Pick<String> a=s.select(VIDEO,"A");check(s.live()==HOLD);check(s.take(a));
        Pick<String> b=s.select(VIDEO,"B");check(!s.active(a) && !s.drop(a));check(s.take(b));
        Pick<String> screen=s.select(SCREEN,"consent");check(s.take(screen) && s.live()==SCREEN);
        Pick<String> studio=s.select(STUDIO,"web");check(!s.drop(screen) && !s.take(b));
        check(s.take(studio) && s.live()==STUDIO);check(s.drop(studio) && s.live()==HOLD);
        Standby music=new Standby();short[] data=new short[2048];int max=0;
        try(DataOutputStream out=new DataOutputStream(new BufferedOutputStream(new FileOutputStream(args[0])))){
            for(int i=0;i<48000*20;i+=1024){
                int n=Math.min(1024,48000*20-i)*2;
                Arrays.fill(data,(short)0);music.blend(data,n,true,true);
                for(int j=0;j<n;j++){max=Math.max(max,Math.abs((int)data[j]));out.writeShort(Short.reverseBytes(data[j]));}
            }
        }
        check(max>2000 && max<14000);
        for(boolean hold:new boolean[]{true,false}){
            Arrays.fill(data,(short)0);music.blend(data,data.length,true,true);
            Arrays.fill(data,(short)0);music.blend(data,data.length,hold,false);
            Arrays.fill(data,(short)0);music.blend(data,data.length,hold,false);
            for(short v:data)check(v==0);
        }
        System.out.println("Switch order, late callbacks, hold, mute, music peak OK "+max);
    }
}
