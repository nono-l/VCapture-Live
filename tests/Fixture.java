package online.vtuder.vcapture;
import java.io.*;
class Fixture {
    public static void main(String[] args)throws Exception{
        File root=new File(args[0]);
        File dir=new File(root,"fixture-"+System.nanoTime());
        Demo.create(dir,name->new FileInputStream(new File(args[1],name)));
        Project p=Project.read(dir);
        p.export(new FileOutputStream(new File(root,"VCapture-Sample.zip")),0,p.duration,false,0);
        p.export(new FileOutputStream(new File(root,"trim.zip")),1200000,10300000,true,120);
        p.export(new FileOutputStream(new File(root,"tail.zip")),9000000,11000000,false,-50);
        Project silent=new Project(dir,640,360,0); silent.add(8000000);
        silent.export(new FileOutputStream(new File(root,"silent.zip")),0,8000000,false,0);
    }
}
