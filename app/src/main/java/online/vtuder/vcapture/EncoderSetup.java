package online.vtuder.vcapture;

import android.content.*;
import android.media.*;
import java.io.*;
import java.util.*;

final class EncoderSetup {
    static final String AVC=MediaFormat.MIMETYPE_VIDEO_AVC;
    static final int SURFACE=MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface;
    static final int[] MODES={-1,MediaCodecInfo.EncoderCapabilities.BITRATE_MODE_CBR,MediaCodecInfo.EncoderCapabilities.BITRATE_MODE_VBR};
    static final int[] PROFILES={-1,MediaCodecInfo.CodecProfileLevel.AVCProfileBaseline,MediaCodecInfo.CodecProfileLevel.AVCProfileMain,MediaCodecInfo.CodecProfileLevel.AVCProfileHigh};
    private static SharedPreferences prefs(Context ctx,boolean live){
        return ctx.getSharedPreferences(live?"encode-live":"encode-record",Context.MODE_PRIVATE);
    }
    static Encoding read(Context ctx,boolean live){
        SharedPreferences p=prefs(ctx,live);Encoding d=Encoding.defaults(live);
        try{Encoding saved=new Encoding(p.getInt("edge",d.edge),p.getInt("fps",d.fps),p.getInt("kbps",d.kbps),
              p.getInt("aac",d.aac),p.getInt("interval",d.interval),p.getInt("mode",d.mode),p.getInt("profile",0),p.getString("codec",""));
            if(live && !p.contains("mobileDefaultsV2")){
                if(saved.oldLiveDefault())saved=d;
                save(ctx,true,saved);
            }
            return saved;}
        catch(RuntimeException e){return d;}
    }
    static void save(Context ctx,boolean live,Encoding e){
        prefs(ctx,live).edit().putBoolean("mobileDefaultsV2",true).putInt("edge",e.edge).putInt("fps",e.fps).putInt("kbps",e.kbps)
            .putInt("aac",e.aac).putInt("interval",e.interval).putInt("mode",e.mode).putInt("profile",e.profile)
            .putString("codec",e.codec).apply();
    }
    static List<MediaCodecInfo> available(){
        List<MediaCodecInfo> out=new ArrayList<>();
        for(MediaCodecInfo i:new MediaCodecList(MediaCodecList.REGULAR_CODECS).getCodecInfos()){
            if(!i.isEncoder() || i.isAlias())continue;
            try{
                for(int f:i.getCapabilitiesForType(AVC).colorFormats)if(f==SURFACE){out.add(i);break;}
            }catch(RuntimeException ignored){}
        }
        return out;
    }
    static String label(MediaCodecInfo i){
        return (i.isHardwareAccelerated()?"HW":i.isSoftwareOnly()?"SW":"AVC")+"  /  "+i.getName();
    }
    static MediaFormat format(Encoding e,int w,int h,int rate,boolean screen){
        MediaFormat f=MediaFormat.createVideoFormat(AVC,w,h);
        f.setInteger(MediaFormat.KEY_COLOR_FORMAT,SURFACE);
        f.setInteger(MediaFormat.KEY_BIT_RATE,e.kbps*1000);
        f.setInteger(MediaFormat.KEY_FRAME_RATE,rate);
        f.setFloat(MediaFormat.KEY_MAX_FPS_TO_ENCODER,(float)rate);
        f.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL,e.interval);
        f.setInteger(MediaFormat.KEY_MAX_B_FRAMES,0);
        if(e.mode!=0)f.setInteger(MediaFormat.KEY_BITRATE_MODE,MODES[e.mode]);
        if(e.profile!=0)f.setInteger(MediaFormat.KEY_PROFILE,PROFILES[e.profile]);
        if(screen)f.setLong(MediaFormat.KEY_REPEAT_PREVIOUS_FRAME_AFTER,250000);
        return f;
    }
    static String reason(MediaCodecInfo info,Encoding e,int w,int h,int rate){
        try{
            MediaCodecInfo.CodecCapabilities caps=info.getCapabilitiesForType(AVC);
            if(e.mode!=0 && !caps.getEncoderCapabilities().isBitrateModeSupported(MODES[e.mode]))return e.modeName()+" 非対応";
            boolean profile=e.profile==0;
            for(MediaCodecInfo.CodecProfileLevel p:caps.profileLevels)if(p.profile==PROFILES[e.profile])profile=true;
            if(!profile)return e.profileName()+" 非対応";
            MediaCodecInfo.VideoCapabilities video=caps.getVideoCapabilities();
            if(!video.getBitrateRange().contains(e.kbps*1000))return e.kbps+" kbps は対応範囲外";
            if(w>0 && !video.areSizeAndRateSupported(w,h,rate))return w+" × "+h+" / "+rate+" fps 非対応";
            return null;
        }catch(RuntimeException ex){return "対応情報を取得できません";}
    }
    static void codecError(Exception ex){
        Trace.note(Trace.details(ex));
        if(ex instanceof MediaCodec.CodecException){
            MediaCodec.CodecException c=(MediaCodec.CodecException)ex;
            Trace.note("MediaCodec code="+c.getErrorCode()+" recoverable="+c.isRecoverable()+" transient="+c.isTransient());
        }
    }
    static class Failure extends IOException{
        private static final long serialVersionUID=1L;
        Failure(String msg){super(msg);}
    }
    /** Auto may try another codec but never relaxes user-specified constraints. */
    static MediaCodec configure(Encoding e,int w,int h,int rate,boolean screen)throws Failure{
        String why="指定したエンコーダーが見つかりません";
        boolean attempted=false;
        for(MediaCodecInfo info:available()){
            if(!e.codec.isEmpty() && !info.getName().equals(e.codec))continue;
            String error=reason(info,e,w,h,rate);
            if(error!=null){if(!attempted)why=error;continue;}
            MediaCodec c=null;
            try{
                attempted=true;
                c=MediaCodec.createByCodecName(info.getName());
                c.configure(format(e,w,h,rate,screen),null,null,MediaCodec.CONFIGURE_FLAG_ENCODE);
                return c;
            }catch(IOException|RuntimeException ex){
                Trace.note("初期化失敗 "+info.getName());codecError(ex);
                if(c!=null)c.release();
                why=info.getName()+" の初期化失敗";
            }
        }
        throw new Failure(why+"。エンコード設定で自動選択か、解像度・fpsの変更をお試しください。");
    }
}
