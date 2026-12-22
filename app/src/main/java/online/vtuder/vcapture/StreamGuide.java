package online.vtuder.vcapture;

import android.app.*;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.view.*;
import android.widget.*;
import java.util.Locale;

/** Local reading page. The examples never change the stream or touch the network. */
final class StreamGuide {
    private static final int BG=0xff101419,CARD=0xff1c2630,INK=0xfff3f6f8,
        SUB=0xffc1cdd8,MINT=0xff7ce8c7;
    private final Activity ctx;
    private final LinearLayout page;
    private final ScrollView scroll;
    private final int[] rates={8,15,24,30,60,120};
    private final TextView[] numbers=new TextView[rates.length];
    private final View[] bars=new View[rates.length];
    private final Button[] choices=new Button[3];
    private final int[] amounts={48,100,500};
    private int dp(int x){return Math.round(x*ctx.getResources().getDisplayMetrics().density);}
    private LinearLayout box(boolean row){
        LinearLayout b=new LinearLayout(ctx);b.setOrientation(row?LinearLayout.HORIZONTAL:LinearLayout.VERTICAL);
        b.setGravity(Gravity.CENTER_VERTICAL);return b;
    }
    private GradientDrawable card(int color){
        GradientDrawable d=new GradientDrawable();d.setColor(color);d.setCornerRadius(dp(10));return d;
    }
    private void add(LinearLayout parent,View v,int gap){
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.topMargin=dp(gap);parent.addView(v,p);
    }
    private TextView text(String s,int size,int color,boolean bold){
        TextView t=new TextView(ctx);t.setText(s);t.setTextSize(size);t.setTextColor(color);t.setLineSpacing(dp(3),1);
        if(bold)t.setTypeface(Typeface.DEFAULT_BOLD);return t;
    }
    private Button button(String s){
        Button b=new Button(ctx);b.setText(s);b.setAllCaps(false);b.setTextSize(14);b.setTextColor(INK);
        b.setPadding(dp(5),dp(8),dp(5),dp(8));b.setMinimumWidth(0);b.setMinWidth(0);
        b.setBackground(card(CARD));return b;
    }
    private void section(String s){
        TextView t=text(s,19,INK,true);t.setAccessibilityHeading(true);add(page,t,27);
    }
    private void body(String s){add(page,text(s,15,SUB,false),8);}
    private void tip(String title,String detail){
        LinearLayout b=box(false);b.setBackground(card(CARD));b.setPadding(dp(14),dp(12),dp(14),dp(14));
        add(b,text(title,15,MINT,true),0);add(b,text(detail,14,INK,false),5);add(page,b,12);
    }
    private void select(int chosen){
        for(int i=0;i<choices.length;i++){
            choices[i].setBackground(card(i==chosen?MINT:CARD));
            choices[i].setTextColor(i==chosen?BG:INK);choices[i].setSelected(i==chosen);
        }
        for(int i=0;i<rates.length;i++){
            double value=(double)amounts[chosen]/rates[i];
            numbers[i].setText(String.format(Locale.JAPAN,"%.2f",value));
            numbers[i].setContentDescription(String.format(Locale.JAPAN,"1枚に平均 %.2f キロビット",value));
        }
    }
    private void compare(){
        LinearLayout row=box(true);
        for(int i=0;i<choices.length;i++){
            final int pos=i;
            Button b=button(amounts[i]+" kbps");choices[i]=b;b.setOnClickListener(v->select(pos));
            LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(0,-2,1);
            if(i>0)p.leftMargin=dp(6);row.addView(b,p);
        }
        add(page,row,12);
        add(page,text("映像の枚数　　　　  1枚あたりの平均（キロビット）",12,SUB,false),15);
        for(int i=0;i<rates.length;i++){
            LinearLayout r=box(true);add(page,r,9);
            r.addView(text(rates[i]+" fps",14,INK,true),new LinearLayout.LayoutParams(0,-2,2.5f));
            LinearLayout track=box(true);track.setWeightSum(1);track.setBackground(card(CARD));
            bars[i]=new View(ctx);bars[i].setBackground(card(i==0?MINT:0xff70acdf));
            track.addView(bars[i],new LinearLayout.LayoutParams(0,-1,8f/rates[i]));
            track.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
            r.addView(track,new LinearLayout.LayoutParams(0,dp(9),4));
            numbers[i]=text("",14,INK,true);numbers[i].setGravity(Gravity.END);
            r.addView(numbers[i],new LinearLayout.LayoutParams(0,-2,2.5f));
        }
        select(1);
        body("棒の長さは8 fpsを基準にした割合です。上のボタンは計算例だけを切り替えます。120 fps は比較用です。");
    }
    static void open(Activity a){new StreamGuide(a);}
    private StreamGuide(Activity a){
        ctx=a;
        Dialog dlg=new Dialog(ctx,android.R.style.Theme_Material_NoActionBar);
        Window window=dlg.getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        LinearLayout root=box(false);root.setFitsSystemWindows(true);root.setBackgroundColor(BG);
        LinearLayout bar=box(true);bar.setPadding(dp(14),dp(8),dp(14),dp(8));add(root,bar,0);
        Button back=button("‹  戻る");back.setOnClickListener(v->dlg.dismiss());bar.addView(back);
        TextView title=text("配信設定ガイド",17,INK,true);title.setPadding(dp(14),0,0,0);bar.addView(title);
        scroll=new ScrollView(ctx);root.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
        page=box(false);page.setPadding(dp(20),dp(8),dp(20),dp(36));scroll.addView(page);
        add(page,text("V CAPTURE   /   モバイル配信",12,MINT,true),5);
        add(page,text("スマホ回線で画質を保つコツ",24,INK,true),8);
        body("雑談なら表情、作品紹介なら文字、ゲームなら動き。まず、見てほしいものを一つ決めましょう。");
        tip("迷ったらここから","360p・8 fps・映像100 kbps・音声64 kbps。カメラを固定し、顔や文字を大きく映します。動きの少ない配信向けです。");
        section("01　同じ通信量で、何枚送る？");
        body("fps は1秒に見せる画像の枚数。kbps は1秒に使うデータ量です。映像の kbps を fps で割ると、1枚に使える平均の量が分かります。");
        compare();
        tip("30 fps から 8 fps にすると","同じ100 kbpsなら、1枚に使える量は平均で3.75倍。動きは粗くなりますが、顔や文字の細部を残しやすくなります。画質が3.75倍になるという意味ではありません。");
        body("固定ビットレート（CBR）では、fpsだけを下げても毎秒の通信量はほぼ同じです。通信量を抑えるには kbps も下げます。実際の圧縮では、前の絵と同じ部分を再利用するため、各コマの大きさは違います。");
        section("02　映画とアニメのコマ数");
        tip("映画のDVDは何 fps？","映画は伝統的に毎秒24コマ。日本向けのDVDでは、映画の約23.976コマをテレビ用の29.97 fpsに合わせ、絵の一部を繰り返して見せる例があります。再生時の数字が増えても、撮影した瞬間は増えません。");
        tip("アニメは1秒に6〜8枚でも動く","『ドラえもん』のような日常の会話を思い浮かべてください。顔はそのまま、口だけ動かすこともできます。24 fps の映像で同じ絵を3コマずつ見せると毎秒8枚、4コマずつなら6枚です。");
        body("これは動きの少ない場面で使える作画の例です。作品や回ごとに枚数は違います。人物の絵が毎秒8枚でも、背景やカメラは毎秒24コマで動くことがあります。配信全体を8 fpsにすると横スクロールも段階的に見えます。");
        section("03　60・120 fps が役立つ場面");
        body("スポーツや高速ゲームの動きを追うなら、高い fps が役立ちます。元の映像、スマホ、配信先、視聴側が対応し、回線に余裕があるか確認しましょう。30 fps の動画を60 fps で送っても、同じ絵を繰り返すだけでは新しい動きは生まれません。");
        tip("雑談・歌・作品紹介","8〜15 fps から。背景をシンプルにし、顔を明るくすると、暗い部分のざらつきが減ります。歌を聴かせたいなら、映像を軽くして音声に余裕を残します。");
        tip("字幕・画面共有","小さい文字が多い画面は、見せたい場所を拡大。太めの文字と無地の背景を使い、スクロールを止めて読む時間を作ります。");
        tip("ゲーム・ダンス","まずは15〜30 fpsでテスト。動きが飛ぶなら fps を上げ、動いた瞬間に画面が崩れるなら解像度を下げます。一度に変えるのは一項目だけです。");
        section("04　スマホの上りに合わせる");
        body("配信で使うのは送る側の速度（上り）です。本番と同じ場所・時間帯で確認します。速度測定の最高値よりも、混んでいるときに安定して出る値を重視してください。");
        tip("上りが300 kbps程度","映像100＋音声64で合計164 kbps。通信処理にもデータが必要です。まず短く試し、視聴側で音切れがないか確認します。");
        tip("上りが最大128 kbps","通常の初期値では音声を足すと上限を超えます。SHOWROOM 互換モードの「さらに節約」で映像48＋音声32を試せます。画質・音質は下がり、混雑時はこの設定でも切れることがあります。");
        body("「RTMP 送信」はアプリが実際に書き込んだ量です。回線の最高速度や視聴側への到着を示す数字ではありません。自動調整は送信が詰まると映像だけを下げます。下げた上限は、次の配信前に手動で戻せます。");
        section("05　推奨スペックの読み方");
        body("配信先が指定する必須の映像形式、ビットレートの範囲、キーフレーム間隔は守ります。PC向けの高画質設定は、高速な固定回線や余裕のある機材を想定した例もあります。スマホで同じ数字を選ぶと、発熱や送信の遅れでかえって見づらくなることがあります。");
        tip("PCを買う前に、手元の端末で試す","対応形式で送れて、見せたい文字や動きが伝わり、音も途切れないなら、その用途のために推奨PCを買い足す必要はありません。長時間使う場合は、発熱や電池も確認します。");
        body("リハーサルで構図を確認したら、配信先の公開範囲を確認して短く実配信します。リハーサルでは回線を確認できません。無変換は元の動画のデータ量で送るので、低速回線ではチェックを外しましょう。");
        add(page,text("参考資料　Apple『Compressor 4 ユーザーマニュアル』、CLIP STUDIO 公式「一か月でできるアニメ制作［基礎編］」、文化庁メディア芸術カレントコンテンツ「デジタル・アニメーションの過去・現在・未来」第9回",12,SUB,false),24);
        Button close=button("設定に戻る");close.setOnClickListener(v->dlg.dismiss());add(page,close,22);
        dlg.setContentView(root);dlg.show();window.setLayout(-1,-1);
    }
}
