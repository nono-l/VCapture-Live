package online.vtuder.vcapture;

import android.graphics.*;

final class StandbyCard {
    static final String[] LABELS={"配信者準備中","まもなく開始","休憩中","少々お待ちください"};
    static Bitmap render(int w,int h,int choice){
        Bitmap b=Bitmap.createBitmap(w,h,Bitmap.Config.ARGB_8888);
        Canvas c=new Canvas(b);
        Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);
        float u=Math.min(w,h),x=w/2f,y=h/2f;
        p.setShader(new LinearGradient(0,0,w,h,new int[]{0xff14182c,0xff24203e,0xff431d39},null,Shader.TileMode.CLAMP));
        c.drawRect(0,0,w,h,p);p.setShader(null);
        p.setStrokeWidth(u*.003f);p.setStyle(Paint.Style.STROKE);
        for(int i=0;i<6;i++){
            p.setColor(0x22f67c90);c.drawCircle(w,-.09f*u,u*(.35f+.06f*i),p);
            p.setColor(0x1b80e6dc);c.drawCircle(0,h+.09f*u,u*(.35f+.06f*i),p);
        }
        p.setStyle(Paint.Style.FILL);
        for(int k=-4;k<=4;k++){
            float a=u*(.012f+.036f*(1-Math.abs(k)/5f)*(.72f+.28f*(k%2)));
            float cx=x+k*.026f*u,cy=y-.14f*u;
            p.setColor(k<0?0xff7beace:0xffff7869);
            c.drawRoundRect(cx-u*.008f,cy-a,cx+u*.008f,cy+a,u*.008f,u*.008f,p);
        }
        p.setTextAlign(Paint.Align.CENTER);p.setTypeface(Typeface.DEFAULT_BOLD);
        String title=LABELS[choice];p.setColor(Color.WHITE);p.setTextSize(.116f*u);
        p.setTextSize(p.getTextSize()*Math.min(1f,w*.84f/p.measureText(title)));
        c.drawText(title,x,y-(p.ascent()+p.descent())/2,p);
        p.setTextSize(.038f*u);p.setLetterSpacing(.16f);p.setColor(0xfff2bfba);
        c.drawText("PLEASE STAND BY",x,y+.147f*u,p);
        return b;
    }
}
