package online.vtuder.vcapture;
public class UplinkTest {
    static void check(boolean ok){if(!ok)throw new AssertionError();}
    public static void main(String[] args){
        Publisher.Uplink u=new Publisher.Uplink();u.setup(100,64);u.enabled=true;
        u.sample(0,0,0);
        for(int i=1;i<=5;i++)u.sample(i*1000,8000,5);
        check(u.rate==64 && !u.pressure && u.suggested==0);
        u.failed(30);check(u.suggested==0);
        u.sample(6000,15000,600);check(u.suggested==0);
        u.sample(7000,22500,10);check(u.suggested==0 && u.lastClean==180);
        u.sample(8000,18750,500);u.sample(9000,18750,500);
        check(u.pressure && u.rate==150 && u.suggested==51);
        u.changed(u.suggested,9000);check(u.target==51 && u.suggested==0);
        u.changed(100,9500);check(u.target==51);
        for(int i=10;i<15;i++)u.sample(i*1000,12000,900);
        check(u.suggested==0);
        u.sample(15000,12000,900);check(u.suggested==48);
        u.changed(48,15000);
        for(int i=16;i<=30;i++)u.sample(i*1000,80000,0);
        check(u.target==48 && u.suggested==0);
        Publisher.Uplink w=new Publisher.Uplink();w.setup(100,64);w.failed(5000);check(w.suggested==0);
        w.enabled=true;w.failed(1500);check(w.suggested==75);
        Publisher.Uplink t=new Publisher.Uplink();t.setup(1000,64);t.enabled=true;
        t.sample(0,0,0);t.sample(1500,125000,1400);check(t.suggested>=500 && t.suggested<=800);
        for(int rate=49;rate<=50000;rate++)for(int measured:new int[]{0,1,80,125,400,10000,60000}){
            int v=Publisher.Uplink.recommendation(rate,64,measured);check(v>=48 && v<rate);
        }
        System.out.println("PASS quiet content, EOF, stall, sustained congestion, cooldown, floor, recovery without increase, disabled mode");
    }
}
