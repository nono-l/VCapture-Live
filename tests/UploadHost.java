package online.vtuder.vcapture;
import java.io.*;
import java.net.*;
import java.nio.file.*;

public final class UploadHost implements LanUpload.Storage {
    final Path dir;
    UploadHost(Path d){dir=d;}
    public void notice(String ignored){}
    public LanUpload.Target open(String name,long length)throws IOException{
        Path tmp=Files.createTempFile(dir,"pending-",".part");
        return new LanUpload.Target(){
            public OutputStream output()throws IOException{return Files.newOutputStream(tmp);}
            public void commit()throws IOException{
                if(Files.size(tmp)!=length)throw new IOException();
                Files.move(tmp,dir.resolve(name));
            }
            public void close()throws IOException{Files.deleteIfExists(tmp);}
        };
    }
    public static void main(String[] args)throws Exception{
        try(LanServer lan=new LanServer(InetAddress.getByName("127.0.0.1"),24,new UploadHost(Path.of(args[0])))){
            lan.open(n->new FileInputStream("app/src/main/assets/"+n),2);
            System.out.println(lan.url);
            BufferedReader in=new BufferedReader(new InputStreamReader(System.in));
            for(String op;(op=in.readLine())!=null;){
                LanUpload.Offer offer=lan.uploads.state();
                if(op.equals("approve"))lan.uploads.approve(offer);
                if(op.equals("deny"))lan.uploads.cancel(offer);
                if(op.equals("expire") && offer!=null)offer.expires=0;
                if(op.equals("end"))break;
                System.out.println(offer==null?"none":lan.uploads.state().phase);
            }
        }
    }
}
