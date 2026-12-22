package online.vtuder.vcapture;

import android.app.Activity;
import android.webkit.WebView;
import android.webkit.ValueCallback;
import android.widget.Button;
import android.widget.Toast;
import java.io.*;
import org.json.JSONTokener;

/** A bounded search on page changes. Never save a result from a WebView callback. */
final class PortalRoom {
    private final Activity host;
    private final Button button;
    private final ValueCallback<String> review,autoFill;
    private final WebView web;
    private String script;
    private int generation,request;
    private boolean visible,failed,disposed;
    private final Runnable scan=()->lookup(false);
    PortalRoom(Activity activity,WebView browser,Button control,ValueCallback<String> reviewer,ValueCallback<String> fill){
        host=activity;web=browser;button=control;review=reviewer;autoFill=fill;
        try(InputStream input=host.getAssets().open("showroom-room.js");ByteArrayOutputStream data=new ByteArrayOutputStream()){
            byte[] buffer=new byte[4096];int n;
            while((n=input.read(buffer))!=-1)data.write(buffer,0,n);
            script=data.toString("UTF-8");
        }catch(IOException ignored){}
        button.setOnClickListener(v->lookup(true));
        reset(false);
    }
    private void label(String value){
        button.setText(value);
        button.setTextColor(value.equals("ルーム取得")?0xfff4f7ff:0xff84f2cd);
    }
    void reset(boolean error){
        generation++;failed=error;web.removeCallbacks(scan);label("ルーム取得");
    }
    void show(){visible=true;schedule();}
    void hide(){visible=false;reset(failed);}
    void dispose(){hide();disposed=true;button.setOnClickListener(null);}
    void schedule(){
        if(!visible || disposed || failed)return;
        web.removeCallbacks(scan);
        web.postDelayed(scan,350);web.postDelayed(scan,2200);web.postDelayed(scan,6000);
    }
    private void toast(String s){Toast.makeText(host,s,Toast.LENGTH_LONG).show();}
    private void lookup(boolean explicit){
        if(!visible || disposed || host.isFinishing() || host.isDestroyed())return;
        String url=web.getUrl();
        if(failed || script==null || !ShowroomPolicy.page(url)){
            if(explicit)toast("公式ページを読み込んでからお試しください");
            return;
        }
        if(explicit)web.removeCallbacks(scan);
        final int token=generation,seq=++request;
        web.evaluateJavascript(script,raw->{
            if(disposed || !visible || failed || generation!=token || seq!=request ||
                host.isFinishing() || host.isDestroyed() || !url.equals(web.getUrl()))return;
            String result="";
            try{
                if(raw!=null && raw.length()<256){
                    Object value=new JSONTokener(raw).nextValue();
                    if(value instanceof String)result=(String)value;
                }
            }catch(Exception ignored){}
            String room=ShowroomPolicy.roomCandidate(result);
            if(room.isEmpty()){
                label("ルーム取得");
                if(explicit)toast("many".equals(result)?"複数の候補があります。自分の公開ルームを開いて再度お試しください":
                    "自分の公開ルームかプロフィールを開き「ルーム取得」を押してください");
                return;
            }
            label(result.startsWith("mine:")?"ルーム候補":"開いたルーム");
            if(explicit)review.onReceiveValue(room);
            else if(result.startsWith("mine:"))autoFill.onReceiveValue(room);
        });
    }
}
