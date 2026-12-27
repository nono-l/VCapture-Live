package online.vtuder.vcapture;
import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.widget.Button;
import android.widget.Toast;

/** Permission results are scoped to the visible activity and the exact broadcast. */
final class MicControl {
    static final int REQUEST=187;
    private final Activity host;
    private Broadcast pending;
    private boolean granted,resumed;
    MicControl(Activity a){host=a;}
    void resume(Broadcast b){resumed=true;if(b!=null)b.localMic=new java.lang.ref.WeakReference<>(this);if(granted)complete(b);}
    void pause(){resumed=false;}
    void stop(){pending=null;granted=false;}
    private void toast(String text){Toast.makeText(host,text,Toast.LENGTH_SHORT).show();}
    private boolean valid(Broadcast b){
        return resumed && !host.isFinishing() && !host.isDestroyed() && b!=null && b==Broadcast.active &&
               b.live && !b.done && !b.show.stopped;
    }
    private boolean allowed(){return host.checkSelfPermission(Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED;}
    void tap(Broadcast b){
        if(!valid(b) || pending!=null)return;
        LiveMic mic=b.mix.mic;
        if(mic.state()==LiveMic.State.MUTED){mic.mute(false);return;}
        if(mic.wanted()){mic.disable();return;}
        if(mic.state()==LiveMic.State.STOPPING)return;
        pending=b;
        if(allowed()){complete(b);return;}
        try{host.requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO},REQUEST);}
        catch(RuntimeException e){stop();toast("マイクの許可を確認できません。配信は続きます");}
    }
    boolean hold(Broadcast b){
        if(!valid(b))return false;
        LiveMic mic=b.mix.mic;
        if(mic.sending()){mic.mute(true);toast("消音中です。タップで再開、長押しでマイクを解放");}
        else if(mic.state()==LiveMic.State.MUTED)mic.disable();
        else toast("タップでマイクをオン・オフ。オンの時に長押しで消音");
        return true;
    }
    void result(Broadcast b,int[] grants){
        if(pending==null || pending!=b){stop();return;}
        if(grants.length==0 || grants[0]!=PackageManager.PERMISSION_GRANTED){
            stop();Trace.note("解説マイク許可なし・配信を継続");toast("マイクはオフのまま配信を続けます");return;
        }
        granted=true;
        if(resumed)complete(b);
    }
    private void complete(Broadcast b){
        Broadcast target=pending;stop();
        if(b!=target || !valid(b) || !allowed() || b.mix.mic.wanted())return;
        if(!service(b,true)){
            toast("マイクを追加できません。配信は続きます");Trace.note("マイク用サービス更新失敗");return;
        }
        if(!b.mix.mic.enable()){service(b,false);return;}
        if(b.desk!=null && b.desk.route.current().kind==SourceSwitch.HOLD)
            toast("待機中もマイクの音が配信に入ります");
        if(b.mix.voice==0)toast("解説マイクの音量が 0% です。ミキサーで上げてください");
    }
    static String remote(Broadcast b,boolean on){
        LiveMic mic=b.mix.mic;
        if(!b.live || b.done || b.show.stopped || Broadcast.active!=b)return "stale";
        if(!on){mic.disable();return "ok";}
        MicControl c=b.localMic==null?null:b.localMic.get();
        if(c==null || !c.valid(b) || c.pending!=null)return "foreground";
        if(!c.allowed())return "permission";
        if(mic.state()==LiveMic.State.MUTED){mic.mute(false);return "ok";}
        if(mic.wanted() || mic.state()==LiveMic.State.STOPPING)return "stale";
        if(!service(b,true))return "service";
        if(!mic.enable()){service(b,false);return "service";}
        return "ok";
    }
    static boolean service(Broadcast b,boolean on){
        try{
            if(b.mode==Broadcast.SCREEN)return ProjectionService.microphone(b,on);
            if(b.mode==Broadcast.SWITCH || b.mode==Broadcast.STUDIO)return SwitchService.microphone(b,on);
            return true;
        }catch(RuntimeException e){return false;}
    }
    void update(Button button,Broadcast b){
        LiveMic mic=b.mix.mic;
        if(resumed && (b.localMic==null || b.localMic.get()!=this))b.localMic=new java.lang.ref.WeakReference<>(this);
        boolean waiting=pending!=null && pending==b;
        button.setEnabled(b.live && !b.show.stopped && !waiting && mic.state()!=LiveMic.State.STOPPING);
        button.setText(waiting?"許可待ち":mic.label());
        button.setTextColor(mic.sending()?0xff86f4cc:mic.state()==LiveMic.State.FAILED || mic.state()==LiveMic.State.MUTED?0xffffcd83:0xfff4f7ff);
        button.setContentDescription(mic.status()+"。タップで切替、長押しで消音または解放");
    }
}
