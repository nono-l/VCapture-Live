// Host test only. libfdk-aac generates synthetic packets and is not linked into the APK.
#include <fdk-aac/aacenc_lib.h>
#include "program_audio.h"
#include <cstdio>
#include <cassert>
#include <cmath>
#include <vector>
static int size;
static long count;
static void sink(void *opaque,const int16_t *pcm,int n,int rate,int64_t pts){
    assert(rate==44100 && n==size*2 && pts>0);count+=n/2;
    assert((int)fwrite(pcm,sizeof(int16_t),n,(FILE*)opaque)==n);
}
static void test(AudioEngine *decoder,int type,int spf,const char *path){
    HANDLE_AACENCODER h=nullptr;
    assert(aacEncOpen(&h,0,2)==AACENC_OK);
    auto param=[&](AACENC_PARAM p,unsigned n){assert(aacEncoder_SetParam(h,p,n)==AACENC_OK);};
    param(AACENC_AOT,type==8?39:2);param(AACENC_SAMPLERATE,44100);
    param(AACENC_CHANNELMODE,MODE_2);param(AACENC_BITRATE,128000);
    if(type==8){param(AACENC_SBR_MODE,0);param(AACENC_GRANULE_LENGTH,spf);}
    param(AACENC_TRANSMUX,TT_MP4_RAW);
    assert(aacEncEncode(h,nullptr,nullptr,nullptr,nullptr)==AACENC_OK);
    AACENC_InfoStruct meta={};assert(aacEncInfo(h,&meta)==AACENC_OK);
    assert((int)meta.frameLength==spf);size=spf;count=0;
    FILE *fp=fopen(path,"wb");assert(fp);
    vc_format(decoder,type,spf);
    for(int i=0;i<180;i++){
        int16_t pcm[2048];unsigned char packet[8192];
        for(int j=0;j<spf;j++){
            double t=(i*spf+j)*2*M_PI/44100;
            pcm[j*2]=lrint(8200*sin(550*t));
            pcm[j*2+1]=lrint(6900*sin(880*t));
        }
        void *source=pcm,*dest=packet;
        int nb=spf*4,cap=sizeof(packet),in=IN_AUDIO_DATA,out=OUT_BITSTREAM_DATA,si=2,so=1;
        AACENC_BufDesc a={1,&source,&in,&nb,&si},b={1,&dest,&out,&cap,&so};
        AACENC_InArgs ia={};ia.numInSamples=spf*2;AACENC_OutArgs oa={};
        assert(aacEncEncode(h,&a,&b,&ia,&oa)==AACENC_OK);
        if(oa.numOutBytes>0)assert(vc_decode(decoder,packet,oa.numOutBytes,type,1000000000LL+i*spf*1000000000LL/44100,sink,fp)>=0);
    }
    assert(count>spf*170);
    printf("PASS %s %d frames/packet, %ld stereo frames decoded\n",type==8?"AAC-ELD":"AAC-LC",spf,count);
    fclose(fp);aacEncClose(&h);vc_flush(decoder);
}
int main(){
    auto e=vc_create();assert(e);
    test(e,8,480,"eld.pcm");test(e,8,512,"eld512.pcm");test(e,4,1024,"lc.pcm");
    FILE *in=fopen("alac.bin","rb"),*out=fopen("alac.pcm","wb");assert(in&&out);
    size=4096;count=0;vc_format(e,2,size);
    int n;
    while(fread(&n,4,1,in)==1){
        assert(n>0 && n<65536);
        std::vector<uint8_t> data(n);assert((int)fread(data.data(),1,n,in)==n);
        assert(vc_decode(e,data.data(),n,2,1000000000LL,sink,out)==size);
    }
    assert(count>=40960);fclose(in);fclose(out);vc_destroy(e);
    printf("PASS ALAC %ld stereo frames decoded\n",count);
}
