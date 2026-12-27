// SPDX-License-Identifier: GPL-3.0-only
#pragma once
#include <stdint.h>
#include <stddef.h>
#ifdef __cplusplus
extern "C" {
#endif
typedef struct AudioEngine AudioEngine;
typedef void (*PcmSink)(void *,const int16_t *,int,int,int64_t);
AudioEngine *vc_create(void);
void vc_destroy(AudioEngine *);
void vc_format(AudioEngine *,int,int);
void vc_flush(AudioEngine *);
int vc_decode(AudioEngine *,const uint8_t *,int,int,int64_t,PcmSink,void *);
#ifdef __cplusplus
}
#endif
