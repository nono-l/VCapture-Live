package online.vtuder.vcapture;
import java.util.*;
import org.json.*;

/** Paid item catalog values are estimates. A free item can have nonzero points. */
final class RoomGifts {
    private final Map<String,JSONObject> gifts=new HashMap<>();
    RoomGifts(JSONObject data){
        Iterator<?> keys=data.keys();
        while(keys.hasNext()){
            String name=String.valueOf(keys.next());if(name.equals("enquete"))continue;
            JSONArray items=data.optJSONArray(name);if(items==null)continue;
            for(int i=0;i<items.length();i++){
                JSONObject entry=items.optJSONObject(i);
                if(entry==null)continue;
                String id=entry.optString("gift_id","");
                if(id.matches("[0-9]{1,15}"))gifts.put(id,entry);
            }
        }
    }
    int size(){return gifts.size();}
    private static long amount(JSONObject o,String key){
        String s=o.optString(key,"");
        return s.matches("[1-9][0-9]{0,8}")?Long.parseLong(s):-1;
    }
    RoomInbox.Entry decode(JSONObject o){
        String kind=o.optString("t","");
        String who=RoomInbox.clean(o.opt("ac"),64);if(who.isEmpty())who="リスナー";
        if(kind.equals("1")){
            String text=RoomInbox.clean(o.opt("cm"),400);
            if(!text.isEmpty())return new RoomInbox.Entry(who,text,0);
        }else if(kind.equals("2")){
            long count=amount(o,"n");if(count<=0)return null;
            String id=o.optString("g","");
            JSONObject item=gifts.get(id);
            String name=RoomInbox.clean(o.opt("gift_name"),36);
            if(name.isEmpty() && item!=null)name=RoomInbox.clean(item.opt("gift_name"),36);
            if(name.isEmpty())name=id.matches("[0-9]{1,15}")?"ギフト #"+id:"ギフト";
            boolean free=o.optBoolean("free",false) || (item!=null && item.optBoolean("free",false));
            long price=amount(o,"unit_price");
            if(price<0)price=amount(o,"gift_price");
            if(item!=null && price<0)price=amount(item,"price");
            boolean estimate=price<0 && item!=null && "false".equals(item.optString("free",""));
            if(estimate)price=amount(item,"point");
            String uid=o.optString("u","");
            String group=uid.matches("[1-9][0-9]{0,18}") && id.matches("[0-9]{1,15}")?uid+"/"+id:"";
            return new RoomInbox.Entry(who,name,count,count,group,free?0:price,estimate);
        }
        return null;
    }
}
