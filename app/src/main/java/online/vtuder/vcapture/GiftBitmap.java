package online.vtuder.vcapture;

import android.graphics.*;

final class GiftBitmap {
    static Bitmap decode(byte[] bytes){
        if(bytes==null)return bouquet();
        BitmapFactory.Options opt=new BitmapFactory.Options();
        opt.inJustDecodeBounds=true;
        BitmapFactory.decodeByteArray(bytes,0,bytes.length,opt);
        if(opt.outWidth<=0 || opt.outHeight<=0 || opt.outWidth>2048 || opt.outHeight>2048)return null;
        opt.inJustDecodeBounds=false;
        opt.inSampleSize=1;
        while(Math.max(opt.outWidth,opt.outHeight)>128*opt.inSampleSize)opt.inSampleSize*=2;
        return BitmapFactory.decodeByteArray(bytes,0,bytes.length,opt);
    }
    /** Offline illustration for the existing rehearsal gift. */
    private static Bitmap bouquet(){
        Bitmap b=Bitmap.createBitmap(96,96,Bitmap.Config.ARGB_8888);
        Canvas c=new Canvas(b);
        Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(0xff64caaa);p.setStrokeWidth(6);
        for(int x:new int[]{25,48,71})c.drawLine(x,34,48,86,p);
        Path paper=new Path();paper.moveTo(12,41);paper.lineTo(84,41);paper.lineTo(48,94);paper.close();
        p.setColor(0xffffd585);c.drawPath(paper,p);
        for(int x:new int[]{25,71,48}){
            int y=x==48?23:37;
            p.setColor(x==48?0xffff5184:0xffff9cb5);
            for(int i=0;i<5;i++){
                double angle=i*Math.PI*2/5;
                c.drawCircle(x+(float)Math.sin(angle)*12,y-(float)Math.cos(angle)*12,10,p);
            }
            p.setColor(0xffffec95);c.drawCircle(x,y,8,p);
        }
        p.setColor(0xffe84669);c.drawRoundRect(32,66,64,75,4,4,p);
        return b;
    }
}
