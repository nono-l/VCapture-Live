package online.vtuder.vcapture;
import java.io.*;
import java.nio.file.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import javax.imageio.ImageIO;
import org.json.*;
import static online.vtuder.vcapture.RoomTest.eq;
import static online.vtuder.vcapture.RoomTest.gift;

public final class GiftTest {
    private static final String first=GiftImages.BASE+"123_m.png?v=23";
    private static final String second=GiftImages.BASE+"456_s.png";
    private static void ready(Semaphore s)throws Exception{eq(s.tryAcquire(4,TimeUnit.SECONDS),true);}
    public static void main(String[] args)throws Exception{
        for(String bad:new String[]{"","http://static.showroom-live.com/image/gift/1.png",
            "//untrusted.invalid/image/gift/1.png","../not.png","%2e%2e/x.png","1.png?token=abc",
            first+"#frag","https://static.showroom-live.com@other.invalid/image/gift/1.png",
            "https://static.showroom-live.com/image/avatar/1.png","local:bouquet","file:///1.png"})
            eq(GiftImages.url(bad),"");
        eq(GiftImages.url("/image/gift/456_s.png"),second);
        eq(GiftImages.url("123_m.png?v=23"),first);
        RoomGifts catalog=new RoomGifts(new JSONObject().put("normal",new JSONArray().put(
            new JSONObject().put("gift_id",123).put("gift_name","星").put("image",first))));
        RoomInbox.Entry star=catalog.decode(gift(7,123,1));
        eq(catalog.source().contains("名前 一覧(gift_name)　画像 一覧(image)"),true);
        JSONObject msg=RoomStream.event("MSG\troom:x\t"+gift(7,123,1).put("gift_name","優先名").put("image","123_s.png"),"room:x");
        RoomInbox.Entry direct=catalog.decode(msg);
        eq(direct.text,"優先名");eq(direct.image,GiftImages.BASE+"123_s.png");
        eq(catalog.source(),"直近のギフト　ID g　名前 JSON(gift_name)　画像 JSON(image)　単価 不明");
        JSONObject obj=new JSONObject().put("t","2").put("gift_info",new JSONObject().put("gift_id",123)
            .put("num",3).put("name","包み").put("file_name","123_x.png"));
        eq(catalog.decode(obj).text,"包み");eq(catalog.decode(obj).image,GiftImages.BASE+"123_x.png");
        eq(catalog.source().contains("JSON内(file_name)"),true);
        eq(star.text,"星");eq(star.image,first);
        eq(catalog.decode(gift(7,123,1).put("gift_image","https://elsewhere.invalid/123.png")).image,first);
        eq(catalog.decode(gift(7,456,1).put("image","avatar.png")).image,"");
        eq(catalog.decode(gift(7,456,1).put("gift",new JSONObject().put("image",second))).image,second);
        RoomInbox.Entry heart=catalog.decode(gift(7,456,1).put("gift_name","ハート").put("gift_image","456_s.png"));
        eq(heart.text,"ハート");eq(heart.image,second);
        RoomInbox box=new RoomInbox();
        box.start(new RoomInbox.Settings("123",true,RoomInbox.AUTO,true,false),true,false);
        box.accept(heart,100);box.accept(catalog.decode(gift(7,456,2)),101);
        eq(box.screen.gift.text,"ハート");eq(box.screen.gift.image,second);eq(box.screen.gift.count,3L);
        box.mark(heart,true);eq(box.latest(true).image,second);
        box.mark(heart,false);eq(box.latest(true).count,3L);eq(box.latest(true).image,second);
        eq(box.visible(10102).gift,null);box.sample();eq(box.latest(true).image,GiftImages.SAMPLE);box.close();
        System.out.println("PASS event, catalog, missing name, safe URL, aggregation, late mark, restore, rehearsal");
        File dir=Files.createTempDirectory("gift-cache").toFile();
        AtomicInteger calls=new AtomicInteger();
        Semaphore seen=new Semaphore(0),release=new Semaphore(0),started=new Semaphore(0);
        GiftImages.Fetch fetch=url->{calls.incrementAndGet();started.release();ready(release);return new byte[]{42};};
        GiftImages.Decoder<Integer> decode=bytes->bytes==null?0:bytes[0]==42?42:null;
        try(GiftImages<Integer> cache=new GiftImages<>(dir,decode,seen::release,fetch)){
            eq(cache.lookup(first),null);ready(started);
            for(int i=0;i<100;i++)eq(cache.lookup(first),null);
            release.release();ready(seen);eq(cache.lookup(first),42);eq(calls.get(),1);
            cache.lookup(GiftImages.SAMPLE);ready(seen);eq(cache.lookup(GiftImages.SAMPLE),0);eq(calls.get(),1);
        }
        eq(dir.listFiles().length,1);
        try(GiftImages<Integer> cache=new GiftImages<>(dir,decode,seen::release,fetch)){
            cache.lookup(first);ready(seen);eq(cache.lookup(first),42);eq(calls.get(),1);
        }
        for(boolean expire:new boolean[]{false,true}){
            File f=dir.listFiles()[0];
            if(expire)eq(f.setLastModified(1L),true);else Files.write(f.toPath(),new byte[]{0});
            try(GiftImages<Integer> cache=new GiftImages<>(dir,decode,seen::release,fetch)){
                cache.lookup(first);ready(started);release.release();ready(seen);eq(cache.lookup(first),42);
            }
        }
        eq(calls.get(),3);
        try(GiftImages<Integer> cache=new GiftImages<>(dir,decode,seen::release,url->{calls.incrementAndGet();throw new IOException();})){
            cache.lookup(second);cache.lookup(GiftImages.SAMPLE);ready(seen);
            cache.lookup(second);cache.lookup(first);ready(seen);eq(calls.get(),4);
        }
        for(File f:dir.listFiles())f.delete();dir.delete();
        System.out.println("PASS asynchronous loading, deduplication, RAM, disk, expiration, corrupt cache, failure cooldown");
        if(args.length>0){
            JSONObject data=new JSONObject(Files.readString(Path.of(args[0])));
            RoomGifts actual=new RoomGifts(data);
            JSONArray all=data.getJSONArray("normal");
            for(int i=0;i<all.length();i++){
                JSONObject g=all.getJSONObject(i);
                RoomInbox.Entry e=actual.decode(gift(7,g.getInt("gift_id"),1));
                eq(e.text,g.getString("gift_name").trim());eq(e.image,g.getString("image"));
                if(i+1<args.length){
                    File pic=new File(args[i+1]);
                    eq(pic.length()<=1048576,true);
                    java.awt.image.BufferedImage img=ImageIO.read(pic);
                    System.out.println(e.text+" "+img.getWidth()+"x"+img.getHeight());
                }
            }
            System.out.println("PASS public catalog names and image URLs "+all.length());
        }
    }
}
