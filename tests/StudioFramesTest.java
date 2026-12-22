package online.vtuder.vcapture;
public final class StudioFramesTest {
    private static void check(boolean ok,String what){if(!ok)throw new AssertionError(what);}
    public static void main(String[] args){
        StudioFrames<String> f=new StudioFrames<>(8);
        f.add("a",1000);f.add("b",1100);f.add("c",1200);
        check(f.take(1150,200)==null,"nothing old enough");
        check("a".equals(f.take(1200,200)),"oldest qualifies");
        check("c".equals(f.take(1450,200)),"newest that qualifies, skips b");
        f.add("d",1500);
        check(f.take(1500,0).equals("d"),"no delay");
        // Delay grows: repeat rather than go back in time.
        f.add("e",2000);f.add("g",2100);
        check(f.take(2100,0).equals("g"),"latest");
        check(f.take(2100,300)==null,"never older than shown");
        for(int i=0;i<20;i++)f.add("x"+i,3000+i);
        check(f.size()<=8,"bounded");
        check(f.take(10000,9999)!=null,"delay capped");
        System.out.println("Studio picture delay queue OK");
    }
}
