package online.vtuder.vcapture;

import android.content.Context;
import android.security.keystore.*;
import android.util.AtomicFile;
import java.io.*;
import java.security.KeyStore;
import javax.crypto.*;

final class StreamVault {
    private final String alias;
    private final boolean obs;
    private final AtomicFile record;
    StreamVault(Context ctx){this(ctx,false);}
    StreamVault(Context ctx,boolean obs){
        this.obs=obs;
        alias=obs?"vcapture.showroom.obs.v1":"vcapture.stream.v1";
        record=new AtomicFile(new File(ctx.getNoBackupFilesDir(),obs?"showroom-obs.bin":"destination.bin"));
    }
    boolean saved(){return record.getBaseFile().isFile();}
    private KeyStore store()throws Exception{
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);return ks;
    }
    private SecretKey secret(boolean create)throws Exception{
        KeyStore ks=store();
        if(ks.containsAlias(alias))return (SecretKey)ks.getKey(alias,null);
        if(!create)throw new IOException();
        KeyGenerator g=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return g.generateKey();
    }
    Publisher.Endpoint use(String url,String key)throws IOException{
        if(obs)throw new IllegalStateException();
        Publisher.Endpoint old=null;
        if(url.trim().isEmpty() && saved())try{
            old=SealedEndpoint.open(secret(false),record.readFully());
        }catch(Exception e){throw new IOException("保存した配信先を復元できません。削除して再登録してください。",e);}
        Publisher.Endpoint ep=SealedEndpoint.resolve(url,key,old);
        if(ep!=old)try{
            write(SealedEndpoint.seal(secret(true),ep));
        }catch(Exception e){throw new IOException("配信先を暗号化して保存できません。端末の空き容量・鍵の状態を確認してください。",e);}
        return ep;
    }
    String access(String input,boolean persist)throws IOException{
        if(!obs)throw new IllegalStateException();
        if(input.trim().isEmpty()){
            if(!saved())throw new IOException("SHOWROOMの「OBS」タブからアクセスキーを貼り付けてください。");
            try{
                byte[] bytes=SealedEndpoint.openRecord(secret(false),record.readFully());
                return ShowroomAccess.validate(new String(bytes,java.nio.charset.StandardCharsets.UTF_8));
            }catch(Exception e){throw new IOException("OBSアクセスキーを復元できません。再入力してください。");}
        }
        String token=ShowroomAccess.validate(input);
        if(persist)try{
            write(SealedEndpoint.sealRecord(secret(true),token.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
        }catch(Exception e){throw new IOException("OBSアクセスキーを端末に保存できません。");}
        return token;
    }
    private void write(byte[] data)throws Exception{
            FileOutputStream f=record.startWrite();
            try{f.write(data);record.finishWrite(f);}
            catch(Exception e){record.failWrite(f);throw e;}
            if(!java.util.Arrays.equals(data,record.readFully()))throw new IOException();
    }
    void delete()throws Exception{
        KeyStore ks=store();ks.deleteEntry(alias);
        record.delete();if(saved())throw new IOException();
    }
}
