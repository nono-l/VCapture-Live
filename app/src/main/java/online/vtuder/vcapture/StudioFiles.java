package online.vtuder.vcapture;

import android.app.Activity;
import android.content.*;
import android.net.Uri;
import android.util.Base64;
import android.webkit.*;
import java.io.*;
import java.util.ArrayList;

/** Document picker grants only. The page never gets a path, URI or arbitrary file handle. */
final class StudioFiles extends WebChromeClient {
    private final StudioActivity owner;
    private final WebView web;
    private static final int PICK=61,SAVE=62;
    private ValueCallback<Uri[]> callback;
    private volatile long total;
    private long offset;
    private OutputStream out;
    private volatile boolean destroyed;
    private boolean saving;
    boolean choosing(){return callback!=null || saving;}
    StudioFiles(StudioActivity a,WebView view){owner=a;web=view;}
    public boolean onShowFileChooser(WebView view,ValueCallback<Uri[]> reply,FileChooserParams params){
        if(destroyed || callback!=null || total!=0){
            owner.toast("選択中または保存中です。完了後に開いてください");reply.onReceiveValue(null);return true;
        }
        Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE,params.getMode()==FileChooserParams.MODE_OPEN_MULTIPLE);
        callback=reply;
        boolean project=false;
        String[] types=params.getAcceptTypes();
        if(types!=null)for(String type:types){
            if(type==null)continue;
            String accept=type.toLowerCase(java.util.Locale.ROOT);
            if(accept.contains("zip") || accept.contains("json") || accept.contains("psd"))project=true;
        }
        Runnable cancel=()->{if(callback==reply){callback=null;reply.onReceiveValue(null);}};
        owner.preparePicker(project,()->{
            if(destroyed || owner.isFinishing() || callback!=reply || !owner.foreground()){cancel.run();return;}
            try{owner.startActivityForResult(i,PICK);}
            catch(RuntimeException e){cancel.run();owner.toast("ファイル選択を開けませんでした");}
        },cancel);
        return true;
    }
    private void add(ArrayList<Uri> list,Uri uri){
        if(uri!=null && "content".equals(uri.getScheme()) && !list.contains(uri))list.add(uri);
    }
    void result(int request,int code,Intent data){
        boolean ok=code==Activity.RESULT_OK && data!=null;
        if(request==PICK && callback!=null){
            ArrayList<Uri> files=new ArrayList<>();
            if(ok){
                add(files,data.getData());
                ClipData items=data.getClipData();
                if(items!=null)for(int i=0;i<items.getItemCount();i++)add(files,items.getItemAt(i).getUri());
            }
            ValueCallback<Uri[]> cb=callback;callback=null;
            if(!files.isEmpty()){
                owner.cache.use("import-"+System.nanoTime());
                web.evaluateJavascript("window.vcNewProject && vcNewProject()",null);
            }
            cb.onReceiveValue(files.isEmpty()?null:files.toArray(new Uri[0]));
        }else if(request==SAVE){
            saving=false;
            Uri target=ok?data.getData():null;
            if(target==null || !"content".equals(target.getScheme())){finish("保存をキャンセルしました");return;}
            new Thread(()->open(target),"Studio save").start();
        }
    }
    @JavascriptInterface public void sound(String data){
        StudioFeed feed=owner.feed;
        if(feed!=null)feed.sound(data);
    }
    @JavascriptInterface public void frame(String data,int key){
        StudioFeed feed=owner.feed;
        if(feed!=null)feed.frame(data,key);
    }
    @JavascriptInterface public boolean cached(int key){
        StudioFeed feed=owner.feed;
        return feed!=null && feed.cached(key);
    }
    @JavascriptInterface public int count(){return owner.cache.size();}
    @JavascriptInterface public void reset(String sig){if(owner.feed!=null)owner.cache.use(sig);}
    @JavascriptInterface public void level(int value,int ms,int total){
        StudioFeed feed=owner.feed;
        if(feed!=null)feed.level(value,ms,total);
    }
    @JavascriptInterface public synchronized boolean save(String name,long length){
        if(destroyed || name==null || length<1 || total!=0)return false;
        total=length;offset=0;
        owner.runOnUiThread(()->{
            if(destroyed)return;
            if(owner.busy() || callback!=null){finish("「待機」に切り替えてからもう一度保存してください");return;}
            String simple=name.replaceAll("[^\\p{L}\\p{N} ._()-]","_");
            if(simple.length()>150)simple=simple.substring(simple.length()-150);
            String mime=simple.endsWith(".zip")?"application/zip":simple.endsWith(".mp4")?"video/mp4":"application/octet-stream";
            try{saving=true;owner.startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(mime).putExtra(Intent.EXTRA_TITLE,simple),SAVE);}
            catch(RuntimeException e){saving=false;finish("保存先を開けませんでした");}
        });
        return true;
    }
    private synchronized void open(Uri target){
        if(destroyed || total==0)return;
        try{
            OutputStream dest=owner.getContentResolver().openOutputStream(target,"w");
            if(dest==null)throw new IOException();
            out=new BufferedOutputStream(dest,131072);
            next();
        }catch(Exception e){finish("保存先を開けませんでした");}
    }
    private void next(){
        long pos=offset;
        owner.runOnUiThread(()->{if(!destroyed)web.evaluateJavascript("vcSaveNext("+pos+")",null);});
    }
    @JavascriptInterface public synchronized void write(String encoded){
        if(destroyed || out==null)return;
        try{
            if(encoded==null || encoded.length()>65536)throw new IOException();
            byte[] bytes=Base64.decode(encoded,Base64.DEFAULT);
            if(bytes.length!=Math.min(49152L,total-offset))throw new IOException();
            out.write(bytes);offset+=bytes.length;
            if(offset==total){out.close();out=null;finish("端末に保存しました");}else next();
        }catch(Exception e){finish("保存に失敗しました。保存先の空き容量を確認してください");}
    }
    private synchronized void finish(String msg){
        if(out!=null)try{out.close();}catch(IOException ignored){}
        out=null;total=0;
        owner.runOnUiThread(()->{if(!destroyed){web.evaluateJavascript("vcSaved()",null);owner.toast(msg);}});
    }
    void close(){
        destroyed=true;
        if(callback!=null){callback.onReceiveValue(null);callback=null;}
        finish("");
    }
}
