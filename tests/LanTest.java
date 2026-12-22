package online.vtuder.vcapture;
import java.io.*;
import java.net.*;
import java.nio.file.*;

public class LanTest {
    static void check(boolean test){if(!test)throw new AssertionError();}
    static void simulate(){
        LanStats stats=new LanStats();
        stats.configure(640,360,8,48000,0);stats.input(1,null,false,0);
        for(int t=0;t<10000;t++){
            if(t%125==0){stats.input(1,null,true,t);stats.sample(true,1250,t);}
            if(t%21==0)stats.sample(false,160,t);
        }
        check(stats.report(10000).contains("維持"));
        check(stats.report(12000).contains("遅れあり"));
        stats.input(0,null,false,12000);check(stats.report(22000).contains("待機中"));
        stats.input(3,null,false,22001);check(stats.report(22002).contains("計測中"));
    }
    public static void main(String[] args)throws Exception{
        simulate();
        LanServer lan=new LanServer(InetAddress.getByName("127.0.0.1"),24);
        check(!lan.local(InetAddress.getByName("127.0.1.1")));
        String url;
        try(LanServer session=lan;Movie m=new Movie(new FileInputStream("video.mp4"))){
            lan.open(n->new FileInputStream("../../app/src/main/assets/"+n),2);
            url=lan.url;
            Files.writeString(Path.of("address"),url);
            Show show=new Show();show.net.rehearse();show.net.tap=session;
            show.net.setShowroom(true,false);
            Commentary mix=new Commentary(false);mix.loop=false;
            show.run(null,m,new LiveTest.Aac(new File("audio.aac")),mix,(t,r)->lan.stats.input(1,null,false,LanStats.now()));
            System.out.println(lan.report());
            check(!Trace.snapshot().contains(url));
        }
        check(lan.url==null);
        try{URI.create(url).toURL().openStream();throw new AssertionError();}catch(IOException ok){}
        System.out.println("closed");
    }
}
