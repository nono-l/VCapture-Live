package online.vtuder.vcapture;

import java.util.Locale;

/** A snapshot is used for the whole session. Rates are kilobits per second. */
final class Encoding {
    static final int[] EDGES={360,480,540,720,1080};
    static final int[] RATES={8,15,24,25,30,50,60};
    static final int[] SOUND={32,64,96,128,160,192,256,320};
    static final int[] GOP={1,2,3,4};
    final int edge,fps,kbps,aac,interval,mode,profile;
    final String codec;
    Encoding(int e,int f,int k,int a,int i,int m,int p,String c){
        if(!has(EDGES,e) || !has(RATES,f) || !has(SOUND,a) || !has(GOP,i) || m<0 || m>2 || p<0 || p>3)
            throw new IllegalArgumentException("エンコード設定を確認してください");
        if(k<48 || k>50000)throw new IllegalArgumentException("映像ビットレートは 48 ～ 50000 kbps で入力してください");
        edge=e;fps=f;kbps=k;aac=a;interval=i;mode=m;profile=p;codec=c;
    }
    static Encoding saver(){return new Encoding(360,8,48,32,2,1,2,"");}
    static Encoding showroom(){return new Encoding(360,8,100,64,2,1,2,"");}
    // Center the source inside the output, preserving aspect ratio.
    static int[] contain(int w,int h,int targetW,int targetH){
        if(w<1 || h<1)throw new IllegalArgumentException("映像の寸法を取得できません");
        double ratio=Math.min((double)targetW/w,(double)targetH/h);
        int dw=Math.max(2,(int)Math.round(w*ratio/2)*2),dh=Math.max(2,(int)Math.round(h*ratio/2)*2);
        return new int[]{(targetW-dw)/2,(targetH-dh)/2,dw,dh};
    }
    static Encoding defaults(boolean live){return live?new Encoding(360,8,100,64,2,1,0,""):new Encoding(720,30,4000,160,1,0,0,"");}
    Encoding limited(int limit){
        if(limit<48 || limit>=kbps)return this;
        return new Encoding(edge,fps,limit,aac,interval,mode,profile,codec);
    }
    boolean oldLiveDefault(){
        return edge==720 && fps==30 && kbps==4000 && aac==160 && interval==2 &&
            mode==0 && profile==0 && codec.isEmpty();
    }
    private static boolean has(int[] choices,int n){for(int c:choices)if(c==n)return true;return false;}
    int longEdge(){return edge==480?854:edge*16/9;}
    int[] fit(int w,int h){
        if(w<1 || h<1)throw new IllegalArgumentException("映像の寸法を取得できません");
        double zoom=Math.min((double)longEdge()/Math.max(w,h),(double)edge/Math.min(w,h));
        return new int[]{Math.max(16,2*(int)Math.round(w*zoom/2)),Math.max(16,2*(int)Math.round(h*zoom/2))};
    }
    int recordRate(int inputFps){return Math.max(1,Math.min(fps,inputFps));}
    long frameNs(){return Math.round(1e9/fps);}
    String estimate(){return estimate(kbps,aac);}
    static String estimate(int video,int audio){
        int total=video+audio;
        return "映像＋音声 "+total+" kbps　約 "+Math.round(total*0.45)+" MB/時（通信処理分は別）";
    }
    String modeName(){return mode==1?"CBR":mode==2?"VBR":"自動";}
    String profileName(){return new String[]{"自動","Baseline","Main","High"}[profile];}
    String summary(boolean live,boolean copy){
        if(copy)return "映像は元のまま   /   AAC "+aac+" kbps";
        return edge+"p"+(live?"":" 優先")+"   ·   "+fps+" fps   ·   "+kbps+" kbps   ·   "+modeName();
    }
    String details(int w,int h,int rate){
        return String.format(Locale.US,"%d × %d  /  %d fps  /  %d kbps  /  %s",w,h,rate,kbps,modeName());
    }
}
