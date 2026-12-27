package online.vtuder.vcapture;

import android.app.*;
import android.net.http.SslError;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.io.ByteArrayInputStream;

/** Test-only browser. No bridge, saved room, broadcast controls or automatic selection. */
final class RoomPicker {
    private final Activity host;
    interface Selection {void choose(String room,String name);}
    private final Selection selected;
    private final Dialog dialog;
    private final LinearLayout root;
    private final TextView message;
    private final Button current,live,site;
    private WebView web;
    private RoomDirectory directory;
    private boolean official;
    private AlertDialog confirm;
    private int version;
    private Thread task;
    private int dp(int n){return Math.round(n*host.getResources().getDisplayMetrics().density);}
    private Button tab(LinearLayout bar,String text,View.OnClickListener listener){
        Button b=new Button(host);b.setText(text);b.setTextSize(13);b.setTextColor(0xffedfaf7);
        b.setBackgroundColor(0xff203043);b.setPadding(0,0,0,0);b.setOnClickListener(listener);
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,-1,1);p.setMargins(2,2,2,2);bar.addView(b,p);return b;
    }
    @SuppressWarnings("deprecation")
    RoomPicker(Activity host,Selection onSelect){
        this.host=host;selected=onSelect;
        dialog=new Dialog(host,android.R.style.Theme_Material_NoActionBar);
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        root=new LinearLayout(host);root.setOrientation(LinearLayout.VERTICAL);root.setFitsSystemWindows(true);root.setBackgroundColor(0xff101923);
        dialog.setContentView(root);
        LinearLayout bar=new LinearLayout(host);root.addView(bar,-1,dp(48));
        live=tab(bar,"配信中",v->open(false));
        site=tab(bar,"公式一覧",v->open(true));
        tab(bar,"更新",v->open(official));tab(bar,"閉じる",v->dialog.dismiss());
        message=new TextView(host);message.setTextSize(14);message.setTextColor(0xffcfe0e8);
        message.setPadding(dp(14),dp(10),dp(14),dp(10));root.addView(message,-1,-2);
        current=new Button(host);current.setText("このルームで受信テスト");current.setBackgroundColor(0xff225c51);
        current.setTextColor(0xffeefffb);current.setVisibility(View.GONE);root.addView(current,-1,dp(48));
        current.setOnClickListener(v->{if(official && web!=null)ask(RoomDirectory.officialRoom(web.getUrl()));});
        dialog.setOnDismissListener(d->reset());
    }
    void show(){dialog.show();dialog.getWindow().setLayout(-1,-1);open(false);}
    private boolean active(){return dialog.isShowing() && !host.isFinishing() && !host.isDestroyed();}
    private void reset(){
        version++;directory=null;
        if(confirm!=null){confirm.dismiss();confirm=null;}
        if(task!=null){task.interrupt();task=null;}
        if(web!=null){WebView old=web;web=null;root.removeView(old);old.stopLoading();old.destroy();}
        current.setVisibility(View.GONE);
    }
    private void status(String text){
        message.setText(text);message.setVisibility(text.isEmpty()?View.GONE:View.VISIBLE);
    }
    private void ask(String room){
        if(!active() || confirm!=null || room.isEmpty())return;
        String name=directory==null?null:directory.names.get(room);
        String title=name==null?room:name+"\nルームID　"+room;
        confirm=new AlertDialog.Builder(host).setTitle("このルームで受信テスト")
            .setMessage(title+"\n\nコメント・ギフト・全イベントを受信します。本番設定は変わりません。切り替えると前のテスト履歴は消えます。")
            .setNegativeButton("一覧に戻る",null).setPositiveButton("受信開始",(d,i)->{
                if(!active())return;
                dialog.dismiss();selected.choose(room,name==null?"":name);
            }).create();
        confirm.setOnDismissListener(d->{if(d==confirm)confirm=null;});
        confirm.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);confirm.show();
    }
    private void open(boolean useSite){
        reset();official=useSite;
        live.setBackgroundColor(official?0xff203043:0xff225c51);site.setBackgroundColor(official?0xff225c51:0xff203043);
        int token=version;
        if(official){
            status("配信中のルームをタップしてください。");
            if(create(true))web.loadUrl(RoomDirectory.LIVE);
            return;
        }
        status("SHOWROOM の配信中ルームを取得中…");
        task=new Thread(()->{
            try{
                RoomDirectory result=RoomDirectory.fetch();
                String html=result.render(RoomDirectory.read(host.getAssets().open("room-picker.html"),65536));
                host.runOnUiThread(()->{
                    if(token!=version || !active())return;
                    directory=result;status("");
                    if(create(false))web.loadDataWithBaseURL(RoomDirectory.LOCAL,html,"text/html","UTF-8",null);
                });
            }catch(Exception e){
                host.runOnUiThread(()->{if(token==version && active())status("配信一覧を取得できません。「更新」か「公式一覧」をお試しください。");});
            }
        },"VCapture public rooms");task.start();
    }
    private boolean create(final boolean siteMode){
        try{web=new WebView(host);}catch(RuntimeException e){status("ブラウザを開けません。Android System WebView を確認してください。");return false;}
        web.setSaveEnabled(false);web.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        WebSettings s=web.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(siteMode);
        s.setAllowFileAccess(false);s.setAllowContentAccess(false);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setJavaScriptCanOpenWindowsAutomatically(false);s.setSupportMultipleWindows(false);
        s.setMediaPlaybackRequiresUserGesture(true);s.setSafeBrowsingEnabled(true);s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        web.setWebChromeClient(new WebChromeClient(){
            public void onPermissionRequest(PermissionRequest r){r.deny();}
            public boolean onConsoleMessage(ConsoleMessage m){return true;}
        });
        web.setWebViewClient(new WebViewClient(){
            public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest request){
                if(v!=web)return true;
                if(!request.isForMainFrame())return false;
                String url=request.getUrl().toString();
                if(!siteMode){if(directory!=null)ask(directory.choice(url));return true;}
                if(!ShowroomPolicy.page(url))return true;
                String room=RoomDirectory.officialRoom(url);
                if(!room.isEmpty()){ask(room);return true;}
                return false;
            }
            public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest request){
                String url=request.getUrl().toString();
                if(siteMode?(request.isForMainFrame()&&!ShowroomPolicy.page(url)):
                    !(url.startsWith("https://static.showroom-live.com/image/room/")&&!request.isForMainFrame()))
                    return new WebResourceResponse("text/plain","UTF-8",403,"Blocked",null,new ByteArrayInputStream(new byte[0]));
                return null;
            }
            private void page(WebView v,String url){
                if(v!=web || !siteMode)return;
                current.setVisibility(RoomDirectory.officialRoom(url).isEmpty()?View.GONE:View.VISIBLE);
            }
            public void doUpdateVisitedHistory(WebView v,String url,boolean reload){page(v,url);}
            public void onPageFinished(WebView v,String url){page(v,url);}
            public void onPageStarted(WebView v,String url,android.graphics.Bitmap icon){
                if(v!=web || !siteMode)return;
                if(!ShowroomPolicy.page(url)){v.stopLoading();status("公式サイト以外への移動を取り消しました。");}
                page(v,url);
            }
            public void onReceivedSslError(WebView v,SslErrorHandler handler,SslError err){
                handler.cancel();if(v==web)status("証明書を確認できません。通信を中止しました。");
            }
            public void onReceivedError(WebView v,WebResourceRequest r,WebResourceError error){
                if(v==web && r.isForMainFrame())status("ページを開けません。更新するか、別の一覧を選んでください。");
            }
            public boolean onRenderProcessGone(WebView v,RenderProcessGoneDetail d){
                if(v==web){web=null;root.removeView(v);v.destroy();current.setVisibility(View.GONE);status("ブラウザが終了しました。「更新」で開き直せます。");}
                return true;
            }
        });
        web.setBackgroundColor(0xff101923);root.addView(web,new LinearLayout.LayoutParams(-1,0,1));return true;
    }
}
