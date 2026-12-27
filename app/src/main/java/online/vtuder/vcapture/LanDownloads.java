package online.vtuder.vcapture;

import android.content.*;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.webkit.MimeTypeMap;
import android.widget.Toast;
import java.io.*;
import java.util.Locale;

/** Files stay pending until the exact approved number of bytes has been written. */
final class LanDownloads implements LanUpload.Storage {
    private final Context app;
    LanDownloads(Context context){app=context.getApplicationContext();}
    public void notice(String message){
        new Handler(Looper.getMainLooper()).post(()->Toast.makeText(app,message,Toast.LENGTH_LONG).show());
    }
    public LanUpload.Target open(String name,long size)throws IOException{
        if(new StatFs(Environment.getExternalStorageDirectory().getAbsolutePath()).getAvailableBytes()<size+64L*1024*1024)
            throw new IOException();
        ContentResolver resolver=app.getContentResolver();
        int dot=name.lastIndexOf('.');
        String mime=dot<0?null:MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(dot+1).toLowerCase(Locale.ROOT));
        ContentValues data=new ContentValues();
        data.put(MediaStore.MediaColumns.DISPLAY_NAME,name);
        data.put(MediaStore.MediaColumns.MIME_TYPE,mime==null?"application/octet-stream":mime);
        data.put(MediaStore.MediaColumns.RELATIVE_PATH,Environment.DIRECTORY_DOWNLOADS+"/VCapture/");
        data.put(MediaStore.MediaColumns.IS_PENDING,1);
        Uri uri=resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI,data);
        if(uri==null)throw new IOException();
        return new LanUpload.Target(){
            private boolean published;
            public OutputStream output()throws IOException{
                OutputStream out=resolver.openOutputStream(uri,"w");
                if(out==null)throw new IOException();
                return out;
            }
            public void commit()throws IOException{
                ContentValues finish=new ContentValues();
                finish.put(MediaStore.MediaColumns.IS_PENDING,0);
                if(resolver.update(uri,finish,null,null)!=1)throw new IOException();
                published=true;
            }
            public void close(){
                if(!published)resolver.delete(uri,null,null);
            }
        };
    }
}
