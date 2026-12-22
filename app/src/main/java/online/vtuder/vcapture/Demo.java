package online.vtuder.vcapture;


import java.io.*;

final class Demo {
    interface Source { InputStream open(String name) throws IOException; }
    static Project create(File dir,Source assets) throws IOException {
        if(!dir.mkdirs()) throw new IOException("作成できません");
        Project p=new Project(dir,640,360,2);
        for(int i=0;i<2;i++){
            try(InputStream src=assets.open("seg"+i+".mp4"); OutputStream dst=new FileOutputStream(p.video(i))){
                byte[] b=new byte[65536];int n;
                while((n=src.read(b))>0) dst.write(b,0,n);
            }
        }
        try(OutputStream out=new BufferedOutputStream(new FileOutputStream(p.pcm()))){
            int[] pitches={523,659,784,988,880,659,587,494,523,659,784,1047};
            for(int f:pitches){
                for(int i=0;i<Project.RATE;i++){
                    double s=i/(double)Project.RATE;
                    int x=(int)(3700*Math.sin(s*2*Math.PI*f)*Math.exp(-5*s)*Math.min(1,s*100));
                    out.write(x);out.write(x>>8);out.write(x);out.write(x>>8);
                }
            }
        }
        p.add(8000000);p.add(4000000);p.checkpoint();new File(dir,"test").createNewFile();return p;
    }
}
