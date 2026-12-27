package online.vtuder.vcapture;
import java.nio.file.*;
import org.json.*;
import static online.vtuder.vcapture.RoomTest.eq;
public final class DirectoryTest {
    public static void main(String[] args)throws Exception{
        String base=ShowroomPolicy.HOME;
        eq(RoomDirectory.officialRoom(base+"r/other?x=x"),base+"r/other");
        eq(RoomDirectory.officialRoom(base+"room/profile?room_id=345"),"345");
        for(String url:new String[]{base,base+"onlive",base+"login",base+"event/foo",base+"ranking",base+"r/..",base+"r/a/b",
            "https://evil.invalid/r/test","http://www.showroom-live.com/r/test","https://www.showroom-live.com@evil.invalid/r/test"})
            eq(RoomDirectory.officialRoom(url),"");
        String template=Files.readString(Path.of("app/src/main/assets/room-picker.html"));
        JSONObject item=new JSONObject().put("room_id",39211).put("main_name","テストＡＢＣ</script><script>bad()</script>")
            .put("image","https://elsewhere.invalid/secret").put("bcsvr_key","private-subscription")
            .put("streaming_url_list","private-video");
        JSONArray lives=new JSONArray().put(item).put(new JSONObject().put("cell_type",4))
            .put(new JSONObject().put("room_id","111").put("main_name","Private1").put("premium_room_type",1));
        RoomDirectory d=new RoomDirectory(new JSONObject().put("onlives",new JSONArray()
            .put(new JSONObject().put("genre_name","人気").put("lives",lives))
            .put(new JSONObject().put("genre_name","音楽").put("lives",lives))));
        eq(d.names.size(),1);eq(d.choice(RoomDirectory.LOCAL+"pick/39211"),"39211");
        for(String path:new String[]{"pick/111","pick/39211#x","pick/39211?x=y","pick/0","pick/../"})eq(d.choice(RoomDirectory.LOCAL+path),"");
        String html=d.render(template);
        for(String s:new String[]{"private-subscription","private-video","elsewhere.invalid","<script>bad()","Private1","ROOMS_JSON"})eq(html.contains(s),false);
        Files.writeString(Path.of("build/dir-sample.html"),html);
        System.out.println("PASS official room links, navigation exclusions, choice validation, deduplication, private rooms, output isolation");
        if(args.length>0){
            RoomDirectory real=new RoomDirectory(new JSONObject(Files.readString(Path.of(args[0]))));
            if(real.names.isEmpty())throw new AssertionError();
            String page=real.render(template);
            for(String secret:new String[]{"bcsvr_key","streaming_url_list","streaming_url","user_id"})eq(page.contains(secret),false);
            Files.writeString(Path.of("build/dir-live.html"),page);
            System.out.println("PASS parsed public directory, distinct rooms "+real.names.size());
        }
    }
}
