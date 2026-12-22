package online.vtuder.vcapture;

import java.io.*;
import java.security.GeneralSecurityException;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;

/** One authenticated record. No reuse of a stored key with a user-entered URL. */
final class SealedEndpoint {
    static Publisher.Endpoint resolve(String url,String key,Publisher.Endpoint previous)throws IOException{
        if(!url.trim().isEmpty())return new Publisher.Endpoint(url,key);
        if(previous==null)throw new IOException("配信URLを入力してください");
        return key.trim().isEmpty()?previous:new Publisher.Endpoint(previous.tc,key);
    }
    static byte[] seal(SecretKey secret,Publisher.Endpoint ep)throws GeneralSecurityException,IOException{
        ByteArrayOutputStream plain=new ByteArrayOutputStream();
        DataOutputStream d=new DataOutputStream(plain);
        d.writeUTF(ep.tc);d.writeUTF(ep.key);d.close();
        return sealRecord(secret,plain.toByteArray());
    }
    static byte[] sealRecord(SecretKey secret,byte[] value)throws GeneralSecurityException,IOException{
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE,secret);
        if(c.getIV().length!=12)throw new GeneralSecurityException();
        ByteArrayOutputStream packet=new ByteArrayOutputStream();
        packet.write(c.getIV());packet.write(c.doFinal(value));
        return packet.toByteArray();
    }
    static Publisher.Endpoint open(SecretKey secret,byte[] packet)throws GeneralSecurityException,IOException{
        DataInputStream in=new DataInputStream(new ByteArrayInputStream(openRecord(secret,packet)));
        return new Publisher.Endpoint(in.readUTF(),in.readUTF());
    }
    static byte[] openRecord(SecretKey secret,byte[] packet)throws GeneralSecurityException{
        if(packet.length<28)throw new GeneralSecurityException();
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE,secret,new GCMParameterSpec(128,packet,0,12));
        return c.doFinal(packet,12,packet.length-12);
    }
}
