// SPDX-License-Identifier: GPL-3.0-only
// Adapted for V Capture Live on 2026-12-27.
package online.vtuder.vcapture;
final class StreamMath {
    static boolean canStart(byte[] data,boolean hevc){
        for(int i=2;i<data.length-1;i++){
            if(data[i]!=1||data[i-1]!=0||data[i-2]!=0)continue;
            int k=data[i+1]&255;
            if(hevc){
                k=(k>>1)&63;
                if(k==19||k==20||k==21||k==32||k==33)return true;
            }else if((k&31)==5||(k&31)==7)return true;
        }
        return false;
    }
    static float gain(float db){
        return db<=-144?0:Math.min(1f,(float)Math.pow(10,db/20.0));
    }
    static float[] fit(int viewW,int viewH,int w,int h){
        float ratio=((float)w/h)/((float)viewW/viewH);
        return new float[]{Math.min(1f,ratio),Math.min(1f,1f/ratio)};
    }
}
