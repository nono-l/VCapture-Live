package online.vtuder.vcapture;

import android.graphics.*;
import android.opengl.*;
import android.os.*;
import android.text.*;
import android.view.Surface;
import java.io.*;
import java.nio.*;
import java.util.concurrent.atomic.AtomicBoolean;
import static android.opengl.GLES20.*;
import static android.opengl.EGL14.*;

/** One render thread. Draw the caption into a premultiplied texture only when its text changes. */
final class StudioGL implements Closeable {
    private EGLDisplay d;
    private EGLContext ctx;
    private EGLConfig config;
    private EGLSurface output,monitor;
    private Surface view;
    private final int w,h;
    private int stage;
    private int image,overlay,external,regular,stripHeight,stripY;
    private RemoteTools.Title shown;
    private int chatTexture,chatHeight,chatY;
    private RoomInbox.Display printed;
    private Bitmap printedGift;
    private long refreshed;
    private void refreshChat(Broadcast job,boolean titleChanged){
        long ms=System.nanoTime()/1000000L;
        RoomInbox.Display next=job.inbox.visible(ms);
        Bitmap art=next.gift==null?null:job.gifts.lookup(next.gift.image);
        if(next==printed && art==printedGift && !titleChanged)return;
        if(!titleChanged && printed!=null && (next.gift!=null || next.comment!=null) &&
            (next.gift==null)==(printed.gift==null) && (next.comment==null)==(printed.comment==null) &&
            ms-refreshed<200)return;
        printed=next;printedGift=art;refreshed=ms;chatHeight=0;
        if(next.gift==null && next.comment==null)return;
        Bitmap bitmap=null;
        try{
            bitmap=RoomCard.paint(next,w,h,art);
            if(bitmap==null)return;
            if(chatTexture==0)chatTexture=create(GL_TEXTURE_2D);
            glBindTexture(GL_TEXTURE_2D,chatTexture);
            GLUtils.texImage2D(GL_TEXTURE_2D,0,bitmap,0);
            chatHeight=bitmap.getHeight();
            boolean top=stripHeight>0 && shown!=null?!shown.top:next.top;
            int margin=Math.max(2,Math.min(w,h)/30);
            chatY=top?h-chatHeight-margin:margin;
        }catch(RuntimeException e){Trace.note("コメント描画をスキップ");}
        finally{if(bitmap!=null)bitmap.recycle();}
    }
    private SurfaceTexture texture;
    Surface input;
    private AtomicBoolean fresh=new AtomicBoolean();
    private boolean seen;
    private final float[] transform=new float[16],flip=new float[16];
    private final FloatBuffer quad=ByteBuffer.allocateDirect(32).order(ByteOrder.nativeOrder()).asFloatBuffer();
    private int[] content;
    private boolean useStage;
    private int card=-1;
    private final int inputW,inputH;
    StudioGL(int width,int height,int sourceW,int sourceH){
        w=width;h=height;inputW=sourceW;inputH=sourceH;
        content=Encoding.contain(inputW,inputH,w,h);
    }
    private static void verify(String op,boolean ok)throws IOException{
        if(!ok)throw new Trace.Fault(op+" に失敗  EGL=0x"+Integer.toHexString(eglGetError())+" GL=0x"+Integer.toHexString(glGetError()));
    }
    void init(Surface surface)throws Exception{
        d=eglGetDisplay(EGL_DEFAULT_DISPLAY);
        verify("eglInitialize",eglInitialize(d,new int[2],0,new int[2],0));
        int[] attrs={EGL_RED_SIZE,8,EGL_GREEN_SIZE,8,EGL_BLUE_SIZE,8,EGL_RENDERABLE_TYPE,EGL_OPENGL_ES2_BIT,EGL_SURFACE_TYPE,EGL_WINDOW_BIT,0x3142,1,EGL_NONE};
        EGLConfig[] choices=new EGLConfig[1];int[] num=new int[1];
        verify("eglChooseConfig",eglChooseConfig(d,attrs,0,choices,0,1,num,0)&&num[0]>0);config=choices[0];
        ctx=eglCreateContext(d,config,EGL_NO_CONTEXT,new int[]{EGL_CONTEXT_CLIENT_VERSION,2,EGL_NONE},0);
        verify("eglCreateContext",ctx!=EGL_NO_CONTEXT);
        output=window(surface);verify("eglCreateWindowSurface",output!=EGL_NO_SURFACE);verify("eglMakeCurrent",eglMakeCurrent(d,output,output,ctx));
        quad.put(new float[]{-1,-1,1,-1,-1,1,1,1}).position(0);
        android.opengl.Matrix.setIdentityM(flip,0);flip[5]=-1;flip[13]=1;
        external=program(true);regular=program(false);
        overlay=create(GL_TEXTURE_2D);
        resetInput(inputW,inputH);
    }
    void resetInput(int width,int height){
        if(input!=null)input.release();
        if(texture!=null)texture.release();
        if(image!=0)glDeleteTextures(1,new int[]{image},0);
        AtomicBoolean signal=new AtomicBoolean();fresh=signal;
        image=create(GLES11Ext.GL_TEXTURE_EXTERNAL_OES);
        texture=new SurfaceTexture(image);texture.setDefaultBufferSize(width,height);
        texture.setOnFrameAvailableListener(t->signal.set(true),new Handler(Looper.getMainLooper()));
        input=new Surface(texture);
    }
    private EGLSurface window(Surface s){return eglCreateWindowSurface(d,config,s,new int[]{EGL_NONE},0);}
    private int create(int target){
        int[] t=new int[1];glGenTextures(1,t,0);glBindTexture(target,t[0]);
        glTexParameteri(target,GL_TEXTURE_MIN_FILTER,GL_LINEAR);glTexParameteri(target,GL_TEXTURE_MAG_FILTER,GL_LINEAR);
        glTexParameteri(target,GL_TEXTURE_WRAP_S,GL_CLAMP_TO_EDGE);glTexParameteri(target,GL_TEXTURE_WRAP_T,GL_CLAMP_TO_EDGE);
        return t[0];
    }
    private int shader(int type,String src)throws IOException{
        int id=glCreateShader(type);glShaderSource(id,src);glCompileShader(id);
        int[] v=new int[1];glGetShaderiv(id,GL_COMPILE_STATUS,v,0);verify("glCompileShader",v[0]!=0);return id;
    }
    private int program(boolean oes)throws IOException{
        int p=glCreateProgram();
        int vs=shader(GL_VERTEX_SHADER,"attribute vec2 a; uniform mat4 uv; varying vec2 t; void main(){gl_Position=vec4(a,0.,1.);t=(uv*vec4((a+1.)*0.5,0.,1.)).xy;}");
        int fs=shader(GL_FRAGMENT_SHADER,(oes?"#extension GL_OES_EGL_image_external : require\n":"")+
            "precision mediump float; varying vec2 t; uniform "+(oes?"samplerExternalOES":"sampler2D")+" tex; void main(){gl_FragColor=texture2D(tex,t);}");
        glAttachShader(p,vs);glAttachShader(p,fs);glBindAttribLocation(p,0,"a");glLinkProgram(p);
        glDeleteShader(vs);glDeleteShader(fs);int[] v=new int[1];glGetProgramiv(p,GL_LINK_STATUS,v,0);verify("glLinkProgram",v[0]!=0);return p;
    }
    private void caption(RemoteTools.Title c){
        shown=c;stripHeight=0;
        if(c==null || c.text.isEmpty())return;
        int unit=Math.min(w,h);int pad=Math.max(8,unit/40);
        TextPaint ink=new TextPaint(Paint.ANTI_ALIAS_FLAG);ink.setTypeface(Typeface.DEFAULT_BOLD);ink.setColor(Color.WHITE);
        ink.setTextSize(unit*(c.large?.064f:.046f));
        int span=w-6*pad;
        StaticLayout l=StaticLayout.Builder.obtain(c.text,0,c.text.length(),ink,span)
            .setAlignment(Layout.Alignment.ALIGN_CENTER).setMaxLines(3).setEllipsize(TextUtils.TruncateAt.END).setIncludePad(true).build();
        stripHeight=l.getHeight()+pad*2;
        stripY=c.top?h-stripHeight-2*pad:2*pad;
        Bitmap b=Bitmap.createBitmap(w,stripHeight,Bitmap.Config.ARGB_8888);
        Canvas canvas=new Canvas(b);Paint p=new Paint(1);p.setColor(0xdd0a1019);
        canvas.drawRoundRect(pad,0,w-pad,stripHeight,pad/2f,pad/2f,p);
        p.setColor(0xffff5c42);canvas.drawRoundRect(pad,pad/2f,pad+Math.max(4,pad/3f),stripHeight-pad/2f,3,3,p);
        canvas.translate(3*pad,pad);l.draw(canvas);
        glBindTexture(GL_TEXTURE_2D,overlay);GLUtils.texImage2D(GL_TEXTURE_2D,0,b,0);b.recycle();
    }
    private void layer(int prog,int target,int tex,float[] matrix){
        glUseProgram(prog);glBindTexture(target,tex);
        glUniform1i(glGetUniformLocation(prog,"tex"),0);
        glUniformMatrix4fv(glGetUniformLocation(prog,"uv"),1,false,matrix,0);
        glEnableVertexAttribArray(0);glVertexAttribPointer(0,2,GL_FLOAT,false,0,quad);glDrawArrays(GL_TRIANGLE_STRIP,0,4);
    }
    private void draw(int width,int height){
        glClearColor(0,0,0,1);glClear(GL_COLOR_BUFFER_BIT);
        float scale=Math.min((float)width/w,(float)height/h);
        int dx=(width-Math.round(w*scale))/2,dy=(height-Math.round(h*scale))/2;
        glViewport(dx+Math.round(content[0]*scale),dy+Math.round(content[1]*scale),
            Math.round(content[2]*scale),Math.round(content[3]*scale));
        if(useStage)layer(regular,GL_TEXTURE_2D,stage,flip);
        else layer(external,GLES11Ext.GL_TEXTURE_EXTERNAL_OES,image,transform);
        if(chatHeight>0){
            glViewport(dx,dy+Math.round(chatY*scale),Math.round(w*scale),Math.round(chatHeight*scale));
            glEnable(GL_BLEND);glBlendFunc(GL_ONE,GL_ONE_MINUS_SRC_ALPHA);
            layer(regular,GL_TEXTURE_2D,chatTexture,flip);glDisable(GL_BLEND);
        }
        if(stripHeight>0){
            glViewport(dx,dy+Math.round(stripY*scale),Math.round(w*scale),Math.round(stripHeight*scale));
            glEnable(GL_BLEND);glBlendFunc(GL_ONE,GL_ONE_MINUS_SRC_ALPHA);layer(regular,GL_TEXTURE_2D,overlay,flip);glDisable(GL_BLEND);
        }
    }
    private int revision;
    private long detailsAt;
    void put(Bitmap frame){
        revision++;
        if(stage==0)stage=create(GL_TEXTURE_2D);
        glBindTexture(GL_TEXTURE_2D,stage);
        GLUtils.texImage2D(GL_TEXTURE_2D,0,frame,0);
        frame.recycle();seen=true;useStage=true;card=-1;
        content=new int[]{0,0,w,h};
    }
    void hold(int label){
        if(card!=label){put(StandbyCard.render(w,h,label));card=label;}
    }
    boolean externalFrame(int width,int height){
        if(!latchExternal())return false;
        showExternal(width,height,true);return true;
    }
    boolean latchExternal(){
        if(!fresh.getAndSet(false))return false;
        texture.updateTexImage();texture.getTransformMatrix(transform);return true;
    }
    void showExternal(int width,int height,boolean updated){
        if(updated || useStage)revision++;
        content=Encoding.contain(width,height,w,h);
        seen=true;useStage=false;card=-1;
    }
    private void drawPrivate(MirrorSession m,int width,int height){
        glClearColor(0,0,0,1);glClear(GL_COLOR_BUFFER_BIT);
        MirrorSession.Size size=m.size;
        if(!m.latched || size==null)return;
        int[] rect=Encoding.contain(size.w,size.h,width,height);
        glViewport(rect[0],rect[1],rect[2],rect[3]);
        layer(external,GLES11Ext.GL_TEXTURE_EXTERNAL_OES,image,transform);
    }
    void render(Broadcast job,long ns)throws IOException{
        int before=revision;
        if(job.desk!=null)job.desk.render(this);
        else if(fresh.getAndSet(false)){revision++;texture.updateTexImage();texture.getTransformMatrix(transform);seen=true;}
        if(job.studio!=null){
            Bitmap frame=job.studio.next();
            if(frame!=null)put(frame);
        }
        if(job.lan!=null){
            int kind=job.desk!=null?job.desk.route.live():job.mode==Broadcast.FILE?1:job.mode==Broadcast.SCREEN?2:job.mode==Broadcast.USB?5:3;
            long now=LanStats.now();
            job.lan.stats.input(kind,job.desk==null?null:job.desk.route.current(),kind!=0 && before!=revision,now);
            if(kind==3 && now>=detailsAt){
                StudioFeed feed=job.desk==null?job.studio:job.desk.activeStudio();
                if(feed!=null)job.lan.stats.studio=feed.summary();
                detailsAt=now+1000;
            }
        }
        if(!seen)return;
        RemoteTools.Title title=job.tools.title;
        boolean changed=shown!=title;
        if(changed)caption(title);
        refreshChat(job,changed);
        draw(w,h);EGLExt.eglPresentationTimeANDROID(d,output,ns);verify("eglSwapBuffers",eglSwapBuffers(d,output));
        if(job.desk!=null)job.desk.submitted();
        // The encoder already received its program frame. Only draw unapproved input
        // on the dedicated local dialog surface, never on the normal monitor.
        MirrorSession local=job.desk==null?null:job.desk.privatePreview();
        Surface next=local==null?job.preview:local.preview;
        if(next!=view){
            if(monitor!=null && monitor!=EGL_NO_SURFACE)eglDestroySurface(d,monitor);
            monitor=null;view=next;
            if(view!=null && view.isValid())try{monitor=window(view);}catch(Exception ignored){}
        }
        if(monitor!=null && monitor!=EGL_NO_SURFACE && view.isValid() && eglMakeCurrent(d,monitor,monitor,ctx)){
            int[] dim=new int[2];eglQuerySurface(d,monitor,EGL_WIDTH,dim,0);eglQuerySurface(d,monitor,EGL_HEIGHT,dim,1);
            if(local==null)draw(dim[0],dim[1]);
            else drawPrivate(local,dim[0],dim[1]);
            if(eglSwapBuffers(d,monitor) && local!=null)local.previewed(view);
            verify("eglMakeCurrent",eglMakeCurrent(d,output,output,ctx));
        }
    }
    public void close(){
        if(input!=null)input.release();
        if(texture!=null)texture.release();
        if(d==null || d==EGL_NO_DISPLAY)return;
        eglMakeCurrent(d,EGL_NO_SURFACE,EGL_NO_SURFACE,EGL_NO_CONTEXT);
        if(output!=null && output!=EGL_NO_SURFACE)eglDestroySurface(d,output);
        if(monitor!=null && monitor!=EGL_NO_SURFACE)eglDestroySurface(d,monitor);
        if(ctx!=null && ctx!=EGL_NO_CONTEXT)eglDestroyContext(d,ctx);
        eglReleaseThread();eglTerminate(d);
    }
}
