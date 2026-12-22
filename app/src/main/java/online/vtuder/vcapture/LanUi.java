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
    static void choose(Activity a,Consumer<LanServer> launch){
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
                            names.add(name+"　"+ip.getHostAddress());choices.add(new LanServer(ip,bits));
                        }
                    }
                }
            }catch(Exception ignored){}
            a.runOnUiThread(()->{
                if(a.isFinishing() || a.isDestroyed())return;
                AlertDialog.Builder builder=new AlertDialog.Builder(a).setTitle("Wi-Fi テスト").setNegativeButton("戻る",null);
                if(names.isEmpty()){
                    builder.setMessage("利用できる Wi-Fi の IPv4 が見つかりません。2 台を同じ Wi-Fi に接続するか、テザリングを開始してもう 1 台を接続してください。").show();return;
                }
                int[] index={0};
                LinearLayout body=new LinearLayout(a);body.setOrientation(LinearLayout.VERTICAL);
                TextView hint=new TextView(a);hint.setTextColor(0xffefefff);
                hint.setText("同じ Wi-Fi またはテザリングに接続した別のスマホで QR を読み取ります。配信サイトには送りません。\n\n選択中の映像と音声を共有します。動きのある素材で 30 秒以上お試しください。HTTP は暗号化されません。信頼できる回線だけで使い、QR・URL は共有しないでください。\n\n配信スマホの接続先");
                int pad=Math.round(20*a.getResources().getDisplayMetrics().density);
                body.setPadding(pad,pad/2,pad,pad/2);body.addView(hint);
                RadioGroup options=new RadioGroup(a);body.addView(options);
                for(int i=0;i<names.size();i++){
                    RadioButton option=new RadioButton(a);option.setText(names.get(i));option.setId(i+1);options.addView(option);
                }
                options.check(1);options.setOnCheckedChangeListener((g,id)->index[0]=id-1);
                ScrollView scroll=new ScrollView(a);scroll.addView(body);
                builder.setView(scroll).setPositiveButton("テスト開始",(d,w)->{
                    if(Broadcast.active==null && !a.isFinishing())launch.accept(choices.get(index[0]));
                }).show();
            });
        },"LAN addresses").start();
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
    static boolean show(Activity a,LanServer server){
        if(server==null || a.isFinishing() || a.isDestroyed())return false;
        String url=server.url;if(url==null)return false;
        LinearLayout body=new LinearLayout(a);body.setOrientation(LinearLayout.VERTICAL);body.setGravity(Gravity.CENTER_HORIZONTAL);
        int pad=Math.round(18*a.getResources().getDisplayMetrics().density);
        body.setPadding(pad,pad/2,pad,pad);
        int size=Math.min(pad*13,a.getResources().getDisplayMetrics().widthPixels*2/3);
        try{body.addView(qr(a,url),size,size);}catch(Exception ignored){}
        TextView text=new TextView(a);text.setTextColor(0xff80e8d4);text.setTextIsSelectable(true);text.setText(url);body.addView(text);
        TextView title=new TextView(a);title.setTextColor(0xffeeeeff);title.setPadding(0,pad/2,0,pad/2);
        title.setText("もう 1 台のブラウザで開いて「再生する」を押します。音の回り込みにご注意ください。映像は数秒遅れます。つながらないときはゲスト Wi-Fi や端末間の通信制限を確認し、同じ家庭用 Wi-Fi でもお試しください。");body.addView(title);
        TextView stats=new TextView(a);stats.setTextColor(0xffeeeeff);body.addView(stats);
        ScrollView scroll=new ScrollView(a);scroll.addView(body);
        AlertDialog d=new AlertDialog.Builder(a).setTitle("視聴用 QR ・ Wi-Fi テスト").setView(scroll).setPositiveButton("閉じる",null).create();
        d.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        d.setOnDismissListener(x->{if(body.getChildAt(0) instanceof WebView){
            WebView v=(WebView)body.getChildAt(0);body.removeView(v);v.destroy();
        }});
        d.show();
        stats.post(new Runnable(){public void run(){
            if(!d.isShowing() || a.isDestroyed())return;
            if(server.url==null){d.dismiss();return;}
            stats.setText(server.report());stats.postDelayed(this,1000);
        }});
        return true;
    }
}
