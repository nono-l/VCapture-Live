// SPDX-License-Identifier: GPL-3.0-only
// V Capture Live. Synchronous, per-session FFmpeg decode. No local audio device.
#include "program_audio.h"
#include <cmath>
#include <cstring>
#include <mutex>
#include <optional>
#include <vector>
#include <new>
extern "C" {
#include <libavcodec/avcodec.h>
#include <libavutil/mem.h>
#include <libavutil/common.h>
}
#include "vc_codec_config.h"

struct AudioEngine {
    std::mutex lock;
    AVCodecContext *codec=nullptr;
    AVPacket *packet=av_packet_alloc();
    AVFrame *frame=av_frame_alloc();
    int type=0;
    int lengths[9]={0,0,352,0,1024,0,0,0,480};
    std::vector<int16_t> pcm;
    ~AudioEngine(){reset();av_frame_free(&frame);av_packet_free(&packet);}
    void reset(){avcodec_free_context(&codec);type=0;}
    bool setup(int ct){
        if(!packet || !frame || ct<=0 || ct>8 || !lengths[ct])return false;
        if(type==ct && codec)return true;
        reset();
        const auto c=codecConfig(ct,lengths[ct],44100,2);
        if(!c)return false;
        auto impl=avcodec_find_decoder(c->ffmpegId);
        if(!impl || !(codec=avcodec_alloc_context3(impl)))return false;
        codec->extradata=(uint8_t *)av_mallocz(c->csdLen+AV_INPUT_BUFFER_PADDING_SIZE);
        if(!codec->extradata){reset();return false;}
        memcpy(codec->extradata,c->csd,c->csdLen);
        codec->extradata_size=(int)c->csdLen;
        codec->sample_rate=44100;
        av_channel_layout_default(&codec->ch_layout,2);
        codec->thread_count=1;
        if(avcodec_open2(codec,impl,nullptr)<0){reset();return false;}
        type=ct;return true;
    }
    bool unpack(){
        const int channels=frame->ch_layout.nb_channels;
        const int n=frame->nb_samples;
        if(n<=0 || n>8192 || channels<1 || channels>2 || frame->sample_rate<8000 || frame->sample_rate>96000)return false;
        if(frame->format!=AV_SAMPLE_FMT_S16P && frame->format!=AV_SAMPLE_FMT_FLTP)return false;
        pcm.resize(n*2);
        for(int c=0;c<2;c++){
            auto p=frame->data[c%channels];
            if(!p)return false;
            if(frame->format==AV_SAMPLE_FMT_S16P){
                for(int i=0;i<n;i++)pcm[2*i+c]=((const int16_t*)p)[i];
            }else{
                for(int i=0;i<n;i++)pcm[2*i+c]=av_clip_int16(lrintf(((const float*)p)[i]*32768.f));
            }
        }
        return true;
    }
};
AudioEngine *vc_create(){return new(std::nothrow) AudioEngine();}
void vc_destroy(AudioEngine *e){delete e;}
void vc_format(AudioEngine *e,int ct,int frames){
    if(!e || !(ct==2 || ct==4 || ct==8))return;
    std::lock_guard<std::mutex> guard(e->lock);
    if((ct==2 && frames>0 && frames<=4096) || (ct==4 && (frames==960 || frames==1024)) ||
       (ct==8 && (frames==480 || frames==512)))e->lengths[ct]=frames;
    e->reset();
}
void vc_flush(AudioEngine *e){
    if(!e)return;
    std::lock_guard<std::mutex> guard(e->lock);
    e->reset();
}
int vc_decode(AudioEngine *e,const uint8_t *data,int len,int ct,int64_t pts,PcmSink sink,void *opaque){
    if(!e || !data || len<=0 || len>65536 || !sink)return -1;
    std::lock_guard<std::mutex> guard(e->lock);
    if(!e->setup(ct))return -1;
    if(av_new_packet(e->packet,len)<0)return -1;
    memcpy(e->packet->data,data,len);
    int result=avcodec_send_packet(e->codec,e->packet);
    av_packet_unref(e->packet);
    if(result<0)return -1;
    int delivered=0;
    while((result=avcodec_receive_frame(e->codec,e->frame))==0){
        if(!e->unpack()){av_frame_unref(e->frame);return -1;}
        const int rate=e->frame->sample_rate,n=e->frame->nb_samples;
        sink(opaque,e->pcm.data(),n*2,rate,pts);
        if(pts>0 && pts<INT64_MAX-2000000000LL)pts+=(int64_t)n*1000000000/rate;
        delivered+=n;
        av_frame_unref(e->frame);
    }
    return result==AVERROR(EAGAIN)?delivered:-1;
}
