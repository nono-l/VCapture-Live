package online.vtuder.vcapture;

import java.net.*;
import java.util.*;


/** Session-only queue. The renderer reads immutable items, never the network. */
final class RoomInbox {
    static final int OFF=0,PICK=1,AUTO=2;
    static final class Entry {
        final String name,text,group;
        final long count,total,time,price;
        final boolean gift,estimate;
        boolean done;
        Entry(String who,String content,long n){this(who,content,n,n,"",-1,false);}
        Entry(String who,String content,long n,long all,String id,long sg,boolean approx){
            name=who;text=content;count=n;total=all;group=id;price=sg;estimate=approx;
            gift=n>0;time=System.currentTimeMillis();
        }
        Entry value(long n,long all){return new Entry(name,text,n,all,group,price,estimate);}
        String cost(long n){
            if(price<0 || n>Long.MAX_VALUE/Math.max(1,price))return "価格不明";
            if(price==0)return "無料";
            return (estimate?"約 ":"")+String.format(Locale.JAPAN,"%,d SG",price*n);
        }
        String amount(){return "＋"+count+"個  "+cost(count)+"  ／ 累計 "+total+"個"+(count!=total && price>0?"  "+cost(total):"");}
        String details(){
            if(!gift)return text;
            return text+"　"+(price>0?"単価 "+cost(1):cost(1))+"\n"+
                (done?"お礼済 ":"未対応 ＋")+count+"個  "+cost(count)+"　累計 "+total+"個  "+cost(total);
        }
        String line(){return name+"　"+text+(gift?"　"+amount():"");}
    }
    static final class Display {
        final Entry comment,gift;
        final long untilComment,untilGift;
        final boolean top;
        Display(Entry c,long ce,Entry g,long ge,boolean t){comment=c;untilComment=ce;gift=g;untilGift=ge;top=t;}
    }
    static final class Settings {
        final String room;
        final boolean enabled,top,gifts;
        final int mode;
        Settings(String s,boolean on,int m,boolean g,boolean up){
            room=s;enabled=on && !s.isEmpty();mode=m;gifts=g;top=up;
        }
    }
    static String normalize(String value){
        String raw=value.trim();
        if(raw.matches("[1-9][0-9]{0,11}"))return raw;
        if(raw.length()>1024)return "";
        try{
            URI u=URI.create(raw);
            if(!"https".equalsIgnoreCase(u.getScheme()) || u.getRawUserInfo()!=null || u.getPort()!=-1 ||
                !("www.showroom-live.com".equalsIgnoreCase(u.getHost()) || "showroom-live.com".equalsIgnoreCase(u.getHost())))return "";
            String path=u.getRawPath();
            if(path.equals("/room/profile") || path.equals("/room/profile/") || path.equals("/room/fan_club")){
                for(String q:u.getRawQuery().split("&"))if(q.matches("room_id=[1-9][0-9]{0,11}"))return q.substring(8);
                return "";
            }
            if(path.matches("/(r/)?[a-zA-Z0-9_.~-]{1,128}/?")){
                String slug=path.replaceFirst("^/(r/)?","").replaceFirst("/$","");
                if(!slug.equals(".") && !slug.equals(".."))return "https://www.showroom-live.com/r/"+slug;
            }
        }catch(RuntimeException ignored){}
        return "";
    }
    static String clean(Object field,int limit){
        if(!(field instanceof String))return "";
        String s=(String)field;
        if(s.length()>limit)s=s.substring(0,s.offsetByCodePoints(0,Math.min(limit,s.codePointCount(0,s.length()))))+"…";
        return s.replaceAll("[\\p{Cntrl}\\u2028-\\u202e\\u2066-\\u2069]"," ").trim();
    }
    private final LinkedList<Entry> items=new LinkedList<>();
    private final Map<String,Long> totals=new HashMap<>();
    private final Map<String,Entry> pending=new HashMap<>();
    private int comments,giftRows,skipped;
    private long units;
    private RoomStream worker;
    ShowroomPolicy.Session session;
    private boolean active,closed,local,copy;
    volatile String state="未接続";
    volatile int revision;
    volatile Display screen=new Display(null,0,null,0,false);
    volatile Settings settings=new Settings("",false,OFF,false,false);
    volatile boolean paused;
    private static long now(){return System.nanoTime()/1000000;}
    synchronized void start(Settings s,boolean rehearsal,boolean pass){
        if(closed)return;
        active=true;local=rehearsal;copy=pass;apply(s);
    }
    synchronized void apply(Settings next){
        if(closed)return;
        boolean changed=!settings.room.equals(next.room);
        if(changed || !next.enabled)disconnect();
        if(changed){items.clear();totals.clear();pending.clear();comments=giftRows=skipped=0;units=0;}
        settings=next;paused=false;clearScreen();
        if(!active)return;
        if(local){state="テスト・受信なし";return;}
        if(!next.enabled){state="受信オフ";return;}
        if(worker==null){
            state="ルームを確認中";
            worker=new RoomStream(this,next.room,session);
            worker.start();
        }
    }
    synchronized void restart(){if(!closed){disconnect();apply(settings);}}
    private void disconnect(){
        RoomStream old=worker;worker=null;if(old!=null)old.cancelStream();
    }
    synchronized void close(){
        closed=true;active=false;disconnect();state="受信終了";clearScreen();
    }
    synchronized boolean current(RoomStream source){return !closed && worker==source && source!=null;}
    synchronized void state(RoomStream source,String message){
        if(current(source)){state=message;revision++;}
    }
    synchronized void receive(RoomStream source,Entry entry){
        if(current(source))accept(entry,now());
    }
    private void count(Entry e,int delta){
        if(e.gift){giftRows+=delta;units+=delta*e.count;}else comments+=delta;
    }
    synchronized void accept(Entry item,long time){
        if(closed)return;
        if(!item.group.isEmpty()){
            long sum=totals.getOrDefault(item.group,0L)+item.count;
            totals.put(item.group,sum);
            Entry old=pending.get(item.group);
            if(old!=null){
                count(old,-1);items.remove(old);
                item=item.value(old.count+item.count,sum);
            }else item=item.value(item.count,sum);
            pending.put(item.group,item);
        }
        if(items.size()>=2000){
            Entry old=null;
            for(Entry e:items)if(e.done){old=e;break;}
            if(old!=null)items.remove(old);
            else{Entry lost=items.removeFirst();count(lost,-1);pending.remove(lost.group);skipped++;}
        }
        items.addLast(item);count(item,1);revision++;
        if(settings.mode==AUTO && (!item.gift || settings.gifts))project(item,time);
    }
    synchronized void sample(){
        if(!active || !local || closed)return;
        accept(new Entry("テスト 太郎","こんばんは！ 音もきれいに届いています",0),now());
        accept(new Entry("テスト 花子","花束",5,5,"demo",10,true),now());
    }
    synchronized boolean hasItems(){return !items.isEmpty();}
    synchronized String diagnostics(){return worker==null?"":"\n"+worker.info();}
    synchronized String counts(){
        return "未対応　コメント "+comments+"　ギフト "+giftRows+" 件 / "+units+" 個"+(skipped>0?"　上限超過 "+skipped+" 件":"");
    }
    synchronized List<Entry> list(boolean done,int kind){
        ArrayList<Entry> result=new ArrayList<>();
        for(Entry e:items)if(e.done==done && (kind==0 || e.gift==(kind==2)))result.add(e);
        return result;
    }
    synchronized Entry latest(boolean gift){
        if((gift?giftRows:comments)==0)return null;
        Iterator<Entry> it=items.descendingIterator();
        while(it.hasNext()){Entry e=it.next();if(!e.done && e.gift==gift)return e;}
        return null;
    }
    synchronized void mark(Entry item,boolean done){
        if(item.done==done)return;
        if(!items.contains(item)){
            // A tap acknowledges only the amount the operator saw before another gift arrived.
            Entry current=pending.get(item.group);
            if(!done || current==null || current.total-current.count!=item.total-item.count || current.count<=item.count)return;
            items.remove(current);count(current,-1);
            Entry rest=current.value(current.count-item.count,current.total);
            items.addLast(rest);pending.put(item.group,rest);count(rest,1);
            item.done=true;items.addLast(item);revision++;
            if(screen.gift==current)screen=new Display(screen.comment,screen.untilComment,rest,screen.untilGift,screen.top);
            return;
        }
        if(!item.group.isEmpty()){
            if(done)pending.remove(item.group);
            else{
                Entry other=pending.get(item.group);
                if(other!=null){items.remove(other);count(other,-1);}
                items.remove(item);
                item=item.value(item.count+(other==null?0:other.count),totals.get(item.group));
                items.addLast(item);pending.put(item.group,item);
            }
        }
        item.done=done;count(item,done?-1:1);revision++;
        Display d=screen;
        if(done && (item==d.comment || item==d.gift || (!item.group.isEmpty() && d.gift!=null && item.group.equals(d.gift.group))))
            screen=new Display(item==d.comment?null:d.comment,d.untilComment,item.gift?null:d.gift,d.untilGift,d.top);
    }
    synchronized boolean available(){return active && !copy && !closed && !paused && settings.mode!=OFF && (local || settings.enabled);}
    synchronized boolean show(Entry item){
        if(!items.contains(item))return false;
        return project(item,now());
    }
    private boolean project(Entry item,long t){
        if(!available() || item.done || (item.gift && !settings.gifts))return false;
        Display d=screen;
        screen=item.gift?new Display(d.comment,d.untilComment,item,t+10000,settings.top):
            new Display(item,t+10000,d.gift,d.untilGift,settings.top);
        revision++;return true;
    }
    synchronized void pause(boolean value){paused=value;clearScreen();}
    private void clearScreen(){screen=new Display(null,0,null,0,settings.top);revision++;}
    Display visible(long t){
        Display d=screen;
        if((d.comment!=null && t>=d.untilComment) || (d.gift!=null && t>=d.untilGift)){
            synchronized(this){
                if(d==screen){
                    screen=new Display(t>=d.untilComment?null:d.comment,d.untilComment,
                        t>=d.untilGift?null:d.gift,d.untilGift,d.top);revision++;
                }
            }
        }
        return screen;
    }
}
