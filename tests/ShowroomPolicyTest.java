package online.vtuder.vcapture;
import java.util.*;
public final class ShowroomPolicyTest {
    private static void check(boolean b){if(!b)throw new AssertionError();}
    public static void main(String[] args){
        String base=ShowroomPolicy.HOME;
        for(String path:new String[]{base,base+"r/demo",base+"user/login","https://showroom-live.com:443/"})check(ShowroomPolicy.page(path));
        for(String bad:new String[]{null,"","about:blank","https://www.showroom-live.com.example.net/","https://www.showroom-live.com:8443/",
            "https://example.net/#https://www.showroom-live.com/","https://www.showroom-live.com@elsewhere.invalid/",
            "https://user@www.showroom-live.com/","https://www.showroom-live.com\\@example.net/","intent://www.showroom-live.com/",
            "http://www.showroom-live.com/","javascript:void(0)","data:text/html,hello","file:///sdcard/a","https://online.showroom-live.com/"})
            check(!ShowroomPolicy.page(bad));
        check(ShowroomPolicy.roomCandidate("mine:/r/My_Room-1").equals(base+"r/My_Room-1"));
        check(ShowroomPolicy.roomCandidate("view:12345").equals("12345"));
        check(ShowroomPolicy.roomCandidate("view:/r/123").equals(base+"r/123"));
        for(String bad:new String[]{null,"","many","mine:","mine:0","mine:1234567890123","mine:/r/.","view:/r/..",
            "mine:/r/hello?key=secret","mine:/r/hello#key","mine:/r/a/b","mine:/r/a%2fb","view:https://elsewhere.invalid/r/id",
            "mine:/r/"+"A".repeat(129),"other:/r/id","mine:/r/id\n"})check(ShowroomPolicy.roomCandidate(bad).isEmpty());
        List<String> paths=new ArrayList<>();
        ShowroomPolicy.Session fake=url->{paths.add(url);return "test=local";};
        for(String allowed:new String[]{ShowroomPolicy.SOCKET,base+"api/room/status?room_url_key=test_room1",
                base+"api/live/live_info?room_id=123",base+"api/live/gift_list?room_id=123"}){
            check(ShowroomPolicy.forRequest(fake,allowed).equals("test=local"));
            check(ShowroomPolicy.forRequest(null,allowed).isEmpty());
            check(ShowroomPolicy.forRequest(u->"bad\r\nextra: 1",allowed).isEmpty());
            check(ShowroomPolicy.forRequest(u->{throw new RuntimeException();},allowed).isEmpty());
        }
        for(String path:new String[]{base,"https://example.org",base+"api/obs/streaming_info?obs_key=fixture",
            base+"api/live/live_info?room_id=2&x=y",base+"api/room/status?room_url_key=../../bad","rtmp://example.org/live",null})
            check(ShowroomPolicy.forRequest(fake,path).isEmpty());
        check(paths.size()==4);
        for(int i=0;i<8;i++)check(ShowroomPolicy.linked((i&1)!=0,(i&2)!=0,(i&4)!=0)==(i==3));
        System.out.println("PASS exact official URLs, session opt-in, no header injection, request isolation, offline modes");
    }
}
