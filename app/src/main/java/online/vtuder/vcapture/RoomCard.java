package online.vtuder.vcapture;

import android.graphics.*;
import android.text.*;
import online.vtuder.vcapture.RoomInbox.Entry;

/** Draw only changed rows, with separate colors for a comment and a gift. */
final class RoomCard {
    static Bitmap paint(RoomInbox.Display model,int w,int h){
        if(w<96 || h<96 || (model.gift==null && model.comment==null))return null;
        int size=Math.max(10,Math.round(Math.min(w,h)*.046f));
        int pad=Math.max(3,size/2),span=w-6*pad;
        Paint pen=new Paint(Paint.ANTI_ALIAS_FLAG);
        TextPaint ink=new TextPaint(Paint.ANTI_ALIAS_FLAG);
        ink.setTextSize(size);ink.setColor(Color.WHITE);ink.setTypeface(Typeface.DEFAULT_BOLD);
        Entry[] elements={model.gift,model.comment};
        StaticLayout[] lines=new StaticLayout[2];int height=0;
        for(int i=0;i<2;i++){
            Entry e=elements[i];if(e==null)continue;
            String message=e.gift?e.amount():e.text;
            lines[i]=StaticLayout.Builder.obtain(message,0,message.length(),ink,span)
                .setTextDirection(TextDirectionHeuristics.FIRSTSTRONG_LTR)
                .setMaxLines(2).setEllipsize(TextUtils.TruncateAt.END).setIncludePad(false).build();
            height+=lines[i].getHeight()+size+3*pad;
        }
        Bitmap card=Bitmap.createBitmap(w,height,Bitmap.Config.ARGB_8888);
        Canvas c=new Canvas(card);int y=0;
        for(int i=0;i<2;i++){
            Entry e=elements[i];if(e==null)continue;
            int bottom=y+size+lines[i].getHeight()+2*pad;
            int color=e.gift?0xffffd17e:0xff88f5da;
            pen.setColor(0xe20c1421);c.drawRoundRect(pad,y,w-pad,bottom,pad,pad,pen);
            pen.setColor(color);c.drawRoundRect(pad,y+pad,pad+Math.max(2,pad/2),bottom-pad,2,2,pen);
            TextPaint label=new TextPaint(ink);label.setTextSize(size*.86f);label.setColor(color);
            String name=TextUtils.ellipsize(e.name,label,e.gift?span*.47f:span,TextUtils.TruncateAt.END).toString();
            if(e.gift)name+="　"+e.text;
            name=TextUtils.ellipsize(name,label,span,TextUtils.TruncateAt.END).toString();
            c.drawText(name,pad*3,y+pad+size*.76f,label);
            c.save();c.translate(3*pad,y+pad+size);lines[i].draw(c);c.restore();
            y=bottom+pad;
        }
        return card;
    }
}
