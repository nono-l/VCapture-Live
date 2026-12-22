package online.vtuder.vcapture;
import java.io.*;
import java.net.*;
import java.nio.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import javax.net.ssl.*;

/** Minimal RFC 6455 text client for a single fixed TLS endpoint. No extensions or redirects. Session scope is restricted to the verified host. */
final class RoomSocket implements Closeable {
    static final String HOST="online.showroom-live.com";
    private final SecureRandom random=new SecureRandom();
    private final Socket raw=new Socket();
    private DataInputStream input;
    private OutputStream output;
    private static final int MAX=131072;
    private long renewal,lastResponse,ping;
    private String subscription;
    private Socket channel;
    void connect(ShowroomPolicy.Session session)throws Exception{
        raw.connect(new InetSocketAddress(HOST,443),9000);
        raw.setSoTimeout(10000);
        SSLSocket tls=(SSLSocket)((SSLSocketFactory)SSLSocketFactory.getDefault()).createSocket(raw,HOST,443,true);
        SSLParameters params=tls.getSSLParameters();params.setEndpointIdentificationAlgorithm("HTTPS");
        tls.setSSLParameters(params);tls.setSoTimeout(10000);tls.startHandshake();
        handshake(tls,ShowroomPolicy.forRequest(session,ShowroomPolicy.SOCKET));
    }
    void attach(Socket s)throws Exception{handshake(s,"");}
    private void handshake(Socket s,String auth)throws Exception{
        channel=s;
        input=new DataInputStream(new BufferedInputStream(s.getInputStream()));
        output=s.getOutputStream();
        byte[] nonce=new byte[16];random.nextBytes(nonce);
        String key=Base64.getEncoder().encodeToString(nonce);
        String request="GET / HTTP/1.1\r\nHost: "+HOST+"\r\nOrigin: https://www.showroom-live.com\r\n"+
            (auth.isEmpty()?"":"Cookie: "+auth+"\r\n")+
            "Upgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: "+key+"\r\n\r\n";
        output.write(request.getBytes(StandardCharsets.US_ASCII));output.flush();
        StringBuilder headers=new StringBuilder();int last=0;
        while(last!=0x0d0a0d0a){
            if(headers.length()>=16384)throw new ProtocolException();
            int b=input.readUnsignedByte();headers.append((char)b);last=(last<<8)|b;
        }
        String accept=Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-1").digest(
            (key+"258EAFA5-E914-47DA-95CA-C5AB0DC85B11").getBytes(StandardCharsets.US_ASCII)));
        String[] lines=headers.toString().split("\r\n");
        if(!lines[0].matches("HTTP/1[.]1 101( .*)?"))throw new ProtocolException();
        boolean ok=false,upgrade=false,connection=false;
        for(String line:lines){
            int p=line.indexOf(':');if(p<0)continue;
            String name=line.substring(0,p).trim(),value=line.substring(p+1).trim();
            if(name.equalsIgnoreCase("Sec-WebSocket-Accept"))ok=value.equals(accept);
            if(name.equalsIgnoreCase("Upgrade"))upgrade=value.equalsIgnoreCase("websocket");
            if(name.equalsIgnoreCase("Connection"))connection=Arrays.asList(value.toLowerCase(Locale.US).split(", *")).contains("upgrade");
        }
        if(!ok || !upgrade || !connection)throw new ProtocolException();
    }
    private void send(int code,byte[] data)throws IOException{
        ByteArrayOutputStream packet=new ByteArrayOutputStream();
        packet.write(128|code);
        if(data.length<126)packet.write(128|data.length);
        else{packet.write(254);packet.write(data.length>>8);packet.write(data.length);}
        byte[] mask=new byte[4];random.nextBytes(mask);packet.write(mask);
        for(int i=0;i<data.length;i++)packet.write(data[i]^mask[i%4]);
        output.write(packet.toByteArray());output.flush();
    }
    private static long now(){return System.nanoTime()/1000000;}
    void subscribe(String key)throws IOException{
        if(!key.matches("[a-zA-Z0-9_:.+=/-]{1,256}"))throw new ProtocolException();
        subscription="SUB\t"+key;
        lastResponse=ping=renewal=now();
        send(1,subscription.getBytes(StandardCharsets.UTF_8));
    }
    String next()throws IOException{
        ByteArrayOutputStream msg=new ByteArrayOutputStream();
        boolean continuation=false;
        while(true){
            long time=now();
            if(time-lastResponse>70000)throw new SocketTimeoutException();
            if(time-renewal>=55000){send(1,subscription.getBytes(StandardCharsets.UTF_8));renewal=time;}
            if(time-ping>=25000){send(9,new byte[0]);ping=time;}
            channel.setSoTimeout(5000);
            int b;
            try{b=input.readUnsignedByte();}catch(SocketTimeoutException idle){continue;}
            channel.setSoTimeout(12000);
            int second=input.readUnsignedByte(),op=b&15;
            boolean fin=(b&128)!=0;
            if((b&112)!=0 || (second&128)!=0)throw new ProtocolException();
            long length=second&127;
            if(length==126)length=input.readUnsignedShort();else if(length==127)length=input.readLong();
            if(length<0 || length>MAX || (op>=8 && (!fin || length>125)))throw new ProtocolException();
            byte[] data=new byte[(int)length];input.readFully(data);lastResponse=now();
            if(op==8){send(8,data);throw new EOFException();}
            if(op==9){send(10,data);continue;}
            if(op==10)continue;
            if(op!=(continuation?0:1) || msg.size()+length>MAX)throw new ProtocolException();
            msg.write(data);
            if(fin)return StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(msg.toByteArray())).toString();
            continuation=true;
        }
    }
    public void close(){
        try{raw.close();}catch(IOException ignored){}
        if(channel!=null)try{channel.close();}catch(IOException ignored){}
    }
}
