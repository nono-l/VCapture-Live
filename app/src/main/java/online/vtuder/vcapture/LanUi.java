package online.vtuder.vcapture;
import android.app.*;
import android.view.*;
import android.webkit.WebView;
import android.widget.*;
import java.io.*;
import java.net.*;
import java.util.*;
import java.util.function.Consumer;

final class LanUi {
    static void choose(Activity a,Consumer<LanServer> launch){choose(a,null,launch);}
    private static void choose(Activity a,Broadcast job,Consumer<LanServer> launch){
        new Thread(()->{
            List<LanServer> choices=new ArrayList<>();List<String> names=new ArrayList<>();
            try{
                Enumeration<NetworkInterface> all=NetworkInterface.getNetworkInterfaces();
                while(all!=null && all.hasMoreElements()){
                    NetworkInterface nic=all.nextElement();
                    String name=nic.getName();
                    if(!name.matches("(?i)(wlan|swlan|wifi|softap|ap|br_ap|br_wlan|hotspot|tether|wl|eth|bridge|br[0-9]).*"))continue;
                    for(InterfaceAddress item:nic.getInterfaceAddresses()){
                        InetAddress ip=item.getAddress();int bits=item.getNetworkPrefixLength();
                        if(ip instanceof Inet4Address && ip.isSiteLocalAddress() && bits>0 && bits<=32){
                            names.add(name+"　"+ip.getHostAddress());choices.add(new LanServer(ip,bits,job==null?new LanDownloads(a):null));
                        }
                    }
                }
            }catch(Exception ignored){}
            a.runOnUiThread(()->{
                if(a.isFinishing() || a.isDestroyed())return;
                AlertDialog.Builder builder=new AlertDialog.Builder(a).setTitle(job==null?"Wi-Fi テスト":"2台目のリモコン").setNegativeButton("戻る",null);
                if(names.isEmpty()){
                    builder.setMessage("利用できる Wi-Fi の IPv4 が見つかりません。2 台を同じ Wi-Fi に接続するか、テザリングを開始してもう 1 台を接続してください。").show();return;
                }
                int[] index={0};
                LinearLayout body=new LinearLayout(a);body.setOrientation(LinearLayout.VERTICAL);
                TextView hint=new TextView(a);hint.setTextColor(0xffefefff);
                hint.setText("同じ Wi-Fi またはテザリングに接続した別のスマホで QR を読み取ります。配信サイトには送りません。\n\n選択中の映像と音声を共有します。動きのある素材で 30 秒以上お試しください。HTTP は暗号化されません。信頼できる回線だけで使い、QR・URL は共有しないでください。\n\n配信スマホの接続先");
                if(job!=null)hint.setText("同じWi-Fiやテザリングのスマホ1台から、コメント・ギフトの確認と映像への表示操作ができます。必要なときに映像と音声も確認できます。\n\n「映す」などの操作は配信に反映されます。通信は暗号化されません。信頼できる回線だけで使い、QR・接続番号を公開しないでください。\n\n配信スマホの接続先");
                int pad=Math.round(20*a.getResources().getDisplayMetrics().density);
                body.setPadding(pad,pad/2,pad,pad/2);body.addView(hint);
                RadioGroup options=new RadioGroup(a);body.addView(options);
                for(int i=0;i<names.size();i++){
                    RadioButton option=new RadioButton(a);option.setText(names.get(i));option.setId(i+1);options.addView(option);
                }
                options.check(1);options.setOnCheckedChangeListener((g,id)->index[0]=id-1);
                ScrollView scroll=new ScrollView(a);scroll.addView(body);
                builder.setView(scroll).setPositiveButton(job==null?"テスト開始":"リモコンを開始",(d,w)->{
                    if((job==null?Broadcast.active==null:job.live && !job.done) && !a.isFinishing())launch.accept(choices.get(index[0]));
                }).show();
            });
        },"LAN addresses").start();
    }
    static void remote(Activity a,Broadcast job){
        if(job==null || !job.live || job.done || job.show.stopped)return;
        LanServer old=job.remote;
        if(old!=null && old.url!=null){remoteCode(a,job,old);return;}
        if(old!=null)job.disconnectRemote(old);
        choose(a,job,server->{
            if(!job.reserve(server))return;
            RemoteDesk desk=job.controls;
            new Thread(()->{
                try{
                    server.remote(name->job.app.getAssets().open(name),desk);
                    a.runOnUiThread(()->{
                        if(a.isFinishing() || a.isDestroyed()){job.disconnectRemote(server);return;}
                        remoteCode(a,job,server);
                    });
                }catch(Exception error){
                    job.disconnectRemote(server);
                    a.runOnUiThread(()->{if(!a.isFinishing())Toast.makeText(a,"リモコンを開始できません。Wi-Fi 接続を確認してください",Toast.LENGTH_LONG).show();});
                }
            },"Open remote").start();
        });
    }
    private static void remoteCode(Activity a,Broadcast job,LanServer server){
        String address=server.url;RemoteDesk desk=job.controls;
        if(job.remote!=server || address==null || desk==null || job.done)return;
        LinearLayout box=new LinearLayout(a);box.setOrientation(LinearLayout.VERTICAL);box.setGravity(Gravity.CENTER_HORIZONTAL);
        int pad=Math.round(16*a.getResources().getDisplayMetrics().density);
        box.setPadding(pad,pad/2,pad,pad);
        TextView status=new TextView(a);status.setTextColor(0xff80ecd1);status.setTextSize(15);box.addView(status);
        int size=Math.min(pad*14,a.getResources().getDisplayMetrics().widthPixels*2/3);
        try{box.addView(qr(a,address),size,size);}catch(Exception ignored){}
        TextView pin=new TextView(a);pin.setText("接続番号　"+desk.pin);pin.setTextSize(23);pin.setTextColor(0xffffd17e);box.addView(pin);
        CheckBox allow=new CheckBox(a);
        allow.setText("この接続で解説マイクのオンを許可");
        allow.setChecked(desk.allowMic);
        allow.setOnCheckedChangeListener((b,on)->{
            if(job.remote!=server || job.done)return;
            desk.allowMic=on;
            if(on && a.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)!=android.content.pm.PackageManager.PERMISSION_GRANTED){
                try{a.requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO},191);}
                catch(RuntimeException e){allow.setChecked(false);}
            }
        });
        box.addView(allow);
        TextView link=new TextView(a);link.setText(address);link.setTextIsSelectable(true);box.addView(link);
        TextView help=new TextView(a);help.setTextColor(0xffeeeeff);
        help.setText("2台目でQRを読み、6桁を入力します。接続後は閉じても操作できます。別の端末に替えるときはリモコンを終了して再開してください。配信は続きます。解説マイクは配信側のものです。リモコンを閉じてもマイクとテロップの状態は維持されます。");
        box.addView(help);
        ScrollView scroll=new ScrollView(a);scroll.addView(box);
        AlertDialog d=new AlertDialog.Builder(a).setTitle("リモコン接続").setView(scroll)
            .setNegativeButton("リモコン終了",(x,w)->job.disconnectRemote(server)).setPositiveButton("閉じる",null).create();
        d.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        d.setOnDismissListener(x->{
            if(box.getChildAt(1) instanceof WebView){
                WebView v=(WebView)box.getChildAt(1);box.removeView(v);v.destroy();
            }
        });
        d.show();status.post(new Runnable(){public void run(){
            if(!d.isShowing() || a.isDestroyed())return;
            if(server.url==null || job.remote!=server){d.dismiss();return;}
            status.setText(desk.status());status.postDelayed(this,1000);
        }});
    }
    private static WebView qr(Activity a,String url)throws Exception{
        StringBuilder script=new StringBuilder();
        try(BufferedReader r=new BufferedReader(new InputStreamReader(a.getAssets().open("lan/qr.js"),"UTF-8"))){
            String s;while((s=r.readLine())!=null)script.append(s).append('\n');
        }
        WebView view=new WebView(a);
        view.getSettings().setAllowFileAccess(false);view.getSettings().setAllowContentAccess(false);
        view.getSettings().setBlockNetworkLoads(true);view.getSettings().setJavaScriptEnabled(true);
        String html="<meta name=viewport content='width=device-width, initial-scale=1'><body style='margin:0'><canvas style='width:100%'></canvas><script>"+
            script.toString().replace("export function ","function ")+
            "const a=generateQrMatrix('"+url+"'),c=document.querySelector('canvas');c.width=c.height=(a.length+8)*8;"+
            "const g=c.getContext('2d');a.forEach((row,y)=>row.forEach((on,x)=>{if(on)g.fillRect(32+8*x,32+8*y,8,8)}));</script>";
        view.loadDataWithBaseURL("https://localhost/",html,"text/html","UTF-8",null);return view;
    }
    private static final class Receipt extends LinearLayout {
        private final LanUpload uploads;
        private final TextView text;
        private final Button allow,cancel;
        private LanUpload.Offer displayed;
        Receipt(Activity a,LanUpload u){
            super(a);uploads=u;setOrientation(VERTICAL);setBackgroundColor(0xff14252d);
            int pad=(int)(10*a.getResources().getDisplayMetrics().density);setPadding(pad,pad,pad,pad);
            text=new TextView(a);text.setTextColor(0xffeafafa);text.setTextSize(14);addView(text,-1,-2);
            LinearLayout bar=new LinearLayout(a);addView(bar,-1,-2);
            allow=new Button(a);allow.setText("受け取る");allow.setTextColor(0xff80ecd1);
            cancel=new Button(a);
            bar.addView(allow,new LayoutParams(0,-2,1));bar.addView(cancel,new LayoutParams(0,-2,1));
            allow.setOnClickListener(v->{uploads.approve(displayed);update();});
            cancel.setOnClickListener(v->{uploads.cancel(displayed);update();});
            update();
        }
        void update(){
            LanUpload.Offer item=uploads.state();
            displayed=item;
            String phase=item==null?"":item.phase;
            allow.setVisibility(phase.equals("waiting")?VISIBLE:GONE);
            cancel.setVisibility(item!=null && item.active() && !phase.equals("saving")?VISIBLE:GONE);
            cancel.setText(phase.equals("waiting")?"断る":"中止");
            if(item==null){
                text.setText("ファイル受信　／　ダウンロード → VCapture\n視聴ページでファイルを選ぶと、ここに確認が出ます。");return;
            }
            String title;
            switch(phase){
            case "waiting":title="受信依頼　"+item.peer+"\n送信元と内容を確認して許可してください";break;
            case "ready":title="送信開始を待っています";break;
            case "sending":title="受信中　"+(100*item.received/item.size)+"%";break;
            case "saving":title="保存中";break;
            case "done":title="保存完了　ダウンロード → VCapture";break;
            case "expired":title="期限切れ　もう一度送信を依頼してください";break;
            case "cancelled":title="受信を中止しました";break;
            default:title="受信失敗　空き容量と接続をご確認ください";
            }
            text.setText(title+"\n"+item.name+"　("+String.format(Locale.JAPAN,"%,d",item.size)+" バイト)");
        }
    }
    static boolean show(Activity a,LanServer server){
        if(server==null || a.isFinishing() || a.isDestroyed())return false;
        String url=server.url;if(url==null)return false;
        LinearLayout body=new LinearLayout(a);body.setOrientation(LinearLayout.VERTICAL);body.setGravity(Gravity.CENTER_HORIZONTAL);
        int pad=Math.round(18*a.getResources().getDisplayMetrics().density);
        body.setPadding(pad,pad/2,pad,pad);
        Receipt receipt=new Receipt(a,server.uploads);body.addView(receipt,-1,-2);
        int size=Math.min(pad*13,a.getResources().getDisplayMetrics().widthPixels*2/3);
        try{body.addView(qr(a,url),size,size);}catch(Exception ignored){}
        TextView text=new TextView(a);text.setTextColor(0xff80e8d4);text.setTextIsSelectable(true);text.setText(url);body.addView(text);
        TextView title=new TextView(a);title.setTextColor(0xffeeeeff);title.setPadding(0,pad/2,0,pad/2);
        title.setText("ブラウザから1件ずつ受け取れます。HTTP通信は暗号化されません。信頼できるWi-Fiでお使いください。視聴は「再生する」を押します。音の回り込みにご注意ください。映像は数秒遅れます。つながらないときはゲスト Wi-Fi や端末間の通信制限を確認し、同じ家庭用 Wi-Fi でもお試しください。");body.addView(title);
        TextView stats=new TextView(a);stats.setTextColor(0xffeeeeff);body.addView(stats);
        ScrollView scroll=new ScrollView(a);scroll.addView(body);
        AlertDialog d=new AlertDialog.Builder(a).setTitle("視聴用 QR ・ Wi-Fi テスト").setView(scroll).setPositiveButton("閉じる",null).create();
        d.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        d.setOnDismissListener(x->{if(body.getChildAt(1) instanceof WebView){
            WebView v=(WebView)body.getChildAt(1);body.removeView(v);v.destroy();
        }});
        d.show();
        stats.post(new Runnable(){public void run(){
            if(!d.isShowing() || a.isDestroyed())return;
            if(server.url==null){d.dismiss();return;}
            receipt.update();stats.setText(server.report());stats.postDelayed(this,600);
        }});
        return true;
    }
}
