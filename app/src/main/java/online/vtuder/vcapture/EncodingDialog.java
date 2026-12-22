package online.vtuder.vcapture;

import android.app.*;
import android.media.MediaCodecInfo;
import android.text.InputType;
import android.view.*;
import android.widget.*;
import java.util.*;

final class EncodingDialog {
    interface Applied {void apply(Encoding settings);}
    private final Activity ctx;
    private final LinearLayout form;
    private final boolean live,copy;
    private final List<MediaCodecInfo> codecs;
    private final Spinner edge,fps,mode,gop,profile,codec,aac;
    private final EditText bitrate;
    private final TextView issue;
    private TextView estimate;
    private void help(String text){
        TextView v=label(text,13,0xffc3cddd);
        v.setPadding(0,dp(2),0,dp(8));v.setLineSpacing(dp(2),1f);
    }
    private void refresh(){
        if(estimate==null)return;
        int i=aac.getSelectedItemPosition();
        if(i<0)return;
        int sound=Encoding.SOUND[i];
        if(copy){estimate.setText("音声 "+sound+" kbps に元動画の映像分が加わります。");return;}
        String b=bitrate.getText().toString().trim();
        try{
            int k=Integer.parseInt(b);
            if(k<48 || k>50000)throw new NumberFormatException();
            estimate.setText(Encoding.estimate(k,sound));
        }catch(NumberFormatException ignored){estimate.setText("映像は 48 ～ 50000 kbps で入力します。");}
    }
    private final Encoding original;
    private int dp(int n){return Math.round(ctx.getResources().getDisplayMetrics().density*n);}
    private TextView label(String s,int size,int color){
        TextView v=new TextView(ctx);v.setText(s);v.setTextColor(color);v.setTextSize(size);
        v.setPadding(0,dp(12),0,dp(4));form.addView(v,-1,-2);return v;
    }
    private String[] strings(int[] numbers,String unit){
        String[] labels=new String[numbers.length];
        for(int i=0;i<numbers.length;i++)labels[i]=numbers[i]+unit;return labels;
    }
    private Spinner choose(String title,String[] options,boolean enabled){
        label(title,13,0xffa9bac6);Spinner s=new Spinner(ctx,Spinner.MODE_DIALOG);
        s.setPrompt(title);s.setEnabled(enabled);
        ArrayAdapter<String> a=new ArrayAdapter<>(ctx,android.R.layout.simple_spinner_item,options);
        a.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);s.setAdapter(a);
        form.addView(s,-1,dp(48));return s;
    }
    private static void set(Spinner s,int[] choices,int value){
        for(int i=0;i<choices.length;i++)if(choices[i]==value)s.setSelection(i);
    }
    private void load(Encoding e){
        set(edge,Encoding.EDGES,e.edge);set(fps,Encoding.RATES,e.fps);
        bitrate.setText(String.valueOf(e.kbps));mode.setSelection(e.mode);
        set(gop,Encoding.GOP,e.interval);profile.setSelection(e.profile);
        codec.setSelection(0);
        for(int i=0;i<codecs.size();i++)if(codecs.get(i).getName().equals(e.codec))codec.setSelection(i+1);
        if(live)set(aac,Encoding.SOUND,e.aac);
        issue.setText("");
    }
    private Encoding values(){
        int audio=live?Encoding.SOUND[aac.getSelectedItemPosition()]:original.aac;
        if(copy)return new Encoding(original.edge,original.fps,original.kbps,audio,original.interval,original.mode,original.profile,original.codec);
        String b=bitrate.getText().toString().trim();
        if(b.isEmpty()||b.length()>5)throw new IllegalArgumentException("映像ビットレートは 48 ～ 50000 kbps です");
        int index=codec.getSelectedItemPosition();
        Encoding e=new Encoding(Encoding.EDGES[edge.getSelectedItemPosition()],Encoding.RATES[fps.getSelectedItemPosition()],
            Integer.parseInt(b),audio,Encoding.GOP[gop.getSelectedItemPosition()],mode.getSelectedItemPosition(),profile.getSelectedItemPosition(),
            index==0?"":codecs.get(index-1).getName());
        String error="H.264 エンコーダーがありません";
        for(MediaCodecInfo info:codecs){
            if(!e.codec.isEmpty() && !info.getName().equals(e.codec))continue;
            error=EncoderSetup.reason(info,e,0,0,e.fps);if(error==null)return e;
        }
        throw new IllegalArgumentException(error+"。設定を変更してください。");
    }
    EncodingDialog(Activity activity,boolean streaming,boolean passthrough,Applied onApply){
        ctx=activity;live=streaming;copy=passthrough;
        original=EncoderSetup.read(ctx,live);codecs=EncoderSetup.available();
        ScrollView scroll=new ScrollView(ctx);form=new LinearLayout(ctx);form.setOrientation(LinearLayout.VERTICAL);
        form.setPadding(dp(22),0,dp(22),dp(12));scroll.addView(form);
        Button guide=new Button(ctx);guide.setText("配信設定ガイド　／　fps を比べる　›");guide.setAllCaps(false);
        guide.setOnClickListener(v->StreamGuide.open(ctx));form.addView(guide,-1,-2);
        label(copy?"「映像を再圧縮しない」がオンのため、音声のみ変更できます。映像を指定するにはチェックを外してください。":
            live?"映像は H.264 / AVC。初期値は 100 kbps・8 fps。音声と通信の分が別にかかります。":"映像は H.264 / AVC、音声は PCM。解像度と fps は USB 入力の対応範囲で選択します。",14,0xff7beace);
        if(live)aac=choose("音声   /   AAC-LC",strings(Encoding.SOUND," kbps"),true);else aac=null;
        if(live)help("音の細かさを決めます。32 は通信量を抑えたいとき、64 は会話、128 以上は音楽の目安です。上げるほど通信量も増えます。");
        edge=choose(live?"出力解像度（16:9 換算）":"USB 入力の優先解像度",strings(Encoding.EDGES,"p"),!copy);
        help((live?"360p は低速回線向け。720p や 1080p は小さな文字を見せたいときに使います。":"入力機器に希望する大きさです。720p より 1080p の方が細かく映せますが、端末の負荷も増えます。")+
            " 同じビットレートで大きくしすぎると映像が崩れやすくなります。");
        fps=choose("フレームレート",strings(Encoding.RATES," fps"),!copy);
        help("1秒間の画像の枚数です。8 は静かな場面、30 は普段の動画、60 は素早い動き向け。上げると滑らかになりますが、同じ通信量では1枚に使えるデータが減ります。");
        label("映像ビットレート   /   48 ～ 50000 kbps",13,0xffa9bac6);
        bitrate=new EditText(ctx);bitrate.setInputType(InputType.TYPE_CLASS_NUMBER);bitrate.setSingleLine();
        bitrate.setSelectAllOnFocus(true);bitrate.setEnabled(!copy);form.addView(bitrate,-1,dp(50));
        help(live?"1秒に送る映像のデータ量です。100 は低速回線向け。上げると動く場面も鮮明になりますが、上り速度を超えると遅延や切断につながります。":
            "1秒に保存する映像のデータ量です。大きいほど細部を残せますが、ファイルも大きくなります。4000 なら映像だけで1分約30 MBです。");
        if(live){
            estimate=label("",14,0xff7beace);
            bitrate.addTextChangedListener(new android.text.TextWatcher(){
                public void beforeTextChanged(CharSequence s,int start,int count,int after){}
                public void onTextChanged(CharSequence s,int start,int before,int count){refresh();}
                public void afterTextChanged(android.text.Editable e){}
            });
            aac.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){
                public void onItemSelected(AdapterView<?> parent,View v,int pos,long id){refresh();}
                public void onNothingSelected(AdapterView<?> parent){}
            });
        }
        mode=choose("ビットレート制御",new String[]{"自動","CBR　固定","VBR　可変"},!copy);
        help("CBR はデータ量を一定に近づけるので配信向き。VBR は動きに応じて増減するので録画向きです。自動は端末に任せます。");
        gop=choose("キーフレーム間隔",strings(Encoding.GOP," 秒"),!copy);
        help(live?"途中から映像を表示するための基準になる画像の間隔です。短いと参加時の待ち時間が減り、長いと圧縮しやすくなります。迷ったら2秒。":
            "再生を始められる基準画像の間隔です。短いと頭出ししやすく、長いと圧縮しやすくなります。編集するなら1秒が目安です。");
        profile=choose("H.264 プロファイル",new String[]{"自動","Baseline","Main","High"},!copy);
        help("Baseline は古い機器との互換性重視、Main は標準的な選択、High は圧縮効率重視です。再生できないときは自動か Baseline を試します。");
        String[] names=new String[codecs.size()+1];names[0]="自動選択";
        for(int i=0;i<codecs.size();i++)names[i+1]=EncoderSetup.label(codecs.get(i));
        codec=choose("映像エンコーダー",names,!copy);
        help("まずは自動選択。HW は専用回路で電池を節約しやすく、SW は CPU を使うため熱くなりやすい方式です。起動に失敗したら別の候補を試します。");
        issue=label("",14,0xffff997f);load(original);refresh();
        AlertDialog dlg=new AlertDialog.Builder(ctx).setTitle(live?"配信エンコード設定":"録画エンコード設定")
            .setView(scroll).setNeutralButton("初期値",null).setNegativeButton("戻る",null).setPositiveButton("保存",null).show();
        dlg.getButton(-3).setOnClickListener(v->{if(copy)set(aac,Encoding.SOUND,Encoding.defaults(true).aac);else load(Encoding.defaults(live));scroll.scrollTo(0,0);});
        dlg.getButton(-1).setOnClickListener(v->{
            try{
                Encoding settings=values();EncoderSetup.save(ctx,live,settings);dlg.dismiss();onApply.apply(settings);
            }catch(IllegalArgumentException ex){
                issue.setText(ex.getMessage());Toast.makeText(ctx,ex.getMessage(),Toast.LENGTH_LONG).show();
                scroll.post(()->scroll.fullScroll(View.FOCUS_DOWN));
            }
        });
    }
}
