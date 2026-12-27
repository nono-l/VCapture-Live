package online.vtuder.vcapture;

import java.util.*;
import org.json.*;

/** One room at a time. Raw payloads live only in process memory. */
final class RoomEvents {
    static final int MAX_ROWS=2000, MAX_CHARS=2*1024*1024;
    static final String MISSING="missing", INVALID="invalid", OTHER="other";
    private static final java.util.regex.Pattern TYPE=java.util.regex.Pattern.compile("-?[0-9]{1,12}");
    private static final java.util.regex.Pattern FIELD=java.util.regex.Pattern.compile("[a-zA-Z_][a-zA-Z_0-9]{0,39}");
    private final ArrayDeque<Row> rows=new ArrayDeque<>();
    private long total,started;
    private int chars;
    private volatile int revision;
    int revision(){return revision;}
    static String label(String type){
        switch(type){
            case "1":return "t=1　コメント";
            case "2":return "t=2　ギフト";
            case "101":return "t=101　配信終了";
            case MISSING:return "t なし";
            case INVALID:return "JSON 解析不可";
            case OTHER:return "t が数値以外・範囲外";
            default:return "t="+type+"　未対応";
        }
    }
    static boolean known(String type){return type.equals("1")||type.equals("2")||type.equals("101");}
    static final class Row {
        final String type,raw,keys;
        final long id,at,ms;
        Row(long seq,long elapsed,String body,JSONObject data){
            id=seq;at=System.currentTimeMillis();ms=elapsed;raw=body;
            String t=data==null?"":data.optString("t","");
            type=data==null?INVALID:data.isNull("t")?MISSING:TYPE.matcher(t).matches()?t:OTHER;
            StringBuilder list=new StringBuilder();
            if(data!=null){
                Iterator<?> it=data.keys();
                while(it.hasNext() && list.length()<80){
                    String k=(String)it.next();
                    if(k.equals("t"))continue;
                    if(list.length()>0)list.append("  ·  ");
                    list.append(FIELD.matcher(k).matches()?k:"…");
                }
                if(it.hasNext())list.append(" …");
            }
            keys=list.length()==0?"本文を確認":list.toString();
        }
    }
    synchronized void add(String body,JSONObject data){
        if(body.length()>MAX_CHARS)return; // socket frames are capped at 128 KiB
        long now=System.nanoTime();
        if(total==0)started=now;
        Row row=new Row(++total,(now-started)/1000000L,body,data);
        rows.addLast(row);chars+=body.length();
        while(rows.size()>MAX_ROWS || chars>MAX_CHARS)chars-=rows.removeFirst().raw.length();
        revision++;
    }
    synchronized void clear(){rows.clear();chars=0;total=0;revision++;}
    synchronized Snapshot snapshot(){return new Snapshot(total,revision,new ArrayList<>(rows));}
    static final class Snapshot {
        final long received;
        final int version;
        final List<Row> all;
        Snapshot(long n,int v,List<Row> rows){received=n;version=v;all=Collections.unmodifiableList(rows);}
        Map<String,Integer> counts(){
            Map<String,Integer> m=new TreeMap<>((a,b)->{
                try{int n=Long.compare(Long.parseLong(a),Long.parseLong(b));if(n!=0)return n;}
                catch(NumberFormatException ex){
                    if(Character.isLetter(a.charAt(0))!=Character.isLetter(b.charAt(0)))return Character.isLetter(a.charAt(0))?1:-1;
                }
                return a.compareTo(b);
            });
            for(Row r:all)m.put(r.type,m.getOrDefault(r.type,0)+1);
            return m;
        }
        List<Row> select(Set<String> types,boolean unknownOnly){
            ArrayList<Row> result=new ArrayList<>();
            for(Row r:all)if(unknownOnly?!known(r.type):types.isEmpty()||types.contains(r.type))result.add(r);
            return result;
        }
    }
}
