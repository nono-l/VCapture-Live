package online.vtuder.vcapture;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;
import online.vtuder.vcapture.RoomInbox.Entry;

public class RoomTest {
    static void eq(Object a,Object b){if(!Objects.equals(a,b))throw new AssertionError(a+" != "+b);}
    static JSONObject gift(int u,int id,int count)throws Exception{
        return new JSONObject().put("t",2).put("ac","花子").put("g",id).put("u",u).put("n",count);
    }
    static byte[] receive(DataInputStream in,int op)throws Exception{
        eq(in.readUnsignedByte(),128+op);int len=in.readUnsignedByte();
        if(len<128)throw new AssertionError("client mask");len-=128;
        byte[] mask=in.readNBytes(4),data=in.readNBytes(len);
        for(int i=0;i<len;i++)data[i]^=mask[i%4];
        return data;
    }
    static void send(DataOutputStream out,int op,byte[] data)throws Exception{
        out.writeByte(op);
        if(data.length<126)out.writeByte(data.length);else{out.writeByte(126);out.writeShort(data.length);}
        out.write(data);out.flush();
    }
    static void socket()throws Exception{
        String token="test:chan";
        String text="MSG\t"+token+"\t{\"t\":\"1\",\"cm\":\""+("猫🍒".repeat(40))+"\"}";
        try(ServerSocket server=new ServerSocket(0,1,InetAddress.getLoopbackAddress())){
            FutureTask<Boolean> task=new FutureTask<>(()->{
                try(Socket s=server.accept()){
                    s.setSoTimeout(5000);
                    DataInputStream in=new DataInputStream(s.getInputStream());DataOutputStream out=new DataOutputStream(s.getOutputStream());
                    StringBuilder req=new StringBuilder();
                    while(!req.toString().endsWith("\r\n\r\n"))req.append((char)in.readUnsignedByte());
                    String key=req.toString().split("Sec-WebSocket-Key: ")[1].split("\r")[0];
                    String response=Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-1").digest((key+"258EAFA5-E914-47DA-95CA-C5AB0DC85B11").getBytes(StandardCharsets.US_ASCII)));
                    out.writeBytes("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: "+response+"\r\n\r\n");
                    eq(new String(receive(in,1),StandardCharsets.UTF_8),"SUB\t"+token);
                    byte[] bytes=text.getBytes(StandardCharsets.UTF_8);
                    send(out,1,Arrays.copyOf(bytes,44));send(out,137,new byte[]{55});
                    send(out,128,Arrays.copyOfRange(bytes,44,bytes.length));eq(receive(in,10)[0],(byte)55);
                    send(out,136,new byte[0]);eq(receive(in,8).length,0);
                }return true;
            });
            new Thread(task).start();
            try(RoomSocket ws=new RoomSocket();Socket client=new Socket(server.getInetAddress(),server.getLocalPort())){
                ws.attach(client);ws.subscribe(token);eq(ws.next(),text);
                try{ws.next();throw new AssertionError();}catch(EOFException expected){}
            }
            eq(task.get(5,TimeUnit.SECONDS),true);
        }
    }
    public static void main(String[] args)throws Exception{
        eq(RoomInbox.normalize("https://www.showroom-live.com/r/ABC_4?foo=bar"),"https://www.showroom-live.com/r/ABC_4");
        eq(RoomInbox.normalize("https://www.showroom-live.com/room/profile?room_id=123&x=x"),"123");
        for(String bad:new String[]{"https://other.invalid/r/ABC","http://showroom-live.com/r/aaa","obs_key","000","123\nabc","https://showroom-live.com@elsewhere.invalid/r/a"})eq(RoomInbox.normalize(bad),"");
        eq(RoomStream.ownerLabel(new JSONObject()),"未判定");
        eq(RoomStream.ownerLabel(new JSONObject().put("is_owner",true)),"本人");
        eq(RoomStream.ownerLabel(new JSONObject().put("is_owner",0)),"本人未確認");
        eq(RoomStream.ownerLabel(new JSONObject().put("is_owner",1)),"本人");
        eq(RoomStream.roomId(new JSONObject("{\"room_id\":123}")),123L);
        eq(RoomStream.topic(new JSONObject("{\"room_id\":123,\"bcsvr_key\":\"a:b\"}"),123),"a:b");
        eq(RoomStream.event("MSG\tz:y\t{}","x:y"),null);
        eq(RoomStream.event("ACK\tshowroom","x:y"),null);
        JSONObject comment=RoomStream.event("MSG\t x:y\t{\"t\":1,\"ac\":\"太郎\",\"cm\":\"こんばんは🎵\"}","x:y");
        RoomGifts cat=new RoomGifts(new JSONObject("{\"normal\":[{\"gift_id\":1,\"gift_name\":\"花束\",\"point\":10,\"free\":false},{\"gift_id\":2,\"point\":2500,\"free\":true}]}"));
        eq(cat.decode(gift(88,2,2)).cost(2),"無料");eq(cat.decode(gift(88,3,1)).cost(1),"価格不明");
        eq(cat.decode(gift(88,1,1).put("unit_price",9)).cost(3),"27 SG");
        eq(cat.decode(gift(88,1,0)),null);
        RoomInbox box=new RoomInbox();
        box.start(new RoomInbox.Settings("123",true,RoomInbox.AUTO,true,false),true,false);
        box.accept(cat.decode(comment),100);eq(box.screen.comment.text,"こんばんは🎵");
        box.accept(cat.decode(gift(88,1,3)),101);box.accept(cat.decode(gift(88,1,2)),102);
        eq(box.list(false,2).size(),1);
        Entry e=box.latest(true);eq(e.count,5L);eq(e.total,5L);eq(e.cost(5),"約 50 SG");
        box.mark(e,true);eq(box.screen.gift,null);eq(box.list(true,2).size(),1);
        box.accept(cat.decode(gift(88,1,4)),103);
        Entry diff=box.latest(true);eq(diff.count,4L);eq(diff.total,9L);
        eq(diff.cost(diff.count),"約 40 SG");eq(diff.cost(diff.total),"約 90 SG");
        System.out.println(diff.details());
        box.accept(cat.decode(gift(89,1,1)),104);box.accept(cat.decode(gift(88,2,1)),105);
        eq(box.list(false,2).size(),3);
        box.mark(e,false);eq(box.list(false,2).size(),3);eq(box.latest(true).count,9L);
        box.mark(box.latest(true),true);box.accept(cat.decode(gift(88,1,3)),1000);
        Entry seen=box.latest(true);box.accept(cat.decode(gift(88,1,2)),1020);box.mark(seen,true);
        eq(box.latest(true).count,2L);eq(box.latest(true).total,14L);
        eq(box.visible(11021).gift,null);eq(box.screen.comment,null);
        box.apply(new RoomInbox.Settings("123",true,RoomInbox.PICK,true,true));
        box.sample();eq(box.screen.gift,null);eq(box.show(box.latest(true)),true);
        box.pause(true);eq(box.screen.gift,null);eq(box.show(box.latest(true)),false);
        box.pause(false);eq(box.show(box.latest(false)),true);box.mark(box.latest(false),true);
        eq(box.screen.comment,null);
        box.apply(new RoomInbox.Settings("456",true,RoomInbox.PICK,true,false));eq(box.hasItems(),false);
        box.close();eq(box.available(),false);
        RoomInbox copy=new RoomInbox();copy.start(new RoomInbox.Settings("123",true,2,true,true),true,true);copy.sample();
        eq(copy.screen.gift,null);eq(copy.screen.comment,null);copy.close();
        if(args.length>0){
            RoomGifts actual=new RoomGifts(new JSONObject(Files.readString(Path.of(args[0]))));
            eq(actual.decode(gift(1,3000421,5)).cost(5),"無料");
            eq(actual.decode(gift(1,3001664,5)).cost(5),"約 25 SG");
            System.out.println("catalog OK "+actual.size());
        }
        socket();
        System.out.println("PASS WebSocket subscription, fragmented text, ping, close, room filtering, SG estimates, gift differences, late arrivals, restore, display and rehearsal");
    }
}
