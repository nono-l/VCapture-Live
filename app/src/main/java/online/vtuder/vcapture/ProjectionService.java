package online.vtuder.vcapture;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.media.projection.*;
import android.os.*;

public final class ProjectionService extends Service {
    static final String STOP="online.vtuder.vcapture.STOP",MUTE="online.vtuder.vcapture.MUTE";
    private static final String CHANNEL="capture-screen";
    private static ProjectionService owner;
    private Broadcast job;
    static void end(Broadcast b){
        if(owner!=null && owner.job==b){owner.stopForeground(STOP_FOREGROUND_REMOVE);owner.stopSelf();}
    }
    private PendingIntent action(String name,int code){
        return PendingIntent.getService(this,code,new Intent(this,ProjectionService.class).setAction(name),
            PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
    }
    private Notification notice(){
        Notification.Builder b=new Notification.Builder(this,CHANNEL).setSmallIcon(android.R.drawable.presence_video_online)
            .setContentTitle(job.lan!=null?"Wi-Fi テスト・画面共有中":"V Capture　画面共有中").setOngoing(true).setOnlyAlertOnce(true)
            .setContentText(job.mix.mic.status())
            .setContentIntent(PendingIntent.getActivity(this,0,new Intent(this,LiveActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP),PendingIntent.FLAG_IMMUTABLE))
            .addAction(new Notification.Action.Builder(null,"配信停止",action(STOP,1)).build());
        if(job.mix.mic.capturing())b.addAction(new Notification.Action.Builder(null,job.mix.mic.sending()?"ミュート":"ミュート解除",
            action(job.mix.mic.sending()?MUTE:UNMUTE,2)).build());
        return b.build();
    }
    static final String UNMUTE="online.vtuder.vcapture.UNMUTE";
    static boolean microphone(Broadcast b,boolean on){
        ProjectionService s=owner;
        if(s==null || s.job!=b || b.done || b.show.stopped)return false;
        s.foreground(on);return true;
    }
    private void foreground(boolean mic){
        int type=ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION;
        if(Build.VERSION.SDK_INT>=30 && mic)type|=ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
        startForeground(81,notice(),type);
    }
    static void update(Broadcast b){
        if(owner!=null && owner.job==b && !b.done)
            try{owner.getSystemService(NotificationManager.class).notify(81,owner.notice());}catch(RuntimeException ignored){}
    }
    @SuppressWarnings("deprecation")
    public int onStartCommand(Intent intent,int flags,int id){
        if(intent==null){stopSelf();return START_NOT_STICKY;}
        if(STOP.equals(intent.getAction()) || MUTE.equals(intent.getAction()) || UNMUTE.equals(intent.getAction())){
            if(job==null)stopSelf();
            else if(STOP.equals(intent.getAction()))job.stop();
            else if(!job.done)job.mix.mic.mute(MUTE.equals(intent.getAction()));
            return START_NOT_STICKY;
        }
        job=Broadcast.active;owner=this;
        if(job==null || job.mode!=Broadcast.SCREEN){job=null;stopSelf();return START_NOT_STICKY;}
        try{
            NotificationManager nm=getSystemService(NotificationManager.class);
            nm.createNotificationChannel(new NotificationChannel(CHANNEL,"画面配信",NotificationManager.IMPORTANCE_LOW));
            foreground(job.mix.mic.wanted());
            Intent token=Build.VERSION.SDK_INT>=33?intent.getParcelableExtra("consent",Intent.class):intent.getParcelableExtra("consent");
            MediaProjection projection=getSystemService(MediaProjectionManager.class).getMediaProjection(Activity.RESULT_OK,token);
            Broadcast current=job;
            projection.registerCallback(new MediaProjection.Callback(){public void onStop(){current.systemStop("画面共有が終了したため配信を停止しました（端末ロック・共有停止など）");}},new Handler(Looper.getMainLooper()));
            job.start(projection);
        }catch(Exception e){job.finish(Trace.failure(e,"画面共有を開始できませんでした。もう一度許可してください。"));stopSelf();}
        return START_NOT_STICKY;
    }
    public void onDestroy(){
        if(owner==this)owner=null;
        if(job!=null && !job.done)job.stop();
        super.onDestroy();
    }
    public IBinder onBind(Intent intent){return null;}
}
