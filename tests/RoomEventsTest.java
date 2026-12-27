package online.vtuder.vcapture;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.zip.*;
import org.json.*;
import static online.vtuder.vcapture.RoomTest.eq;

public final class RoomEventsTest {
    private static final String CHANNEL="room:private-channel";
    private static boolean send(RoomStream stream,String body){
        return stream.message("MSG\t"+CHANNEL+"\t"+body,CHANNEL);
    }
    private static JSONObject verify(byte[] data,int n,Set<String> types)throws Exception{
        Map<String,String> files=new HashMap<>();
        try(ZipInputStream zip=new ZipInputStream(new ByteArrayInputStream(data))){
            for(ZipEntry e;(e=zip.getNextEntry())!=null;){
                String entry=new String(zip.readAllBytes(),StandardCharsets.UTF_8);
                for(String secret:new String[]{"秘密本文","秘密ユーザー","private-channel","bad-key","987654321","https://","ACCESS_STRING","token","nonsense","username123","秘密の項目","abcd0000"})
                    if(entry.contains(secret))throw new AssertionError("unsafe shared log "+secret);
                files.put(e.getName(),entry);
            }
        }
        eq(files.size(),3);
        JSONObject summary=new JSONObject(files.get("summary.json"));
        eq(summary.getInt("exported"),n);
        String[] records=files.get("events.jsonl").split("\n");
        eq(records.length,n);
        long previous=0;
        for(String row:records){
            JSONObject obj=new JSONObject(row);
            eq(types.contains(obj.getString("t")),true);
            eq(obj.getLong("seq")>previous,true);previous=obj.getLong("seq");
            if(obj.getString("t").equals("2"))eq(obj.getJSONObject("fields").getLong("g"),1234L);
            if(obj.getString("t").equals("77"))eq(obj.getJSONObject("fields").getJSONObject("data").getString("user_id"),"<number>");
        }
        return summary;
    }
    static void exercise(RoomInbox box,RoomStream stream)throws Exception{
        RoomEvents log=box.monitor;
        eq(log.snapshot().all.size(),0);
        stream.message("MSG\t"+CHANNEL+"-bad\t{\"t\":2}",CHANNEL);
        stream.message("ACK\t"+CHANNEL,CHANNEL);
        eq(log.snapshot().all.size(),0);
        String comment=new JSONObject().put("t",1).put("ac","秘密ユーザー").put("cm","秘密本文").toString();
        send(stream,comment);
        send(stream,new JSONObject().put("t","2").put("u",987654321).put("g",1234).put("n",3).toString());
        JSONObject other=new JSONObject().put("t","77").put("data",new JSONObject().put("user_id",987654321)
            .put("token","ACCESS_STRING").put("image","https://hidden.invalid").put("username123",new JSONArray().put("秘密本文").put(987654321)))
            .put("秘密の項目","abcd0000");
        send(stream,other.toString());
        send(stream,other.put("t",77).toString());
        send(stream,"{\"t\":999}");
        send(stream,"{\"status\":true}");
        send(stream,"{\"t\":\"nonsense\"}");
        send(stream,"{bad-key");
        eq(send(stream,"{\"t\":101}"),false);
        eq(box.list(false,1).size(),1);eq(box.list(false,2).size(),1);
        RoomEvents.Snapshot frozen=log.snapshot();
        eq(frozen.all.size(),9);eq(frozen.all.get(0).raw,comment);
        eq(frozen.counts().get("77"),2);eq(frozen.counts().size(),8);
        eq(frozen.select(Set.of(),true).size(),6);
        eq(frozen.select(Set.of("1"),false).size(),1);
        eq(frozen.select(Set.of("7"),false).size(),0);
        Set<String> filter=Set.of("2","77");
        List<RoomEvents.Row> selected=frozen.select(filter,false);eq(selected.size(),3);
        ByteArrayOutputStream buf=new ByteArrayOutputStream();
        EventLog.write(buf,frozen,selected,"selected");
        JSONObject summary=verify(buf.toByteArray(),3,filter);
        eq(summary.getJSONObject("counts").getInt("77"),2);
        eq(summary.getInt("received"),9);
        buf.reset();
        EventLog.write(buf,frozen,frozen.all,"all");
        verify(buf.toByteArray(),9,Set.of("1","2","77","999","101","missing","other","invalid"));
        Files.write(Path.of("build/room-test/mock-events.zip"),buf.toByteArray());
        log.clear();eq(box.list(false,1).size(),1);
        eq(log.snapshot().received,0L);
        for(int i=0;i<2030;i++)send(stream,"{\"t\":"+(i%67)+"}");
        eq(frozen.all.size(),9);eq(log.snapshot().all.size(),2000);
        eq(log.snapshot().counts().size(),67);eq(log.snapshot().all.get(0).id,31L);
        log.clear();String large=new JSONObject().put("t",9).put("cm","猫".repeat(120000)).toString();
        for(int i=0;i<20;i++)send(stream,large);
        eq(log.snapshot().all.size(),17);
        log.clear();
        System.out.println("PASS incoming MSG, unknown t, 101, missing, invalid, channel isolation, multiple filters, 67 types, snapshot, exact local JSON, redacted ZIP, order, history caps");
    }
}
