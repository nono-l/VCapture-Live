package online.vtuder.vcapture;
import android.app.Activity;
class Trace {static void note(String label){}}
class SourceSwitch {static int HOLD=0;}
class Broadcast {
    static Broadcast active;
    java.lang.ref.WeakReference<MicControl> localMic;
    static final int SCREEN=1, STUDIO=3, SWITCH=4;
    int mode,kind;
    boolean live=true,done,stopped;
    final Commentary mix=new Commentary(false);
    Broadcast show=this,desk=this,route=this;
    Broadcast current(){return this;}
    Broadcast(int n){mode=n;active=this;}
}
class ProjectionService {
    static boolean grant;
    static int calls;
    static boolean microphone(Broadcast b,boolean on){calls++;return grant;}
}
class SwitchService {
    static boolean microphone(Broadcast b,boolean on){throw new SecurityException("denied");}
}
public class ControlsTest {
    static void check(boolean b){if(!b)throw new AssertionError();}
    public static void main(String[] args){
        Activity activity=new Activity();
        MicControl control=new MicControl(activity);
        Broadcast first=new Broadcast(1);
        control.resume(first);control.tap(first);
        check(activity.asked==MicControl.REQUEST && !first.mix.mic.wanted());
        control.result(first,new int[]{-1});
        check(!first.mix.mic.wanted() && ProjectionService.calls==0);
        control.tap(first);control.pause();activity.permission=0;control.result(first,new int[]{0});
        check(!first.mix.mic.wanted() && ProjectionService.calls==0);
        control.resume(first);check(ProjectionService.calls==1 && !first.mix.mic.wanted());
        ProjectionService.grant=true;
        control.tap(first);check(first.mix.mic.wanted());control.tap(first);check(!first.mix.mic.wanted());
        activity.permission=-1;control.tap(first);control.pause();
        Broadcast second=new Broadcast(2);
        activity.permission=0;control.result(second,new int[]{0});control.resume(second);
        check(!first.mix.mic.wanted() && !second.mix.mic.wanted());
        control.tap(second);check(second.mix.mic.wanted());control.tap(second);check(!second.mix.mic.wanted());
        Broadcast third=new Broadcast(4);
        control.tap(third);check(!third.mix.mic.wanted() && third.live);
        activity.permission=-1;control.tap(third);control.pause();control.stop();
        activity.permission=0;control.result(third,new int[]{0});control.resume(third);check(!third.mix.mic.wanted());
        check(MicControl.remote(third,true).equals("service"));
        check(MicControl.remote(first,true).equals("stale"));
        Broadcast last=new Broadcast(1);
        control.resume(last);activity.permission=-1;
        check(MicControl.remote(last,true).equals("permission"));
        activity.permission=0;control.pause();
        check(MicControl.remote(last,true).equals("foreground"));
        control.resume(last);check(MicControl.remote(last,true).equals("ok") && last.mix.mic.wanted());
        control.pause();check(MicControl.remote(last,false).equals("ok") && !last.mix.mic.wanted());
        System.out.println("PASS remote mic permission, stale session, foreground, service, on/off");
        System.out.println("PASS permission declined, late grant, foreground check, stale session, FGS refused, no automatic restart");
    }
}
