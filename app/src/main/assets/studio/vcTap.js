// V Capture Live: copies the editor's main mix on the audio thread.
// Sends 2048 stereo frames (8192 bytes, 16-bit little-endian) per message.
class VcTap extends AudioWorkletProcessor {
  constructor(){
    super();
    this.on=false;this.n=0;this.buf=new Int16Array(4096);
    this.port.onmessage=e=>{this.on=!!e.data;this.n=0;};
  }
  process(inputs){
    if(!this.on) return true;
    const input=inputs[0]||[];
    const l=input[0], r=input[1]||l;
    const len=l?l.length:128;
    for(let i=0;i<len;i++){
      const a=l?l[i]:0, b=r?r[i]:0;
      this.buf[this.n*2]=a>=1?32767:a<=-1?-32768:Math.round(a*32767);
      this.buf[this.n*2+1]=b>=1?32767:b<=-1?-32768:Math.round(b*32767);
      if(++this.n===2048){
        this.port.postMessage(this.buf.buffer,[this.buf.buffer]);
        this.buf=new Int16Array(4096);this.n=0;
      }
    }
    return true;
  }
}
registerProcessor('vc-tap',VcTap);
