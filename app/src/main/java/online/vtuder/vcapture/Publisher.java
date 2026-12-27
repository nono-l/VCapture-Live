package online.vtuder.vcapture;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.*;
import javax.net.ssl.*;

/** RTMP 1.0 client for a single live publisher. Never logs the endpoint or stream key. */
final class Publisher implements Closeable {
    static final class Endpoint {
        final boolean tls;
        final String host,app,key,tc;
        final int port;
        Endpoint(String server,String stream) throws IOException {
            URI u;
            try{u=new URI(server.trim());}catch(Exception e){throw new IOException("配信URLの形式を確認してください");}
            tls="rtmps".equalsIgnoreCase(u.getScheme());
            if(!tls && !"rtmp".equalsIgnoreCase(u.getScheme()))throw new IOException("rtmp:// または rtmps:// を指定してください");
            host=u.getHost();port=u.getPort()<0?(tls?443:1935):u.getPort();
            if(host==null || u.getUserInfo()!=null || port<1 || port>65535 || u.getRawFragment()!=null)
                throw new IOException("ホスト名・ポート番号を確認してください");
            String path=u.getRawPath().replaceAll("^/+|/+$","");
            String query=u.getRawQuery()==null?"":"?"+u.getRawQuery();
            String k=stream.trim();
            if(k.isEmpty()){
                int i=path.lastIndexOf('/');
                if(i<1)throw new IOException("ストリームキーを入力してください");
                k=path.substring(i+1)+query;path=path.substring(0,i);query="";
            }
            if(path.isEmpty() || k.isEmpty() || k.contains("\n") || k.contains("\r") || k.length()>4096 || path.length()+query.length()>4096)
                throw new IOException("配信先のパスとキーを確認してください");
            app=path+query;key=k;tc=(tls?"rtmps":"rtmp")+"://"+u.getRawAuthority()+"/"+app;
        }
    }
    // Socket write throughput is a lower-bound observation, not a test of spare bandwidth.
    // All durations here are monotonic milliseconds. Never infer congestion from quiet content.
    static final class Uplink {
        private long base=-1,bytes,blocked,cooldown,windowWorst;
        private int strikes,audio;
        volatile int target,rate=-1,suggested;
        volatile long lastClean=-1,peak;
        volatile boolean pressure,enabled;
        void setup(int video,int aac){target=video;audio=aac;}
        static int recommendation(int current,int audio,int measured){
            if(current<=48)return current;
            int safe=measured<=0?current*3/4:(int)(measured*82L/100)-audio-8;
            return Math.max(48,Math.max(current/2,Math.min(current*4/5,safe)));
        }
        void sample(long now,long size,long wait){
            if(base<0)base=now-wait;
            bytes+=size;blocked+=wait;windowWorst=Math.max(windowWorst,wait);
            peak=Math.max(peak,wait);
            long dt=now-base;
            if(dt<1000)return;
            rate=(int)Math.min(Integer.MAX_VALUE,bytes*8/dt);
            boolean slow=blocked*100>=dt*40 && (rate<(target+audio)*0.95 || blocked*100>=dt*80);
            strikes=slow?strikes+1:0;
            pressure=strikes>=2 || windowWorst>=1200;
            if(!slow && !pressure)lastClean=rate;
            if(enabled && target>48 && now>=cooldown && pressure && suggested==0){
                suggested=recommendation(target,audio,rate);
            }
            base=now;bytes=blocked=windowWorst=0;
        }
        void changed(int value,long now){
            if(value>=target || value<48)return;
            target=value;suggested=0;cooldown=now+6000;strikes=0;pressure=false;
            base=now;bytes=blocked=windowWorst=0;
        }
        void failed(long wait){
            if(enabled && target>48 && suggested==0 && (wait>=1200 || pressure)){
                suggested=recommendation(target,audio,rate);
            }
        }
        String status(){
            if(rate<0)return "RTMP 送信量を計測中";
            return "RTMP 送信 "+rate+" kbps"+(target>0?"  ／  映像目標 "+target+" kbps":"")+
                (pressure?(target<=48?"　送信遅延・下限":"　送信遅延"):"");
        }
    }
    final Uplink uplink=new Uplink();
    private boolean rehearsal,showroom,probe;
    private volatile long publishedNs,mediaNs,mediaBytes;
    private volatile String lastTx="配信許可待ち";
    private long nextReport=3000;
    private volatile long videoMs=-1,audioMs=-1;
    void setShowroom(boolean enabled,boolean test){showroom=enabled;probe=enabled && test;}
    private String stats(){
        long elapsed=mediaNs==0?0:(System.nanoTime()-mediaNs)/1000000;
        return "RTMP TX "+mediaBytes+" B / "+elapsed+" ms"+
            (elapsed>=1000?"  平均 "+Math.round(mediaBytes*8.0/elapsed)+" kbps":"")+
            (uplink.lastClean<0?"":" 直近安定時 "+uplink.lastClean+" kbps")+" 最大書込 "+uplink.peak+" ms  V="+videoMs+" A="+audioMs+" ms";
    }
    interface Tap {
        void configure(int w,int h,double fps,byte[] avc,int rate)throws IOException;
        void sample(boolean video,boolean key,long ms,int offset,byte[] data)throws IOException;
    }
    Tap tap,mirror;
    void rehearse(){rehearsal=true;}
    private volatile Socket socket;
    private volatile boolean closed,finishing;
    boolean attempted;
    private volatile Exception controlFailure;
    Exception original(Exception e){return controlFailure==null?e:controlFailure;}
    private volatile long frames,sounds;
    private void controlError(Exception e){
        if(closed || finishing || controlFailure!=null)return;
        controlFailure=e;
        long begin=writingSince;
        if(begin!=0 && mediaNs!=0)uplink.failed((System.nanoTime()-begin)/1000000);
        // Interrupt a stalled writer before taking its lock. Snapshot after the last flush.
        close();
        recordDisconnect(e);
    }
    private synchronized void recordDisconnect(Exception e){
        if(publishedNs!=0){
            Trace.note("配信許可から "+((System.nanoTime()-publishedNs)/1000000)+" ms  最後の書込完了 "+lastTx);
            Trace.note(stats());
            if(e instanceof EOFException)Trace.note("RTMP EOF　接続終了の理由は受信できませんでした");
        }
        Trace.note("RTMP 制御接続でエラー "+Trace.details(e));
    }
    private volatile long writingSince;
    private DataInputStream in;
    private DataOutputStream out;
    private int streamId,outSize=128,inSize=128;
    private long window=2500000,received,lastAck;
    private final Map<Integer,Chunk> chunks=new HashMap<>();
    private static class Chunk {
        int size,type,used;
        boolean ext;
        byte[] data=new byte[0];
    }
    private static void u24(DataOutputStream d,int v)throws IOException{d.writeByte(v>>>16);d.writeShort(v);}
    private int u24()throws IOException{return (in.readUnsignedByte()<<16)|in.readUnsignedShort();}
    private static byte[] number(int v){return new byte[]{(byte)(v>>>24),(byte)(v>>>16),(byte)(v>>>8),(byte)v};}
    public void close(){
        closed=true;Socket s=socket;if(s!=null)try{s.close();}catch(IOException ignored){}
    }
    private synchronized void send(int channel,int type,int id,long timestamp,byte[] payload)throws IOException{
        if(closed)throw new EOFException();
        if(rehearsal)return;
        if(payload.length>0xffffff)throw new Trace.Fault("フレームが大きすぎます");
        writingSince=System.nanoTime();
        try{
            int ts=(int)Math.min(timestamp,0xffffffL);
            out.writeByte(channel);u24(out,ts);u24(out,payload.length);out.writeByte(type);
            out.writeInt(Integer.reverseBytes(id));
            for(int i=0;i<payload.length;i+=outSize){
                if(i>0)out.writeByte(0xc0|channel);
                if(ts==0xffffff)out.writeInt((int)timestamp);
                out.write(payload,i,Math.min(outSize,payload.length-i));
            }
            out.flush();
            if(type==8 || type==9 || type==18){
                int parts=(payload.length+outSize-1)/outSize;
                long size=payload.length+12L+parts-1+(ts==0xffffff?4L*parts:0L);
                mediaBytes+=size;
                long now=System.nanoTime();
                uplink.sample(now/1000000,size,(now-writingSince)/1000000);
                lastTx=type==18?"メタデータ":(type==9?"H.264":"AAC")+(payload[1]==0?" 設定":" "+timestamp+" ms")+" "+payload.length+" B";
            }
        }catch(IOException ex){
            if(mediaNs!=0 && (type==8 || type==9 || type==18))
                uplink.failed((System.nanoTime()-writingSince)/1000000);
            throw ex;
        }finally{writingSince=0;}
    }
    private static class Amf extends DataOutputStream {
        Amf(){super(new ByteArrayOutputStream());}
        byte[] bytes(){return ((ByteArrayOutputStream)out).toByteArray();}
        void name(String s)throws IOException{byte[] b=s.getBytes(StandardCharsets.UTF_8);writeShort(b.length);write(b);}
        void put(Object value)throws IOException{
            if(value==null)writeByte(5);
            else if(value instanceof String){writeByte(2);name((String)value);}
            else if(value instanceof Boolean){writeByte(1);writeBoolean((Boolean)value);}
            else if(value instanceof Map){
                writeByte(3);
                for(Map.Entry<?,?> item:((Map<?,?>)value).entrySet()){name((String)item.getKey());put(item.getValue());}
                writeShort(0);writeByte(9);
            }else{writeByte(0);writeDouble(((Number)value).doubleValue());}
        }
    }
    private void command(int id,String method,int tx,Object... args)throws IOException{
        Amf a=new Amf();a.put(method);a.put(tx);
        for(Object item:args)a.put(item);
        send(id==0?3:5,20,id,0,a.bytes());a.close();
    }
    private static String utf(DataInputStream d)throws IOException{
        int n=d.readUnsignedShort();
        if(n>d.available())throw new Trace.Fault("AMF 文字列の長さが応答サイズを超えています");
        byte[] b=new byte[n];d.readFully(b);return new String(b,StandardCharsets.UTF_8);
    }
    private static Object read(DataInputStream d,int depth)throws IOException{
        if(depth>12)throw new Trace.Fault("AMF 応答の階層が上限を超えました");
        int type=d.readUnsignedByte();
        switch(type){
            case 0:return d.readDouble();
            case 1:return d.readBoolean();
            case 2:return utf(d);
            case 5:case 6:return null;
            case 8:d.readInt(); // ECMA array
            case 3:{
                Map<String,Object> map=new HashMap<>();
                for(int i=0;i<512;i++){
                    String k=utf(d);
                    if(k.isEmpty()){if(d.readUnsignedByte()!=9)throw new Trace.Fault("AMF オブジェクトの終端が不正です");return map;}
                    map.put(k,read(d,depth+1));
                }
                throw new Trace.Fault("AMF 応答の項目数が上限を超えました");
            }
            case 10:{int n=d.readInt();if(n<0||n>1024)throw new Trace.Fault("AMF 配列長が不正です");while(n-->0)read(d,depth+1);return null;}
            case 11:d.readDouble();d.readShort();return null;
            case 12:{int n=d.readInt();if(n<0||n>d.available())throw new Trace.Fault("AMF 長文字列の長さが不正です");byte[] s=new byte[n];d.readFully(s);return new String(s,StandardCharsets.UTF_8);}
            default:throw new Trace.Fault("未対応の AMF 型 "+type);
        }
    }
    // Only log protocol fields. Never dump bytes, AMF strings or endpoint details.
    private long rxCount;
    private String lastHeader="";
    private static boolean connectType(int type,int size){
        switch(type){
            case 1:case 2:case 3:case 5:return size==4;
            case 6:return size==5;
            case 4:return size>=6;
            case 17:case 20:return size>=4;
            default:return false;
        }
    }
    private Chunk message(boolean connecting,long deadline)throws IOException{
        for(;;){
            if(deadline!=0 && System.nanoTime()>deadline)throw new SocketTimeoutException();
            long index=++rxCount;
            String info="RTMP RX #"+index+" @"+received;
            String stage="基本ヘッダー";
            try{
                int h=in.readUnsignedByte(),fmt=h>>>6,cid=h&63;
                int basic=cid==0?2:cid==1?3:1;
                if(cid==0)cid=64+in.readUnsignedByte();
                else if(cid==1)cid=64+in.readUnsignedByte()+256*in.readUnsignedByte();
                Chunk c=chunks.get(cid);
                boolean first=c==null;
                info+=" fmt="+fmt+" csid="+cid+" inSize="+inSize;
                if(first){
                    info+=" new channels="+chunks.size();
                    if(chunks.size()>=32)throw new Trace.Fault("RTMP 受信チャンネル上限（32）に達しました");
                    if(fmt>=2 || (fmt==1 && !connecting))
                        throw new Trace.Fault("RTMP 初回ヘッダーの情報不足 fmt="+fmt+" csid="+cid);
                    c=new Chunk();
                }
                stage="メッセージヘッダー";
                if(fmt!=3){
                    c.ext=u24()==0xffffff;
                    if(fmt<2){c.size=u24();c.type=in.readUnsignedByte();if(fmt==0)in.readInt();}
                    c.used=0;
                }
                info+=" type="+c.type+" len="+c.size+" pos="+c.used+(c.ext?" ext":"");
                if(c.ext)in.readInt();
                if(c.size>524288)throw new Trace.Fault("RTMP メッセージが 512 KiB を超えました");
                // A few servers omit the stream ID even on their first connect response.
                // Only during connect, before a media stream exists, infer stream ID 0.
                if(first && fmt==1){
                    if(!connectType(c.type,c.size))throw new Trace.Fault("RTMP 初回 fmt=1 非対応 type="+c.type+" len="+c.size);
                    Trace.note("RTMP 初回 fmt=1 互換処理 csid="+cid+" type="+c.type);
                }
                if(first)chunks.put(cid,c);
                if(c.data.length!=c.size)c.data=new byte[c.size];
                int n=Math.min(inSize,c.size-c.used);
                stage="本文 "+n+" B";
                in.readFully(c.data,c.used,n);c.used+=n;
                received+=n+basic+(fmt==0?11:fmt==1?7:fmt==2?3:0)+(c.ext?4:0);
                lastHeader=info+" read="+n;
                if(index<=16)Trace.note(lastHeader);
                stage="受信確認";
                if(received-lastAck>=window){send(2,3,0,0,number((int)received));lastAck=received;}
                if(c.used==c.size){c.used=0;return c;}
            }catch(IOException e){
                if(!closed && !finishing){
                    if(index>17)Trace.note("直前 "+lastHeader);
                    Trace.note(info+" 停止="+stage);
                }
                throw e;
            }
        }
    }
    private Object await(int wanted)throws IOException{
        long deadline=System.nanoTime()+15000000000L;
        for(;;){
            if(wanted>=0 && System.nanoTime()>deadline)throw new SocketTimeoutException();
            Chunk c=message(wanted==1,wanted>=0?deadline:0);
            DataInputStream d=new DataInputStream(new ByteArrayInputStream(c.data));
            if(c.type==1){int n=d.readInt();if(n<1 || n>0xffffff)throw new Trace.Fault("RTMP チャンクサイズが不正です");inSize=n;
                if(rxCount<=16)Trace.note("RTMP Set Chunk Size inSize="+inSize);
            }
            else if(c.type==2 && c.size==4){
                Chunk aborted=chunks.get(d.readInt());if(aborted!=null)aborted.used=0;
            }
            else if(c.type==5){window=Math.max(1024,d.readInt()&0xffffffffL);}
            else if(c.type==6){send(2,5,0,0,number(d.readInt()));}
            else if(c.type==4 && c.size>=6 && d.readUnsignedShort()==6){
                byte[] pong=Arrays.copyOf(c.data,6);pong[1]=7;send(2,4,0,0,pong);
            }else if(c.type==20 || c.type==17){
                if(c.type==17)d.readByte();
                Object method=read(d,0);if(d.available()==0)continue;Object tx=read(d,0);
                int seq=tx instanceof Number?((Number)tx).intValue():-2;
                if("_error".equals(method) && (seq==wanted || seq==5 || seq==1 || seq==4))
                    throw rejection(d);

                if("_result".equals(method) && seq==wanted){
                    if(wanted!=4)return null;
                    read(d,0);return read(d,0);
                }
                if("onStatus".equals(method)){
                    read(d,0);Object info=read(d,0);
                    if(info instanceof Map){
                        Map<?,?> m=(Map<?,?>)info;
                        String code=String.valueOf(m.get("code"));
                        if(code.equals("NetStream.Publish.Start") && wanted==0)return null;
                        if("error".equals(m.get("level")) || code.contains("Failed") || code.contains("Rejected") ||
                           code.contains("BadName") || code.contains("Denied") || code.contains("Unpublish") || code.endsWith(".Stop"))throw new Rejected(code);
                    }
                }
                if("close".equals(method))throw new Trace.Fault("サーバーが RTMP close を送信しました");
            }
        }
    }
    private Rejected rejection(DataInputStream d){
        try{
            while(d.available()>0){
                Object info=read(d,0);
                if(info instanceof Map && ((Map<?,?>)info).containsKey("code"))
                    return new Rejected(String.valueOf(((Map<?,?>)info).get("code")));
            }
        }catch(IOException ignored){}
        return new Rejected("");
    }
    static final class Rejected extends IOException {
        private static final long serialVersionUID=1;
        Rejected(String code){super(reason(code));}
        // A remote description may contain the entire stream key. Only known codes may leave this method.
        private static String reason(String code){
            switch(code){
                case "NetStream.Publish.BadName":return code+"　キーの誤りや同じキーでの同時配信を確認してください。";
                case "NetConnection.Connect.Rejected":case "NetConnection.Connect.InvalidApp":
                case "NetConnection.Connect.Failed":return code+"　接続先のアプリ名・認証条件を確認してください。";
                case "NetStream.Publish.Denied":case "NetStream.Publish.Rejected":case "NetStream.Publish.Failed":
                case "NetStream.Failed":return code+"　配信権限とストリームキーを確認してください。";
                case "NetStream.Unpublish.Success":case "NetStream.Publish.Stop":return code+"　サーバーが配信終了を通知しました。";
                default:return "サーバーが配信を拒否しました（詳細コードなし、または非標準の応答）。";
            }
        }
    }
    void open(Endpoint endpoint)throws IOException{
        if(rehearsal){Trace.note(tap==null?"リハーサル：ネット接続を省略":"Wi-Fi テスト・RTMP 接続なし");return;}
        attempted=true;Trace.step("DNS 名前解決");
        InetSocketAddress address=new InetSocketAddress(endpoint.host,endpoint.port);
        if(address.isUnresolved())throw new UnknownHostException();
        Trace.step("TCP 接続 "+(endpoint.tls?"RTMPS":"RTMP")+" ポート "+endpoint.port+"（10秒）");
        Socket raw=new Socket();socket=raw;
        if(closed){close();throw new InterruptedIOException();}
        raw.connect(address,10000);
        raw.setTcpNoDelay(true);raw.setSoTimeout(12000);
        if(uplink.enabled && videoKbps>0){
            // Avoid concealing several seconds of backpressure in a very large TCP buffer.
            try{raw.setSendBufferSize(Math.max(8192,Math.min(262144,(videoKbps+audioKbps)*32)));}
            catch(SocketException ignored){}
        }
        if(endpoint.tls){
            Trace.step("TLS ハンドシェイク・証明書検証");
            SSLSocket ssl=(SSLSocket)((SSLSocketFactory)SSLSocketFactory.getDefault()).createSocket(raw,endpoint.host,endpoint.port,true);
            socket=ssl;
            SSLParameters params=ssl.getSSLParameters();params.setEndpointIdentificationAlgorithm("HTTPS");
            ssl.setSSLParameters(params);ssl.startHandshake();
        }
        in=new DataInputStream(new BufferedInputStream(socket.getInputStream(),32768));
        out=new DataOutputStream(new BufferedOutputStream(socket.getOutputStream(),32768));
        Trace.step("RTMP ハンドシェイク S0/S1/S2（読取12秒）");
        byte[] handshake=new byte[1536];new SecureRandom().nextBytes(handshake);
        Arrays.fill(handshake,0,8,(byte)0);
        out.writeByte(3);out.write(handshake);out.flush();
        int version=in.readUnsignedByte();
        if(version!=3)throw new Trace.Fault("RTMP S0="+version+"（期待値 3）。"+(version==72?"HTTP 応答の可能性があります。":"")+"配信用URL・ポート・RTMPS指定を確認してください。");
        in.readFully(handshake);out.write(handshake);out.flush();in.readFully(handshake);
        int txSize=showroom?1360:4096;
        send(2,1,0,0,number(txSize));outSize=txSize;
        Trace.note("RTMP 送信チャンク "+outSize+" B");
        Map<String,Object> params=new LinkedHashMap<>();
        params.put("app",endpoint.app);params.put("type","nonprivate");params.put("flashVer","FMLE/3.0 (compatible; V Capture)");
        params.put("tcUrl",endpoint.tc);params.put("fpad",false);params.put("capabilities",15);params.put("audioCodecs",4071);
        params.put("videoCodecs",252);params.put("videoFunction",1);params.put("objectEncoding",0);
        Trace.step("RTMP connect");command(0,"connect",1,params);await(1);
        Trace.note("✓ RTMP connect 成功 RX="+rxCount+" inSize="+inSize);
        Trace.step("RTMP releaseStream / FCPublish");command(0,"releaseStream",2,null,endpoint.key);command(0,"FCPublish",3,null,endpoint.key);
        Trace.step("RTMP createStream");command(0,"createStream",4,(Object)null);
        Object id=await(4);
        if(!(id instanceof Number) || (streamId=((Number)id).intValue())<=0)throw new Trace.Fault("サーバーから有効なストリームIDが返りませんでした");
        Trace.step("RTMP publish（配信許可）");command(streamId,"publish",5,null,endpoint.key,"live");await(0);
        publishedNs=System.nanoTime();lastTx="配信許可後・メタデータ送信前";
        Trace.note("✓ NetStream.Publish.Start　配信許可");socket.setSoTimeout(0);
        Thread reader=new Thread(()->{try{await(-1);}catch(Exception e){controlError(e);}},"RTMP control");
        reader.setDaemon(true);reader.start();
        Thread watch=new Thread(()->{
            while(!closed){
                long t=writingSince;
                if(t!=0 && System.nanoTime()-t>12000000000L){controlError(new Trace.Fault("RTMP 送信が12秒以上停止しました"));break;}
                try{Thread.sleep(500);}catch(InterruptedException e){break;}
            }
        },"RTMP timeout");watch.setDaemon(true);watch.start();
        if(probe){
            Trace.step("切断診断　映像・音声・メタデータ送信前 2 秒待機");
            long until=publishedNs+2000000000L;
            while(!closed && controlFailure==null && System.nanoTime()<until){
                try{Thread.sleep(25);}catch(InterruptedException e){throw new InterruptedIOException();}
            }
            if(closed || controlFailure!=null){
                try{reader.join(200);}catch(InterruptedException ignored){Thread.currentThread().interrupt();}
                throw new EOFException();
            }
            Trace.note("切断診断　送信前の待機を完了");
        }
    }
    private int videoKbps,audioKbps;
    void setEncodingRates(int video,int audio){videoKbps=video;audioKbps=audio;uplink.setup(video,audio);}
    void headers(int w,int h,double fps,byte[] avc,byte[] aac,int rate,int channels,long time)throws IOException{
        if(rehearsal && tap!=null)tap.configure(w,h,fps,avc,rate);
        if(mirror!=null)try{mirror.configure(w,h,fps,avc,rate);}catch(IOException | RuntimeException e){mirror=null;}
        Trace.step(rehearsal?"映像・音声ヘッダー生成":"RTMP 映像・音声ヘッダー送信");
        Map<String,Object> info=new LinkedHashMap<>();
        info.put("width",w);info.put("height",h);info.put("framerate",fps);info.put("videocodecid",7);
        if(aac!=null){info.put("audiocodecid",10);info.put("audiosamplerate",rate);info.put("stereo",channels==2);info.put("audiosamplesize",16);}
        if(videoKbps>0)info.put("videodatarate",videoKbps);
        if(audioKbps>0)info.put("audiodatarate",audioKbps);
        info.put("encoder","V Capture");
        if(avc.length<7)throw new Trace.Fault("AVC 設定が短すぎます");
        Trace.note("AVC profile="+(avc[1]&255)+" level="+(avc[3]&255)+" NAL長="+((avc[4]&3)+1)+
            "  AAC="+(aac==null?0:rate)+" Hz "+channels+" ch");
        Amf a=new Amf();a.put("@setDataFrame");a.put("onMetaData");
        if(showroom){
            info.put("duration",0);info.put("filesize",0);
            a.writeByte(8);a.writeInt(info.size());
            for(Map.Entry<String,Object> item:info.entrySet()){a.name(item.getKey());a.put(item.getValue());}
            a.writeShort(0);a.writeByte(9);
        }else a.put(info);
        mediaNs=System.nanoTime();
        send(5,18,streamId,time,a.bytes());a.close();
        if(showroom && aac!=null)packet(false,true,true,time,0,aac);
        packet(true,true,true,time,0,avc);
        if(!showroom && aac!=null)packet(false,true,true,time,0,aac);
        Trace.note("設定書込完了 AVC="+avc.length+" B  AAC="+(aac==null?0:aac.length)+" B");
        Trace.step(tap!=null?"Wi-Fi テスト中":rehearsal?"リハーサル中":"映像・音声の処理と送信");
    }
    // Keep both tracks ordered while waiting briefly for asynchronous MediaCodec output.
    private static final class Frame {
        final boolean video,sync;
        final long ms;
        final int offset;
        final byte[] data;
        Frame(boolean v,boolean k,long t,int o,byte[] b){video=v;sync=k;ms=t;offset=o;data=b;}
    }
    private final ArrayDeque<Frame> vq=new ArrayDeque<>(),aq=new ArrayDeque<>();
    private long newest,queuedBytes,lastDts,adjustments;
    private void drain(boolean all)throws IOException{
        while(!vq.isEmpty() || !aq.isEmpty()){
            boolean nextVideo=aq.isEmpty() || (!vq.isEmpty() && vq.peek().ms<=aq.peek().ms);
            ArrayDeque<Frame> q=nextVideo?vq:aq;
            Frame item=q.peek();
            if(!all && (vq.isEmpty() || aq.isEmpty()) && newest-item.ms<300 && q.size()<40 && queuedBytes<2097152)break;
            q.remove();queuedBytes-=item.data.length;
            if(item.ms<lastDts && ++adjustments==1)Trace.note("遅延パケットの時刻補正 "+(lastDts-item.ms)+" ms");
            lastDts=Math.max(lastDts,item.ms);
            writePacket(item.video,item.sync,false,lastDts,item.offset,item.data);
        }
    }
    void packet(boolean video,boolean sync,boolean config,long ms,int offset,byte[] data)throws IOException{
        if(closed)throw new EOFException();
        if(rehearsal && tap!=null && !config)tap.sample(video,sync,ms,offset,data);
        if(!showroom || config || (video && frames==0 && ms==0 && aq.isEmpty())){
            writePacket(video,sync,config,ms,offset,data);return;
        }
        newest=Math.max(newest,ms);
        (video?vq:aq).add(new Frame(video,sync,ms,offset,data));queuedBytes+=data.length;
        drain(false);
    }
    private synchronized void writePacket(boolean video,boolean sync,boolean config,long ms,int offset,byte[] data)throws IOException{
        int n=video?5:2;
        byte[] packet=new byte[n+data.length];
        packet[0]=(byte)(video?(sync?0x17:0x27):0xaf);packet[1]=(byte)(config?0:1);
        if(video){packet[2]=(byte)(offset>>>16);packet[3]=(byte)(offset>>>8);packet[4]=(byte)offset;}
        System.arraycopy(data,0,packet,n,data.length);
        send(video?6:4,video?9:8,streamId,ms,packet);
        if(config)return;
        if(mirror!=null)try{mirror.sample(video,sync,ms,offset,data);}catch(IOException | RuntimeException e){mirror=null;}
        if(video)videoMs=ms;else audioMs=ms;
        long count=video?++frames:++sounds;
        if(count<=2)Trace.note((count==1?"初回 ":"2回目 ")+(video?"H.264":"AAC")+
            (rehearsal?" 生成完了":" 送信完了")+" "+ms+" ms "+data.length+" B"+(video && sync?" KEY":""));
        if(!rehearsal && mediaNs!=0 && (System.nanoTime()-mediaNs)/1000000>=nextReport){
            Trace.note(stats());nextReport=nextReport==3000?10000:nextReport+60000;
        }
    }
    String totals(){
        return "映像 "+frames+" フレーム / 音声 "+sounds+" パケット"+
            (mediaNs!=0 && !rehearsal?"  "+stats():"");
    }
    void finish()throws IOException{
        drain(true);finishing=true;command(0,"deleteStream",6,null,streamId);
    }
}
