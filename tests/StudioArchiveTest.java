package online.vtuder.vcapture;

import java.io.*;
import java.nio.file.*;
import java.util.zip.*;

public final class StudioArchiveTest {
    public static void main(String[] args)throws Exception{
        File base=new File(args[1]);base.mkdirs();
        String hooks=Files.readString(Path.of(args[2],"hooks.json"));
        File engine=new File(base,"engine");
        String version=StudioArchive.extract(new FileInputStream(args[0]),engine,hooks);
        String html=StudioArchive.shell(Files.readString(Path.of(args[2],"index.html")),version);
        StudioArchive.write(new File(base,"index.html"),html);
        System.out.println("Imported V-ST-wp "+version);
        for(String path:new String[]{"../bad.js","vermilion-studio/assets/studio/../../bad.js","project.json","vermilion-studio/assets/studio/app.js"}){
            ByteArrayOutputStream raw=new ByteArrayOutputStream();
            try(ZipOutputStream z=new ZipOutputStream(raw)){
                z.putNextEntry(new ZipEntry(path));z.write("bad".getBytes());z.closeEntry();
            }
            try{
                StudioArchive.extract(new ByteArrayInputStream(raw.toByteArray()),new File(base,"bad"+Math.abs(path.hashCode())),hooks);
                throw new AssertionError(path);
            }catch(StudioArchive.Invalid ok){}
        }
        if(new File(base,"bad.js").exists())throw new AssertionError();
        System.out.println("PASS traversal, project ZIP and incompatible hooks rejected");
    }
}
