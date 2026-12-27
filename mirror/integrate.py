"""Prepare the unmodified 0.0.36 extraction once. Keep upstream archives pristine."""
from pathlib import Path
import shutil,subprocess
base=Path(__file__).resolve().parent
cpp=base/'build/native-src/app/src/main/cpp'
def edit(file,*edits):
 p=cpp/file
 s=p.read_text()
 for before,after in edits:
  assert before in s, before
  s=s.replace(before,after)
 p.write_text(s)
for patch in sorted((cpp/'patches/UxPlay').glob('*.patch')):
 subprocess.run(['git','apply','--unidiff-zero',str(patch)],cwd=cpp/'third_party/UxPlay',check=True)
src=(cpp/'audio_decoder.h').read_text()
config=src[src.index('// 24-byte ALAC'):src.index('// AMediaCodec decoder')]
(cpp/'vc_codec_config.h').write_text('// From android-airplay-server v0.0.36 audio_decoder.h\nstatic constexpr int CT_ALAC=2, CT_AAC_LC=4, CT_AAC_ELD=8;\n'+config)
p=cpp/'CMakeLists.txt'
s=p.read_text()
s=s[:s.index('# ---------- OpenSSL')]+'''
# Link the supplied per-ABI OpenSSL. Only the audio path is replaced.
add_library(crypto SHARED IMPORTED)
set_target_properties(crypto PROPERTIES IMPORTED_LOCATION "${VCM}/../app/src/main/jniLibs/${ANDROID_ABI}/libcrypto.so"
    INTERFACE_INCLUDE_DIRECTORIES "${VCM}/build/ssl-${ANDROID_ABI}/include")
set(F "${VCM}/build/ff-${ANDROID_ABI}/install")
include_directories("${F}/include" "${VCM}")
'''+s[s.index('# ---------- libplist'):]
s=s.replace('${CMAKE_CURRENT_SOURCE_DIR}/audio_engine.cpp','${VCM}/program_audio.cpp').replace('add_dependencies(airplay_native ffmpeg_ep)','')
s=s.replace('    oboe::oboe','').replace('    ffmpeg::avcodec','    "${F}/lib/libavcodec.a" "${F}/lib/libavutil.a" atomic')
p.write_text(s)
header=('#include "audio_engine.h"','#include "program_audio.h"')
edit('native_bridge.cpp',header,('audio_engine_create(ctx->log, 44100, 2)','vc_create()'),('audio_engine_destroy(engine)','vc_destroy(engine)'))
p=cpp/'native_bridge.cpp'
s=p.read_text()
p.write_text(s[:s.rindex('extern "C"',0,s.index('NativeBridge_nativeSetDefaultStreamValues'))])
edit('android_raop_callbacks.h',header,('jmethodID on_audio_format;', 'jmethodID on_audio_format, on_pcm;'))
edit('android_raop_callbacks.c',header,('    ctx->on_audio_format =','''    ctx->on_pcm = (*env)->GetMethodID(env, cls, "onMirrorPcm", "([SIJ)V");
    ctx->on_audio_format ='''),('static void _audio_process(','''static void _send_pcm(void *opaque,const int16_t *pcm,int count,int rate,int64_t pts) {
    android_callback_ctx_t *ctx=(android_callback_ctx_t *)opaque;
    JNIEnv *env=_get_env(ctx);
    if (!env) return;
    jshortArray samples=NULL;
    if (count>0) {
        samples=(*env)->NewShortArray(env,count);
        if (!samples) return;
        (*env)->SetShortArrayRegion(env,samples,0,count,pcm);
    }
    (*env)->CallVoidMethod(env,ctx->callback_obj,ctx->on_pcm,samples,(jint)rate,(jlong)pts);
    if (samples) (*env)->DeleteLocalRef(env,samples);
}
static void _audio_process('''),('audio_engine_decode(ctx->audio_engine,', 'if (vc_decode(ctx->audio_engine,'),('(int64_t)data->ntp_time_local);','(int64_t)data->ntp_time_local,_send_pcm,ctx)<0) _send_pcm(ctx,NULL,0,0,0);'),
('    (*env)->CallVoidMethod(env, ctx->callback_obj, ctx->on_audio_format,','''    vc_format(ctx->audio_engine,*ct,*spf);
    (*env)->CallVoidMethod(env, ctx->callback_obj, ctx->on_audio_format,'''),
('static void _audio_flush(void *cls) { LOGI("audio_flush"); }','''static void _audio_flush(void *cls) {
    android_callback_ctx_t *ctx=(android_callback_ctx_t*)cls;
    vc_flush(ctx->audio_engine);
    _send_pcm(ctx,NULL,0,-1,0);
}'''))
