package online.vtuder.vcapture;
import android.media.MediaFormat;
import java.util.Arrays;
public class EncodingTest {
    private static void check(boolean b){if(!b)throw new AssertionError();}
    public static void main(String[] args){
        Encoding mobile=Encoding.defaults(true),sr=Encoding.showroom(),rec=Encoding.defaults(false);
        for(Encoding preset:new Encoding[]{mobile,sr}){
            check(preset.kbps==100 && preset.fps==8 && preset.aac==64 && preset.frameNs()==125000000);
            check(preset.mode==1 && preset.interval==2 && preset.edge==360);
        }
        check(rec.fps==30 && rec.kbps==4000 && !rec.oldLiveDefault());
        check(new Encoding(720,30,4000,160,2,0,0,"").oldLiveDefault());
        check(!new Encoding(720,30,4000,160,2,1,0,"").oldLiveDefault());
        check(Arrays.equals(Encoding.contain(720,1280,640,360),new int[]{219,0,202,360}));
        check(Arrays.equals(Encoding.contain(640,480,640,360),new int[]{80,0,480,360}));
        check(Arrays.equals(Encoding.contain(1280,720,640,360),new int[]{0,0,640,360}));
        check(Encoding.saver().kbps+Encoding.saver().aac==80);
        check(mobile.limited(70).kbps==70 && mobile.limited(101)==mobile && mobile.limited(47)==mobile);
        check(mobile.estimate().contains("164 kbps") && mobile.estimate().contains("74 MB"));
        check(Encoding.saver().estimate().contains("80 kbps"));
        int n=0;
        for(int edge:Encoding.EDGES)for(int fps:Encoding.RATES)for(int bitrate:new int[]{48,100,250,6000,50000})
        for(int gop:Encoding.GOP)for(int mode=0;mode<=2;mode++)for(int profile=0;profile<=3;profile++){
            Encoding e=new Encoding(edge,fps,bitrate,160,gop,mode,profile,"");
            int[] wh=e.fit(1920,1080);
            check(Arrays.equals(wh,new int[]{e.longEdge(),edge}));
            check(Arrays.equals(e.fit(720,1280),new int[]{edge,e.longEdge()}));
            check(e.fit(1440,1080)[0]<wh[0]);
            check(e.recordRate(30)==Math.min(fps,30));
            check(Math.abs(1e9/e.frameNs()-fps)<0.001);
            MediaFormat f=EncoderSetup.format(e,wh[0],wh[1],fps,true);
            check(f.getInteger("width")==wh[0] && f.getInteger("height")==wh[1]);
            check(f.getInteger("frame-rate")==fps && f.getInteger("max-fps-to-encoder")==fps);
            check(f.getInteger("bitrate")==bitrate*1000 && f.getInteger("i-frame-interval")==gop);
            check(f.getInteger("max-bframes")==0);
            check(!f.containsKey("bitrate-mode")?mode==0:f.getInteger("bitrate-mode")==new int[]{-1,2,1}[mode]);
            check(!f.containsKey("profile")?profile==0:f.getInteger("profile")==new int[]{-1,1,2,8}[profile]);
            n++;
        }
        check(Encoding.defaults(true).interval==2 && Encoding.defaults(false).interval==1);
        for(int invalid:new int[]{-1,47,50001,Integer.MAX_VALUE}){
            try{new Encoding(720,30,invalid,160,2,0,0,"");throw new AssertionError();}
            catch(IllegalArgumentException expected){}
        }
        System.out.println(n+" settings combinations passed. Resolution, timing, MediaFormat keys and limits OK.");
    }
}
