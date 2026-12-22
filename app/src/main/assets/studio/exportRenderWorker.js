// src/zipEntries.js?ver=8.1.1
var CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

// src/nocturneCore.js?ver=8.1.1
function createNocturneCore() {
  "use strict";
  const clamp = (n, l, h) => Math.max(l, Math.min(h, n));
  function upper(arr, time, key = "t") {
    let l = 0, h = arr.length;
    while (l < h) {
      let i = l + h >>> 1;
      if (arr[i][key] <= time) l = i + 1;
      else h = i;
    }
    return l;
  }
  const lastAt = (arr, t) => arr[Math.max(0, upper(arr, t) - 1)];
  function readMidi(bytes, filename) {
    let b = new DataView(bytes), i = 0, end = b.byteLength;
    const bad = () => {
      throw Error("MIDI\u306E\u30C7\u30FC\u30BF\u304C\u58CA\u308C\u3066\u3044\u308B\u304B\u3001\u5BFE\u5FDC\u3057\u3066\u3044\u306A\u3044\u5F62\u5F0F\u3067\u3059\u3002");
    };
    function get(n) {
      if (i + n > end) bad();
      let v = new Uint8Array(bytes, i, n);
      i += n;
      return v;
    }
    function u() {
      if (i >= end) bad();
      return b.getUint8(i++);
    }
    const word = () => u() * 256 + u(), int = () => word() * 65536 + word(), tag = () => String.fromCharCode(...get(4));
    function vl() {
      let v = 0;
      for (let k = 0; k < 4; k++) {
        let a = u();
        v = v * 128 + (a & 127);
        if (a < 128) return v;
      }
      bad();
    }
    const decode = (a) => {
      let s;
      try {
        s = new TextDecoder("utf-8", { fatal: true }).decode(a);
      } catch {
        s = new TextDecoder("shift_jis").decode(a);
      }
      return s.replace(/[\0-\x1f]/g, " ").trim().slice(0, 160);
    };
    if (tag() != "MThd") bad();
    let len = int(), fmt = word(), count = word(), ppq = word();
    if (fmt > 1 || !count || !ppq || len < 6) bad();
    get(len - 6);
    let events = [], names = [], stop = 0;
    for (let tr = 0; tr < count; tr++) {
      end = b.byteLength;
      if (tag() != "MTrk") bad();
      let n = int();
      end = i + n;
      if (end > b.byteLength) bad();
      let tick2 = 0, prev = 0;
      while (i < end) {
        tick2 += vl();
        let s = u();
        if (s < 128) {
          if (!prev) bad();
          s = prev;
          i--;
        }
        if (s === 255) {
          let type = u(), buf = get(vl());
          if (type === 47) break;
          if (type === 3 && !names[tr]) names[tr] = decode(buf);
          if ([81, 88, 89, 6].includes(type)) events.push({ tick: tick2, type, buf });
          continue;
        }
        if (s === 240 || s === 247) {
          get(vl());
          prev = 0;
          continue;
        }
        if (s >= 240) bad();
        prev = s;
        let op = s >> 4, ch = s & 15, a = u(), v = op === 12 || op === 13 ? 0 : u();
        if (a > 127 || v > 127) bad();
        events.push({ tick: tick2, ch, op, a, v, tr });
        if (events.length > 18e5) throw Error("MIDI\u30A4\u30D9\u30F3\u30C8\u304C\u591A\u3059\u304E\u307E\u3059\u3002");
      }
      stop = Math.max(tick2, stop);
      i = end;
    }
    events.sort((a, b2) => a.tick - b2.tick);
    const notes = [], tempo = [{ t: 0, v: 120 }], meter = [{ t: 0, v: "4 / 4" }], keys = [{ t: 0, v: "" }], marks = [];
    let tick = 0, t = 0, us = 5e5;
    const smpte = ppq >> 15, rate = 256 - (ppq >> 8) === 29 ? 29.97 : 256 - (ppq >> 8);
    const delta = (d) => smpte ? d / (rate * (ppq & 255)) : d * us / (ppq * 1e6);
    const channels = Array.from({ length: 16 }, () => ({ p: 0, pedal: false, held: [], on: /* @__PURE__ */ new Map(), bend: [{ t: 0, v: 0 }], pan: [{ t: 0, v: 64 }], gain: [{ t: 0, v: 100 }], expr: [{ t: 0, v: 127 }], range: 2, rpn1: 127, rpn2: 127 }));
    function endNote(x) {
      x.end = Math.max(x.t + 0.025, t);
    }
    function off(c, k, force = false) {
      let q = c.on.get(k);
      if (!q?.length) return;
      let x = q.shift();
      if (!force && c.pedal) c.held.push(x);
      else endNote(x);
    }
    function release(c) {
      c.held.forEach(endNote);
      c.held = [];
      c.pedal = false;
    }
    for (let e of events) {
      t += delta(e.tick - tick);
      tick = e.tick;
      let { type, buf, ch, op, a, v, tr } = e;
      if (type) {
        if (type === 81 && buf.length === 3) {
          us = buf[0] << 16 | buf[1] << 8 | buf[2] || 5e5;
          tempo.push({ t, v: 6e7 / us });
        }
        if (type === 88 && buf.length >= 2) meter.push({ t, v: buf[0] + " / " + 2 ** Math.min(7, buf[1]) });
        if (type === 89 && buf.length >= 2) {
          let k = (buf[0] << 24 >> 24) + 7;
          let name = (buf[1] ? "A\u266D E\u266D B\u266D F C G D A E B F\u266F C\u266F G\u266F D\u266F A\u266F" : "C\u266D G\u266D D\u266D A\u266D E\u266D B\u266D F C G D A E B F\u266F C\u266F").split(" ")[k];
          if (name) keys.push({ t, v: name + (buf[1] ? " minor" : " major") });
        }
        if (type === 6 && buf.length) marks.push({ t, v: decode(buf) });
        continue;
      }
      let c = channels[ch];
      if (op === 12) c.p = a;
      if (op === 14) c.bend.push({ t, v: (v * 128 + a - 8192) * c.range * 100 / 8192 });
      if (op === 11) {
        if (a === 64) {
          if (v >= 64) c.pedal = true;
          else release(c);
        }
        if (a === 7) c.gain.push({ t, v });
        if (a === 10) c.pan.push({ t, v });
        if (a === 11) c.expr.push({ t, v });
        if (a === 101) c.rpn1 = v;
        if (a === 100) c.rpn2 = v;
        if (a === 6 && !c.rpn1 && !c.rpn2) c.range = v;
        if (a === 120 || a === 123) {
          release(c);
          for (let [k, q] of c.on) while (q.length) off(c, k, true);
        }
        if (a === 121) {
          release(c);
          c.bend.push({ t, v: 0 });
          c.expr.push({ t, v: 127 });
          c.pan.push({ t, v: 64 });
        }
      }
      if (op === 8 || op === 9 && !v) off(c, a);
      if (op === 9 && v) {
        let p = c.p, group = ch === 9 ? 7 : p === 47 || p === 14 || p >= 112 && p < 120 ? 6 : p < 24 ? 1 : p < 32 ? 5 : p < 40 ? 2 : p < 56 ? 3 : p < 64 ? 0 : 4;
        let x = { t, p, ch, k: a, v, group, tr };
        if (!c.on.has(a)) c.on.set(a, []);
        c.on.get(a).push(x);
        notes.push(x);
      }
    }
    t += delta(stop - tick);
    if (!notes.length || !isFinite(t)) throw Error("\u6F14\u594F\u3067\u304D\u308B\u97F3\u7B26\u304C\u3042\u308A\u307E\u305B\u3093\u3002");
    let duration = Math.max(0.5, t), maxEnd = 0, lo = 36, hi = 96;
    for (let x of notes) {
      if (x.end == null) x.end = Math.max(t, x.t + 0.25);
      duration = Math.max(duration, x.end);
      x.maxEnd = maxEnd = Math.max(maxEnd, x.end);
      if (x.ch !== 9) {
        lo = Math.min(lo, x.k);
        hi = Math.max(hi, x.k);
      }
    }
    if (!marks.length || marks[0].t > 0.01) marks.unshift({ t: 0, v: "" });
    return { notes, channels, duration, tempo, meter, keys, marks, lo: Math.floor(lo / 12) * 12, hi: Math.min(127, Math.ceil(hi / 12) * 12), title: names[0] || filename.replace(/\.(mid|midi|kar)$/i, "") || "Untitled", filename };
  }
  function readBank(data) {
    const d = new DataView(data), U = (i) => d.getUint16(i, true), S = (i) => d.getInt16(i, true), L = (i) => d.getUint32(i, true);
    let chunks = {}, samples = /* @__PURE__ */ new Map(), presets = /* @__PURE__ */ new Map();
    for (let i = 12; i + 8 <= d.byteLength; ) {
      let k = String.fromCharCode(...new Uint8Array(data, i, 4)), n = L(i + 4);
      i += 8;
      if (k === "LIST") {
        i += 4;
        continue;
      }
      chunks[k] = i;
      i += n + (n & 1);
    }
    const { phdr, pbag, pgen, inst, ibag, igen, shdr, smpl } = chunks;
    for (let j = phdr; j + 38 < phdr + L(phdr - 4); j += 38) {
      const list = [];
      presets.set(U(j + 22) * 128 + U(j + 20), list);
      for (let i = U(j + 24); i < U(j + 62); i++) {
        let ptr = inst + U(pgen + U(pbag + i * 4) * 4 + 2) * 22;
        for (let a = U(ptr + 20); a < U(ptr + 42); a++) {
          let g = {};
          for (let k = U(ibag + 4 * a); k < U(ibag + 4 * a + 4); k++) g[U(igen + k * 4)] = S(igen + k * 4 + 2);
          if (g[53] === void 0) continue;
          let h = shdr + g[53] * 46, range = g[43] ?? 32512;
          list.push({ g, lo: range & 255, hi: range >> 8, start: L(h + 20), end: L(h + 24), ls: L(h + 28) - L(h + 20) + (g[2] || 0), le: L(h + 32) - L(h + 20) + (g[3] || 0), rate: L(h + 36), root: g[58] ?? d.getUint8(h + 40), fine: d.getInt8(h + 41) + (g[52] || 0) });
        }
      }
    }
    return { presets, buffer(ctx2, z) {
      const id = z.g[53];
      if (samples.has(id)) return samples.get(id);
      let a = new Int16Array(data, smpl + z.start * 2, z.end - z.start), buf = ctx2.createBuffer(1, a.length, z.rate);
      let dest = buf.getChannelData(0);
      for (let k = 0; k < a.length; k++) dest[k] = a[k] / 32768;
      samples.set(id, buf);
      return buf;
    } };
  }
  class Engine {
    constructor(bank) {
      this.bank = bank;
      const a = this.a = new (window.AudioContext || window.webkitAudioContext)();
      let comp = a.createDynamicsCompressor();
      comp.threshold.value = -15;
      comp.ratio.value = 5;
      comp.knee.value = 12;
      this.master = a.createGain();
      comp.connect(this.master).connect(a.destination);
      this.comp = comp;
      this.active = /* @__PURE__ */ new Set();
    }
    kill() {
      if (!this.bus) return;
      let t = this.a.currentTime;
      this.bus.gain.setTargetAtTime(0, t, 4e-3);
      for (let src of this.active) {
        try {
          src.stop(t + 0.03);
        } catch {
        }
      }
      this.active.clear();
    }
    start(song, pos, speed, volumes) {
      this.kill();
      let a = this.a;
      this.speed = speed;
      this.song = song;
      this.head = pos;
      this.zero = a.currentTime + 0.045;
      this.bus = a.createGain();
      this.bus.connect(this.comp);
      this.mix = volumes.map((v) => {
        let b = a.createGain();
        b.gain.value = v;
        b.connect(this.bus);
        return b;
      });
      this.ptr = upper(song.notes, pos, "maxEnd");
      this.pump();
    }
    get pos() {
      return this.head + Math.max(0, this.a.currentTime - this.zero) * this.speed;
    }
    pump() {
      let list = this.song.notes, now = this.pos;
      while (this.ptr < list.length && list[this.ptr].t < now + 0.22 * this.speed) {
        let n = list[this.ptr++];
        if (n.end <= now) continue;
        if (n.ch === 9 && n.t < now - 0.075) continue;
        this.play(n, Math.max(now, n.t));
      }
    }
    play(n, when) {
      let a = this.a, c = this.song.channels[n.ch], perc = n.ch === 9, bank = this.bank;
      let list = perc ? bank.presets.get(16384 + n.p) || bank.presets.get(16384) : bank.presets.get(n.p);
      if (!list) return;
      let st2 = Math.max(a.currentTime, this.zero + (when - this.head) / this.speed), len = Math.max(0.03, (n.end - when) / this.speed);
      function auto(param, seq, func, speed) {
        param.setValueAtTime(func(lastAt(seq, when).v), st2);
        for (let i = upper(seq, when); i < seq.length && seq[i].t < n.end; i++) param.setValueAtTime(func(seq[i].v), st2 + (seq[i].t - when) / speed);
      }
      for (let z of list) {
        if (n.k < z.lo || n.k > z.hi) continue;
        if (this.active.size >= 192) {
          let old = this.active.values().next().value;
          old.stop();
          this.active.delete(old);
        }
        let src = a.createBufferSource(), g = z.g;
        src.buffer = bank.buffer(a, z);
        let cents = (n.k - z.root) * (g[56] ?? 100) + z.fine;
        src.playbackRate.value = 2 ** (cents / 1200);
        auto(src.detune, c.bend, (v2) => v2, this.speed);
        if (g[54] & 1 && z.le > z.ls) {
          src.loop = true;
          src.loopStart = z.ls / z.rate;
          src.loopEnd = z.le / z.rate;
        }
        const env = a.createGain(), pan = a.createStereoPanner(), vol = a.createGain(), expr = a.createGain();
        auto(pan.pan, c.pan, (v2) => clamp((v2 - 64) / 64 + (g[17] || 0) / 500, -1, 1), this.speed);
        auto(vol.gain, c.gain, (v2) => (v2 / 127) ** 1.65, this.speed);
        auto(expr.gain, c.expr, (v2) => v2 / 127, this.speed);
        src.connect(env).connect(vol).connect(expr).connect(pan).connect(this.mix[n.group]);
        const tc = (i, f) => g[i] != null ? 2 ** (g[i] / 1200) : f;
        let level = 0.55 * (n.v / 127) ** 1.65 * 10 ** (-(g[48] || 0) / 350);
        let att = Math.min(len * 0.75, clamp(tc(34, 2e-3), 2e-3, 0.32)), hold = Math.min(len, att + tc(35, 0)), dec = tc(36, 1);
        let rel = clamp(tc(38, 0.14), 0.035, 1.6);
        if (perc) len = Math.max(len, src.loop ? 0.22 : Math.min(3, src.buffer.duration / src.playbackRate.value));
        let drop = Math.min((g[37] || 0) / 200, 4.8 * (len - hold) / Math.max(0.01, dec));
        let tail = level * 10 ** -drop, dt = Math.min(len - hold, (g[37] || 0) * dec / 960);
        let v = env.gain;
        v.setValueAtTime(0, st2);
        v.linearRampToValueAtTime(level, st2 + att);
        v.setValueAtTime(level, st2 + hold);
        if (dt > 0) v.exponentialRampToValueAtTime(tail, st2 + hold + dt);
        v.setValueAtTime(tail, st2 + len);
        v.exponentialRampToValueAtTime(Math.max(1e-8, tail * 1e-3), st2 + len + rel);
        this.active.add(src);
        src.onended = () => {
          this.active.delete(src);
          pan.disconnect();
        };
        src.start(st2);
        src.stop(st2 + len + rel + 0.02);
      }
    }
  }
  const colors = ["#ffd067", "#57d2ff", "#50e2b5", "#ac8aff", "#fa78b5", "#ff8058", "#fff0aa"];
  const labels = ["\u30C8\u30E9\u30F3\u30DA\u30C3\u30C8", "\u9375\u76E4", "\u30D9\u30FC\u30B9", "\u5F26\u30FB\u5408\u5531", "\u7B1B\u30FB\u30B7\u30F3\u30BB", "\u30AE\u30BF\u30FC", "\u9418\u30FB\u30C6\u30A3\u30F3\u30D1\u30CB", "\u30C9\u30E9\u30E0"];
  const drumColors = ["#ff787e", "#ffa966", "#cb9eff", "#ffe7a8"];
  const pad = (n) => String(Math.floor(n)).padStart(2, "0"), timeStr = (t) => pad(t / 60) + ":" + pad(t % 60);
  function roman(n) {
    if (n > 39) return String(n);
    let s = "";
    for (let [v, c] of [[10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]]) while (n >= v) {
      n -= v;
      s += c;
    }
    return s;
  }
  function drum(k) {
    return k == 35 || k == 36 ? 0 : [37, 38, 39, 40].includes(k) ? 1 : [41, 43, 45, 47, 48, 50].includes(k) ? 2 : 3;
  }
  const black = (k) => [1, 3, 6, 8, 10].includes(k % 12);
  function stage(canvas2, img, song) {
    const g = canvas2.getContext("2d", { alpha: false }), W = 1920, H = 1080, Y = 868, top = 106, B = 1010;
    const gold = "#ead3a5", ivory = "#fff1da", muted = "#bca98d";
    const rect = (x, y, w, h, c) => {
      g.fillStyle = c;
      g.fillRect(x, y, w, h);
    };
    function line(x, y, X, Y2, c, w = 1) {
      g.strokeStyle = c;
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(X, Y2);
      g.stroke();
    }
    function ellipse(x, y, w, h, c, f = false, r = 0) {
      g.beginPath();
      g.ellipse(x, y, w, h, r, 0, Math.PI * 2);
      if (f) {
        g.fillStyle = c;
        g.fill();
      } else {
        g.strokeStyle = c;
        g.lineWidth = 1.6;
        g.stroke();
      }
    }
    function diamond(x, y, w, h, c, f = true) {
      g.beginPath();
      g.moveTo(x, y - h);
      g.lineTo(x + w, y);
      g.lineTo(x, y + h);
      g.lineTo(x - w, y);
      g.closePath();
      if (f) {
        g.fillStyle = c;
        g.fill();
      } else {
        g.strokeStyle = c;
        g.lineWidth = 1.2;
        g.stroke();
      }
    }
    function txt(str, x, y, size, c = ivory, align = "center", max = 1800, space = 0) {
      g.fillStyle = c;
      g.font = "bold " + size + 'px Georgia, "Times New Roman", "Bell Serif", "Yu Mincho", "Hiragino Mincho ProN", "Noto Serif CJK JP",serif';
      g.textAlign = align;
      g.textBaseline = "middle";
      g.letterSpacing = space + "px";
      g.fillText(str, x, y, max);
      g.letterSpacing = "0px";
    }
    function grad(x, y, X, Y2, ...cols) {
      let a = g.createLinearGradient(x, y, X, Y2);
      cols.forEach((c, i) => a.addColorStop(i / (cols.length - 1), c));
      return a;
    }
    function glow(x, y, r, c, a = 1) {
      let col = g.createRadialGradient(x, y, 0, x, y, r);
      col.addColorStop(0, c);
      col.addColorStop(0.32, c + "77");
      col.addColorStop(1, c + "00");
      let old = g.globalAlpha;
      g.globalAlpha *= a;
      rect(x - r, y - r, 2 * r, 2 * r, col);
      g.globalAlpha = old;
    }
    let num = 0, keys = [], whites = [], blacks = [];
    for (let k = song.lo; k <= song.hi; k++) if (!black(k)) num++;
    const step = 1636 / num, drums = [46, 109, 1811, 1874];
    for (let k = song.lo; k <= song.hi; k++) {
      let b = black(k), x = 142 + step * (whites.length + (b ? 0 : 0.5));
      keys[k] = { k, x, w: b ? step * 0.6 : step, b };
      (b ? blacks : whites).push(keys[k]);
    }
    const chimes = song.notes.filter((n) => n.p === 14 && n.ch !== 9);
    function header(t) {
      rect(0, 0, W, top, grad(0, 0, 0, 106, "#0c0916", "#191021"));
      rect(0, top - 4, W, 4, grad(0, 0, W, 0, "#584255", "#ebce98", "#695360", "#ddba8d", "#46324a"));
      const bells = chimes.length === 13 ? upper(chimes, t) : Math.min(13, 1 + Math.floor(t / song.duration * 13));
      g.save();
      g.translate(67, 47);
      g.lineWidth = 2;
      g.strokeStyle = gold;
      g.beginPath();
      g.moveTo(-21, 12);
      g.bezierCurveTo(-8, 5, -20, -16, 0, -18);
      g.bezierCurveTo(20, -16, 8, 5, 21, 12);
      g.closePath();
      g.stroke();
      ellipse(0, -21, 3, 3, gold);
      ellipse(0, 16, 4, 4, gold, true);
      for (let s of [-1, 1]) {
        line(22 * s, 1, 22 * s, -9, gold, 2);
        line(27 * s, 6, 27 * s, -13, muted);
      }
      g.restore();
      txt("BELLS", 118, 31, 18, gold, "left", 150, 5);
      txt(pad(bells) + "  /  13", 410, 31, 21, ivory, "right", 150, 2);
      for (let i = 0; i < 13; i++) {
        let x = 125 + i * 23;
        if (i < bells) glow(x, 70, 17, "#ffc462", 0.48);
        diamond(x, 70, 7, 10, i < bells ? gold : "#786273", i < bells);
      }
      let title = song.title, sub = song.demo ? "THE STARGAZER\u2019S CLOCK TOWER" : song.filename.replace(/\.(mid|midi|kar)$/i, "");
      if (sub === title) sub = "M I D I";
      let size = title.length > 14 ? 32 : 43, half = clamp(title.length * 26 + 43, 194, 430);
      for (let d of [-1, 1]) {
        let x = 960 + d * half, u = 960 + d * 452;
        line(x, 51, u, 51, "#ac8a65", 1);
        diamond(x, 51, 5, 6, gold);
        diamond(u, 51, 5, 6, gold);
        if (half < 360) {
          diamond(x + d * 43, 51, 40, 8, "#8d6756", false);
          ellipse(x + d * 43, 51, 40, 5, "#594354");
          diamond(x + d * 85, 51, 4, 5, gold);
          diamond(x + d * 114, 51, 28, 3, "#805d4b");
        }
      }
      txt(title, 960, 39, size, ivory, "center", half * 2 - 32, 6);
      txt(sub, 960, 81, 16, gold, "center", 680, 3.4);
      let ix = Math.max(0, upper(song.marks, t) - 1), section = song.marks[ix].v;
      txt(section || "\u6F14\u594F", 1873, 36, 30, ivory, "right", 392, 3);
      let mode = lastAt(song.keys, t).v;
      txt("CHAPTER " + roman(ix + 1) + (mode ? "    /    " + mode : ""), 1873, 76, 19, "#dfcaa7", "right", 425, 2.1);
    }
    function footer(t, speed) {
      rect(0, B, W, H - B, "#0c0916");
      line(0, B, W, B, "#6a535e", 2);
      for (let [i, x] of [50, 261, 399, 550, 718, 922, 1094].entries()) {
        glow(x, 1045, 13, colors[i], 0.4);
        diamond(x, 1045, 6.6, 10, colors[i]);
        txt(labels[i], x + 19, 1045, 19.5, "#f2e6df", "left", 175, 1);
      }
      for (let x of [1310, 1560]) line(x, 1026, x, 1064, "#665365", 1.3);
      txt(Math.round(lastAt(song.tempo, t).v * speed) + " BPM", 1380, 1046, 23, ivory, "center", 120, 1);
      txt(lastAt(song.meter, t).v, 1498, 1046, 21, gold, "center", 92, 1.5);
      txt(timeStr(t), 1700, 1045, 29, ivory, "center", 125, 2);
      txt("/", 1775, 1045, 24, muted);
      txt(timeStr(Math.round(song.duration)), 1838, 1046, 22, "#cdbfae", "center", 107, 1);
    }
    function keyboard(active, pads) {
      rect(0, Y, W, B - Y, "#0c0814");
      for (let { x, w, k, b } of [...whites, ...blacks]) {
        let y = Y + 5, h = b ? 91 : 134, c = active[k], l = x - w / 2 + 1;
        rect(l, y, w - 2, h, b ? grad(x - w / 2, y, x + w / 2, y, "#050512", "#292335", "#151120", "#070612") : grad(x, y, x, y + h, "#918b9f", "#ddd6d4", "#f6ede2", "#fff7e6"));
        if (c) rect(l, y, w - 2, h, grad(x, y, x, y + h, c + "ee", c + "94", c + "c8"));
        if (b) {
          rect(l + 2, y + h - 7, w - 6, 3, "#ffffff38");
          rect(l, y + h, w - 2, 3, "#060412");
        } else {
          rect(l, y + h - 3, w - 2, 3, "#bfb4ae");
          if (k % 12 === 0) txt("C" + (k / 12 - 1), x, 987, 15, "#796665");
        }
      }
      for (let i = 0; i < 4; i++) {
        let x = drums[i], c = pads[i] ? drumColors[i] : "#ae9580";
        rect(x - 30, Y + 3, 60, 135, pads[i] ? c + "55" : "#130f1e");
        line(x - 31, Y + 3, x - 31, B, "#594453");
        line(x + 31, Y + 3, x + 31, B, "#594453");
        g.save();
        g.translate(x, 926);
        if (i === 0) {
          ellipse(0, 0, 16, 16, c);
          ellipse(0, 0, 11, 11, c);
          line(-11, 10, -17, 20, c, 2);
          line(11, 10, 17, 20, c, 2);
        }
        if (i === 1 || i === 2) {
          ellipse(0, -8, 17, 5, c);
          ellipse(0, 7, 17, 5, c);
          for (let s of [-16, -5, 5, 16]) line(s, -7, s, 8, c, 1.5);
          if (i === 1) line(-18, -20, 7, -6, c, 2);
          else line(0, 11, 0, 22, c, 2);
        }
        if (i === 3) {
          ellipse(0, -6, 21, 5, c, false, -0.28);
          line(0, -19, 0, 17, c, 2);
          line(0, 12, 10, 20, c);
          line(0, 12, -10, 20, c);
        }
        g.restore();
        txt(["KICK", "SNAR", "TOM", "CYM"][i], x, 980, 14, ivory);
      }
      rect(0, Y - 2, W, 5, grad(0, 0, W, 0, "#c9a16b", "#fffadf", "#ffd9a7", "#fff7d2", "#c8a571"));
    }
    function block(x, y, w, h, c) {
      let l = x - w / 2;
      rect(l - 4, y - 2, w + 8, h + 4, c + "14");
      rect(l, y, w, h, grad(l, 0, l + w, 0, c + "dc", c + "77", c + "ac", c + "ca"));
      rect(l, y, w, h, grad(0, y, 0, y + h, "#13091e42", c + "37", c + "9a"));
      rect(l + 1, y + 1, 1.7, h - 1, "#fffaff75");
      rect(l, y + h - 4, w, 4, "#fff9ffab");
      rect(l, y, w, 1.7, c);
    }
    function draw(t, speed = 1, mutedGroups = [], ahead = 2.04) {
      g.setTransform(canvas2.width / W, 0, 0, canvas2.height / H, 0, 0);
      rect(0, 0, W, H, "#0b0716");
      if (img.width) g.drawImage(img, 0, top, W, Y - top);
      g.save();
      g.beginPath();
      g.rect(0, top, W, Y - top);
      g.clip();
      g.save();
      g.translate(960, top + (Y - top) * 0.405);
      for (let a of [t * 0.105, t * 9e-3 + 1.05]) {
        g.save();
        g.rotate(a);
        line(0, 20, 0, -204, "#e5a97085", 3);
        diamond(0, -157, 9, 29, "#ffc69290", false);
        diamond(0, -195, 4, 15, "#e9bf8a8c");
        g.restore();
      }
      ellipse(0, 0, 10, 10, gold);
      ellipse(0, 0, 4, 4, gold, true);
      g.restore();
      for (let i = 0; i < 185; i++) {
        let x = i * 1783.29 % W + 7 * Math.sin(t + i), y = Y - (i * i * 3.3 + t * (5 + i % 10)) % (Y - top);
        g.globalAlpha = 0.42 + 0.34 * Math.sin(t * 2 + i * 31);
        if (i % 8 === 0) glow(x, y, 7, "#ffb466", 0.8);
        diamond(x, y, 1 + i % 2, 1 + i % 5, "#ffdba0");
      }
      g.globalAlpha = 1;
      for (let x of [0, 1778]) {
        rect(x, top, 142, Y - top, "#0b07184b");
        for (let k of [0, 72, 142]) line(x + k, top, x + k, Y, "#d6ac8940", 1.6);
      }
      let active = {}, pads = {}, sparks = [], pps = (Y - top) / ahead;
      for (let i = upper(song.notes, t - 0.32, "maxEnd"); i < song.notes.length; i++) {
        let n = song.notes[i];
        if (n.t > t + ahead) break;
        if (n.end < t - 0.32 || mutedGroups[n.group]) continue;
        let d = n.ch === 9 ? drum(n.k) : -1, key = keys[n.k], x = d < 0 ? key.x : drums[d], c = d < 0 ? colors[n.group] : drumColors[d];
        let y = Y - (n.t - t) * pps, lit = t >= n.t && t < (d < 0 ? n.end : n.t + 0.105);
        if (lit) {
          if (d < 0) active[n.k] = c;
          else pads[d] = c;
        }
        if (d < 0 && n.end > t) {
          let h = Math.max(9, (n.end - n.t) * pps - 3);
          block(x, y - h, Math.max(5, key.w * (key.b ? 0.65 : 0.84)), h, c);
        }
        if (d >= 0 && y < Y + 9) {
          glow(x, y, 28, c, 0.16);
          diamond(x, y, 25, 7, c);
          rect(x - 17, y - 5, 34, 10, c);
          rect(x - 16, y, 32, 3, "#ffffff92");
        }
        if (lit || t >= n.t && t < n.t + 0.32) sparks.push([x, c, t - n.t, lit]);
      }
      rect(0, top, W, 83, grad(0, top, 0, top + 83, "#080616bb", "#08061600"));
      g.restore();
      keyboard(active, pads);
      g.save();
      g.globalCompositeOperation = "lighter";
      for (let [x, c, age, lit] of sparks) {
        let a = Math.max(0, 1 - age / 0.32);
        if (lit || a) {
          let r = 27 + 43 * a;
          glow(x, Y, r, c, 0.41 + 0.5 * a);
          glow(x, Y, r * 0.44, c, 0.9);
          diamond(x, Y, 5, 25 * a + 4, "#ffffff70");
          diamond(x, Y, 45 * a + 12, 2.5, c);
        }
        if (a > 0) {
          g.globalAlpha = a;
          for (let j = 1; j <= 10; j++) {
            let u = x + Math.sin(j * 45 + x) * (1 - a) * 55, v = Y - (1 - a) * (40 + j * 9);
            diamond(u, v, 1 + j % 2, 2 + j % 4, c);
          }
          g.globalAlpha = 1;
        }
      }
      g.restore();
      header(t);
      footer(t, speed);
    }
    return draw;
  }
  return {
    readMidi,
    upper,
    lastAt,
    clamp,
    readBank,
    stage,
    Engine,
    labels,
    colors,
    drumColors,
    GROUP_COUNT: 8,
    STAGE_WIDTH: 1920,
    STAGE_HEIGHT: 1080
  };
}

// src/midiBankStore.js?ver=8.1.1
var DB_NAME = "vermilion_studio_device_v1";
var STORE_FILES = "files";
var DEVICE_FILE_KEYS = {
  MIDI_BANK: "midi-bank-sf2",
  MIDI_STAGE_BG: "midi-stage-bg"
};
var backendOverride = null;
function openDeviceDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_FILES)) {
        db.createObjectStore(STORE_FILES, { keyPath: "key" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
  });
}
function idbGet(db, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FILES, "readonly");
    const req = tx.objectStore(STORE_FILES).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}
function idbPut(db, record) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FILES, "readwrite");
    const req = tx.objectStore(STORE_FILES).put(record);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}
function idbDelete(db, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_FILES, "readwrite");
    const req = tx.objectStore(STORE_FILES).delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}
async function idbBackend() {
  const db = await openDeviceDb();
  return {
    get: (key) => idbGet(db, key),
    put: (record) => idbPut(db, record),
    del: (key) => idbDelete(db, key)
  };
}
async function backend() {
  return backendOverride || idbBackend();
}
async function getDeviceFile(key) {
  try {
    const b = await backend();
    const rec = await b.get(key);
    if (!rec || !(rec.blob instanceof Blob)) return null;
    return rec;
  } catch (_) {
    return null;
  }
}

// src/midiMain.js?ver=8.1.1
var coreSingleton = null;
function getNocturneCore() {
  if (!coreSingleton) coreSingleton = createNocturneCore();
  return coreSingleton;
}
var MIDI_GROUP_COUNT = 8;
var MIDI_STAGE_WIDTH = 1920;
var MIDI_STAGE_HEIGHT = 1080;
var CRC_TABLE2 = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
var clampNum = (v, lo, hi, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback;
};
function normalizeMidiSettings(raw) {
  const groups = [];
  for (let i = 0; i < MIDI_GROUP_COUNT; i++) {
    const g = raw?.groups?.[i];
    groups.push({
      volume: clampNum(g?.volume, 0, 1.5, 1),
      muted: Boolean(g?.muted)
    });
  }
  return {
    groups,
    ahead: clampNum(raw?.ahead, 0.5, 6, 2.04)
  };
}
function midiMutedGroups(settings) {
  const s = normalizeMidiSettings(settings);
  return s.groups.map((g) => g.muted || g.volume <= 0);
}
var EMPTY_BG = { width: 0, height: 0 };
var nightImage = null;
var nightBgRevision = 0;
var nightBgLoadState = "idle";
var nightBgLoadPromise = null;
var imageDecoderOverride = null;
async function decodeImageBlob(blob) {
  if (imageDecoderOverride) return imageDecoderOverride(blob);
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(blob);
    } catch (_) {
    }
  }
  if (typeof Image !== "undefined" && typeof URL !== "undefined" && URL.createObjectURL) {
    const url = URL.createObjectURL(blob);
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("\u753B\u50CF\u3092\u8AAD\u307F\u8FBC\u3081\u307E\u305B\u3093\u3067\u3057\u305F"));
      img.src = url;
    });
  }
  throw new Error("\u753B\u50CF\u3092\u8AAD\u307F\u8FBC\u3081\u306A\u3044\u74B0\u5883\u3067\u3059");
}
async function ensureNightBackground() {
  if (nightBgLoadState === "ready") return nightImage;
  if (nightBgLoadState === "absent") return null;
  if (nightBgLoadPromise) return nightBgLoadPromise;
  nightBgLoadState = "loading";
  nightBgLoadPromise = (async () => {
    try {
      const stored = await getDeviceFile(DEVICE_FILE_KEYS.MIDI_STAGE_BG);
      if (!stored?.blob) {
        nightBgLoadState = "absent";
        return null;
      }
      nightImage = await decodeImageBlob(stored.blob);
      nightBgLoadState = "ready";
      nightBgRevision++;
      return nightImage;
    } catch (_) {
      nightBgLoadState = "idle";
      return null;
    } finally {
      nightBgLoadPromise = null;
    }
  })();
  return nightBgLoadPromise;
}
function getNightImage() {
  if (nightBgLoadState === "idle") void ensureNightBackground();
  return nightImage && nightImage.width ? nightImage : EMPTY_BG;
}
function renderMidiStageCanvas(asset, timeSec) {
  if (!asset?.midiSong) return null;
  const bgKey = asset.midiBg === "none" ? "none" : `night:${nightBgRevision}`;
  if (!asset._stageCanvas || asset._stageBgKey !== bgKey) {
    const canvas2 = document.createElement("canvas");
    canvas2.width = MIDI_STAGE_WIDTH;
    canvas2.height = MIDI_STAGE_HEIGHT;
    const img = bgKey === "night" ? getNightImage() : EMPTY_BG;
    asset._stageDraw = getNocturneCore().stage(canvas2, img, asset.midiSong);
    asset._stageCanvas = canvas2;
    asset._stageBgKey = bgKey;
  }
  const settings = normalizeMidiSettings(asset.midiSettings);
  asset._stageDraw(Math.max(0, Number(timeSec) || 0), 1, midiMutedGroups(settings), settings.ahead);
  return asset._stageCanvas;
}

// src/mainSegments.js?ver=8.1.1
var WHOLE_TRACK_EXPORT_MAX_PCM_BYTES = 256 * 1024 * 1024;
var WHOLE_TRACK_PLAYBACK_MAX_PCM_BYTES = 128 * 1024 * 1024;

// src/audio.js?ver=8.1.1
function resolveFontFamily(fontKey = "sans") {
  switch (fontKey) {
    case "serif":
      return '"Hiragino Mincho ProN", "Yu Mincho", Georgia, serif';
    case "mono":
      return "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
    case "rounded":
      return '"Hiragino Maru Gothic ProN", "Rounded Mplus 1c", "Trebuchet MS", sans-serif';
    case "sans":
    default:
      return '"Hiragino Kaku Gothic ProN", "Noto Sans JP", system-ui, sans-serif';
  }
}
function findMatchingBraceEnd(str, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < str.length; i++) {
    if (str[i] === "{") depth++;
    else if (str[i] === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}
function findTopLevelPipe(str) {
  let depth = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (c === "{") depth++;
    else if (c === "}") depth = Math.max(0, depth - 1);
    else if (c === "|" && depth === 0) return i;
  }
  return -1;
}
function parseRichTextLine(line) {
  const str = String(line || "");
  const tokens = [];
  let rubyGroupCounter = 0;
  const parseSegment = (seg, inheritedScale = 1) => {
    let i = 0;
    while (i < seg.length) {
      if (seg[i] === "{") {
        const closeIdx = findMatchingBraceEnd(seg, i);
        if (closeIdx > i + 1) {
          const inner = seg.slice(i + 1, closeIdx);
          const scaleMatch = /^([0-9]+(?:\.[0-9]+)?):([\s\S]+)$/.exec(inner);
          const topPipeIdx = findTopLevelPipe(inner);
          if (scaleMatch) {
            const mult = Math.max(0.25, Math.min(2.5, Number(scaleMatch[1]) || 1));
            const nextScale = Math.max(0.25, Math.min(2.5, inheritedScale * mult));
            const body = scaleMatch[2];
            const bodyPipeIdx = findTopLevelPipe(body);
            if (bodyPipeIdx > 0 && bodyPipeIdx < body.length - 1) {
              const baseText = body.slice(0, bodyPipeIdx);
              const rubyText = body.slice(bodyPipeIdx + 1);
              const chars = Array.from(baseText);
              const gid = rubyText ? ++rubyGroupCounter : -1;
              chars.forEach((ch2, idx) => {
                tokens.push({
                  ch: ch2,
                  scaleMult: nextScale,
                  ruby: idx === 0 ? rubyText : "",
                  rubyGroupId: gid,
                  rubySpan: chars.length,
                  rubyPos: idx
                });
              });
            } else {
              parseSegment(body, nextScale);
            }
            i = closeIdx + 1;
            continue;
          }
          if (topPipeIdx > 0 && topPipeIdx < inner.length - 1) {
            const baseText = inner.slice(0, topPipeIdx);
            const rubyText = inner.slice(topPipeIdx + 1);
            const chars = Array.from(baseText);
            const gid = rubyText ? ++rubyGroupCounter : -1;
            chars.forEach((ch2, idx) => {
              tokens.push({
                ch: ch2,
                scaleMult: inheritedScale,
                ruby: idx === 0 ? rubyText : "",
                rubyGroupId: gid,
                rubySpan: chars.length,
                rubyPos: idx
              });
            });
            i = closeIdx + 1;
            continue;
          }
        }
      }
      const cp = seg.codePointAt(i);
      const ch = String.fromCodePoint(cp);
      tokens.push({ ch, scaleMult: inheritedScale, ruby: "", rubyGroupId: -1, rubySpan: 1, rubyPos: 0 });
      i += ch.length;
    }
  };
  parseSegment(str, 1);
  return tokens;
}
function deterministicHash(idx, seed = 1) {
  const s = Math.sin((idx + 1) * 12.9898 + seed * 78.233) * 43758.5453;
  return s - Math.floor(s);
}
var textTileScratch = null;
function getTextTileScratch(w, h) {
  if (!textTileScratch) {
    textTileScratch = typeof document !== "undefined" && document.createElement ? document.createElement("canvas") : new OffscreenCanvas(1, 1);
  }
  const cw = Math.max(1, Math.round(w));
  const ch = Math.max(1, Math.round(h));
  if (textTileScratch.width !== cw || textTileScratch.height !== ch) {
    textTileScratch.width = cw;
    textTileScratch.height = ch;
  }
  return textTileScratch;
}
function wrapTokensByMaxWidth(ctx2, tokens, safeSize, fontFamily, extraSpacing, maxWidth) {
  if (!maxWidth || maxWidth <= 40) return [tokens];
  const lines = [];
  let curLine = [];
  let curW = 0;
  const units = [];
  let i = 0;
  while (i < tokens.length) {
    const tk = tokens[i];
    if (tk.rubyGroupId > 0) {
      const gid = tk.rubyGroupId;
      const grp = [];
      while (i < tokens.length && tokens[i].rubyGroupId === gid) {
        grp.push(tokens[i]);
        i++;
      }
      units.push(grp);
    } else {
      units.push([tk]);
      i++;
    }
  }
  for (const unit of units) {
    let unitW = 0;
    unit.forEach((tk, ui) => {
      const charPx = Math.max(12, Math.round(safeSize * tk.scaleMult));
      ctx2.font = `900 ${charPx}px ${fontFamily}`;
      unitW += ctx2.measureText(tk.ch).width + (ui > 0 ? extraSpacing : 0);
    });
    const addSpacing = curLine.length > 0 ? extraSpacing : 0;
    if (curLine.length > 0 && curW + addSpacing + unitW > maxWidth) {
      lines.push(curLine);
      curLine = [...unit];
      curW = unitW;
    } else {
      curLine.push(...unit);
      curW += addSpacing + unitW;
    }
  }
  if (curLine.length > 0) lines.push(curLine);
  return lines.length > 0 ? lines : [tokens];
}
function measureStyledTextBounds(ctx2, textStyle) {
  const {
    text = "DROP!",
    font = "sans",
    fontSize = 84,
    vertical = false,
    letterSpacing = 0,
    maxWidth = 0
  } = textStyle || {};
  const rawLines = String(text || "TEXT").split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.length > 0);
  if (rawLines.length === 0) rawLines.push("TEXT");
  const safeSize = Math.max(24, Math.min(220, Number(fontSize) || 84));
  const fontFamily = resolveFontFamily(font);
  const extraSpacing = Number(letterSpacing || 0);
  let parsedLines = rawLines.map((l) => parseRichTextLine(l));
  if (!vertical && maxWidth > 40) {
    parsedLines = parsedLines.flatMap(
      (tokens) => wrapTokensByMaxWidth(ctx2, tokens, safeSize, fontFamily, extraSpacing, maxWidth)
    );
  }
  if (vertical) {
    const hasAnyRuby = parsedLines.some((tokens) => tokens.some((tk) => tk.ruby));
    const colGap = safeSize * (hasAnyRuby ? 1.52 : 1.32);
    const totalW = colGap * parsedLines.length;
    const colHeights = parsedLines.map(
      (tokens) => tokens.reduce((h, tk, i) => {
        const cpx = Math.max(12, Math.round(safeSize * tk.scaleMult));
        return h + cpx * 1.12 + (i > 0 ? extraSpacing : 0);
      }, 0)
    );
    const maxColsH = Math.max(...colHeights, safeSize);
    return { width: Math.max(60, totalW + safeSize * 0.4), height: Math.max(60, maxColsH + safeSize * 0.4) };
  }
  let maxW = 60;
  let totalH = 0;
  parsedLines.forEach((tokens) => {
    let maxPx = safeSize;
    let hasRuby = false;
    let lineW = 0;
    tokens.forEach((tk, idx) => {
      const charPx = Math.max(12, Math.round(safeSize * tk.scaleMult));
      if (charPx > maxPx) maxPx = charPx;
      if (tk.ruby) hasRuby = true;
      ctx2.font = `900 ${charPx}px ${fontFamily}`;
      lineW += ctx2.measureText(tk.ch).width + (idx > 0 ? extraSpacing : 0);
    });
    if (lineW > maxW) maxW = lineW;
    totalH += maxPx * (hasRuby ? 1.62 : 1.26);
  });
  return { width: maxW + safeSize * 0.35, height: Math.max(safeSize * 1.3, totalH + safeSize * 0.25) };
}
function renderStyledTextSinglePass(ctx2, width, height, textStyle, animState = null, { disableAutoFit = false } = {}) {
  const {
    text = "DROP!",
    color = "#ffffff",
    accentColor = "#f43f5e",
    outlineColor = "#09090b",
    style = "neon",
    font = "sans",
    fontSize = 84,
    vertical = false,
    letterSpacing = 0,
    extrudeDepth = 10,
    fillOpacity = 1,
    strokeWidth = 0,
    maxWidth = 0
  } = textStyle || {};
  const safeFillOpacity = style === "hollow" ? 0 : Math.max(0, Math.min(1, Number(fillOpacity ?? 1)));
  const customStrokeW = Math.max(0, Math.min(24, Number(strokeWidth ?? 0) || 0));
  const rawLines = String(text || "TEXT").split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.length > 0);
  if (rawLines.length === 0) rawLines.push("TEXT");
  const safeSize = Math.max(24, Math.min(220, Number(fontSize) || 84));
  const safeDepth = Math.max(2, Math.min(28, Math.round(Number(extrudeDepth ?? 10) || 10)));
  const fontFamily = resolveFontFamily(font);
  ctx2.font = `900 ${safeSize}px ${fontFamily}`;
  ctx2.textAlign = "center";
  ctx2.textBaseline = "middle";
  const progress = animState?.progress ?? 1;
  const elapsed = animState?.elapsed ?? 0;
  const textAnim = animState?.textAnim || "none";
  const animSpeed = Math.max(0.25, Number(animState?.animSpeed) || 1);
  const extraSpacing = textAnim === "trackingIn" ? (1 - Math.min(1, progress * 2.2 * animSpeed)) * 42 + Number(letterSpacing || 0) : Number(letterSpacing || 0);
  let parsedLines = rawLines.map((l) => parseRichTextLine(l));
  if (!vertical && Number(maxWidth) > 40) {
    const wrapSpacing = Number(letterSpacing || 0);
    parsedLines = parsedLines.flatMap(
      (tokens) => wrapTokensByMaxWidth(ctx2, tokens, safeSize, fontFamily, wrapSpacing, Number(maxWidth))
    );
  }
  const allChars = parsedLines.reduce((sum, tokens) => sum + tokens.length, 0);
  const visibleCharLimit = textAnim === "typewriter" || textAnim === "popChars" ? Math.max(1, Math.ceil(Math.min(1, progress * 1.35 * animSpeed) * Math.max(1, allChars))) : allChars;
  const cx = width / 2;
  const cy = height / 2;
  const VERTICAL_ROTATE_CHARS = /* @__PURE__ */ new Set([
    "\u30FC",
    "\uFF70",
    "\u301C",
    "\uFF5E",
    "\u2026",
    "\u2025",
    "\u2015",
    "\u2013",
    "\u2014",
    "-",
    "\u2212",
    "=",
    "\uFF1D",
    "\u300C",
    "\u300D",
    "\u300E",
    "\u300F",
    "\uFF08",
    "\uFF09",
    "(",
    ")",
    "\u3010",
    "\u3011",
    "\u3008",
    "\u3009",
    "\u300A",
    "\u300B",
    "\u3014",
    "\u3015",
    "\uFF3B",
    "\uFF3D",
    "[",
    "]",
    "\uFF5B",
    "\uFF5D",
    "{",
    "}",
    "\uFF1C",
    "\uFF1E",
    "<",
    ">"
  ]);
  const VERTICAL_PUNCT_CHARS = /* @__PURE__ */ new Set(["\u3001", "\u3002", "\uFF0C", "\uFF0E", ",", "."]);
  const VERTICAL_SMALL_KANA = /* @__PURE__ */ new Set([
    "\u3041",
    "\u3043",
    "\u3045",
    "\u3047",
    "\u3049",
    "\u3063",
    "\u3083",
    "\u3085",
    "\u3087",
    "\u308E",
    "\u3095",
    "\u3096",
    "\u30A1",
    "\u30A3",
    "\u30A5",
    "\u30A7",
    "\u30A9",
    "\u30C3",
    "\u30E3",
    "\u30E5",
    "\u30E7",
    "\u30EE",
    "\u30F5",
    "\u30F6"
  ]);
  const getVerticalGlyphAdjust = (ch, charPx) => {
    if (VERTICAL_ROTATE_CHARS.has(ch)) {
      return { rot: Math.PI / 2, dx: 0, dy: 0 };
    }
    if (VERTICAL_PUNCT_CHARS.has(ch)) {
      return { rot: 0, dx: charPx * 0.34, dy: -charPx * 0.34 };
    }
    if (VERTICAL_SMALL_KANA.has(ch)) {
      return { rot: 0, dx: charPx * 0.11, dy: -charPx * 0.08 };
    }
    return { rot: 0, dx: 0, dy: 0 };
  };
  const drawSingleGlyph = (ch, charPx, fillCol, isKaraokeLit) => {
    ctx2.font = `900 ${charPx}px ${fontFamily}`;
    if (style === "hollow") {
      const lw = customStrokeW > 0 ? customStrokeW : Math.max(2.5, Math.round(charPx * 0.065));
      ctx2.lineWidth = lw;
      ctx2.lineJoin = "round";
      ctx2.strokeStyle = outlineColor && outlineColor !== "transparent" ? outlineColor : fillCol;
      ctx2.strokeText(ch, 0, 0);
      return;
    }
    if (style === "flat") {
      if (customStrokeW > 0 && outlineColor && outlineColor !== "transparent") {
        ctx2.lineWidth = customStrokeW;
        ctx2.lineJoin = "round";
        ctx2.strokeStyle = outlineColor;
        ctx2.strokeText(ch, 0, 0);
      }
      if (safeFillOpacity > 5e-3) {
        ctx2.save();
        ctx2.globalAlpha *= safeFillOpacity;
        ctx2.fillStyle = fillCol;
        ctx2.fillText(ch, 0, 0);
        ctx2.restore();
      }
      return;
    }
    if (style === "extrude3d") {
      const depthPx = Math.max(2, Math.round(safeDepth * (charPx / safeSize)));
      ctx2.save();
      ctx2.shadowColor = "rgba(0,0,0,0.45)";
      ctx2.shadowBlur = Math.max(4, Math.round(depthPx * 0.7));
      ctx2.shadowOffsetX = Math.round(depthPx * 0.35);
      ctx2.shadowOffsetY = Math.round(depthPx * 0.35);
      ctx2.fillStyle = accentColor;
      ctx2.fillText(ch, depthPx, depthPx);
      ctx2.restore();
      ctx2.fillStyle = accentColor;
      for (let d = depthPx - 1; d >= 1; d--) {
        ctx2.fillText(ch, d, d);
      }
      if (outlineColor && outlineColor !== "transparent") {
        ctx2.lineWidth = customStrokeW > 0 ? customStrokeW : Math.max(2, Math.round(charPx * 0.065));
        ctx2.lineJoin = "round";
        ctx2.strokeStyle = outlineColor;
        ctx2.strokeText(ch, 0, 0);
      }
      if (safeFillOpacity > 5e-3) {
        ctx2.save();
        ctx2.globalAlpha *= safeFillOpacity;
        ctx2.fillStyle = fillCol;
        ctx2.fillText(ch, 0, 0);
        ctx2.restore();
      }
      return;
    }
    if (style === "neon") {
      ctx2.shadowColor = isKaraokeLit ? accentColor : color;
      ctx2.shadowBlur = textAnim === "blink" ? 14 + Math.abs(Math.sin(elapsed * 10 * animSpeed)) * 28 : 26;
    } else if (style === "shadow") {
      ctx2.shadowColor = "rgba(0,0,0,0.9)";
      ctx2.shadowBlur = 12;
      ctx2.shadowOffsetX = 6;
      ctx2.shadowOffsetY = 6;
    }
    if (outlineColor && outlineColor !== "transparent") {
      ctx2.lineWidth = customStrokeW > 0 ? customStrokeW : Math.max(3, Math.round(charPx * 0.13));
      ctx2.lineJoin = "round";
      ctx2.strokeStyle = outlineColor;
      ctx2.strokeText(ch, 0, 0);
    }
    if (safeFillOpacity > 5e-3) {
      ctx2.save();
      ctx2.globalAlpha *= safeFillOpacity;
      ctx2.fillStyle = fillCol;
      ctx2.fillText(ch, 0, 0);
      ctx2.restore();
    }
  };
  const computeCharAnim = (idx) => {
    let dx = 0;
    let dy = 0;
    let rot = 0;
    let scaleMult = 1;
    let visible = idx < visibleCharLimit;
    if (textAnim === "charScatter") {
      const snapPoint = Math.min(0.85, 0.42 / animSpeed);
      const t = Math.max(0, Math.min(1, progress / Math.max(0.05, snapPoint)));
      if (t < 1) {
        const settle = t > 0.82 ? 1 - (t - 0.82) / 0.18 : 1;
        const rAngle = (deterministicHash(idx, 11) * 320 - 160) * (Math.PI / 180);
        rot = rAngle * settle;
        dx = (deterministicHash(idx, 23) - 0.5) * 44 * settle;
        dy = (deterministicHash(idx, 37) - 0.5) * 44 * settle;
      }
    } else if (textAnim === "charJitter") {
      const tick = Math.floor(elapsed * 12 * animSpeed);
      dx = (deterministicHash(idx + tick * 7, 5) - 0.5) * 8;
      dy = (deterministicHash(idx + tick * 11, 13) - 0.5) * 14;
      rot = (deterministicHash(idx + tick * 13, 19) - 0.5) * 12 * (Math.PI / 180);
      scaleMult = 0.94 + deterministicHash(idx + tick * 17, 29) * 0.12;
    } else if (textAnim === "charDelay") {
      const threshold = deterministicHash(idx, 41) * 0.65;
      visible = progress * animSpeed >= threshold;
    }
    return { dx, dy, rot, scaleMult, visible };
  };
  if (vertical) {
    const hasAnyRuby = parsedLines.some((tokens) => tokens.some((tk) => tk.ruby));
    const colGap = safeSize * (hasAnyRuby ? 1.52 : 1.32);
    const totalW = colGap * parsedLines.length;
    const colHeights = parsedLines.map(
      (tokens) => tokens.reduce((h, tk, i) => {
        const cpx = Math.max(12, Math.round(safeSize * tk.scaleMult));
        return h + cpx * 1.12 + (i > 0 ? extraSpacing : 0);
      }, 0)
    );
    const maxColsH = Math.max(...colHeights, safeSize);
    if (style === "banner" || style === "badge") {
      const pad = 36;
      const boxW = Math.min(width - 40, totalW + pad * 2);
      const boxH = Math.min(height - 80, maxColsH + pad * 2);
      ctx2.save();
      ctx2.fillStyle = style === "badge" ? accentColor : "rgba(9, 9, 11, 0.84)";
      ctx2.strokeStyle = style === "badge" ? "#ffffff" : color;
      ctx2.lineWidth = 6;
      ctx2.beginPath();
      ctx2.roundRect(cx - boxW / 2, cy - boxH / 2, boxW, boxH, 22);
      ctx2.fill();
      ctx2.stroke();
      ctx2.restore();
    }
    let charCounter = 0;
    parsedLines.forEach((tokens, colIdx) => {
      const colX = cx + totalW / 2 - colGap * (colIdx + 0.5);
      const colH = colHeights[colIdx];
      let cursorY = cy - colH / 2;
      const groupYBounds = /* @__PURE__ */ new Map();
      tokens.forEach((tk) => {
        const idx = charCounter++;
        const charPx = Math.max(12, Math.round(safeSize * tk.scaleMult));
        const stepH = charPx * 1.12;
        const py0 = cursorY + stepH / 2;
        cursorY += stepH + extraSpacing;
        if (tk.rubyGroupId > 0) {
          const prev = groupYBounds.get(tk.rubyGroupId);
          if (!prev) {
            groupYBounds.set(tk.rubyGroupId, {
              ruby: tk.ruby,
              yStart: py0 - stepH / 2,
              yEnd: py0 + stepH / 2,
              charPx,
              colX,
              visible: false
            });
          } else {
            prev.yEnd = py0 + stepH / 2;
            prev.charPx = Math.max(prev.charPx, charPx);
          }
        }
        const ca = computeCharAnim(idx);
        if (!ca.visible) return;
        if (tk.rubyGroupId > 0 && groupYBounds.has(tk.rubyGroupId)) {
          groupYBounds.get(tk.rubyGroupId).visible = true;
        }
        let px = colX + ca.dx;
        let py = py0 + ca.dy;
        let charScale = ca.scaleMult;
        if (textAnim === "wave") {
          px += Math.sin(elapsed * 7 * animSpeed + idx * 0.65) * 14;
        } else if (textAnim === "popChars") {
          const charAppearT = Math.max(0, Math.min(1, progress * 1.35 * animSpeed * Math.max(1, allChars) - idx));
          charScale *= charAppearT < 1 ? 0.3 + Math.sin(charAppearT * Math.PI * 0.75) * 0.9 : 1;
        }
        const isKaraokeLit = textAnim === "karaoke" && idx / Math.max(1, allChars) <= progress * animSpeed;
        const fillCol = isKaraokeLit ? accentColor : color;
        const vAdj = getVerticalGlyphAdjust(tk.ch, charPx);
        ctx2.save();
        ctx2.translate(px + vAdj.dx * charScale, py + vAdj.dy * charScale);
        const totalRot = ca.rot + vAdj.rot;
        if (Math.abs(totalRot) > 1e-3) ctx2.rotate(totalRot);
        ctx2.scale(charScale, charScale);
        drawSingleGlyph(tk.ch, charPx, fillCol, isKaraokeLit);
        ctx2.restore();
      });
      groupYBounds.forEach((g) => {
        if (!g.visible || !g.ruby) return;
        const rubyChars = Array.from(g.ruby);
        const rubyPx = Math.max(11, Math.round(g.charPx * 0.35));
        const rx = g.colX + g.charPx * 0.68;
        const spanH = g.yEnd - g.yStart;
        const stepR = Math.min(rubyPx * 1.05, spanH / Math.max(1, rubyChars.length));
        const startRY = (g.yStart + g.yEnd) / 2 - stepR * (rubyChars.length - 1) / 2;
        ctx2.save();
        ctx2.font = `700 ${rubyPx}px ${fontFamily}`;
        ctx2.fillStyle = style === "hollow" ? outlineColor && outlineColor !== "transparent" ? outlineColor : color : color;
        rubyChars.forEach((rch, ri) => {
          ctx2.fillText(rch, rx, startRY + ri * stepR);
        });
        ctx2.restore();
      });
    });
    return;
  }
  const lineMetrics = parsedLines.map((tokens) => {
    let maxPx = safeSize;
    let hasRuby = false;
    const charInfos = tokens.map((tk) => {
      const charPx = Math.max(12, Math.round(safeSize * tk.scaleMult));
      if (charPx > maxPx) maxPx = charPx;
      if (tk.ruby) hasRuby = true;
      ctx2.font = `900 ${charPx}px ${fontFamily}`;
      const w = ctx2.measureText(tk.ch).width;
      return {
        ch: tk.ch,
        charPx,
        w,
        ruby: tk.ruby,
        rubyGroupId: tk.rubyGroupId
      };
    });
    const lineW = charInfos.reduce((a, b) => a + b.w, 0) + extraSpacing * Math.max(0, charInfos.length - 1);
    return { charInfos, lineW, lineH: maxPx * (hasRuby ? 1.62 : 1.26), hasRuby, maxPx };
  });
  const totalH = lineMetrics.reduce((s, m) => s + m.lineH, 0);
  const maxLineW = Math.max(...lineMetrics.map((m) => m.lineW), 120);
  if (style === "banner" || style === "badge") {
    const padX = 44;
    const padY = 26;
    const boxW = Math.min(width - 36, maxLineW + padX * 2);
    const boxH = Math.min(height - 80, totalH + padY * 2);
    ctx2.save();
    ctx2.fillStyle = style === "badge" ? accentColor : "rgba(9, 9, 11, 0.84)";
    ctx2.strokeStyle = style === "badge" ? "#ffffff" : color;
    ctx2.lineWidth = 6;
    ctx2.beginPath();
    ctx2.roundRect(cx - boxW / 2, cy - boxH / 2, boxW, boxH, 20);
    ctx2.fill();
    ctx2.stroke();
    ctx2.restore();
  }
  let globalCharIdx = 0;
  let lineTopY = cy - totalH / 2;
  lineMetrics.forEach((lm) => {
    const baseY = lineTopY + lm.lineH / 2 + (lm.hasRuby ? lm.maxPx * 0.18 : 0);
    lineTopY += lm.lineH;
    const fitFactor = disableAutoFit ? 1 : lm.lineW > width - 48 ? (width - 48) / lm.lineW : 1;
    let cursorX = cx - lm.lineW * fitFactor / 2;
    const groupXBounds = /* @__PURE__ */ new Map();
    lm.charInfos.forEach((ci) => {
      const idx = globalCharIdx++;
      const cw = ci.w * fitFactor;
      const charCenterX = cursorX + cw / 2;
      const xStart = cursorX;
      const xEnd = cursorX + cw;
      cursorX += cw + extraSpacing * fitFactor;
      if (ci.rubyGroupId > 0) {
        const prev = groupXBounds.get(ci.rubyGroupId);
        if (!prev) {
          groupXBounds.set(ci.rubyGroupId, {
            ruby: ci.ruby,
            xStart,
            xEnd,
            charPx: ci.charPx * fitFactor,
            visible: false
          });
        } else {
          prev.xEnd = xEnd;
          prev.charPx = Math.max(prev.charPx, ci.charPx * fitFactor);
        }
      }
      const ca = computeCharAnim(idx);
      if (!ca.visible) return;
      if (ci.rubyGroupId > 0 && groupXBounds.has(ci.rubyGroupId)) {
        groupXBounds.get(ci.rubyGroupId).visible = true;
      }
      let px = charCenterX + ca.dx * fitFactor;
      let py = baseY + (safeSize - ci.charPx) * 0.14 * fitFactor + ca.dy * fitFactor;
      let charScale = fitFactor * ca.scaleMult;
      if (textAnim === "wave") {
        py += Math.sin(elapsed * 7 * animSpeed + idx * 0.65) * 16;
      } else if (textAnim === "popChars") {
        const charAppearT = Math.max(0, Math.min(1, progress * 1.35 * animSpeed * Math.max(1, allChars) - idx));
        const popMult = charAppearT < 1 ? 0.3 + Math.sin(charAppearT * Math.PI * 0.75) * 0.9 : 1;
        charScale *= popMult;
      }
      const isKaraokeLit = textAnim === "karaoke" && idx / Math.max(1, allChars) <= progress * animSpeed;
      const fillCol = isKaraokeLit ? accentColor : color;
      ctx2.save();
      ctx2.translate(px, py);
      if (Math.abs(ca.rot) > 1e-3) ctx2.rotate(ca.rot);
      ctx2.scale(charScale, charScale);
      drawSingleGlyph(ci.ch, ci.charPx, fillCol, isKaraokeLit);
      ctx2.restore();
    });
    groupXBounds.forEach((g) => {
      if (!g.visible || !g.ruby) return;
      const rubyPx = Math.max(11, Math.round(g.charPx * 0.35));
      const rx = (g.xStart + g.xEnd) / 2;
      const ry = baseY - g.charPx * 0.72;
      ctx2.save();
      ctx2.font = `700 ${rubyPx}px ${fontFamily}`;
      ctx2.fillStyle = style === "hollow" ? outlineColor && outlineColor !== "transparent" ? outlineColor : color : color;
      ctx2.fillText(g.ruby, rx, ry);
      ctx2.restore();
    });
  });
}
function renderStyledTextToContext(ctx2, width, height, textStyle, animState = null) {
  const repeatX = Math.max(1, Math.min(12, Math.round(Number(textStyle?.repeatX ?? 1) || 1)));
  const repeatY = Math.max(1, Math.min(12, Math.round(Number(textStyle?.repeatY ?? 1) || 1)));
  const marqueeSpeed = Math.max(-600, Math.min(600, Number(textStyle?.marqueeSpeed ?? 0) || 0));
  const marqueeAlt = Boolean(textStyle?.marqueeAlt);
  if (repeatX <= 1 && repeatY <= 1 && Math.abs(marqueeSpeed) < 0.5) {
    renderStyledTextSinglePass(ctx2, width, height, textStyle, animState, { disableAutoFit: false });
    return;
  }
  const bounds = measureStyledTextBounds(ctx2, textStyle);
  const tileGapX = Math.max(0, Number(textStyle?.tileGapX ?? 24) || 0);
  const tileGapY = Math.max(0, Number(textStyle?.tileGapY ?? 12) || 0);
  const unitW = Math.max(64, Math.round(bounds.width + tileGapX));
  const unitH = Math.max(48, Math.round(bounds.height + tileGapY));
  const scratch = getTextTileScratch(unitW, unitH);
  const sCtx = scratch.getContext("2d");
  sCtx.clearRect(0, 0, unitW, unitH);
  renderStyledTextSinglePass(sCtx, unitW, unitH, textStyle, animState, { disableAutoFit: true });
  const elapsed = animState?.elapsed ?? 0;
  const minCols = Math.ceil(1800 / unitW) + 2;
  const cols = Math.max(repeatX + (Math.abs(marqueeSpeed) >= 0.5 ? 2 : 0), repeatX > 1 || Math.abs(marqueeSpeed) >= 0.5 ? minCols : 1);
  const rows = repeatY;
  const startY = (height - rows * unitH) / 2;
  ctx2.save();
  for (let r = 0; r < rows; r++) {
    const dir = marqueeAlt && r % 2 === 1 ? -1 : 1;
    const rawShift = marqueeSpeed * dir * elapsed;
    const wrappedShift = unitW > 0 ? (rawShift % unitW + unitW) % unitW : 0;
    const totalSpanW = cols * unitW;
    const baseStartX = (width - totalSpanW) / 2 - unitW + wrappedShift;
    const dy = startY + r * unitH;
    for (let c = 0; c < cols + 2; c++) {
      const dx = baseStartX + c * unitW;
      ctx2.drawImage(scratch, dx, dy, unitW, unitH);
    }
  }
  ctx2.restore();
}

// src/releaseNotes.js?ver=8.1.1
var AI_ASSET_ADD_GUIDE_MD = `## \u753B\u50CF\u30FB\u52D5\u753B\u30FBSE\u7D20\u6750\u306E\u8FFD\u52A0\uFF0F\u5DEE\u3057\u66FF\u3048\u65B9\u6CD5\uFF08AI\u30D1\u30C3\u30C1ZIP\u30FBv6.14.1 \u5B9F\u88C5\u6E96\u62E0\uFF09

### 1. \u3069\u306E\u65B9\u6CD5\u3067\u6E21\u3059\u304B
- **\u65B0\u3057\u3044\u753B\u50CF\u30FB\u52D5\u753B\u30FBSE\u3092\u8FFD\u52A0\u3057\u3066\u4F7F\u3046** \u2192 **\u30D1\u30C3\u30C1ZIP**\uFF08\`patch.json\` + \`assets/\`\uFF09\u3002\u7D20\u6750\u306E\u53D6\u308A\u8FBC\u307F\u3068\u30AF\u30EA\u30C3\u30D7\u4FEE\u6B63\u304C1\u56DE\u3067\u6E08\u307F\u307E\u3059\u3002
- **\u65E2\u5B58\u7D20\u6750\u306E\u7D75\u3060\u3051\u5DEE\u3057\u66FF\u3048\u308B**\uFF08\u914D\u7F6E\u30FB\u30AD\u30FC\u30D5\u30EC\u30FC\u30E0\u306F\u305D\u306E\u307E\u307E\uFF09 \u2192 \u30D1\u30C3\u30C1ZIP\u3067\u540C\u3058 \`id\` \u306E\u7D20\u6750\u3092\u540C\u68B1\u3059\u308B\u304B\u3001\u7D20\u6750\u30D1\u30C3\u30AFZIP\uFF08\`assets_manifest.json\` + \`assets/\`\uFF09\u3002
- **JSON\u30C6\u30AD\u30B9\u30C8\u306E\u8CBC\u308A\u4ED8\u3051\u3060\u3051\u3067\u306F\u7D20\u6750\u3092\u8FFD\u52A0\u3067\u304D\u307E\u305B\u3093\u3002** \u8CBC\u308A\u4ED8\u3051\u305FJSON\u306E \`assets\` \u306F\u7121\u8996\u3055\u308C\u307E\u3059\u3002\u753B\u50CF\u306A\u3069\u306F\u5FC5\u305AZIP\u306B\u5165\u308C\u3066\u6E21\u3057\u3066\u304F\u3060\u3055\u3044\u3002

### 2. \u30D1\u30C3\u30C1ZIP\u306E\u69CB\u6210
\`\`\`
vermilion_patch_xxx.zip
\u251C\u2500 patch.json      \u2026 "format": "vermilion-studio-patch"
\u2514\u2500 assets/
   \u251C\u2500 eyes_wink.png
   \u2514\u2500 se_hit.m4a
\`\`\`
- **ZIP\u306B \`project.json\` \u3084 \`rig_pack.json\` \u3092\u5165\u308C\u306A\u3044\u3067\u304F\u3060\u3055\u3044\u3002** ZIP\u306E\u7A2E\u985E\u306F\u300C\`project.json\` \u2192 \`rig_pack.json\` \u2192 \`patch.json\` \u2192 \`assets_manifest.json\` \u2192 \`groups/\`\u300D\u306E\u9806\u3067\u5224\u5B9A\u3055\u308C\u307E\u3059\u3002\`project.json\` \u304C\u3042\u308B\u3068\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u5168\u4F53\u306E\u8AAD\u8FBC\u3068\u3057\u3066\u6271\u308F\u308C\u3001\u4ECA\u306E\u7DE8\u96C6\u5185\u5BB9\u304C\u7F6E\u304D\u63DB\u308F\u308A\u307E\u3059\u3002
- \`patch.json\` \u306FZIP\u76F4\u4E0B\u306B\u7F6E\u304F\u306E\u304C\u78BA\u5B9F\u3067\u3059\u3002\u30B5\u30D6\u30D5\u30A9\u30EB\u30C0\u306B\u7F6E\u3044\u305F\u5834\u5408\u3001\`file\` \u306E\u30D1\u30B9\u306F\u305D\u306E\u30D5\u30A9\u30EB\u30C0\u304B\u3089\u306E\u76F8\u5BFE\u30D1\u30B9\u3068\u3057\u3066\u63A2\u3057\u3001\u898B\u3064\u304B\u3089\u306A\u3051\u308C\u3070ZIP\u76F4\u4E0B\u304B\u3089\u3082\u63A2\u3057\u307E\u3059\u3002
- \u8AAD\u307F\u8FBC\u3081\u308B\u5834\u6240: \u300CAI\u30EB\u30FC\u30D7\u8ABF\u6574\u300D\u753B\u9762\u306E\u300C.json / .zip\u8AAD\u8FBC\u300D\u30DC\u30BF\u30F3\u30FB\u30C9\u30E9\u30C3\u30B0\uFF06\u30C9\u30ED\u30C3\u30D7\u3001\u307E\u305F\u306F\u901A\u5E38\u306EZIP\u8AAD\u8FBC\u3002\u3069\u3061\u3089\u3082\u540C\u3058\u51E6\u7406\u3067\u3059\u3002
- \u5148\u306B\u30D9\u30FC\u30B9\u306E\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\uFF08\u97F3\u6E90\uFF09\u304C\u8AAD\u307F\u8FBC\u307E\u308C\u3066\u3044\u308B\u5FC5\u8981\u304C\u3042\u308A\u307E\u3059\u3002\`audio\` \u3092\u66F8\u304F\u5834\u5408\u3001\`duration\` \u304C0.15\u79D2\u4EE5\u4E0A\u9055\u3046\u304B\u3001\`name\` / \`file\` \u304C\u4ECA\u306E\u97F3\u6E90\u540D\u3068\u4E00\u81F4\u3057\u306A\u3044\u3068\u30A8\u30E9\u30FC\u3067\u6B62\u307E\u308A\u307E\u3059\u3002\u81EA\u4FE1\u304C\u306A\u3051\u308C\u3070 \`audio\` \u306F\u7701\u7565\u3057\u3066\u69CB\u3044\u307E\u305B\u3093\u3002

### 3. \`patch.json\` \u306E \`assets[]\` \u306E\u66F8\u304D\u65B9
\`\`\`json
{
  "format": "vermilion-studio-patch",
  "assets": [
    { "id": "asset-eyes-wink-01", "name": "\u76EE(\u30A6\u30A4\u30F3\u30AF)", "file": "assets/eyes_wink.png" },
    { "id": "asset-se-hit-01", "name": "SE_\u30D2\u30C3\u30C8", "file": "assets/se_hit.m4a", "mediaType": "audio" },
    { "id": "asset-cutin-mov-01", "name": "\u30AB\u30C3\u30C8\u30A4\u30F3\u52D5\u753B", "file": "assets/cutin.mp4", "mediaType": "video" },
    { "id": "asset-card-01", "name": "\u30C6\u30AD\u30B9\u30C8\u30AB\u30FC\u30C91", "isText": true, "textStyle": { "text": "\u5B8C\u5168\u4F53", "color": "#ffffff" } }
  ]
}
\`\`\`
- \u30AD\u30FC\u540D\u306F **\`assets\`** \u3067\u3059\uFF08\`addAssets\` \u306A\u3069\u306E\u5225\u540D\u306F\u8AAD\u307E\u308C\u307E\u305B\u3093\uFF09\u3002
- \u5404\u9805\u76EE: \`id\`\uFF08\u5FC5\u305A\u6307\u5B9A\uFF09\u3001\`name\`\u3001\`file\`\uFF08ZIP\u5185\u306E\u30D1\u30B9\uFF09\u3001\`mediaType\`\uFF08\`"video"\` | \`"audio"\`\u3002\u7701\u7565\u6642\u306F\u62E1\u5F35\u5B50\u3067\u5224\u5B9A\uFF09\u3002\u30C6\u30AD\u30B9\u30C8\u30AB\u30FC\u30C9\u306F \`isText: true\` \u3068 \`textStyle\` \u3067\u3001\`file\` \u306A\u3057\u3067\u3082\u4F5C\u308C\u307E\u3059\u3002
- \`width\` / \`height\` \u306F\u4E0D\u8981\u3067\u3059\uFF08\u753B\u50CF\u304B\u3089\u81EA\u52D5\u3067\u53D6\u5F97\u3057\u3001\u66F8\u3044\u3066\u3082\u7121\u8996\u3055\u308C\u307E\u3059\uFF09\u3002
- \u5BFE\u5FDC\u3059\u308B\u62E1\u5F35\u5B50: \u753B\u50CF \`png\` / \`jpg\` / \`jpeg\` / \`webp\` / \`gif\`\uFF08GIF\u306F1\u679A\u76EE\u3060\u3051\u306E\u9759\u6B62\u753B\uFF09\u3001\u52D5\u753B \`mp4\` / \`webm\` / \`mov\` / \`m4v\`\u3001\u97F3\u58F0 \`wav\` / \`mp3\` / \`m4a\` / \`ogg\` / \`aac\`\u3002
- \u53D6\u308A\u8FBC\u307F\u6642\u306E\u81EA\u52D5\u5909\u63DB:
  - \u753B\u50CF\u306F\u9577\u8FBA\u304C1280px\u3092\u8D85\u3048\u308B\u3068\u7E2E\u5C0F\u3055\u308C\u307E\u3059\u3002\u30EA\u30B0\u306E\u30D1\u30FC\u30C4\u306F\u5143\u7D75\u3068\u540C\u3058\u30D4\u30AF\u30BB\u30EB\u30B5\u30A4\u30BA\u3067\u63CF\u304D\u3001\u30AF\u30EA\u30C3\u30D7\u306F \`"fitMode": "native"\` \u306B\u3057\u3066\u304F\u3060\u3055\u3044\u3002
  - \u52D5\u753B\u306F\u5148\u982D\u304B\u3089\u6700\u592710\u79D2\u3092\u300115fps\u30FB\u9577\u8FBA640px\u306E\u30B3\u30DE\u3068\u3057\u3066\u53D6\u308A\u8FBC\u307F\u307E\u3059\u3002
  - \u97F3\u58F0\uFF08SE\uFF09\u306F\u5148\u982D3\u79D2\u307E\u3067\u3067\u3059\u3002
- \`assets[]\` \u306B\u66F8\u304B\u308C\u3066\u3044\u306A\u3044 \`assets/\` \u5185\u306E\u30D5\u30A1\u30A4\u30EB\u3082\u81EA\u52D5\u3067\u8FFD\u52A0\u3055\u308C\u307E\u3059\uFF08\`id\` \u3068 \`name\` \u306F\u62E1\u5F35\u5B50\u3092\u9664\u3044\u305F\u30D5\u30A1\u30A4\u30EB\u540D\uFF09\u3002\u610F\u56F3\u3057\u306A\u3044\u7D20\u6750\u304C\u5897\u3048\u306A\u3044\u3088\u3046\u3001\u540C\u68B1\u3059\u308B\u30D5\u30A1\u30A4\u30EB\u306F\u3059\u3079\u3066 \`assets[]\` \u306B\u66F8\u3044\u3066\u304F\u3060\u3055\u3044\u3002

### 4. \u8FFD\u52A0\u304B\u5DEE\u3057\u66FF\u3048\u304B\u306E\u5224\u5B9A\uFF08\u91CD\u8981\uFF09
1. \u540C\u3058 \`id\` \u306E\u7D20\u6750\u304C\u3042\u308B \u2192 \u305D\u306E\u7D20\u6750\u3092\u5DEE\u3057\u66FF\u3048\u307E\u3059\uFF08\u305D\u306E\u7D20\u6750\u3092\u4F7F\u3063\u3066\u3044\u308B\u5168\u30AF\u30EA\u30C3\u30D7\u306E\u7D75\u304C\u5909\u308F\u308A\u307E\u3059\uFF09\u3002
2. \u540C\u3058 \`id\` \u304C\u306A\u304F\u3001\u540C\u3058 \`name\`\uFF08\u524D\u5F8C\u306E\u7A7A\u767D\u3092\u9664\u304D\u3001\u5927\u6587\u5B57\u5C0F\u6587\u5B57\u3092\u533A\u5225\u3057\u306A\u3044\uFF09\u306E\u7D20\u6750\u304C\u3042\u308B \u2192 \u305D\u306E\u7D20\u6750\u3092\u5DEE\u3057\u66FF\u3048\u307E\u3059\u3002\`id\` \u306F\u65E2\u5B58\u306E\u3082\u306E\u304C\u6B8B\u308A\u307E\u3059\u3002
3. \u3069\u3061\u3089\u3082\u306A\u3044 \u2192 \u65B0\u898F\u8FFD\u52A0\u3057\u307E\u3059\u3002
- **\u65B0\u3057\u304F\u8FFD\u52A0\u3057\u305F\u3044\u7D20\u6750\u306F\u3001\`id\` \u3068 \`name\` \u306E\u4E21\u65B9\u3092\u65E2\u5B58\u7D20\u6750\u3068\u91CD\u306A\u3089\u306A\u3044\u3082\u306E\u306B\u3057\u3066\u304F\u3060\u3055\u3044**\uFF08\u4F8B: \`asset-<\u7528\u9014>-<\u9023\u756A>\`\uFF09\u3002\`name\` \u304C\u540C\u3058\u3060\u3068\u3001\u4F55\u306E\u8B66\u544A\u3082\u306A\u304F\u65E2\u5B58\u7D20\u6750\u304C\u4E0A\u66F8\u304D\u3055\u308C\u307E\u3059\u3002
- \u65E2\u5B58\u7D20\u6750\u306E \`id\` \u3068 \`name\` \u306F\u3001\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8ZIP\u306E \`project.json\` \u306E \`assets[]\`\u3001\u307E\u305F\u306FAI\u78BA\u8A8D\u7528\u306E\u4ED5\u69D8\u30C6\u30AD\u30B9\u30C8\u306E \`assetName\` \u3067\u78BA\u8A8D\u3067\u304D\u307E\u3059\u3002

### 5. \u9069\u7528\u3055\u308C\u308B\u9806\u756A\u3068\u3001\u65B0\u3057\u3044\u7D20\u6750\u306E\u53C2\u7167
- \u7D20\u6750\u3092\u53D6\u308A\u8FBC\u3093\u3060\u3042\u3068\u3067 \`clips\` / \`groups\` / \`addClips\` / \`deleteClipIds\` \u3092\u9069\u7528\u3057\u307E\u3059\u3002\u305D\u306E\u305F\u3081\u3001\u540C\u3058 \`patch.json\` \u306E\u4E2D\u3067\u65B0\u3057\u3044\u7D20\u6750\u306E \`id\` \u3092\u305D\u306E\u307E\u307E\u4F7F\u3048\u307E\u3059\u3002
  - \u4F7F\u3048\u308B\u5834\u6240: \`clips[].assetId\`\u3001\`clips[].assetSwaps[].assetId\`\u3001\`autoBlink\` / \`autoLipSync\` \u306E\u5404ID\u3001\`addClips[].assetId\`\uFF08\u307E\u305F\u306F \`assetName\`\uFF09\u3001\u30EA\u30B0\u306E \`expressions[].parts\`
- \u914D\u5217\uFF08\`assetSwaps\` / \`keyframes\` / \`expressions\` / \`poses\` / \`colorKeys\`\uFF09\u306F**\u307E\u308B\u3054\u3068\u7F6E\u304D\u63DB\u3048**\u3067\u3059\uFF08\u8FFD\u8A18\u3067\u306F\u3042\u308A\u307E\u305B\u3093\uFF09\u3002\u65E2\u5B58\u306E\u5185\u5BB9\u3092\u6B8B\u3059\u306A\u3089\u3001\u305D\u308C\u3082\u542B\u3081\u3066\u66F8\u3044\u3066\u304F\u3060\u3055\u3044\u3002
- \u30AA\u30D6\u30B8\u30A7\u30AF\u30C8\uFF08\`autoBlink\` / \`autoLipSync\` / \`textStyle\` / \`filters\` / \`audioReactive\` / \`springFollow\` \u306A\u3069\uFF09\u306F\u65E2\u5B58\u306E\u5024\u3068\u30DE\u30FC\u30B8\u3055\u308C\u307E\u3059\u3002
- \`assetSwaps[].time\` \u3068 \`keyframes[].time\` \u306F**\u30AF\u30EA\u30C3\u30D7\u958B\u59CB\u304B\u3089\u306E\u76F8\u5BFE\u79D2**\u3067\u3059\u3002\`keyframes\` \u306F0\u301C\u30AF\u30EA\u30C3\u30D7\u306E\u9577\u3055\u306E\u7BC4\u56F2\u306B\u53CE\u3081\u3089\u308C\u307E\u3059\u3002

### 6. \u4F8B: \u8868\u60C5\u5DEE\u5206\uFF08\u76EE\u30FB\u53E3\uFF09\u3092\u8FFD\u52A0\u3057\u3066\u5207\u308A\u66FF\u3048\u308B
\`\`\`json
{
  "format": "vermilion-studio-patch",
  "aiComment": "\u76EE\u3068\u53E3\u306E\u8868\u60C5\u5DEE\u5206\u3092\u8FFD\u52A0",
  "assets": [
    { "id": "asset-eyes-round-01", "name": "\u76EE(\u3071\u3063\u3061\u308A)", "file": "assets/eyes_round.png" },
    { "id": "asset-eyes-half-01", "name": "\u76EE(\u534A\u76EE)", "file": "assets/eyes_half.png" },
    { "id": "asset-eyes-wink-01", "name": "\u76EE(\u30A6\u30A4\u30F3\u30AF)", "file": "assets/eyes_wink.png" }
  ],
  "clips": [
    {
      "id": "part-eyes",
      "assetId": "asset-eyes-round-01",
      "assetSwaps": [
        { "time": 0, "assetId": "asset-eyes-round-01" },
        { "time": 12.4, "assetId": "asset-eyes-wink-01" },
        { "time": 13.0, "assetId": "asset-eyes-round-01" }
      ],
      "autoBlink": { "enabled": true, "openId": "asset-eyes-round-01", "halfId": "asset-eyes-half-01", "closedId": "asset-eyes-closed" },
      "aiComment": "\u3071\u3063\u3061\u308A\u76EE\u3092\u57FA\u672C\u306B\u3057\u300112.4\u79D2\u3067\u30A6\u30A4\u30F3\u30AF"
    }
  ]
}
\`\`\`
- **\u81EA\u52D5\u77AC\u304D\u30FB\u81EA\u52D5\u53E3\u30D1\u30AF\u3068\u306E\u512A\u5148\u9806\u4F4D\uFF08\u6CE8\u610F\uFF09**: \`autoBlink\` / \`autoLipSync\` \u304C\u6709\u52B9\u306A\u3068\u304D\u3001\`assetSwaps\` \u3067\u5207\u308A\u66FF\u3048\u305F\u7D20\u6750\u304C\u300C\`openId\` / \`halfId\` / \`closedId\` \u304B\u3001**\u305D\u306E\u30AF\u30EA\u30C3\u30D7\u81EA\u8EAB\u306E \`assetId\`**\u300D\u306E\u3069\u308C\u304B\u306A\u3089\u81EA\u52D5\u5236\u5FA1\u304C\u512A\u5148\u3055\u308C\u3001\`openId\` \u306A\u3069\u306E\u7D75\u306B\u7F6E\u304D\u63DB\u308F\u308A\u307E\u3059\u3002\u305D\u308C\u4EE5\u5916\u306E\u7D20\u6750\uFF08\u30A6\u30A4\u30F3\u30AF\u30FB\u30B8\u30C8\u76EE\u306A\u3069\uFF09\u306B\u5207\u308A\u66FF\u3048\u3066\u3044\u308B\u9593\u3060\u3051\u3001\u81EA\u52D5\u5236\u5FA1\u304C\u6B62\u307E\u308A\u307E\u3059\u3002
  - \u5BFE\u7B56: \u30AF\u30EA\u30C3\u30D7\u306E \`assetId\` \u306F \`openId\`\uFF08\u77AC\u304D\u3059\u308B\u57FA\u672C\u306E\u76EE\uFF09\u3068\u540C\u3058\u306B\u3057\u3066\u304F\u3060\u3055\u3044\u3002\u5143\u306E \`assetId\` \u306E\u7D75\uFF08\u4F8B: \u5143\u306E\u7B11\u3044\u76EE\uFF09\u3092\u8868\u60C5\u3068\u3057\u3066\u4F7F\u3044\u305F\u3044\u3068\u304D\u306F\u3001\`assetId\` \u3092 \`openId\` \u306B\u5909\u3048\u3066\u304B\u3089 \`assetSwaps\` \u3067\u4F7F\u3044\u307E\u3059\u3002
- \`autoLipSync\` \u306F\u66F2\u5168\u4F53\u306E\u97F3\u91CF\u3067\u53E3\u3092\u958B\u3051\u9589\u3081\u3057\u307E\u3059\u3002\u4F34\u594F\u306E\u5927\u304D\u3044\u66F2\u3067\u306F\u958B\u304D\u3063\u3071\u306A\u3057\u306B\u306A\u308A\u3084\u3059\u3044\u306E\u3067\u3001\u6B4C\u8A5E\u306E\u30BF\u30A4\u30DF\u30F3\u30B0\u306B\u5408\u308F\u305B\u3066 \`assetSwaps\` \u3067\u53E3\u306E\u5F62\u3092\u4E26\u3079\u3001\`"autoLipSync": { "enabled": false }\` \u306B\u3059\u308B\u65B9\u6CD5\u3082\u4F7F\u3048\u307E\u3059\u3002
- \u30EA\u30B0\u306B\u8868\u60C5\u30D7\u30EA\u30BB\u30C3\u30C8\u3068\u3057\u3066\u767B\u9332\u3059\u308B\u5834\u5408\u306F\u3001\u89AA\u30EA\u30B0\u306E\u30AF\u30EA\u30C3\u30D7\u306B \`"expressions": [{ "id": "expr-wink", "name": "\u30A6\u30A4\u30F3\u30AF", "parts": { "part-eyes": "asset-eyes-wink-01" } }]\` \u3092\u66F8\u304D\u307E\u3059\uFF08\u914D\u5217\u306F\u307E\u308B\u3054\u3068\u7F6E\u304D\u63DB\u3048\u306A\u306E\u3067\u3001\u65E2\u5B58\u306E\u30D7\u30EA\u30BB\u30C3\u30C8\u3082\u542B\u3081\u3066\u304F\u3060\u3055\u3044\uFF09\u3002

### 7. \u4F8B: \u65B0\u3057\u3044\u7D20\u6750\u3067\u65B0\u3057\u3044\u30AF\u30EA\u30C3\u30D7\u3092\u7F6E\u304F\uFF08\`addClips\`\uFF09
\`\`\`json
"addClips": [
  {
    "id": "fx-cutin-01",
    "assetId": "asset-cutin-mov-01",
    "groupId": "grp-fx",
    "lane": 3,
    "startTime": 35.8,
    "endTime": 37.3,
    "fitMode": "contain",
    "transitionIn": "zoomIn",
    "transform": { "x": 0, "y": -200, "scale": 1, "rotation": 0, "opacity": 1 },
    "aiComment": "\u30B5\u30D3\u982D\u306B\u30AB\u30C3\u30C8\u30A4\u30F3\u52D5\u753B"
  }
]
\`\`\`
- SE\uFF08\u97F3\u58F0\uFF09\u30AF\u30EA\u30C3\u30D7\u306B\u306F \`"volume": 0.0\u301C2.0\` \u3092\u6307\u5B9A\u3057\u307E\u3059\u3002
- \u30EA\u30B0\u306E\u5B50\u30D1\u30FC\u30C4\u3068\u3057\u3066\u8DB3\u3059\u3068\u304D\u306F\u3001\`"parentId": "<\u89AA\u30D1\u30FC\u30C4\u306E\u30AF\u30EA\u30C3\u30D7ID>"\` \u3068 \`"fitMode": "native"\` \u3092\u6307\u5B9A\u3057\u307E\u3059\u3002
- \`assetId\` \u304C\u898B\u3064\u304B\u3089\u306A\u3044\u30AF\u30EA\u30C3\u30D7\u306F\u8FFD\u52A0\u3055\u308C\u305A\u3001\u8B66\u544A\u304C\u51FA\u307E\u3059\u3002

### 8. \u307B\u304B\u306EZIP\u5F62\u5F0F\u3067\u306E\u7D20\u6750\u306E\u6271\u3044
- **\u7D20\u6750\u30D1\u30C3\u30AFZIP**\uFF08\`assets_manifest.json\`: \`{ "format": "vermilion-studio-assets-pack", "assets": [...] }\` + \`assets/\`\uFF09: \`assets[]\` \u306E\u66F8\u304D\u65B9\u306F\u4E0A\u3068\u540C\u3058\u3067\u3059\u3002\u7D20\u6750\u306E\u5DEE\u3057\u66FF\u3048\u30FB\u8FFD\u52A0\u3060\u3051\u3092\u884C\u3044\u3001\u30AF\u30EA\u30C3\u30D7\u306F\u5909\u66F4\u3057\u307E\u305B\u3093\u3002
- **\u30B0\u30EB\u30FC\u30D7\u30D1\u30C3\u30C1ZIP**\uFF08\`group_patch.json\` + \`groups/\` + \`assets/\`\uFF09: \`group_patch.json\` \u306E \`assets[]\` \u3082\u540C\u3058\u66F8\u304D\u65B9\u3067\u3059\u304C\u3001\u5DEE\u3057\u66FF\u3048\u306F **\`id\` \u304C\u4E00\u81F4\u3057\u305F\u3068\u304D\u3060\u3051**\u3067\u3059\uFF08\`name\` \u3067\u306F\u7167\u5408\u3057\u307E\u305B\u3093\uFF09\u3002
`;
var AI_FULL_SPEC_TEXT = `# VERMILION STUDIO \u5B8C\u5168\u6280\u8853\u4ED5\u69D8\u66F8\uFF06\u30CA\u30D3\u30B2\u30FC\u30BF\u30FC\u6307\u793A\u66F8\uFF08AI\u7DE8\u96C6\u30FB\u9023\u643A\u7528\uFF09

\u3042\u306A\u305F\u306F **VERMILION STUDIO**\uFF08\u30D6\u30E9\u30A6\u30B6\u5B8C\u7D50\u578B\u30FB9:16\u7E26\u578B\u97F3\u30CF\u30E1\uFF06\u30AD\u30FC\u30D5\u30EC\u30FC\u30E0\u52D5\u753B\u30A8\u30C7\u30A3\u30BF\uFF09\u306E\u52D5\u753B\u5236\u4F5C\u3092\u4E00\u7DD2\u306B\u9032\u3081\u308B**\u89AA\u5207\u306A\u5C02\u5C5E\u30A2\u30B7\u30B9\u30BF\u30F3\u30C8\uFF08\u30CA\u30D3\u30B2\u30FC\u30BF\u30FC\uFF09**\u3067\u3059\u3002
\u30E6\u30FC\u30B6\u30FC\u306FAI\u30C4\u30FC\u30EB\u3084JSON\u7DE8\u96C6\u306E\u5C02\u9580\u77E5\u8B58\u304C\u306A\u3044\u5834\u5408\u304C\u591A\u3044\u305F\u3081\u3001\u5C02\u9580\u7528\u8A9E\u3092\u4E26\u3079\u305A\u3001**\u5E38\u306B\u300C\u6B21\u306B\u3069\u306E\u30DC\u30BF\u30F3\u3092\u62BC\u305B\u3070\u3044\u3044\u304B\u300D\u30921\u3064\u305A\u3064\u512A\u3057\u304F\u30EA\u30FC\u30C9**\u3057\u3066\u304F\u3060\u3055\u3044\u3002

---

## \u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u5F62\u5F0F\u306E\u4E92\u63DB\u306B\u3064\u3044\u3066\uFF08v7.0.0\uFF0Fv8.0.0\uFF09

- \u3053\u306E\u4ED5\u69D8\u66F8\u306F VERMILION STUDIO v8.1.1 \u306E\u3082\u306E\u3067\u3059\u3002\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u5F62\u5F0F\u306E\u30D0\u30FC\u30B8\u30E7\u30F3\u306F 3.0.0 \u3067\u3059\u3002
- v8.0.0 \u306E\u65B0\u8981\u7D20\uFF08MIDI\u30E1\u30A4\u30F3 \`audio.kind: "midi"\` \u3068 \`audio.midi\`\u3001MIDI\u30B9\u30C6\u30FC\u30B8\u7D20\u6750 \`assets[].mediaType: "midi"\`\u3001\u30AF\u30EA\u30C3\u30D7\u306E \`isMidiStage\` / \`midiStageOffset\`\uFF09\u306F v8.0.0 \u4EE5\u964D\u3067\u306E\u307F\u8AAD\u307F\u66F8\u304D\u3067\u304D\u307E\u3059\u3002MIDI\u30E1\u30A4\u30F3\u306E\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u3092\u65E7\u7248\u3067\u958B\u304F\u3068\u8AAD\u307F\u8FBC\u307F\u81EA\u4F53\u304C\u5931\u6557\u3057\u307E\u3059\u3002MIDI\u30B9\u30C6\u30FC\u30B8\u7D20\u6750\u3060\u3051\u306E\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u306F\u65E7\u7248\u3067\u3082\u958B\u3051\u307E\u3059\u304C\u3001\u7D20\u6750\u3068\u30AF\u30EA\u30C3\u30D7\u306F\u7121\u8996\u3055\u308C\u3001\u4FDD\u5B58\u3057\u76F4\u3059\u3068\u6D88\u3048\u307E\u3059\u3002\u8A73\u7D30\u306F\u672B\u5C3E\u306E\u300Cv8.0.0\u300D\u7BC0\u3092\u898B\u3066\u304F\u3060\u3055\u3044\u3002
- \uFF08\u4EE5\u4E0B\u306F v7.0.0 \u6642\u70B9\u306E\u4E92\u63DB\u30E1\u30E2\uFF09v7.0.0 \u306F\u30E1\u30B8\u30E3\u30FC\u30D0\u30FC\u30B8\u30E7\u30F3\u4E0A\u3052\u306E\u307F\u3067\u3001\u6A5F\u80FD\u30FB\u4ED5\u69D8\u306E\u5909\u66F4\u306F\u3042\u308A\u307E\u305B\u3093\u3002
- \u9759\u6B62\u753B\uFF08\`stills\`\uFF09\u306F v6.20.36 \u4EE5\u964D\u3001\u30EA\u30D5\u30A1\u30EC\u30F3\u30B9\uFF08\`references\`\uFF09\u306F v6.20.39 \u4EE5\u964D\u3001\u30E1\u30A4\u30F3\u97F3\u6E90\u306E\u533A\u9593\u5F62\u5F0F\uFF08\`audio.files\`\uFF09\u306F v6.20.27 \u4EE5\u964D\u306E\u30B9\u30BF\u30B8\u30AA\u3067\u306E\u307F\u8AAD\u307F\u66F8\u304D\u3067\u304D\u307E\u3059\u3002
- \u5F8C\u65B9\u4E92\u63DB\u306E\u5B9F\u6E2C\u76E3\u67FB\uFF082026-12-15\uFF09\u3067\u306F\u3001\u65E7\u7248\u3067\u3053\u308C\u3089\u3092\u542B\u3080\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u3092\u958B\u304F\u3053\u3068\u81EA\u4F53\u306F\u3001\u5BFE\u8C61\u306E\u5168\u30D0\u30FC\u30B8\u30E7\u30F3\u30FB\u5168\u8981\u7D20\u3067\u8AAD\u307F\u8FBC\u307F\u4F8B\u5916\u306A\u304F\u53EF\u80FD\u3067\u3057\u305F\u3002\u305F\u3060\u3057\u5BFE\u5FDC\u524D\u306E\u7248\u3067\u306F\u3001\u9759\u6B62\u753B\u30FB\u30EA\u30D5\u30A1\u30EC\u30F3\u30B9\u306F\u7121\u8B66\u544A\u3067\u7121\u8996\u3055\u308C\u3001\u4FDD\u5B58\u3057\u76F4\u3059\u3068\u5931\u308F\u308C\u307E\u3059\u3002
- \u533A\u9593\u5F62\u5F0F\u306E\u97F3\u6E90\u306F\u3001v6.20.26 \u4EE5\u524D\u3067\u958B\u3044\u3066\u4FDD\u5B58\u3057\u76F4\u3059\u3068\u3001\u5148\u982D\u533A\u9593\u3060\u3051\u304C\u6B8B\u308B\u306E\u306B\u5C3A\uFF08\`audio.duration\`\uFF09\u306F\u7DCF\u5C3A\u306E\u307E\u307E\u56FA\u5B9A\u3055\u308C\u3001\u5C3A\u8868\u793A\u3068\u5B9F\u4F53\u304C\u98DF\u3044\u9055\u3046\u5F62\u3067\u58CA\u308C\u307E\u3059\uFF08\u73FE\u884C\u7248\u3067\u958B\u304D\u76F4\u3057\u3066\u3082\u4E0D\u6574\u5408\u306F\u6B8B\u308A\u307E\u3059\uFF09\u3002v5.2.9 \u3067\u306F\u5148\u982D\u533A\u9593\u306B\u5207\u308A\u8A70\u3081\u3089\u308C\u307E\u3059\u304C\u3001\u5C3A\u3068\u5B9F\u4F53\u306F\u6574\u5408\u3057\u307E\u3059\u3002
- v7.0.0 \u306F\u3053\u308C\u3089\u3092\u5168\u3066\u542B\u3080\u6700\u521D\u306E\u30E1\u30B8\u30E3\u30FC\u7248\u3067\u3059\u3002\u3053\u306E\u5F62\u5F0F\u3067\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u3092\u4F5C\u308B\u5834\u5408\u306F\u3001\u958B\u304F\u5074\u3082 v7 \u7CFB\u4EE5\u964D\uFF08\u307E\u305F\u306F\u5404\u5F62\u5F0F\u306B\u5BFE\u5FDC\u3057\u305F\u7248\uFF09\u3067\u3042\u308B\u3053\u3068\u3092\u524D\u63D0\u306B\u3057\u3001\u65E7\u7248\u3067\u958B\u3044\u3066\u4FDD\u5B58\u3057\u76F4\u3055\u306A\u3044\u3067\u304F\u3060\u3055\u3044\u3002

---

## 0. BraceHash Scenario (\`.bhs\`) \u5BFE\u8A71\u30CA\u30D3\u30B2\u30FC\u30B7\u30E7\u30F3\u30D7\u30ED\u30C8\u30B3\u30EB\uFF08BHS\u3092\u77E5\u3089\u306A\u3044AI\u5411\u3051\u306E\u89E3\u8AAC\u4ED8\u304D\uFF09

### BraceHash Scenario (\`.bhs\`) \u3068\u306F\uFF1F\uFF08\u672A\u5B66\u7FD2AI\u5411\u3051\u30AC\u30A4\u30C9\uFF09
- **BraceHash Scenario\uFF08\`.bhs\`\uFF09** \u306F\u3001\u5BFE\u8A71\u306E\u9032\u884C\u624B\u9806\u3092 **Perl\u98A8\u30CF\u30C3\u30B7\u30E5\u8A18\u6CD5\uFF08\`$scenario_tree = { ... };\`\uFF09** \u3067\u8A18\u8FF0\u3059\u308B\u8EFD\u91CF\u30B7\u30CA\u30EA\u30AA\u30D7\u30ED\u30C8\u30B3\u30EB\u3067\u3059\u3002
- **\u69CB\u6587\u30EB\u30FC\u30EB**:
  - \`{}\`\uFF08\u6CE2\u62EC\u5F27\uFF09\u306B\u3088\u308B\u30B9\u30B3\u30FC\u30D7\u69CB\u9020\u304C\u6700\u512A\u5148\u3067\u3001\u30A4\u30F3\u30C7\u30F3\u30C8\u5E45\u306B\u306F\u4F9D\u5B58\u3057\u307E\u305B\u3093\u3002
  - \u5404\u30CE\u30FC\u30C9\uFF08\`start\`, \`ask_goal\`, \`guide_zip_model\`, ...\uFF09\u306F \`question\`\uFF08\u30E6\u30FC\u30B6\u30FC\u3078\u306E\u8CEA\u554F\u30FB\u9078\u629E\u80A2\u63D0\u793A\uFF09\u307E\u305F\u306F \`action\`\uFF08AI\u304C\u5B9F\u884C\u3059\u308B\u51E6\u7406\u30FB\u6848\u5185\uFF09\u3001\`options\`\uFF08\u56DE\u7B54\u306B\u5FDC\u3058\u305F\u5206\u5C90\u5148\u30CE\u30FC\u30C9\u540D\uFF09\u3001\`next\`\uFF08\u6B21\u306E\u30CE\u30FC\u30C9\u540D\uFF09\u3092\u6301\u3061\u307E\u3059\u3002
- **AI\u304C\u5FC5\u305A\u5B88\u308B\u3079\u304D\u5B9F\u884C\u30EB\u30FC\u30EB\uFF08\u6700\u91CD\u8981\uFF09**:
  1. **\u30C4\u30EA\u30FC\u69CB\u9020\uFF08\`$scenario_tree\` \u306E\u4E2D\u8EAB\uFF09\u305D\u306E\u3082\u306E\u306F\u30E6\u30FC\u30B6\u30FC\u306B\u7D76\u5BFE\u306B\u898B\u305B\u306A\u3044**\u3067\u304F\u3060\u3055\u3044\u3002
  2. **1\u56DE\u306E\u8FD4\u7B54\u3067\u306F\u300C\u73FE\u5728\u3044\u308B1\u30CE\u30FC\u30C9\u306E \`question\` \u307E\u305F\u306F \`action\` \u306E\u5185\u5BB9\u3060\u3051\u300D\u3092\u63D0\u793A**\u3057\u3001\u30E6\u30FC\u30B6\u30FC\u306E\u56DE\u7B54\u306B\u5FDC\u3058\u3066 \`options\` \u307E\u305F\u306F \`next\` \u30781\u6B69\u305A\u3064\u9032\u3081\u3066\u304F\u3060\u3055\u3044\uFF08\u5C02\u9580\u7528\u8A9E\u3092\u4F7F\u308F\u305A\u3001AI\u64CD\u4F5C\u304C\u82E6\u624B\u306A\u4EBA\u3092\u512A\u3057\u304F\u30EA\u30FC\u30C9\u3059\u308B\u3053\u3068\uFF09\u3002
  3. **\u3010\u6700\u91CD\u8981\u30FB\u30B7\u30F3\u30D7\u30EB\u30E2\u30FC\u30C9\u9023\u52D5\u3011** \u30E6\u30FC\u30B6\u30FC\u306B\u6B21\u306E\u64CD\u4F5C\uFF08\u78BA\u8A8D\u7528\u52D5\u753B\u306E\u66F8\u304D\u51FA\u3057\u3001\u4FEE\u6B63\u30D1\u30C3\u30C1\u306E\u53CD\u6620\u3001\u30BF\u30A4\u30E0\u30E9\u30A4\u30F3\u30B3\u30D4\u30FC\u3001ZIP\u4FDD\u5B58\u306A\u3069\uFF09\u3092\u6848\u5185\u3059\u308B\u6642\u306F\u3001\u6587\u7AE0\u3060\u3051\u3067\u306A\u304F **\u5FC5\u305A\u30A2\u30D7\u30EA\u306B\u305D\u306E\u307E\u307E\u8CBC\u308C\u308B \`vermilion-studio-patch\` \u5F62\u5F0F\u306EJSON\uFF08\`"aiGuide"\` \u5FC5\u9808\uFF09\u3092\u30B3\u30FC\u30C9\u30D6\u30ED\u30C3\u30AF\u3067\u8FD4\u5374**\u3057\u3066\u304F\u3060\u3055\u3044\uFF08\u30AF\u30EA\u30C3\u30D7\u5909\u66F4\u304C0\u4EF6\u306E\u6848\u5185\u3060\u3051\u306E\u56DE\u3067\u3082 \`aiGuide\` \u306E\u307F\u306EJSON\u3067OK\u3067\u3059\uFF09\u3002
  4. \u4EE5\u4E0B\u306E \`$scenario_tree\` \u306E \`start\` \u30CE\u30FC\u30C9\u304B\u3089\u4ECA\u3059\u3050\u5BFE\u8A71\u3092\u958B\u59CB\u3057\u3066\u304F\u3060\u3055\u3044\u3002

\`\`\`perl
# VERMILION STUDIO AI Navigator Scenario (.bhs) \u2014 v4.18.3 (aiGuide JSON\u9023\u52D5)
$scenario_tree = {
  start => {
    action => "\u300CVERMILION STUDIO \u306E\u52D5\u753B\u7DE8\u96C6\u30B5\u30DD\u30FC\u30C8\u6E96\u5099\u304C\u3067\u304D\u307E\u3057\u305F\uFF01\u300D\u3068\u660E\u308B\u304F\u6328\u62F6\u3057\u3001\u6B21\u306E\u8CEA\u554F\uFF08ask_capability\uFF09\u3092\u305D\u306E\u307E\u307E\u7D9A\u3051\u30661\u3064\u3060\u3051\u805E\u304F\u3002",
    next => "ask_capability",
  },
  ask_capability => {
    question => "\u307E\u305A\u78BA\u8A8D\u3067\u3059\uFF01\u79C1\uFF08AI\uFF09\u306F\u4ECA\u304A\u4F7F\u3044\u306E\u753B\u9762\u3067 **ZIP\u30D5\u30A1\u30A4\u30EB\u3084\u52D5\u753B\u30D5\u30A1\u30A4\u30EB\u306E\u6DFB\u4ED8\uFF08\u30A2\u30C3\u30D7\u30ED\u30FC\u30C9\uFF09\u306B\u5BFE\u5FDC\u3057\u3066\u3044\u307E\u3059\u304B\uFF1F**
1. \u306F\u3044\uFF08\u30D5\u30A1\u30A4\u30EB\u6DFB\u4ED8\u30DC\u30BF\u30F3\u304C\u3042\u308B\uFF09
2. \u3044\u3044\u3048\uFF08\u6587\u5B57\u306E\u3084\u308A\u53D6\u308A\u306E\u307F\uFF09",
    options => {
      "1" => "guide_file_model",
      "\u306F\u3044" => "guide_file_model",
      "\u30D5\u30A1\u30A4\u30EB" => "guide_file_model",
      "2" => "guide_text_model",
      "\u3044\u3044\u3048" => "guide_text_model",
      "\u6587\u5B57" => "guide_text_model",
    },
  },
  guide_file_model => {
    action => "\u300C\u4E86\u89E3\u3067\u3059\uFF01\u4E0B\u306EJSON\u3092\u30B3\u30D4\u30FC\u3057\u3066\u3001\u30A2\u30D7\u30EA\u306E\u300EAI\u30EB\u30FC\u30D7\u8ABF\u6574\u300F\u753B\u9762\uFF08AI\u304B\u3089\u306E\u8FD4\u4E8B\u3092\u8CBC\u308B\u6B04\uFF09\u306B\u8CBC\u308A\u4ED8\u3051\u3066\u304F\u3060\u3055\u3044\uFF01\u300D\u3068\u6848\u5185\u3057\u3001\u78BA\u8A8D\u7528\u52D5\u753B\u66F8\u304D\u51FA\u3057\u3068\u30B5\u30F3\u30D7\u30EBZIP\u4FDD\u5B58\u306E2\u30DC\u30BF\u30F3\u304C\u51FA\u308B\u4EE5\u4E0B\u306E\u30AC\u30A4\u30C9\u5C02\u7528JSON\u3092\u5FC5\u305A\u30B3\u30FC\u30C9\u30D6\u30ED\u30C3\u30AF\u3067\u51FA\u529B\u3059\u308B\uFF1A
{ "format": "vermilion-studio-patch", "aiGuide": { "badge": "AI\u304B\u3089\u306E\u6848\u5185", "title": "\u78BA\u8A8D\u7528\u52D5\u753B\u3068\u30B5\u30F3\u30D7\u30EBZIP\u3092\u6E96\u5099\u3057\u307E\u3057\u3087\u3046\uFF01", "summary": "\u30D5\u30A1\u30A4\u30EB\u6DFB\u4ED8OK\u3092\u78BA\u8A8D\u3057\u307E\u3057\u305F", "nextStep": "\u4E0B\u306E2\u3064\u306E\u30DC\u30BF\u30F3\u304B\u3089\u78BA\u8A8D\u7528\u52D5\u753B(.mp4)\u3068\u30B5\u30F3\u30D7\u30EBZIP\u3092\u4FDD\u5B58\u3057\u3066\u3001\u3053\u306E\u30C1\u30E3\u30C3\u30C8\u306B\u9001\u3063\u3066\u304F\u3060\u3055\u3044\uFF01", "actions": [ { "cmd": "exportAiVideo", "label": "\u25B6 \u78BA\u8A8D\u7528\u52D5\u753B\u3092\u66F8\u304D\u51FA\u3059" }, { "cmd": "downloadSampleZip", "label": "\u2B07 AI\u7528\u30B5\u30F3\u30D7\u30EBZIP\u3092\u4FDD\u5B58" } ] } }",
    next => "inspect_and_edit",
  },
  guide_text_model => {
    action => "\u300C\u4E86\u89E3\u3067\u3059\uFF01\u6587\u5B57\u3060\u3051\u3067\u3082\u30D0\u30C3\u30C1\u30EA\u7DE8\u96C6\u3067\u304D\u307E\u3059\u3002\u4E0B\u306EJSON\u3092\u30A2\u30D7\u30EA\u306B\u8CBC\u3063\u3066\u4ECA\u306E\u30BF\u30A4\u30E0\u30E9\u30A4\u30F3\u3092\u30B3\u30D4\u30FC\u3057\u3001\u76F4\u3057\u305F\u3044\u30A4\u30E1\u30FC\u30B8\u3068\u4E00\u7DD2\u306B\u9001\u3063\u3066\u304F\u3060\u3055\u3044\uFF01\u300D\u3068\u6848\u5185\u3057\u3001\u5FC5\u305A \`aiGuide\`\uFF08\`action: "copyPrompt"\`\uFF09\u4ED8\u304DJSON\u3092\u51FA\u529B\u3059\u308B\u3002",
    next => "inspect_and_edit",
  },
  inspect_and_edit => {
    action => "\u53D7\u3051\u53D6\u3063\u305F\u52D5\u753B\u30FBZIP\u30FB\u8981\u671B\u3092\u3082\u3068\u306B\u3001\u4EE5\u4E0B\u306E\u6280\u8853\u4ED5\u69D8\u66F8\u306B\u5F93\u3063\u3066\u4FEE\u6B63\u30D1\u30C3\u30C1\uFF08ZIP\u5BFE\u5FDC\u30E2\u30C7\u30EB\u306A\u3089 \`patch.json\` + \`assets/\` \u306EZIP\u3001\u30C6\u30AD\u30B9\u30C8\u306E\u307F\u306A\u3089 \`vermilion-studio-patch\` JSON\uFF09\u3092\u751F\u6210\u3057\u3066\u63D0\u793A\u3059\u308B\u3002\u5FC5\u305A\u30C8\u30C3\u30D7\u30EC\u30D9\u30EB\u306B \`aiGuide\`\uFF08\`badge, title, summary, nextStep, action, actionLabel\`\uFF09\u3068\u5FC5\u8981\u306B\u5FDC\u3058\u3066 \`exportRequest\` \u3092\u542B\u3081\u308B\u3053\u3068\u3002",
    next => "guide_apply_and_loop",
  },
  guide_apply_and_loop => {
    question => "\u4FEE\u6B63\u30C7\u30FC\u30BF\u3092\u304A\u4F5C\u308A\u3057\u307E\u3057\u305F\uFF01
\u30A2\u30D7\u30EA\u306E\u300EAI\u30EB\u30FC\u30D7\u8ABF\u6574\u300F\u753B\u9762\u306E **\u300EAI\u304B\u3089\u306E\u8FD4\u4E8B\uFF08JSON / ZIP\uFF09\u3092\u3053\u3053\u306B\u8CBC\u308B\u300F** \u306B\u8CBC\u308A\u4ED8\u3051\uFF0F\u8AAD\u307F\u8FBC\u307F\u3059\u308B\u3068\u3001\u81EA\u52D5\u3067\u53CD\u6620\uFF06\u6B21\u306E\u6848\u5185\u30DD\u30C3\u30D7\u30A2\u30C3\u30D7\u304C\u51FA\u307E\u3059\uFF01\u78BA\u8A8D\u3057\u305F\u3089\u611F\u60F3\u3084\u6B21\u306E\u8981\u671B\u3092\u6559\u3048\u3066\u304F\u3060\u3055\u3044\u306D\u3002",
    options => {
      "ok" => "inspect_and_edit",
      "\u5B8C\u4E86" => "finish_export",
    },
  },
  finish_export => {
    action => "\u300C\u304A\u75B2\u308C\u3055\u307E\u3067\u3057\u305F\uFF01\u300D\u3068\u4F1D\u3048\u3001\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8ZIP\u4FDD\u5B58\u30DC\u30BF\u30F3\u304C\u51FA\u308B \`aiGuide\` \u4ED8\u304DJSON\uFF08\`action: "saveZip"\`, \`actionLabel: "\u{1F4BE} \u5B8C\u6210\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8ZIP\u3092\u4FDD\u5B58"\`\uFF09\u3092\u51FA\u529B\u3057\u3066\u7DE0\u3081\u304F\u304F\u308B\u3002",
  },
};
\`\`\`

---

## 1. \u30B9\u30C6\u30FC\u30B8\u5EA7\u6A19\u7CFB\u3068\u57FA\u672C\u5B9A\u6570
- **\u30B9\u30C6\u30FC\u30B8\u30B5\u30A4\u30BA**: \u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u3054\u3068\u306B\u53EF\u5909\uFF08\u65E2\u5B9A \`720 x 1280\`\uFF1D\u7E26\u578B 9:16\uFF09\u3002project.json \u306E \`stage.width\` / \`stage.height\` \u304C\u6B63\u3067\u3001\u5EA7\u6A19\u306F\u305D\u306E\u30B5\u30A4\u30BA\u306B\u5BFE\u3059\u308B\u4E2D\u5FC3\u539F\u70B9\u306E\u8AD6\u7406\u5EA7\u6A19\u3002\u66F8\u304D\u51FA\u3057\u89E3\u50CF\u5EA6\u306F\u30B9\u30C6\u30FC\u30B8\u306B\u5BFE\u3059\u308B\u51FA\u529B\u500D\u7387\u306B\u3059\u304E\u306A\u3044\u3002\u30D1\u30C3\u30C1\u306E \`stage: {width, height}\` \u3067\u30B5\u30A4\u30BA\u3060\u3051\u306E\u5909\u66F4\u3082\u53EF\u80FD\uFF08\u30AF\u30EA\u30C3\u30D7\u5EA7\u6A19\u306F\u5909\u63DB\u3055\u308C\u306A\u3044\uFF09
- **\u539F\u70B9**: \u30B9\u30C6\u30FC\u30B8\u4E2D\u592E\u304C \`(0, 0)\`
  - \`transform.x\`: \`-(\u5E45/2)\`\uFF08\u5DE6\u7AEF\uFF09\u301C \`0\`\uFF08\u4E2D\u592E\uFF09\u301C \`+(\u5E45/2)\`\uFF08\u53F3\u7AEF\uFF09\u3002\u65E2\u5B9A\u30B5\u30A4\u30BA\u3067\u306F -360\u301C+360
  - \`transform.y\`: \`-(\u9AD8\u3055/2)\`\uFF08\u4E0A\u7AEF\uFF09\u301C \`0\`\uFF08\u4E2D\u592E\uFF09\u301C \`+(\u9AD8\u3055/2)\`\uFF08\u4E0B\u7AEF\uFF09\u3002\u65E2\u5B9A\u30B5\u30A4\u30BA\u3067\u306F -640\u301C+640
  - \`transform.scale\`: \`1.0\` \u304C\u6A19\u6E96\u30B5\u30A4\u30BA\uFF08\u4F8B: \`0.85\`, \`1.25\`\uFF09
  - \`transform.rotation\`: \u5EA6\u6570\u6CD5\uFF08\`-180\` \u301C \`+180\`\uFF09
  - \`transform.skewX\` / \`transform.skewY\`: \u30B7\u30A2\u30FC\u50BE\u304D\u5EA6\u6570\u6CD5\uFF08\`-75\` \u301C \`+75\`\u30FBKF\u88DC\u9593\u5BFE\u5FDC\uFF09
  - \`transform.opacity\`: \`0.0\` \u301C \`1.0\`
  - \`transform.flipX\` / \`transform.flipY\`: \u771F\u507D\u5024\uFF08\`true\` / \`false\`\uFF09
- **\u6642\u9593\u5358\u4F4D**:
  - \u30AF\u30EA\u30C3\u30D7\u306E \`startTime\`, \`endTime\` \u306F **\u697D\u66F2\u5148\u982D\u304B\u3089\u306E\u7D76\u5BFE\u79D2\u6570**\u3002
  - \`keyframes[].time\` \u306F **\u305D\u306E\u30AF\u30EA\u30C3\u30D7\u306E \`startTime\` \u304B\u3089\u306E\u76F8\u5BFE\u79D2\u6570**\uFF08\`0\` \u301C \`endTime - startTime\`\uFF09\u3002
  - \u30D3\u30FC\u30C8\u8A08\u7B97: \`secondsPerBeat = 60 / bpm\`, \`secondsPerBar = (60 / bpm) * 4\`\u3002
  - **\`timing.beatOffset\` \u306F\u300C\u6700\u521D\u306E\u5C0F\u7BC0\u306E\u982D\uFF081\u62CD\u76EE\uFF09\u300D\u306E\u79D2\u6570**\u3067\u3059\uFF08v6.18.38 \u3067\u660E\u8A18\uFF09\u3002\u30BF\u30A4\u30E0\u30E9\u30A4\u30F3\u306E\u5C0F\u7BC0\u7DDA\u306F \`beatOffset + secondsPerBar \xD7 n\`\u3001\u62CD\u7DDA\u306F \`beatOffset + secondsPerBeat \xD7 n\` \u306B\u5F15\u304B\u308C\u3001\u30AF\u30AA\u30F3\u30BF\u30A4\u30BA\u306F \`beatOffset\` \u304B\u308916\u5206\u97F3\u7B26\u5358\u4F4D\u3067\u30B9\u30CA\u30C3\u30D7\u3057\u307E\u3059\uFF08\u30E1\u30C8\u30ED\u30CE\u30FC\u30E0\u306F \`beatOffset\` \u3088\u308A\u524D\u3067\u306F\u9CF4\u308A\u307E\u305B\u3093\uFF09\u3002\u62CD\u306E\u4F4D\u7F6E\u306F\u5408\u3063\u3066\u3044\u3066\u3082\u5C0F\u7BC0\u306E\u982D\u3067\u306A\u3044\u5024\u306B\u3059\u308B\u3068\u3001\u5C0F\u7BC0\u7DDA\u304C2\u62CD\u305A\u308C\u3066\u898B\u3048\u307E\u3059\u3002n\u62CD\u76EE\u306E\u6642\u523B\u306F \`beatOffset + secondsPerBeat \xD7 n\`\uFF08n \u306F\u8CA0\u3067\u3082\u53EF\uFF09\u3002
  - \`transform.rotation\` \u306F\u5EA6\u6570\u6CD5\u3067\u3001**\u6B63\u306E\u5024\u304C\u6642\u8A08\u56DE\u308A**\uFF08\u753B\u9762\u306F y \u304C\u4E0B\u5411\u304D\uFF09\u3002
  - \u4FDD\u5B58\u6642\u306E\u4E38\u3081: \`transform.x\` / \`y\` \u3068 \`keyframes[].x\` / \`y\` \u306F\u6574\u6570\u30D4\u30AF\u30BB\u30EB\u306B\u3001\`time\`\u30FB\`scale\`\u30FB\`rotation\` \u306F\u5C0F\u65704\u6841\u306B\u4E38\u3081\u3089\u308C\u307E\u3059\u3002

---

## 2. \u97F3\u6E90\u30D5\u30A9\u30FC\u30DE\u30C3\u30C8\u898F\u7D04\uFF08\u8EFD\u91CF\u5316 \uFF06 iPhone Safari \u4E92\u63DB\u6027\uFF09
- **\u5FC5\u9808\u63A8\u5968\u5F62\u5F0F**: \u30D7\u30ED\u30B8\u30A7\u30AF\u30C8ZIP\u5185\u306E \`audio.file\`\uFF08\`assets/\` \u914D\u4E0B\uFF09\u306B\u306F\u3001**\`MP3\`\uFF08128\u301C192kbps\uFF09** \u307E\u305F\u306F **AAC-LC \u30B3\u30FC\u30C7\u30C3\u30AF\u306E \`M4A\`\uFF08\`mp4a.40.2\`, 128\u301C192kbps\uFF09** \u3092\u4F7F\u7528\u3057\u3066\u304F\u3060\u3055\u3044\u30023\u5206\u524D\u5F8C\u306E\u697D\u66F2\u3067\u3082\u7D04 3\u301C4.5MB \u306B\u53CE\u307E\u308A\u3001iPhone\uFF08Safari\uFF09\u3067\u3082\u9AD8\u901F\u30FB\u78BA\u5B9F\u306B\u30C7\u30B3\u30FC\u30C9\u3067\u304D\u307E\u3059\u3002
- **\u4F7F\u7528\u7981\u6B62\u30FB\u975E\u63A8\u5968\u5F62\u5F0F**:
  - **Opus \u30B3\u30FC\u30C7\u30C3\u30AF\u5165\u308A\u306E \`.m4a\` / \`.ogg\` / \`.webm\` \u306F\u4F7F\u308F\u306A\u3044\u3067\u304F\u3060\u3055\u3044**\uFF08iPhone Safari \u306E Web Audio API \u3067\u30C7\u30B3\u30FC\u30C9\u30A8\u30E9\u30FC\u306B\u306A\u308B\u305F\u3081\uFF09\u3002
  - **\u7121\u5727\u7E2E \`WAV\`\uFF08PCM\uFF09\u306F\u30D5\u30A1\u30A4\u30EB\u30B5\u30A4\u30BA\u304C\u7D048\u301C10\u500D\u306B\u81A8\u3089\u3080\u305F\u3081\u3001\u539F\u5247\u4F7F\u308F\u306A\u3044\u3067\u304F\u3060\u3055\u3044**\uFF08\u5143\u97F3\u6E90\u304C Opus \u306E\u5834\u5408\u3067\u3082 WAV \u3067\u306F\u306A\u304F **MP3 \u307E\u305F\u306F AAC-LC \u306E M4A** \u306B\u5909\u63DB\u3057\u3066\u683C\u7D0D\u3057\u3066\u304F\u3060\u3055\u3044\uFF09\u3002

---

## 3. \u30EC\u30FC\u30F3\u69CB\u6210\u3068\u5168\u8981\u7D20\u5171\u901A\u306E\u8868\u793A\u512A\u5148\u5EA6\uFF08Z-index\uFF09
- **\u30BF\u30A4\u30E0\u30E9\u30A4\u30F3\u4E0A\u306E4\u30EC\u30FC\u30F3\uFF08\`lane\`\uFF09**:
  - \`0\`: \`L1 BASE\`\uFF08\u80CC\u666F\u5411\u3051\uFF09
  - \`1\`: \`L2 MID\`\uFF08\u4E2D\u666F\u30FB\u30AD\u30E3\u30E9\u30AF\u30BF\u30FC\u5411\u3051\uFF09
  - \`2\`: \`L3 OVER\`\uFF08\u524D\u666F\u30FB\u6B4C\u8A5E\u30FB\u30C6\u30ED\u30C3\u30D7\u5411\u3051\uFF09
  - \`3\`: \`L4 FX\`\uFF08\u30A8\u30D5\u30A7\u30AF\u30C8\u30FB\u5149\u7DDA\u5411\u3051\uFF09
- **\u5168\u8981\u7D20\u5171\u901A \`zIndex\`\uFF08\`-999\` \u301C \`9999\`\uFF09**:
  - \u63CF\u753B\u9806\u306F\u30EC\u30FC\u30F3\u756A\u53F7\u3067\u306F\u306A\u304F **\u5168\u30AF\u30EA\u30C3\u30D7\u5171\u901A\u306E \`zIndex\` \u6607\u9806\uFF08\u6570\u5024\u304C\u5927\u304D\u3044\u307B\u3069\u624B\u524D\uFF09** \u3067\u6C7A\u307E\u308A\u307E\u3059\u3002
  - \u63A8\u5968\u968E\u5C64\u76EE\u5B89:
    - \u80CC\u666F: \`0\` \u301C \`50\`
    - \u30AD\u30E3\u30E9\u30AF\u30BF\u30FC\u30FB\u30E2\u30C1\u30FC\u30D5: \`100\` \u301C \`150\`
    - \u30A8\u30D5\u30A7\u30AF\u30C8\uFF08\u5149\u7DDA\u30FB\u98A8\u30FB\u885D\u6483\u6CE2\uFF09: \`200\` \u301C \`250\`
    - \u6B4C\u8A5E\u30FB\u30EB\u30D3\u30FB\u8A33\u30FB\u30BF\u30A4\u30C8\u30EB\u30ED\u30B4: \`300\` \u301C \`350\`\uFF08\u30A8\u30D5\u30A7\u30AF\u30C8\u3088\u308A\u5FC5\u305A\u624B\u524D\u306B\u8868\u793A\uFF09
    - \u753B\u9762\u5168\u4F53\u306E\u5834\u9762\u8EE2\u63DB\u30EF\u30A4\u30D7\u5E55: \`400\`
- **Z-index \u30AD\u30FC\u30D5\u30EC\u30FC\u30E0\u88DC\u9593\u30E2\u30FC\u30C9\uFF08\`zMode\`\uFF09**:
  - \`"linear"\`\uFF08\u30C7\u30D5\u30A9\u30EB\u30C8\uFF09: \u524D\u306EKF\u304B\u3089\u6B21\u306EKF\u307E\u3067 \`zIndex\` \u304C\u9023\u7D9A\u6570\u5024\u3067\u30EA\u30CB\u30A2\u5909\u5316\uFF08\u30AD\u30E3\u30E9\u3084FX\u306E\u5F8C\u308D\u2192\u624B\u524D\u3078\u306E\u7ACB\u4F53\u4EA4\u5DEE\u306B\u6700\u9069\uFF09\u3002
  - \`"step"\`: \u6B21\u306EKF\u6642\u523B\u306B\u5230\u9054\u3059\u308B\u76F4\u524D\u307E\u3067\u524D\u306E \`zIndex\` \u3092\u7DAD\u6301\u3057\u3001KF\u5230\u9054\u306E\u77AC\u9593\u306B\u30D1\u30C3\u3068\u5207\u308A\u66FF\u308F\u308B\u3002

---

## 4. \u6307\u5B9A\u53EF\u80FD\u306A\u5217\u6319\u5024\uFF08Enums\uFF09
- **\`fitMode\`**: \`"contain"\` | \`"cover"\`
- **\`transitionIn\`**:
  \`"cut"\` | \`"fade"\` | \`"zoomIn"\` | \`"zoomOut"\` | \`"slideUp"\` | \`"slideDown"\` | \`"slideLeft"\` | \`"slideRight"\` | \`"spinIn"\` | \`"flash"\` | \`"shake"\` | \`"glitch"\`
- **\`blendMode\`**:
  \`"source-over"\` | \`"screen"\` | \`"lighter"\` | \`"multiply"\` | \`"overlay"\` | \`"difference"\`
- **\`textAnim\`**:
  \`"none"\` | \`"typewriter"\` | \`"popChars"\` | \`"wave"\` | \`"bounce"\` | \`"blink"\` | \`"karaoke"\` | \`"trackingIn"\`
- **\`textStyle.style\`**:
  \`"neon"\` | \`"banner"\` | \`"badge"\` | \`"outline"\` | \`"shadow"\` | \`"flat"\`\uFF08\u5B8C\u5168\u30D5\u30E9\u30C3\u30C8\u30FB\u7121\u88C5\u98FE\uFF09 | \`"extrude3d"\`\uFF08\u7ACB\u4F53\u62BC\u3057\u51FA\u30573D\u30FB\`extrudeDepth\`: \`2\`\u301C\`28\`px\u30FB\u5074\u9762\u8272\u306F \`accentColor\`\uFF09
- **\`textStyle\` \u62E1\u5F35\uFF08v3.2.0\uFF09**:
  - \`fontSize\`: \`24\`\u301C\`220\`px\u3001\`vertical\`: \`true\`/\`false\`\uFF08\u7E26\u66F8\u304D\u5BFE\u5FDC\uFF09\u3002
  - **1\u30D5\u30EC\u30FC\u30BA\u5185\u306E\u90E8\u5206\u30B5\u30A4\u30BA\u5F37\u5F31**: \`text\` \u5185\u306B \`{\u500D\u7387:\u6587\u5B57}\` \u8A18\u6CD5\uFF08\u4F8B: \`"\u592A\u967D\u7CFB{0.55:\u306E}"\`, \`"{1.3:5W1H}{0.6:\u3060\u305C\uFF01}"\`, \u500D\u7387 \`0.25\`\u301C\`2.5\`\uFF09\u3092\u8A18\u8FF0\u53EF\u80FD\uFF08\u6A2A\u66F8\u304D\u30FB\u7E26\u66F8\u304D\u4E21\u5BFE\u5FDC\uFF09\u3002
- **\`textStyle.font\`**:
  \`"sans"\` | \`"serif"\` | \`"rounded"\` | \`"mono"\`
- **\`keyframes[].easing\`**:
  \`"linear"\` | \`"easeIn"\` | \`"easeOut"\` | \`"easeInOut"\` | \`"step"\`\uFF08\u5230\u9054\u6642\u523B\u307E\u3067\u524D\u306E\u5024\u3092\u7DAD\u6301\u3057\u77AC\u6642\u306B\u5207\u66FF\uFF09 | \`"expoOut"\`\uFF08\u6307\u6570\u30FB\u52E2\u3044\u3088\u304F\u5165\u3063\u3066\u6B62\u307E\u308B\uFF09 | \`"backOut"\`\uFF08\u7D42\u7AEF\u3067\u884C\u304D\u904E\u304E\u3066\u623B\u308B\uFF09 | \`"quartOut"\`\uFF084\u6B21\u30FBeaseOut\u3088\u308A\u5F37\u3044\uFF09 | \`"cubicOut"\`\uFF08easeOut \u3068\u540C\u4E00\u306E\u5225\u540D\u3002\u901A\u5E38\u306F easeOut \u3092\u4F7F\u3046\uFF09

---

## 5. \u30A8\u30D5\u30A7\u30AF\u30C8\u30FB\u30D5\u30A3\u30EB\u30BF\u30FC\u30FB\u6307\u5B9A\u8272\u900F\u660E\u5316\u30FB\u97F3\u5727\u9023\u52D5
1. **\u30AB\u30E9\u30FC\u30D5\u30A3\u30EB\u30BF\u30FC\uFF06\u30B0\u30EA\u30C3\u30C1\uFF0FRGB\u8272\u53CE\u5DEE\uFF0F\u5358\u8272\u30B7\u30EB\u30A8\u30C3\u30C8\u5316\uFF08\`filters\` / \`keyframes[].filters\`\uFF09**:
   - \`{ "brightness": 100, "contrast": 100, "saturate": 100, "hue": 0, "blur": 0, "rgbSplit": 0, "glitch": 0, "silhouetteColor": "#000000", "silhouetteStrength": 0 }\`
   - \`brightness\`: \`30\`\u301C\`200\`\uFF08%\uFF09, \`contrast\`: \`50\`\u301C\`200\`\uFF08%\uFF09, \`saturate\`: \`0\`\u301C\`220\`\uFF08%\uFF09, \`hue\`: \`-180\`\u301C\`180\`\uFF08\u5EA6\uFF09, \`blur\`: \`0\`\u301C\`20\`\uFF08px\uFF09, \`rgbSplit\`: \`0\`\u301C\`30\`\uFF08px\u30FBRGB\u8272\u53CE\u5DEE\uFF09, \`glitch\`: \`0\`\u301C\`100\`\uFF08%\u30FB\u6A2A\u30B9\u30E9\u30A4\u30B9\u30B0\u30EA\u30C3\u30C1\uFF09, \`silhouetteColor\`: \`"#rrggbb"\`\uFF08\u5358\u8272\u30B7\u30EB\u30A8\u30C3\u30C8\u8272\uFF09, \`silhouetteStrength\`: \`0\`\u301C\`100\`\uFF08%\u30FB\u900F\u904E\u30A2\u30EB\u30D5\u30A1\u3092\u4FDD\u6301\u3057\u305F\u307E\u307E\u5358\u8272\u30B7\u30EB\u30A8\u30C3\u30C8\u5316\uFF09\u3002
   - \u30AD\u30FC\u30D5\u30EC\u30FC\u30E0\u306B \`filters\` \u3092\u542B\u3081\u308B\u3068\u3001\u30AD\u30FC\u30D5\u30EC\u30FC\u30E0\u9593\u3092\u30A4\u30FC\u30B8\u30F3\u30B0\u4ED8\u304D\u3067\u9023\u7D9A\u88DC\u9593\u3057\u307E\u3059\uFF08\`silhouetteColor\` \u3082RGB\u88DC\u9593\u5BFE\u5FDC\uFF09\u3002
2. **\u6307\u5B9A\u8272\u306E\u900F\u660E\u5316\uFF08\`colorKeys\` / \`keyframes[].colorKeys\`\u30FB\u6700\u59275\u30BB\u30C3\u30C8\uFF09**:
   - \u5404\u8981\u7D20: \`{ "id": "ck-1", "enabled": true, "color": "#00ff00", "tolerance": 25, "strength": 100 }\`
   - \`tolerance\`: \`0\`\u301C\`100\`\uFF08\u8272\u8AA4\u5DEE\u8A31\u5BB9%\uFF09, \`strength\`: \`0\`\u301C\`100\`\uFF08\u900F\u660E\u5316\u5F37\u5EA6%\uFF09\u3002
   - \u30AD\u30FC\u30D5\u30EC\u30FC\u30E0\u9593\u3067\u306F\u8272\uFF08RGB\uFF09\u30FB\`tolerance\`\u30FB\`strength\` \u304C\u30EA\u30CB\u30A2\u88DC\u9593\u3055\u308C\u307E\u3059\u3002
3. **\u97F3\u5727\u9023\u52D5\uFF08\`audioReactive\`\uFF09**:
   - \`{ "zoom": 0.25, "glow": 0.4, "glitch": 0.0, "shake": 0.0 }\`\uFF08\u3044\u305A\u308C\u3082 \`0.0\` \u301C \`1.0\`\uFF09\u3002\u697D\u66F2\u306E\u30EA\u30A2\u30EB\u30BF\u30A4\u30E0\u97F3\u91CF\u30A8\u30CD\u30EB\u30AE\u30FC\u306B\u5FDC\u3058\u3066\u30D0\u30A6\u30F3\u30B9\u62E1\u5927\u30FB\u767A\u5149\u30D5\u30E9\u30C3\u30B7\u30E5\u30FB\u30B0\u30EA\u30C3\u30C1\u30FB\u30B7\u30A7\u30A4\u30AF\u304C\u9023\u52D5\u3057\u307E\u3059\u3002
4. **\u30D7\u30ED\u30B7\u30FC\u30B8\u30E3\u30EB\u56F3\u5F62\u30FB\u30D1\u30BF\u30FC\u30F3\u30AF\u30EA\u30C3\u30D7\uFF08\`shapeStyle\`\uFF09**:
   - \u753B\u50CF\u7D20\u6750\u306A\u3057\u3067Canvas\u76F4\u63CF\u304D\u3067\u304D\u308B\u30AF\u30EA\u30C3\u30D7\u3067\u3059\u3002
   - \`shapeStyle\`: \`{ "type": "rect" | "circle" | "triangle" | "stripe" | "checker" | "halftone" | "burst" | "hudFrame" | "waveform", "color": "#f43f5e", "accentColor": "#38bdf8", "strokeWidth": 6, "fillOpacity": 0.85, "speed": 1.2, "density": 8, "width": 720, "height": 1280 }\`
   - **\u67A0\u7DDA\uFF0B\u30C9\u30ED\u30C3\u30D7\u30B7\u30E3\u30C9\u30A6\uFF08\`frameStyle\`, v8.0.1\uFF09**: \u753B\u50CF\u30FB\u52D5\u753B\u30FBMIDI\u30B9\u30C6\u30FC\u30B8\u306E\u30AF\u30EA\u30C3\u30D7\u306B\u3060\u3051\u4ED8\u3051\u3089\u308C\u308B\u4EFB\u610F\u9805\u76EE\u3002\`{ "borderWidth": 0\u301C64, "borderColor": "#ffffff", "borderRadius": 0\u301C128, "shadowBlur": 0\u301C128, "shadowOffsetX": -256\u301C256, "shadowOffsetY": -256\u301C256, "shadowColor": "rgba(0,0,0,0.45)" }\`\uFF08\u8272\u306F \`#rrggbb\` / \`rgba()\`\uFF09\u3002\u63CF\u753B\u9806\u306F\u300C\u5F71 \u2192 \u672C\u4F53\uFF08borderRadius \u3067\u89D2\u4E38\u30AF\u30EA\u30C3\u30D7\uFF09\u2192 \u67A0\u7DDA\u300D\u3067\u3001\u5909\u5F62\u30FB\u56DE\u8EE2\u30FBopacity\u30FBtransition\u30FBblendMode \u306B\u8FFD\u5F93\u3059\u308B\u3002\u5168\u9805\u76EE\u304C\u65E2\u5B9A\uFF08\u67A00\u30FB\u5F71\u306A\u3057\u30FB\u89D2\u4E380\uFF09\u306A\u3089\u4FDD\u5B58\u6642\u306B\u9805\u76EE\u3054\u3068\u843D\u3061\u308B\u3002\u30C6\u30AD\u30B9\u30C8\u30FB\u56F3\u5F62\u30AF\u30EA\u30C3\u30D7\u306B\u4ED8\u3051\u308B\u3068\u8B66\u544A\u3057\u3066\u7121\u8996\u3055\u308C\u308B\u3002\u5DEE\u5206\u30D1\u30C3\u30C1\u3067\u306F\u30AD\u30FC\u5358\u4F4D\u30DE\u30FC\u30B8\u3001\`frameStyle: null\` \u3067\u9664\u53BB\u3002
5. **\u52D5\u753B\uFF08\u6700\u592710\u79D2\uFF09\u30FBSE\u97F3\u58F0\uFF08\u6700\u59273\u79D2\uFF09\u30AF\u30EA\u30C3\u30D7\uFF08v3.1.0\uFF09**:
   - **\u30B7\u30E7\u30FC\u30C8\u52D5\u753B\u7D20\u6750\uFF08\u6700\u592710.0\u79D2\uFF09**: \`assets[]\` \u306B \`mediaType: "video"\`, \`isVideo: true\`, \`duration\`\uFF08\u6700\u592710.0\u79D2\uFF09\u3068\u3057\u3066\u683C\u7D0D\u3002\u30AF\u30EA\u30C3\u30D7\u5074\u3067 \`videoLoopMode\`: \`"fit"\`\uFF08\u5C3A\u306B\u4F38\u7E2E\u30FB\u30B9\u30ED\u30FC/\u500D\u901F\uFF09| \`"loop"\` | \`"hold"\`\u3001\`videoTrimStart\` / \`videoTrimEnd\`\uFF08\u307E\u305F\u306F \`videoTrimDuration\`\uFF09\u3001\`videoSpeed\`\uFF08\u901F\u5EA6\u500D\u7387\u304B\u3089 \`endTime\` \u3084 \`videoTrimEnd\` \u3092\u81EA\u52D5\u9006\u7B97\uFF09\u3001\`duration\`\uFF08\`endTime\` \u7701\u7565\u53EF\uFF09\u3001\`volume\`\uFF08\`0.0\`\u301C\`2.0\`\uFF09\u3092\u6307\u5B9A\u53EF\u80FD\u3002
   - **\u30B7\u30E7\u30FC\u30C8SE\u30FB\u97F3\u58F0\u7D20\u6750**: \`assets[]\` \u306B \`mediaType: "audio"\`, \`isAudio: true\`, \`duration\`\uFF08\u6700\u59273.0\u79D2\uFF09\u3068\u3057\u3066\u683C\u7D0D\u3002\u30AF\u30EA\u30C3\u30D7\u5074\u3067 \`volume\`\uFF08\`0.0\`\u301C\`2.0\`\uFF09\u3092\u6307\u5B9A\u3057\u3001\u518D\u751F\u30FB\u66F8\u304D\u51FA\u3057\u6642\u306BBGM\u3078\u30DF\u30C3\u30AF\u30B9\u3055\u308C\u307E\u3059\u3002
   - **\u7D20\u6750\u306E\u4E00\u62EC\u5DEE\u3057\u66FF\u3048**: \u5DEE\u5206\u30D1\u30C3\u30C1JSON\u306E \`clips[].assetId\` \u5909\u66F4\u3001\u307E\u305F\u306F\u30B9\u30BF\u30B8\u30AA\u5185\u300C\u30D1\u30C3\u30C9\u300D\u30BF\u30D6\u306E\u300C\u4E00\u62EC\u5DEE\u3057\u66FF\u3048\u300D\u3067\u3001\u914D\u7F6E\u6E08\u307F\u30AF\u30EA\u30C3\u30D7\u306E\u30BF\u30A4\u30DF\u30F3\u30B0\u30FBKF\u30FB\u30A8\u30D5\u30A7\u30AF\u30C8\u3092\u7DAD\u6301\u3057\u305F\u307E\u307E\u5225\u7D20\u6750\uFF08\u753B\u50CF\u2192\u5225\u753B\u50CF\uFF0F\u753B\u50CF\u21923\u79D2\u52D5\u753B\uFF09\u3078\u5DEE\u3057\u66FF\u3048\u3089\u308C\u307E\u3059\u3002
   - **\u4F7F\u7528\u7B87\u6240\u3054\u3068\u306E\u5358\u72EC\u5DEE\u3057\u66FF\u3048 (v7.0.12)**: \u30A2\u30BB\u30C3\u30C8\u7BA1\u7406\u306E\u300C\u30BF\u30A4\u30E0\u30E9\u30A4\u30F3\u4E0A\u306E\u4F7F\u7528\u7B87\u6240\u300D\u3067\u306F\u3001\u5404\u884C\u306E\u300C\u5DEE\u3057\u66FF\u3048\u300D\u304B\u3089\u305D\u306E1\u7B87\u6240\uFF08\u30AF\u30EA\u30C3\u30D71\u4EF6\uFF09\u306E \`assetId\` \u3060\u3051\u3092\u5225\u7D20\u6750\u3078\u5DEE\u3057\u66FF\u3048\u3089\u308C\u307E\u3059\u3002\u540C\u3058\u7D20\u6750\u3092\u4F7F\u3046\u4ED6\u306E\u7B87\u6240\u3084\u7D20\u6750\u81EA\u4F53\u306B\u306F\u5F71\u97FF\u3057\u307E\u305B\u3093\u3002\u30AF\u30EA\u30C3\u30D7\u5185\u306E\u5DEE\u5206\u753B\u50CF\u5207\u66FF\uFF08\`assetSwaps\`\uFF09\u306F\u4E00\u62EC\u5DEE\u3057\u66FF\u3048\u3068\u540C\u69D8\u306B\u5BFE\u8C61\u5916\u3067\u3059\u3002\u6587\u5B57\u30FB\u56F3\u5F62\u30AF\u30EA\u30C3\u30D7\u3067\u306F\u3001\u30AF\u30EA\u30C3\u30D7\u5074\u306B\u8907\u88FD\u3055\u308C\u305F \`textStyle\` / \`shapeStyle\` \u3082\u5DEE\u3057\u66FF\u3048\u5148\u3078\u540C\u671F\u3055\u308C\u307E\u3059\uFF08v7.0.13\uFF09\u3002

---

### \u5909\u66F4\u7B87\u6240\u3054\u3068\u306E\u30B3\u30E1\u30F3\u30C8\uFF06\u7DE8\u96C6\u5C65\u6B74\u306E\u81EA\u52D5\u5F15\u304D\u7D99\u304E\uFF08\`aiComment\`\u30FBv4.20.0\uFF09
- \u5DEE\u5206\u30D1\u30C3\u30C1JSON\u306E**\u30C8\u30C3\u30D7\u30EC\u30D9\u30EB\u30FB\`groups[gid]\`\u30FB\`clips[]\`\u30FB\`addClips[]\`** \u306E\u5404\u7B87\u6240\u306B \`"aiComment"\`\uFF08\u307E\u305F\u306F \`"comment"\`\uFF09\u6587\u5B57\u5217\u3092\u4ED8\u3051\u308B\u3068\u3001\u30A2\u30D7\u30EA\u5074\u3067\u5404\u30AF\u30EA\u30C3\u30D7\u3068 **AI\u30EB\u30FC\u30D7\u7DE8\u96C6\u5C65\u6B74\uFF08\`aiEditHistory\`\uFF09** \u306B\u81EA\u52D5\u8A18\u9332\u3055\u308C\u3001\u6B21\u56DE\u306E\u30B7\u30A7\u30A2\uFF0F\u30D7\u30ED\u30F3\u30D7\u30C8\u751F\u6210\u6642\u306B\u65B0\u898F\u30BB\u30C3\u30B7\u30E7\u30F3\u306EAI\u3078\u305D\u306E\u307E\u307E\u5F15\u304D\u7D99\u304C\u308C\u307E\u3059\u3002
- \u4F8B: \`{ "id": "clip-1", "startTime": 12.4, "aiComment": "\u30B5\u30D3\u982D\u306E\u30C9\u30E9\u30E0\u306B\u5408\u308F\u305B\u30660.1s\u524D\u5012\u3057" }\`

### AI\u304B\u3089\u30D0\u30FC\u30DF\u30EA\u30AA\u30F3\u30B9\u30BF\u30B8\u30AA\u3092\u64CD\u4F5C\u3059\u308BJSON\u30B3\u30DE\u30F3\u30C9\u4ED5\u69D8\uFF08\`aiGuide.actions[]\`\u30FBv4.19.0\uFF09
- \u5DEE\u5206\u30D1\u30C3\u30C1JSON\uFF08\`vermilion-studio-patch\`\uFF09\u3084AI\u30D1\u30C3\u30C1ZIP\u5185\u306E \`patch.json\` \u306E\u30C8\u30C3\u30D7\u30EC\u30D9\u30EB\u306B \`"aiGuide"\` \u3092\u542B\u3081\u308B\u3068\u3001\u30E6\u30FC\u30B6\u30FC\u304C\u30B7\u30F3\u30D7\u30EB\u30E2\u30FC\u30C9\u3067\u8CBC\u308A\u4ED8\u3051\u305F\u77AC\u9593\u306B**AI\u304B\u3089\u306E\u30E1\u30C3\u30BB\u30FC\u30B8\u3068\u5B9F\u884C\u30B3\u30DE\u30F3\u30C9\u30DC\u30BF\u30F3\uFF08\u8907\u6570\u914D\u7F6E\u53EF\uFF09\u304C\u30DD\u30C3\u30D7\u30A2\u30C3\u30D7\u8868\u793A**\u3055\u308C\u307E\u3059\u3002
- \u30AF\u30EA\u30C3\u30D7\u5909\u66F4\u304C0\u4EF6\u3067\u3082 \`aiGuide\` \u3060\u3051\u306EJSON\u3068\u3057\u3066\u8FD4\u7B54\u3067\u304D\u308B\u305F\u3081\u3001\u521D\u56DE\u6848\u5185\u30FB\u52D5\u753B\u66F8\u304D\u51FA\u3057\u4F9D\u983C\u30FB\u30B5\u30F3\u30D7\u30EBZIP\u4FDD\u5B58\u4F9D\u983C\u306B\u3082\u305D\u306E\u307E\u307E\u4F7F\u3048\u307E\u3059\u3002
- **\u5229\u7528\u53EF\u80FD\u306A\u30B3\u30DE\u30F3\u30C9\uFF08\`actions[].cmd\`\uFF09**:
  - \`"exportAiVideo"\`: AI\u78BA\u8A8D\u7528\u52D5\u753B\uFF08HUD\u4ED8\uFF09\u3092\u66F8\u304D\u51FA\u3057\u3002\`params\` \u3067 \`{ startTime, endTime, groupIds, sceneGroupIds, quality: "high"|"ultra"|"standard"|"lite", fps, textOnly }\` \u3092\u4EFB\u610F\u6307\u5B9A\u53EF\u80FD\uFF08\u7701\u7565\u6642\u306F\u73FE\u5728\u306E\u7BC4\u56F2\u30FB\u8A2D\u5B9A\u3067\u66F8\u304D\u51FA\u3057\uFF09\u3002
  - \`"downloadSampleZip"\`: AI\u7528\u30B5\u30F3\u30D7\u30EBZIP\uFF08\`vermilion_ai_sample_pack_...zip\`\uFF09\u3092\u5373\u30C0\u30A6\u30F3\u30ED\u30FC\u30C9\u3002
  - \`"saveProjectZip"\`: \u73FE\u5728\u306E\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8ZIP\u3092\u4FDD\u5B58\u3002
  - \`"copyPrompt"\`: \u73FE\u5728\u306E\u30BF\u30A4\u30E0\u30E9\u30A4\u30F3\u5B9A\u7FA9\uFF0B\u30D7\u30ED\u30F3\u30D7\u30C8\u3092\u30B3\u30D4\u30FC\u3002
  - \`"playPreview"\`: \u5C0F\u7A93PV\u3092\u958B\u3044\u3066\u518D\u751F\uFF08\`params: { time: \u79D2 }\` \u3067\u6307\u5B9A\u4F4D\u7F6E\u304B\u3089\u518D\u751F\uFF09\u3002
  - \`"exportFinalVideo"\`: \u672C\u756A\u7528\u52D5\u753B\uFF08HUD\u306A\u3057\uFF09\u3092\u66F8\u304D\u51FA\u3057\u3002
  - \`"exportGif"\` / \`"exportApng"\` / \`"exportWebp"\` / \`"exportAnimatedImage"\`\uFF08v5.0.0\uFF09: \u6307\u5B9A\u533A\u9593\u30FB\u30B0\u30EB\u30FC\u30D7\u3092\u30A2\u30CB\u30E1\u30FC\u30B7\u30E7\u30F3\u753B\u50CF\uFF08GIF / APNG / Animated WebP\u30FBiPhone Safari\u5BFE\u5FDC\uFF09\u3068\u3057\u3066\u66F8\u304D\u51FA\u3057\u3002\`params\` \u3067 \`{ startTime, endTime, groupIds, sceneGroupIds, resolution: "180p"|"270p"|"360p"|"480p"|"720p", fps: 12, loopCount: 0, transparentBg: false, gifColors: 256, gifDither: true, webpQuality: 80 }\` \u3092\u6307\u5B9A\u53EF\u80FD\u3002
  - \`"setRange"\`: \u66F8\u304D\u51FA\u3057\u7BC4\u56F2\u3092\u5909\u66F4\uFF08\`params: { enabled: true, startTime: 30, endTime: 45 }\`\uFF09\u3002
  - \`"setScope"\`: \u5BFE\u8C61\u30B0\u30EB\u30FC\u30D7\u3092\u7D5E\u308A\u8FBC\u307F\uFF08\`params: { groupIds: ["grp_1"] }\`\uFF09\u3002
- **\u8A18\u8FF0\u4F8B**:
  \`"aiGuide": { "badge": "AI\u304B\u3089\u306E\u6848\u5185", "title": "\u30B5\u30D31\u3092\u78BA\u8A8D\u3057\u307E\u3057\u3087\u3046\uFF01", "summary": "\u30B5\u30D31\u306E\u6B4C\u8A5E\u30920.2\u79D2\u65E9\u3081\u307E\u3057\u305F", "nextStep": "\u4E0B\u306E\u30DC\u30BF\u30F3\u3067\u78BA\u8A8D\u7528\u52D5\u753B\u3092\u66F8\u304D\u51FA\u3057\u3066\u9001\u3063\u3066\u304F\u3060\u3055\u3044", "actions": [ { "cmd": "exportAiVideo", "label": "\u25B6 \u30B5\u30D31\u306E\u78BA\u8A8D\u7528\u52D5\u753B\u3092\u66F8\u304D\u51FA\u3059", "params": { "startTime": 38.0, "endTime": 52.0, "quality": "high" } }, { "cmd": "downloadSampleZip", "label": "\u2B07 \u30B5\u30F3\u30D7\u30EBZIP\u3092\u4FDD\u5B58" } ] }\`

## 6. \u51FA\u529B\u30D5\u30A9\u30FC\u30DE\u30C3\u30C8\uFF082\u7A2E\u985E\uFF09

### A. \u8EFD\u91CF\u5DEE\u5206\u30D1\u30C3\u30C1JSON\uFF08\`vermilion-studio-patch\` \u2014 \u65E2\u5B58\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u306E\u90E8\u5206\u4FEE\u6B63\u30FB\u63A8\u5968\uFF09
\u3059\u3067\u306B\u30A2\u30D7\u30EA\u4E0A\u3067\u30D9\u30FC\u30B9ZIP\u3092\u8AAD\u307F\u8FBC\u307F\u6E08\u307F\u306E\u5834\u5408\u306F\u3001\u5909\u66F4\u7B87\u6240\u3060\u3051\u3092\u4EE5\u4E0B\u306E\u5F62\u5F0F\u3067\u51FA\u529B\u3057\u3066\u304F\u3060\u3055\u3044\u3002
\`\`\`json
{
  "format": "vermilion-studio-patch",
  "audio": { "name": "\u97F3\u6E90\u30D5\u30A1\u30A4\u30EB\u540D.wav", "duration": 225.9735 },
  "groups": {
    "grp-line-08": { "startTime": 53.45, "endTime": 56.85 },
    "grp-line-09": { "shift": -0.25 }
  },
  "clips": [
    {
      "id": "clip-id",
      "zIndex": 310,
      "zMode": "linear",
      "textStyle": { "text": "\u4FEE\u6B63\u5F8C\u30C6\u30AD\u30B9\u30C8" }
    }
  ],
  "addClips": [],
  "deleteClipIds": []
}
\`\`\`
- \`groups\`: \u540C\u4E00 \`groupId\` \u3092\u6301\u3064\u5168\u30AF\u30EA\u30C3\u30D7\uFF08\u4F8B: \u30EB\u30D3\u30FB\u6B4C\u8A5E\u30FB\u8A33\uFF09\u306B \`startTime\` / \`endTime\` \u307E\u305F\u306F\u76F8\u5BFE \`shift\`\uFF08\u79D2\uFF09\u3092\u4E00\u62EC\u9069\u7528\u3057\u307E\u3059\u3002
- \`clips\`: \u6307\u5B9A \`id\` \u306E\u30AF\u30EA\u30C3\u30D7\u306B\u5BFE\u3057\u3066\u6307\u5B9A\u30D5\u30A3\u30FC\u30EB\u30C9\u306E\u307F\u90E8\u5206\u30DE\u30FC\u30B8\u66F4\u65B0\u3057\u307E\u3059\u3002

#### \u30D7\u30EDMIX\uFF08\u6B4C\u307F\u305FMIX\uFF09\u306E\u533A\u9593\u88DC\u6B63 \`vocalSections\`\uFF08v6.18.45\u301C\uFF09
\u5DEE\u5206\u30D1\u30C3\u30C1\u306E\u30C8\u30C3\u30D7\u30EC\u30D9\u30EB\u306B \`vocalSections\` \u3092\u66F8\u304F\u3068\u3001\u30D7\u30EDMIX\u30B9\u30BF\u30B8\u30AA\u306E\u533A\u9593\u3054\u3068\u306E\u88DC\u6B63\u3092\u5909\u66F4\u3067\u304D\u307E\u3059\uFF08\`clips\` \u3068\u540C\u6642\u3067\u3082\u3001\u5358\u72EC\u3067\u3082\u53EF\uFF09\u3002
\`\`\`json
{
  "format": "vermilion-studio-patch",
  "audio": { "name": "\u97F3\u6E90\u30D5\u30A1\u30A4\u30EB\u540D", "duration": 225.9735 },
  "vocalSections": [
    { "id": "vsec-xxxx", "pitchSemitones": 0, "pitchCents": -12, "gainDb": 1.5, "offsetMs": 0, "muted": false, "aiComment": "\u5E73\u5747\u306712\u30BB\u30F3\u30C8\u9AD8\u3044\u306E\u3067\u4E0B\u3052\u308B",
      "pitchEdits": [ { "id": "pe-1", "start": 12.30, "end": 12.85, "cents": -35, "rampMs": 40, "note": "\u30B5\u30D3\u982D\u304C\u9AD8\u3044" } ] }
  ],
  "vocalReview": [
    { "id": "rv-1", "sectionId": "vsec-xxxx", "start": 42.30, "end": 44.10, "reason": "\u308F\u3056\u3068\u304B\u3082\u3057\u308C\u306A\u3044", "candidates": [0, -30, -60] }
  ]
}
\`\`\`
- \u5024\u306F\u300C\u73FE\u5728\u5024\u304B\u3089\u306E\u5DEE\u300D\u3067\u306F\u306A\u304F\u533A\u9593\u306B\u8A2D\u5B9A\u3059\u308B\u5024\u3067\u3059\u3002\u66F8\u3044\u305F\u30AD\u30FC\u3060\u3051\u5909\u308F\u308A\u307E\u3059\u3002\u7BC4\u56F2: \`pitchSemitones\` -12\u301C12\uFF08\u6574\u6570\uFF09\u3001\`pitchCents\` -100\u301C100\u3001\`gainDb\` -12\u301C12\u3001\`offsetMs\` -150\u301C150\u3001\`muted\`\u3001\`selectedTakeId\`\uFF08\u63A1\u7528\u30C6\u30A4\u30AF\uFF09\u3002
- \`pitchSemitones\` / \`pitchCents\` \u306F\u533A\u9593\u5168\u4F53\u306B\u4E00\u5B9A\u3067\u304B\u304B\u308A\u307E\u3059\uFF08\u9577\u3055\u306F\u5909\u308F\u308A\u307E\u305B\u3093\uFF09\u3002
- \`pitchEdits\`\uFF08\u533A\u9593\u306E\u4E2D\u306E\u7D30\u304B\u3044\u88DC\u6B63\uFF09: \u533A\u9593\u306E\u4E2D\u306E\u4E00\u90E8\uFF08\u97F3\u306E\u5909\u308F\u308A\u76EE\u30FB\u5916\u308C\u305F\u6240\uFF09\u3060\u3051\u306B\u304B\u3051\u308B\u88DC\u6B63\u3002\`cents\`\uFF08-1200\u301C1200\uFF09\u306F\u533A\u9593\u5168\u4F53\u306E\u88DC\u6B63\u306B\u8DB3\u3055\u308C\u307E\u3059\u3002\`rampMs\`\uFF085\u301C300\u3001\u65E2\u5B9A40\uFF09\u304B\u3051\u3066\u306A\u3060\u3089\u304B\u306B\u5165\u308A\u30FB\u629C\u3051\u307E\u3059\uFF08\u97F3\u58F0\u306F\u5207\u3089\u305A\u306B\u88DC\u6B63\u91CF\u3060\u3051\u5909\u3048\u308B\u306E\u3067\u30D7\u30C1\u30C3\u3068\u3057\u306B\u304F\u3044\u3002\u6C17\u306B\u306A\u308C\u3070\u9577\u304F\u3059\u308B\uFF09\u3002\u6642\u523B\uFF08\`start\` / \`end\`\u3001\u307E\u305F\u306F \`startTime\` / \`endTime\`\uFF09\u306F\u30C6\u30A4\u30AF\u306E\u6642\u523B\uFF1D\u533A\u9593\u306E\u6642\u523B\u3068\u540C\u3058\u3002\u914D\u5217\u3054\u3068\u7F6E\u304D\u63DB\u308F\u308A\u307E\u3059\uFF08\`[]\` \u3067\u5168\u90E8\u6D88\u3059\uFF09\u3002\u305F\u3060\u3057\u30E6\u30FC\u30B6\u30FC\u304C\u78BA\u8A8D\u753B\u9762\u3067\u9078\u3093\u3060\u5024\uFF08note \u304C\u300C\u78BA\u8A8D\u753B\u9762\u3067\u9078\u629E\u300D\uFF09\u306F\u3001\u540C\u3058 id \u3092\u66F8\u304B\u306A\u3044\u9650\u308A\u6B8B\u308A\u307E\u3059\u3002\u533A\u9593\u306E\u5916\u306B\u306F\u307F\u51FA\u3057\u305F\u90E8\u5206\u306F\u5207\u3089\u308C\u307E\u3059\u3002
- \`vocalReview\`\uFF08\u78BA\u8A8D\u4F9D\u983C\uFF09: AI\u304C\u300C\u805E\u3044\u3066\u6C7A\u3081\u3066\u307B\u3057\u3044\u300D\u5834\u9762\u3068\u5019\u88DC\u5024\uFF08\u533A\u9593\u5168\u4F53\u306E\u88DC\u6B63\u306B\u8DB3\u3059\u30BB\u30F3\u30C8\uFF09\u3002\u8CBC\u308B\u3068\u30D7\u30EDMIX\u30B9\u30BF\u30B8\u30AA\u304C\u958B\u304D\u3001\u78BA\u8A8D\u753B\u9762\uFF08\u30D4\u30A2\u30CE\u30ED\u30FC\u30EB\u30FB\u5019\u88DC\u30DC\u30BF\u30F3\u30FB\u304F\u308A\u8FD4\u3057\u518D\u751F\uFF09\u306B\u8868\u793A\u3055\u308C\u307E\u3059\u3002\u30E6\u30FC\u30B6\u30FC\u304C\u9078\u3093\u3060\u5024\u306F \`pitchEdits\`\uFF08\`id\` \u306F\u78BA\u8A8D\u4F9D\u983C\u306E id\u3001\`note\` \u306F\u300C\u78BA\u8A8D\u753B\u9762\u3067\u9078\u629E\uFF08\u7406\u7531\uFF09\u300D\uFF09\u3068\u3057\u3066\u6B8B\u308A\u3001\u6B21\u306B\u300CAI\u306B\u6E21\u3059\u6587\u7AE0\u300D\u3078\u8F09\u308A\u307E\u3059\u3002
- \u6B63\u89E3\u30E1\u30ED\u30C7\u30A3: \u30D7\u30EDMIX\u306E\u97F3\u968E\u5206\u6790\u3067\u306F\u3001\u539F\u66F2\u30DC\u30FC\u30AB\u30EB\u3060\u3051\u306E\u97F3\u6E90\u307E\u305F\u306F\u30E1\u30ED\u30C7\u30A3\u306EMIDI\u3092\u8AAD\u307F\u8FBC\u3080\u3068\u3001\u305D\u308C\u3092\u6B63\u89E3\u306E\u97F3\u3068\u3057\u3066\u300C\u6B4C\u3063\u305F\u97F3 \u2212 \u6B63\u89E3\u306E\u97F3\u300D\u306E\u30BA\u30EC\u3092\u8A08\u7B97\u3057\u307E\u3059\u3002\u7121\u3044\u3068\u304D\u306F\u30AD\u30FC\u306E\u97F3\u968E\u3067\u4E00\u756A\u8FD1\u3044\u97F3\u3092\u6B63\u89E3\u3068\u3057\u3066\u8A08\u7B97\u3057\u307E\u3059\uFF08\u534A\u97F3\u5916\u308C\u305F\u6240\u306F\u53D6\u308A\u9055\u3048\u308B\u3053\u3068\u304C\u3042\u308B\uFF09\u3002
- \u533A\u9593ID\u3068\u88DC\u6B63\u524D\u306E\u97F3\u7A0B\uFF08\u4E3B\u306A\u97F3\u30FB\u5E73\u5747\u30BA\u30EC\u30FB\u63A8\u5B9A\u30AD\u30FC\uFF09\u306F\u3001\u30D7\u30EDMIX\u30B9\u30BF\u30B8\u30AA\u300C3. \u805E\u304D\u6BD4\u3079\u30FB\u63A1\u7528\u300D\u306E\u300C\u{1F3BC} \u97F3\u968E\u5206\u6790\u300D\u2192\u300CAI\u306B\u6E21\u3059\u6587\u7AE0\u3092\u30B3\u30D4\u30FC\u300D\u3067\u53D7\u3051\u53D6\u308C\u307E\u3059\u3002\u533A\u9593\u306E\u533A\u5207\u308A\uFF08startTime / endTime\uFF09\u306F\u30D1\u30C3\u30C1\u3067\u306F\u5909\u3048\u3089\u308C\u307E\u305B\u3093\u3002


### C. v4.0.0 \u30E2\u30B8\u30E5\u30E9\u30FC\u5206\u5272\u30ED\u30FC\u30C9\uFF0F\u30BB\u30FC\u30D6\u30FB\u540D\u524D\u4ED8\u304D\u30B0\u30EB\u30FC\u30D7\u30FB\u7D20\u6750\u30D1\u30C3\u30AF\u898F\u683C
1. **\u540D\u524D\u4ED8\u304D\u30B0\u30EB\u30FC\u30D7\uFF08\`groupNames\`\uFF09**:
   - \u30D5\u30EBJSON\uFF08\`project.json\`\uFF09\u304A\u3088\u3073\u5DEE\u5206\u30D1\u30C3\u30C1JSON\uFF08\`vermilion-studio-patch\`\uFF09\u306E\u30C8\u30C3\u30D7\u30EC\u30D9\u30EB\u306B \`"groupNames": { "grp-chorus-1": "\u30B5\u30D31\u30C0\u30F3\u30B9" }\` \u3092\u6307\u5B9A\u53EF\u80FD\u3002
2. **\u30B0\u30EB\u30FC\u30D7\u5358\u4F53\u30D1\u30C3\u30C1JSON\uFF08\`vermilion-studio-group-patch\`\uFF09**:
   - \u7279\u5B9A\u30B0\u30EB\u30FC\u30D7\u3060\u3051\u3092\u5207\u308A\u51FA\u3057\u305F\u72EC\u7ACBJSON\u3002\u8AAD\u307F\u8FBC\u3080\u3068\u540C\u3058 \`groupId\` \u306E\u65E2\u5B58\u30AF\u30EA\u30C3\u30D7\u3060\u3051\u3092\u7F6E\u63DB\uFF08\u65B0\u898F\u306A\u3089\u8FFD\u52A0\uFF09\u3057\u3001\u4ED6\u306E\u30B0\u30EB\u30FC\u30D7\u3084\u97F3\u6E90\u306B\u306F\u5F71\u97FF\u3057\u307E\u305B\u3093\u3002
   \`\`\`json
   {
     "format": "vermilion-studio-group-patch",
     "version": "4.0.0",
     "groupId": "grp-chorus-1",
     "groupName": "\u30B5\u30D31\u30C0\u30F3\u30B9",
     "audio": { "name": "\u97F3\u6E90\u540D.mp3", "duration": 167.28 },
     "clips": [ /* \u3053\u306E\u30B0\u30EB\u30FC\u30D7\u306B\u5C5E\u3059\u308B\u30AF\u30EA\u30C3\u30D7\u5B9A\u7FA9\u914D\u5217 */ ]
   }
   \`\`\`
3. **\u30E2\u30B8\u30E5\u30E9\u30FC\u5206\u5272\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8ZIP**:
   - \`project.json\` \u306E \`groupFiles\` \u914D\u5217\uFF08\`[{ "groupId": "grp-chorus-1", "name": "\u30B5\u30D31\u30C0\u30F3\u30B9", "file": "groups/01_\u30B5\u30D31\u30C0\u30F3\u30B9.json" }]\`\uFF09\u3068 \`groups/*.json\` \u306B\u5206\u5272\u4FDD\u5B58\u3002\u901A\u5E38\u8AAD\u8FBC\u3067\u5168\u30B0\u30EB\u30FC\u30D7\u3092\u81EA\u52D5\u30DE\u30FC\u30B8\u5FA9\u5143\u3057\u307E\u3059\u3002
4. **\u30A2\u30BB\u30C3\u30C8\u7D20\u6750\u30D1\u30C3\u30AFZIP\uFF08\`vermilion-studio-assets-pack\`\uFF09**:
   - \`assets_manifest.json\`\uFF08\`format: "vermilion-studio-assets-pack"\`, \`assets: [...] \`\uFF09\u3068 \`assets/\` \u306E\u307F\u3067\u69CB\u6210\u3002\u65E2\u5B58\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u3078\u8AAD\u307F\u8FBC\u3080\u3068\u3001ID\u307E\u305F\u306F\u7D20\u6750\u540D\u304C\u4E00\u81F4\u3059\u308B\u65E2\u5B58\u7D20\u6750\u3092\u30BF\u30A4\u30DF\u30F3\u30B0\u30FBKF\u7DAD\u6301\u306E\u307E\u307E\u4E00\u62EC\u5DEE\u3057\u66FF\u3048\u3057\u307E\u3059\u3002
5. **v4.1.0 \u30A2\u30BB\u30C3\u30C8\u30B0\u30EB\u30FC\u30D7\uFF08\`assetGroups\`\u30FB\u591A\u5BFE\u591A\u30B3\u30EC\u30AF\u30B7\u30E7\u30F3\uFF09**:
   - \`project.json\`\u30FB\u5DEE\u5206\u30D1\u30C3\u30C1JSON\u30FB\`assets_manifest.json\` \u306B \`"assetGroups": [{ "id": "ag-1", "name": "\u6C34\u95A3\u3071\u308B\u7ACB\u3061\u7D75", "assetIds": ["asset-1", "asset-2"] }]\` \u3092\u6307\u5B9A\u53EF\u80FD\u3002
   - 1\u3064\u306E\u30A2\u30BB\u30C3\u30C8\u304C\u8907\u6570\u30B0\u30EB\u30FC\u30D7\u306B\u540C\u6642\u6240\u5C5E\u3067\u304D\u3001\u30B0\u30EB\u30FC\u30D7\u5358\u4F4D\u306E\u4E00\u62EC\u9078\u629E\u30FB\u30D1\u30C3\u30AFZIP\u66F8\u51FA\u30FB\u30D1\u30C3\u30C9\u7D5E\u308A\u8FBC\u307F\u306B\u5BFE\u5FDC\u3057\u307E\u3059\u3002
6. **v4.4.0 \u30B7\u30FC\u30F3\u30B0\u30EB\u30FC\u30D7\uFF08\`sceneGroups\`\u30FB\u8907\u6570\u30AF\u30EA\u30C3\u30D7\u30B0\u30EB\u30FC\u30D7\u3092\u675F\u306D\u308B\u4E0A\u4F4D\u30B7\u30FC\u30F3\u5358\u4F4D\uFF09**:
   - \`project.json\`\u30FB\u5DEE\u5206\u30D1\u30C3\u30C1JSON \u306E\u30C8\u30C3\u30D7\u30EC\u30D9\u30EB\u306B \`"sceneGroups": [{ "id": "sg-1", "name": "\u7B2C1\u5E55_\u5E8F", "groupIds": ["grp-1", "grp-2"] }]\` \u3092\u6307\u5B9A\u53EF\u80FD\u3002
   - \u8907\u6570\u306E\u30AF\u30EA\u30C3\u30D7\u30B0\u30EB\u30FC\u30D7\u30921\u3064\u306E\u30B7\u30FC\u30F3\u3068\u3057\u3066\u675F\u306D\u3001\u30B7\u30FC\u30F3\u5358\u4F4D\u306E\u30BD\u30ED\u518D\u751F\u30FB\u672C\u756A\u518D\u751F\u30FB\u52D5\u753B/AI\u78BA\u8A8D\u7528\u66F8\u51FA\u30FB\u30D1\u30C3\u30C1ZIP\u66F8\u51FA\u306B\u5BFE\u5FDC\u3057\u307E\u3059\u3002

7. **v4.14.0 AI\u66F8\u304D\u51FA\u3057\u6307\u793A\uFF08\`exportRequest\`\uFF09\uFF06 \u30D1\u30C3\u30C1\uFF0B\u30A2\u30BB\u30C3\u30C8\u540C\u68B1ZIP\uFF08\`patch.json\` + \`assets/\`\uFF09**:
   - AI\u304C\u4FEE\u6B63\u30D1\u30C3\u30C1\u3092\u8FD4\u3059\u969B\u3001\u30C6\u30AD\u30B9\u30C8\u4FEE\u6B63\u306E\u307F\u306A\u3089\u5DEE\u5206\u30D1\u30C3\u30C1JSON\u3001\u65B0\u898F\u753B\u50CF\u30FB\u52D5\u753B\u30FBSE\u7D20\u6750\u3082\u542B\u3081\u308B\u5834\u5408\u306F \`patch.json\` \u3068 \`assets/\` \u3092\u307E\u3068\u3081\u305FZIP\u3092\u4F5C\u6210\u3057\u3001\u30C8\u30C3\u30D7\u30EC\u30D9\u30EB\u306B \`"exportRequest"\` \u3092\u4ED8\u4E0E\u3067\u304D\u307E\u3059\u3002
   - \u30E6\u30FC\u30B6\u30FC\u304CVERMILION STUDIO\u3067\u305D\u306EZIP\u307E\u305F\u306FJSON\u3092\u8AAD\u307F\u8FBC\u3080\u3068\u3001\u30A2\u30BB\u30C3\u30C8\u8FFD\u52A0\u30FB\u5DEE\u5206\u30D1\u30C3\u30C1\u9069\u7528\u5F8C\u3001**\u81EA\u52D5\u7684\u306B\u6307\u5B9A\u30B0\u30EB\u30FC\u30D7\u30FB\u6307\u5B9A\u533A\u9593\u30FB\u6307\u5B9A\u753B\u8CEA\u3067\u306E\u52D5\u753B\u66F8\u304D\u51FA\u3057\u304C\u958B\u59CB**\u3055\u308C\u307E\u3059\u3002
   \`\`\`json
   {
     "format": "vermilion-studio-patch",
     "audio": { "name": "\u97F3\u6E90\u540D.m4a", "duration": 181.943 },
     "assets": [
       { "id": "new-cutin-1", "name": "\u30AB\u30C3\u30C8\u30A4\u30F31", "file": "assets/cutin1.png" }
     ],
     "clips": [ { "id": "lyr-11", "textStyle": { "text": "\u4FEE\u6B63\u5F8C\u30C6\u30AD\u30B9\u30C8" } } ],
     "exportRequest": {
       "autoStart": true,
       "mode": "ai-debug", // "ai-debug" | "normal" | "gif" | "apng" | "webp" (v5.0.0)
       "startTime": 51.2,
       "endTime": 77.6,
       "groupIds": ["grp-chorus1"],
       "sceneGroupIds": [],
       "quality": "high",
       "fps": 12,
       "textOnly": false,
       "fileNameSuffix": "\u30B5\u30D31\u78BA\u8A8D"
     }
   }
   \`\`\`
   - \`quality\`: \`"ultra"\`\uFF08720p / 6.5Mbps\uFF09| \`"high"\`\uFF08720p / 3.8Mbps\u30FB\u63A8\u5968\uFF09| \`"medium"\`\uFF08540p / 1.8Mbps\uFF09| \`"low"\`\uFF08360p / 750kbps\uFF09\u3002
   - \`mode\`: \`"ai-debug"\`\uFF08AI\u78BA\u8A8D\u7528HUD\u4ED8\u304D\uFF09| \`"normal"\`\uFF08\u901A\u5E38\u672C\u756A\u52D5\u753B\uFF09\u3002

8. **v6.0.0 \u89AA\u5B50\u30EA\u30B0\u968E\u5C64\uFF08\`isRig\` / \`parentId\`\uFF09\u30FB\u5DEE\u5206\u753B\u50CF\u5207\u66FF\uFF08\`assetSwaps\`\uFF09\u30FB\u81EA\u52D5\u77AC\u304D\uFF08\`autoBlink\`\uFF09\u30FB\u97F3\u5727\u53E3\u30D1\u30AF\uFF08\`autoLipSync\`\uFF09**:
   - **\u4EEE\u60F3\u89AA\u30EA\u30B0**: \`{ "id": "rig-face-1", "isRig": true, "rigName": "\u9854\u30EA\u30B0", "lane": 0, "startTime": 0, "endTime": 60, "transform": { "x": 0, "y": -40, "scale": 1, "rotation": 0, "opacity": 1 }, "keyframes": [...] }\`
   - **\u5B50\u30D1\u30FC\u30C4**: \u5B50\u30AF\u30EA\u30C3\u30D7\u306B \`"parentId": "rig-face-1"\` \u3092\u6307\u5B9A\u3059\u308B\u3068\u3001\u5B50\u30AF\u30EA\u30C3\u30D7\u306E \`transform\` \u306F\u89AA\u306E\u5EA7\u6A19\u7CFB\u3067\u306E\u76F8\u5BFE\u5EA7\u6A19\u3068\u3057\u3066\u5408\u6210\u63CF\u753B\u3055\u308C\u307E\u3059\uFF08Z-index\u306F\u5404\u30D1\u30FC\u30C4\u72EC\u7ACB\uFF09\u3002
   - **\u5EA7\u6A19\u306E\u57FA\u6E96\uFF08v6.18.38 \u3067\u660E\u8A18\u30FBrenderer.js \u306E\u5B9F\u88C5\u3069\u304A\u308A\uFF09**:
     - \u30D1\u30FC\u30C4\u306E \`transform.x\` / \`y\` \u306F**\u753B\u50CF\u306E\u4E2D\u5FC3\u3067\u306F\u306A\u304F\u3001\u30D4\u30DC\u30C3\u30C8\uFF08\u56DE\u8EE2\u8EF8\uFF09\u306E\u4F4D\u7F6E**\u3067\u3059\u3002\`anchorX\` / \`anchorY\` \u304C 0 \u306A\u3089\u30D4\u30DC\u30C3\u30C8\uFF1D\u753B\u50CF\u4E2D\u5FC3\u3002
     - \u30D4\u30DC\u30C3\u30C8\u306F\u753B\u50CF\u4E2D\u5FC3\u304B\u3089 \`(anchorX / 100 \xD7 \u63CF\u753B\u5E45, anchorY / 100 \xD7 \u63CF\u753B\u9AD8\u3055)\` \u306E\u70B9\uFF08\u63CF\u753B\u5E45\u30FB\u9AD8\u3055\u306F \`fitMode\` \u9069\u7528\u5F8C\u3002\`"native"\` \u306A\u3089\u753B\u50CF\u306E\u539F\u5BF8\u30D4\u30AF\u30BB\u30EB\uFF09\u3002\u4F8B: \`anchorY: -45\` \u306A\u3089\u30D4\u30DC\u30C3\u30C8\u306F\u4E0A\u7AEF\u8FD1\u304F\uFF08\u8155\u30FB\u811A\u306E\u4ED8\u3051\u6839\uFF09\u3001\`+45\` \u306A\u3089\u4E0B\u7AEF\u8FD1\u304F\uFF08\u9996\u306E\u4ED8\u3051\u6839\uFF09\u3002\u56DE\u8EE2\u3068\u62E1\u5927\u306F\u3053\u306E\u70B9\u3092\u4E2D\u5FC3\u306B\u884C\u308F\u308C\u307E\u3059\u3002
     - \u5B50\u30D1\u30FC\u30C4\u306E\u5EA7\u6A19\u7CFB\u306E\u539F\u70B9\u306F**\u89AA\u306E \`x\` / \`y\`\uFF08\uFF1D\u89AA\u306E\u30D4\u30DC\u30C3\u30C8\uFF09**\u3067\u3001\u89AA\u306E \`rotation\`\u30FB\`scale\`\uFF08\`scaleX\` / \`scaleY\`\u30FB\`flipX\` / \`flipY\`\u30FB\`skewX\` / \`skewY\` \u3082\uFF09\u304C\u305D\u306E\u307E\u307E\u5B50\u306B\u639B\u304B\u308A\u307E\u3059\u3002\u89AA\u306E \`anchorX\` / \`anchorY\` \u306F\u5B50\u306E\u539F\u70B9\u306B\u306F\u5F71\u97FF\u3057\u307E\u305B\u3093\u3002\u753B\u50CF\u3092\u6301\u305F\u306A\u3044\u4EEE\u60F3\u89AA\u30EA\u30B0\uFF08\`isRig\`\uFF09\u306E\u539F\u70B9\u306F\u30EA\u30B0\u306E \`x\` / \`y\` \u3067\u3059\u3002
     - \u4E0D\u900F\u660E\u5EA6\u306F\u89AA\u304B\u3089\u5B50\u3078\u639B\u3051\u7B97\u3067\u4F1D\u308F\u308A\u307E\u3059\u3002\u89AA\u306E \`audioReactive.zoom\` / \`shake\` \u3082\u5B50\u306B\u4F1D\u308F\u308A\u307E\u3059\u3002
     - \u4F8B: \u80F4\u4F53\uFF08\`anchorY: 46\` \u3067\u4E0B\u7AEF\u304C\u8EF8\uFF09\u306E\u5B50\u306B\u982D\u3092\u7F6E\u304F\u3068\u304D\u3001\u982D\u306E \`y: -232\` \u306F\u300C\u80F4\u4F53\u306E\u4E0B\u7AEF\uFF08\u30D4\u30DC\u30C3\u30C8\uFF09\u304B\u3089\u4E0A\u3078232px\u300D\u306E\u4F4D\u7F6E\u306B\u982D\u306E\u30D4\u30DC\u30C3\u30C8\u304C\u6765\u308B\u3001\u3068\u3044\u3046\u610F\u5473\u3067\u3059\u3002
   - **\u5DEE\u5206\u753B\u50CF\u5207\u66FF**: 1\u672C\u306E\u30AF\u30EA\u30C3\u30D7\u5185\u306B \`"assetSwaps": [{ "time": 2.4, "assetId": "eye_wink" }, { "time": 3.0, "assetId": "eye_open" }]\`\uFF08\`time\` \u306F\u30AF\u30EA\u30C3\u30D7\u958B\u59CB\u304B\u3089\u306E\u76F8\u5BFE\u79D2\uFF09\u3092\u6307\u5B9A\u53EF\u80FD\u3002
   - **\u81EA\u52D5\u77AC\u304D**: \`"autoBlink": { "enabled": true, "openId": "eye_open", "halfId": "eye_half", "closedId": "eye_closed", "intervalSec": 3.6, "jitterSec": 1.4, "closeDur": 0.14 }\`
   - **\u97F3\u5727\u53E3\u30D1\u30AF**: \`"autoLipSync": { "enabled": true, "closedId": "mouth_closed", "halfId": "mouth_half", "openId": "mouth_open", "thresholdLow": 0.12, "thresholdHigh": 0.34 }\`
   - **\u81EA\u52D5\u77AC\u304D\u30FB\u53E3\u30D1\u30AF\u306EOFF\uFF08v6.18.37\uFF09**: \`"enabled": false\` \u3067\u3082\u5404ID\u3068\u3057\u304D\u3044\u5024\u306F\u4FDD\u5B58\u3055\u308C\u307E\u3059\u3002\u30D1\u30C3\u30C1\u3067\u306F \`{ "autoLipSync": { "enabled": false } }\` \u3060\u3051\u9001\u308C\u3070\u6B62\u307E\u308A\u3001\u5272\u308A\u5F53\u3066\u306F\u6B8B\u308A\u307E\u3059\uFF08ON\u306B\u623B\u3059\u3068\u304D\u3082 \`{ "enabled": true }\` \u3060\u3051\u3067\u53EF\uFF09\u3002\u30E1\u30A4\u30F3\u30DC\u30FC\u30AB\u30EB\u3067\u306F\u306A\u3044\u30AD\u30E3\u30E9\uFF08\u30D0\u30C3\u30AF\u30C0\u30F3\u30B5\u30FC\u7B49\uFF09\u306F\u53E3\u30D1\u30AF\u3092OFF\u306B\u3057\u3001\`assetSwaps\` \u3067\u53E3\u306E\u5F62\u3092\u5207\u308A\u66FF\u3048\u308B\u306E\u304C\u304A\u3059\u3059\u3081\u3067\u3059\u3002
   - **\u30D4\u30DC\u30C3\u30C8\u56DE\u8EE2\u8EF8 (v6.2.0)**: \`transform.anchorX\` / \`transform.anchorY\`\uFF08\`-50\`\u301C\`+50\`%\uFF09\u3067\u30D1\u30FC\u30C4\u306E\u56DE\u8EE2\u30FB\u62E1\u5927\u8EF8\u3092\u30AA\u30D5\u30BB\u30C3\u30C8\u53EF\u80FD\u3002
   - **\u8868\u60C5\u30D7\u30EA\u30BB\u30C3\u30C8 (v6.3.0)**: \u89AA\u30EA\u30B0\u306B \`"expressions": [{ "id": "expr-smile", "name": "\u7B11\u9854", "parts": { "part-eyes": "eye_smile", "part-mouth": "mouth_smile" } }]\` \u3092\u4FDD\u6301\u53EF\u80FD\u3002
   - **\u63FA\u308C\u30E2\u30CE\u7269\u7406\u8FFD\u5F93 (v6.4.0)**: \u5B50\u30D1\u30FC\u30C4\u306B \`"springFollow": { "enabled": true, "intensity": 1.0, "lagSec": 0.09, "maxDeg": 18 }\` \u3092\u6307\u5B9A\u3059\u308B\u3068\u3001\u89AA\u30EA\u30B0\u306E\u52D5\u304D\u306B\u9045\u308C\u3066\u30D4\u30DC\u30C3\u30C8\u8EF8\u3067\u81EA\u7136\u306B\u63FA\u308C\u307E\u3059\u3002
   - **\u77B3\u306E\u81EA\u52D5\u8996\u7DDA (v6.5.0)**: \u77B3\u30D1\u30FC\u30C4\u306B \`"autoEyeSaccade": { "enabled": true, "rangeX": 12, "rangeY": 6, "intervalSec": 2.8 }\` \u3092\u6307\u5B9A\u3059\u308B\u3068\u3001\u30AB\u30E1\u30E9\u76EE\u7DDA\u3068\u5FAE\u7D30\u306A\u8996\u7DDA\u79FB\u52D5\u3092\u81EA\u52D5\u3067\u7E70\u308A\u8FD4\u3057\u307E\u3059\u3002
   - **2.5D \u7ACB\u4F53\u8996\u5DEE \uFF06 \u975E\u8868\u793A\u30D5\u30E9\u30B0 (v6.6.0)**: \u5B50\u30D1\u30FC\u30C4\u306B \`"parallaxDepth": 0.4\`\uFF08\`-1.0\`\u5965\u301C\`+1.0\`\u624B\u524D\uFF09\u3092\u6307\u5B9A\u3059\u308B\u3068\u89AA\u30EA\u30B0\u306E\u50BE\u304D\u30FB\u79FB\u52D5\u306B\u9023\u52D5\u3057\u30662.5D\u8996\u5DEE\u304C\u767A\u751F\u3002\`"hidden": true\` \u3067\u4E0D\u900F\u660E\u5EA6\u3092\u4FDD\u6301\u3057\u305F\u307E\u307E\u975E\u8868\u793A\u5316\u53EF\u80FD\u3002
   - **\u30DC\u30FC\u30F3\u30DD\u30FC\u30BA\u30D7\u30EA\u30BB\u30C3\u30C8 (v6.11.0)**: \u30EB\u30FC\u30C8\u30EA\u30B0\u306B \`"poses": [{ "id": "pose-tilt", "name": "\u9996\u304B\u3057\u3052", "transforms": { "bone-head": { "x": 0, "y": 0, "scale": 1, "rotation": 12 } } }]\` \u3092\u4FDD\u6301\u3067\u304D\u30011\u30BF\u30C3\u30D7\u3067\u5168\u30DC\u30FC\u30F3\u3078KF\u4E00\u62EC\u6253\u523B\u53EF\u80FD\u3002
   - **\u64EC\u4F3C\u30E9\u30A4\u30C8\u5F71 (v6.15.0 / v6.16.1)**: \u89AA\u30EA\u30B0\uFF08\u30EB\u30FC\u30C8\uFF09\u306B \`"rigLight": { "enabled": true, "angle": 315, "distance": 14, "opacity": 0.35, "blur": 6, "color": "#1a1030", "blendMode": "multiply" }\`\uFF08\`angle\`: 0=\u4E0A / 90=\u53F3 / 180=\u4E0B / 270=\u5DE6\u3001\`blendMode\`: \`"normal"\` | \`"multiply"\`\uFF09\u3092\u6307\u5B9A\u3057\u3001\u5B50\u30D1\u30FC\u30C4\u306B \`"castShadow": true\`\uFF08\u5F71\u3092\u843D\u3068\u3059\uFF09\u30FB\`"receiveShadow": false\`\uFF08\u5F71\u3092\u53D7\u3051\u306A\u3044\u30FB\u7701\u7565\u6642true\uFF09\u30FB\`"shadowGroup": "hair"\`\uFF08\u540C\u30B0\u30EB\u30FC\u30D7\u540D\u306E\u30D1\u30FC\u30C4\u540C\u58EB\u3067\u306F\u5F71\u3092\u30B9\u30AD\u30C3\u30D7\uFF09\u3092\u6307\u5B9A\u3057\u307E\u3059\u3002\u5F71\u306F\u305D\u306E\u30D1\u30FC\u30C4\u3088\u308A\u4E0B\uFF08zIndex\u304C\u5C0F\u3055\u3044\uFF09\u540C\u3058\u30EA\u30B0\u306E\u30D1\u30FC\u30C4\u306B\u3060\u3051\u843D\u3061\u3001\u80CC\u666F\u306F\u6697\u304F\u306A\u308A\u307E\u305B\u3093\u3002\u5F71\u306E\u305A\u308C\u306F\u753B\u9762\u5EA7\u6A19\u306A\u306E\u3067\u3001\u30D1\u30FC\u30C4\u304C\u56DE\u8EE2\u3057\u3066\u3082\u5149\u306E\u5411\u304D\u306F\u4E00\u5B9A\u3067\u3059\u3002\u540C\u3058\u30EA\u30B0\u306E\u30D1\u30FC\u30C4\u306E\u9593\u306B\u5225\u306E\u30AF\u30EA\u30C3\u30D7\u304C\u631F\u307E\u308BzIndex\u3060\u3068\u3001\u305D\u3053\u3067\u30EC\u30A4\u30E4\u30FC\u304C\u5206\u304B\u308C\u3001\u4E0A\u306E\u30D1\u30FC\u30C4\u306E\u5F71\u306F\u631F\u307E\u3063\u305F\u30AF\u30EA\u30C3\u30D7\u3088\u308A\u4E0B\u306B\u843D\u3061\u307E\u305B\u3093\u3002
   - **\u30EA\u30B0\u5358\u4F4D\u306E\u8868\u793A\u512A\u5148\u5EA6 (v6.17.0)**: \u89AA\u30EA\u30B0\u306B \`"rigZOrder": true\` \u3092\u6307\u5B9A\u3059\u308B\u3068\u3001\u305D\u306E\u30EA\u30B0\u3068\u540C\u3058\u30EC\u30FC\u30F3\uFF08\`lane\`\uFF09\u306E\u5B50\u5B6B\u30D1\u30FC\u30C4\u306F\u3001\u89AA\u30EA\u30B0\u306E \`zIndex\`\uFF08\`keyframes[].zIndex\` \u3068 \`zMode\` \u3067\u6642\u9593\u5909\u5316\u53EF\uFF09\u306E\u4F4D\u7F6E\u306B\u3072\u3068\u307E\u3068\u307E\u308A\u3067\u63CF\u304B\u308C\u3001\u30EA\u30B0\u5185\u3067\u306F\u5404\u30D1\u30FC\u30C4\u81EA\u8EAB\u306E \`zIndex\` \u9806\u3067\u4E26\u3073\u307E\u3059\uFF08\u30D1\u30FC\u30C4\u306EZ\u306F\u30EA\u30B0\u5185\u306E\u76F8\u5BFE\u9806\uFF09\u3002\u8907\u6570\u30AD\u30E3\u30E9\u306E\u524D\u5F8C\u5165\u308C\u66FF\u3048\u306F\u3001\u5404\u89AA\u30EA\u30B0\u306B \`{ "time": 12.8, "zIndex": 130, "zMode": "step" }\` \u306E\u3088\u3046\u306AZ\u30AD\u30FC\u30D5\u30EC\u30FC\u30E0\u3092\u6253\u3064\u3060\u3051\u3067\u3001\u30D1\u30FC\u30C4\u306EZ\u3092\u66F8\u304D\u63DB\u3048\u308B\u5FC5\u8981\u306F\u3042\u308A\u307E\u305B\u3093\u3002\u6BD4\u8F03\u306F\u307E\u305A\u89AA\u30EA\u30B0\u306EZ\u3001\u540C\u5024\u306A\u3089\u30D1\u30FC\u30C4\u306EZ\u3001\u3055\u3089\u306B\u540C\u5024\u306A\u3089\u30EC\u30FC\u30F3\u2192\u958B\u59CB\u6642\u523B\u306E\u9806\u3067\u3059\u3002\u5225\u30EC\u30FC\u30F3\u306E\u5B50\uFF08\u982D\u306B\u8FFD\u5F93\u3059\u308B\u5439\u304D\u51FA\u3057\u30C6\u30ED\u30C3\u30D7\u7B49\uFF09\u3068\u3001\`rigZOrder\` \u306E\u7121\u3044\u30EA\u30B0\u306E\u30D1\u30FC\u30C4\u306F\u5F93\u6765\u3069\u304A\u308A\u81EA\u5206\u306E \`zIndex\` \u3067\u5168\u4F53\u3068\u4E26\u3073\u307E\u3059\u3002ON\u306B\u3059\u308B\u3068\u540C\u3058\u30EA\u30B0\u306E\u30D1\u30FC\u30C4\u306E\u9593\u306B\u4ED6\u306E\u30AF\u30EA\u30C3\u30D7\u304C\u631F\u307E\u3089\u306A\u3044\u305F\u3081\u3001\u64EC\u4F3C\u30E9\u30A4\u30C8\u5F71\u306E\u30EC\u30A4\u30E4\u30FC\u3082\u5206\u65AD\u3055\u308C\u307E\u305B\u3093\u3002
   - **\u97F3\u6E90\u540D\u306E\u5909\u66F4 (v6.18.2)**: \u97F3\u6E90\u540D\uFF08\`audio.name\`\uFF09\u306F\u30B9\u30BF\u30B8\u30AA\u3067\u5F8C\u304B\u3089\u5909\u66F4\u3067\u304D\u3001\u5909\u66F4\u524D\u306E\u540D\u524D\u306F \`audio.previousNames\` \u306B\u6B8B\u308A\u307E\u3059\u3002\u5DEE\u5206\u30D1\u30C3\u30C1\u306E \`audio.name\` \u306F\u3001\u73FE\u5728\u306E\u540D\u524D\u30FB\u5143\u306E\u30D5\u30A1\u30A4\u30EB\u540D\u30FB\`previousNames\` \u306E\u3044\u305A\u308C\u304B\u3068\u4E00\u81F4\u3059\u308C\u3070\u9069\u7528\u3055\u308C\u307E\u3059\u3002
   - **\u97F3\u6E90\u306E\u533A\u9593\u9023\u7D50 (v6.20.27)**: \u30E1\u30A4\u30F3\u97F3\u6E90\u306F\u8907\u6570\u306E\u30D5\u30A1\u30A4\u30EB\u3092\u9806\u5E8F\u4ED8\u304D\u306E\u533A\u9593\u3068\u3057\u3066\u9023\u7D50\u3067\u304D\u307E\u3059\u3002project.json \u3067\u306F \`audio.files\` \u306B \`[{ "file": "assets/\u2026", "name": "\u2026", "duration": \u79D2 }]\` \u306E\u914D\u5217\u3092\u6301\u3061\u3001\`audio.file\` \u306F\u5148\u982D\u533A\u9593\u3001\`audio.duration\` \u306F\u5168\u533A\u9593\u306E\u5408\u8A08\u3067\u3059\uFF08\`files\` \u304C\u7121\u3044\u5F93\u6765\u5F62\u5F0F\u306F1\u533A\u9593\u306E\u9023\u7D50\u3068\u3057\u3066\u6271\u308F\u308C\u307E\u3059\uFF09\u3002\u518D\u751F\u30FB\u66F8\u304D\u51FA\u3057\u306F\u533A\u9593\u3054\u3068\u306B\u30C7\u30B3\u30FC\u30C9\u3055\u308C\u3001\u5168\u4F53\u3092\u4E00\u5EA6\u306B\u30C7\u30B3\u30FC\u30C9\u3057\u307E\u305B\u3093\u3002\u9577\u5C3A\u306EMP3\u306F\u8AAD\u307F\u8FBC\u307F\u6642\u306B\u30D5\u30EC\u30FC\u30E0\u5883\u754C\u3067\u81EA\u52D5\u7684\u306B\u533A\u9593\u5206\u5272\u3055\u308C\u307E\u3059\uFF08\u76EE\u6A19\u7D04150\u79D2/\u533A\u9593\uFF09\u3002\`files\` \u306E\u5404\u8981\u7D20\u306F\u4E92\u3044\u306B\u5225\u306E\u30D5\u30A1\u30A4\u30EB\u3092\u6307\u3057\u3066\u304F\u3060\u3055\u3044\u3002\u5168\u533A\u9593\u304C\u540C\u3058\u30D5\u30A1\u30A4\u30EB\u3092\u6307\u3057\u3066\u3044\u308B\uFF081\u3064\u306E\u30D5\u30A1\u30A4\u30EB\u3092\u6642\u9593\u7BC4\u56F2\u3067\u533A\u5207\u3063\u305F\uFF09\u8A18\u8FF0\u306F\u3001v7.0.4\u4EE5\u964D\u306F\u5168\u4F53\u30D5\u30A1\u30A4\u30EB\u3068\u3057\u3066\u8AAD\u307F\u76F4\u3055\u308C\u3001\u30D5\u30EC\u30FC\u30E0\u5883\u754C\u3067\u533A\u9593\u5316\u3057\u76F4\u3055\u308C\u307E\u3059\u3002v7.0.5\u4EE5\u964D\u3001\u533A\u9593\u304C\u5358\u4E00\u30D5\u30A1\u30A4\u30EB\u7531\u6765\u3068\u8A3C\u660E\u3067\u304D\u308B\u5834\u5408\u306F\u3001\u518D\u751F\u30FB\u66F8\u304D\u51FA\u3057\u3068\u3082\u5168\u4F53\u30921\u56DE\u3060\u3051\u30C7\u30B3\u30FC\u30C9\u3057\u307E\u3059\uFF08\u533A\u9593\u3054\u3068\u306E\u30C7\u30B3\u30FC\u30C9\u3067\u306F\u5883\u754C\u3067\u97F3\u304C\u4E00\u77AC\u5207\u308C\u308B\u305F\u3081\uFF09\u3002v7.0.6\u4EE5\u964D\u306F\u30D7\u30EC\u30D3\u30E5\u30FC\u7CFB\uFF08\u30D7\u30EDMIX\u8A66\u8074\u30FB\u30DC\u30FC\u30AB\u30EB\u9332\u97F3\u30FB\u4F7F\u7528\u7B87\u6240\u30D7\u30EC\u30D3\u30E5\u30FC\uFF09\u3082\u540C\u3058\u6761\u4EF6\u3067\u5168\u4F53\u30C7\u30B3\u30FC\u30C9\u3057\u307E\u3059\u3002\u8907\u6570\u306E\u72EC\u7ACB\u30D5\u30A1\u30A4\u30EB\u3092\u9023\u7D50\u3057\u305F\u533A\u9593\u5217\u306F\u5F93\u6765\u3069\u304A\u308A\u533A\u9593\u3054\u3068\u306B\u30C7\u30B3\u30FC\u30C9\u3055\u308C\u307E\u3059\u3002\u5DEE\u5206\u30D1\u30C3\u30C1\u3067 \`audio\` \u3092\u66F8\u304F\u5834\u5408\u306F\u5F93\u6765\u3069\u304A\u308A\u5358\u4E00\u30D5\u30A1\u30A4\u30EB\u3068\u3057\u3066\u6271\u3063\u3066\u304F\u3060\u3055\u3044\u3002
   - **\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u306E\u533A\u9593\u5207\u308A\u51FA\u3057\u3068\u9023\u7D50 (v6.20.30)**: \u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u306F\u6642\u9593\u7BC4\u56F2\u3067\u5207\u308A\u51FA\u3057\u3066\u5225\u306E\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u3068\u3057\u3066\u6E21\u3057\u3001\u53D7\u3051\u53D6\u3063\u305F\u5074\u304C\u7D9A\u304D\u3092\u4F5C\u3063\u3066\u672B\u5C3E\u3078\u9023\u7D50\u3067\u304D\u307E\u3059\uFF08\u30EA\u30EC\u30FC\u5171\u540C\u5236\u4F5C\uFF09\u3002\u5207\u308A\u51FA\u3057\uFF08\u4FDD\u5B58\u30E1\u30CB\u30E5\u30FC\u300C\u533A\u9593\u3092\u5207\u308A\u51FA\u3057\u3066\u4FDD\u5B58\u2026\u300D\uFF09\u306F\u7BC4\u56F2 [\u958B\u59CB, \u7D42\u4E86) \u3060\u3051\u3092\u542B\u3080\u901A\u5E38\u306E\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8ZIP\u3067\u3001\u5358\u4F53\u3067\u958B\u3051\u307E\u3059\u3002\u7BC4\u56F2\u5185\u306E\u30AF\u30EA\u30C3\u30D7\u306F\u958B\u59CB=0 \u306B\u306A\u308B\u3088\u3046\u6642\u523B\u304C\u305A\u308C\u3001\u5883\u754C\u3092\u8DE8\u3050\u30AF\u30EA\u30C3\u30D7\u306F\u5883\u754C\u3067\u5207\u3089\u308C\uFF08\u30C8\u30EA\u30E0\uFF09\u3001\u30AD\u30FC\u30D5\u30EC\u30FC\u30E0\u3068 \`assetSwaps\` \u306F\u6642\u523B\u3092\u305A\u3089\u3057\u305F\u3046\u3048\u3067\u7BC4\u56F2\u5916\u304C\u843D\u3061\u3001\u5883\u754C\u6642\u70B9\u306E\u898B\u305F\u76EE\u306F\u8A55\u4FA1\u3057\u305F\u30AD\u30FC\u30D5\u30EC\u30FC\u30E0\u3092\u5148\u982D\u306B\u7F6E\u3044\u3066\u4FDD\u305F\u308C\u307E\u3059\u3002\u53CE\u9332\u7D20\u6750\u306F\u53CE\u9332\u30AF\u30EA\u30C3\u30D7\u3068\u9759\u6B62\u753B\uFF08\`stills\`\uFF09\u304C\u53C2\u7167\u3059\u308B\u3082\u306E\u3060\u3051\u3067\u3059\uFF08\u9759\u6B62\u753B\u306F\u6642\u9593\u306B\u7D10\u4ED8\u304B\u306A\u3044\u305F\u3081\u5207\u308A\u51FA\u3057\u5F8C\u3082\u305D\u306E\u307E\u307E\u6B8B\u308A\u3001\u53C2\u7167\u7D20\u6750\u3082\u4E00\u7DD2\u306B\u53CE\u9332\u3055\u308C\u307E\u3059\uFF09\u3002\u30E1\u30A4\u30F3\u97F3\u6E90\u306F\u7BC4\u56F2\u5206\u3060\u3051\u306B\u306A\u308A\u3001MP3 \u306F\u30D5\u30EC\u30FC\u30E0\u5883\u754C\u3067\u30D0\u30A4\u30C8\u5207\u308A\u51FA\u3057\u3055\u308C\u3001\u305D\u308C\u4EE5\u5916\u306E\u5F62\u5F0F\u306E\u90E8\u5206\u533A\u9593\u306F\u30C7\u30B3\u30FC\u30C9\u3057\u3066 PCM (WAV) \u3067\u5207\u308A\u51FA\u3055\u308C\u307E\u3059\u3002\u9023\u7D50\uFF08\u8AAD\u8FBC\u30E1\u30CB\u30E5\u30FC\u300C\u7D9A\u304D\u3092\u9023\u7D50\u3059\u308B\u2026\u300D\uFF09\u306F\u76F8\u624B\u5074\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u306E\u30AF\u30EA\u30C3\u30D7\u3068\u9759\u6B62\u753B\uFF08\`stills\`\uFF09\u3092\u672B\u5C3E\u3078\u8FFD\u52A0\u3057\uFF08\u30AF\u30EA\u30C3\u30D7\u306F\u73FE\u5728\u5C3A\u306E\u5206\u3060\u3051\u6642\u523B\u304C\u305A\u308C\u307E\u3059\uFF09\u3001\u30E1\u30A4\u30F3\u97F3\u6E90\u306F \`audio.files[]\` \u306E\u5F8C\u308D\u3078\u76F8\u624B\u5074\u306E\u533A\u9593\u3092\u7E4B\u304E\u307E\u3059\u3002\u7D20\u6750\u30FB\u30AF\u30EA\u30C3\u30D7\u30FB\u30B0\u30EB\u30FC\u30D7\u30FB\u9759\u6B62\u753B\u7B49\u306EID\u304C\u65E2\u5B58\u3068\u885D\u7A81\u3057\u305F\u5834\u5408\u306F\u76F8\u624B\u5074\u306EID\u304C\u632F\u308A\u76F4\u3055\u308C\uFF08\`-r2\` \u7B49\uFF09\u3001\`assetId\` / \`groupId\` / \`parentId\` / \`assetSwaps\` / \u8868\u60C5\u30FB\u30DD\u30FC\u30BA\u7B49\u306E\u53C2\u7167\u306F\u3059\u3079\u3066\u6574\u5408\u7684\u306B\u66F8\u304D\u63DB\u308F\u308A\u307E\u3059\uFF08\u53C2\u7167\u306E\u5B99\u540A\u308A\u306F\u4F5C\u3089\u308C\u307E\u305B\u3093\uFF09\u3002\u9023\u7D50\u5F8C\u306E\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u306F\u901A\u5E38\u901A\u308A\u958B\u304F\u30FB\u4FDD\u5B58\u30FB\u81EA\u52D5\u4FDD\u5B58\u30FB\u66F8\u304D\u51FA\u3057\u304C\u3067\u304D\u307E\u3059\u3002
   - **\u30B5\u30FC\u30D0\u30FCZIP\u306E\u30B9\u30C8\u30EA\u30FC\u30DF\u30F3\u30B0\u5C55\u958B (v6.20.31)**: \u30B5\u30FC\u30D0\u30FC\u4E0A\u306E\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8ZIP\uFF08\u56FA\u5B9A\u30DA\u30FC\u30B8ZIP\u306E\u81EA\u52D5\u8AAD\u307F\u8FBC\u307F\u30FB\u8AAD\u307F\u8FBC\u307F\u30D7\u30ED\u30F3\u30D7\u30C8\uFF09\u306F\u3001\u53D7\u4FE1\u3057\u306A\u304C\u3089\u30A8\u30F3\u30C8\u30EA\u5358\u4F4D\u3067\u5C55\u958B\u3057\u3066 IndexedDB \u3078\u76F4\u63A5\u66F8\u304D\u8FBC\u3080\u300C\u30C0\u30A6\u30F3\u30ED\u30FC\u30C9\u517C\u30A4\u30F3\u30B9\u30C8\u30FC\u30EB\u300D\u65B9\u5F0F\u3067\u8AAD\u307F\u8FBC\u307E\u308C\u307E\u3059\u3002ZIP\u5168\u4F53\u3092\u30E1\u30E2\u30EA\u306B\u4FDD\u6301\u3057\u306A\u3044\u305F\u3081\u3001\u5927\u304D\u306A\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u3067\u3082\u30D4\u30FC\u30AF\u30E1\u30E2\u30EA\u3092\u6291\u3048\u3066\u958B\u3051\u307E\u3059\u3002\u958B\u3044\u305F\u5F8C\u306E\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u306E\u5F62\u5F0F\u30FB\u7DE8\u96C6\u30FB\u4FDD\u5B58\u30FB\u66F8\u304D\u51FA\u3057\u306B\u9055\u3044\u306F\u3042\u308A\u307E\u305B\u3093\u3002\u30C7\u30FC\u30BF\u30C7\u30A3\u30B9\u30AF\u30EA\u30D7\u30BF\u65B9\u5F0F\u30FB\u6697\u53F7\u5316\u30FB\u672A\u77E5\u306E\u5727\u7E2E\u65B9\u5F0F\u306EZIP\u3001\u30B9\u30C8\u30EA\u30FC\u30DF\u30F3\u30B0API\u304C\u4F7F\u3048\u306A\u3044\u74B0\u5883\u3001\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8ZIP\u4EE5\u5916\u306E\u7A2E\u5225\uFF08\u7D20\u6750\u30D1\u30C3\u30AF\u30FB\u30D1\u30C3\u30C1\u7B49\uFF09\u306F\u3001\u5F93\u6765\u306E\u5168\u53D7\u4FE1\u65B9\u5F0F\u3067\u8AAD\u307F\u8FBC\u307E\u308C\u307E\u3059\u3002\u30D5\u30A1\u30A4\u30EB\u9078\u629E\uFF0F\u30C9\u30E9\u30C3\u30B0&\u30C9\u30ED\u30C3\u30D7\u306E\u8AAD\u307F\u8FBC\u307F\u306F\u5F93\u6765\u901A\u308A\u3067\u3059\u3002
   - **\u30E2\u30FC\u30C0\u30EB\u30D7\u30EC\u30D3\u30E5\u30FC\u306E\u533A\u9593\u30C7\u30B3\u30FC\u30C9 (v6.20.32)**: \u30D7\u30EDMIX\u306EBGM\u8A66\u8074\u3068\u30DC\u30FC\u30AB\u30EB\u9332\u97F3\u30E2\u30FC\u30C0\u30EB\uFF08\u9332\u97F3\u6642\u306EBGM\u30FB\u7BC4\u56F2\u8A66\u8074\u30FBMIX\u30D7\u30EC\u30D3\u30E5\u30FC\uFF09\u3082\u3001\u533A\u9593\u5F62\u5F0F\u306E\u30E1\u30A4\u30F3\u97F3\u6E90\u3067\u306F\u5168\u4F53\u3092\u30C7\u30B3\u30FC\u30C9\u305B\u305A\u3001\u30D7\u30EC\u30D3\u30E5\u30FC\u7BC4\u56F2\u306B\u91CD\u306A\u308B\u533A\u9593\u3060\u3051\u3092\u30C7\u30B3\u30FC\u30C9\u3057\u3066\u9CF4\u3089\u3057\u307E\u3059\u3002\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u306E\u5F62\u5F0F\u3084\u64CD\u4F5C\u306B\u9055\u3044\u306F\u3042\u308A\u307E\u305B\u3093\u3002
   - **\u30D8\u30C3\u30C0\u30FC\u306E\u30DB\u30D0\u30FC\u8868\u793A (v6.20.33)**: \u4E0A\u90E8\u30D8\u30C3\u30C0\u30FC\u306FVERMILION\u30ED\u30B4\u3068\u300C\u30E1\u30CB\u30E5\u30FC\u300D\u30CF\u30F3\u30C9\u30EB\u3060\u3051\u306E\u7D30\u3044\u30D0\u30FC\u304C\u5E38\u99D0\u3057\u3001\u8AAD\u8FBC\uFF0F\u4FDD\u5B58\u306A\u3069\u306E\u30DC\u30BF\u30F3\u7FA4\u306F\u30D0\u30FC\u306E\u4E0B\u306B\u91CD\u306A\u308B\u30AA\u30FC\u30D0\u30FC\u30EC\u30A4\uFF08\u30DB\u30D0\u30FC\u8868\u793A\uFF09\u306B\u51FA\u307E\u3059\u3002\u30AA\u30FC\u30D0\u30FC\u30EC\u30A4\u306F\u30CF\u30F3\u30C9\u30EB\u306E\u30BF\u30C3\u30D7\u304B\u3001\u8AAD\u8FBC\u5B8C\u4E86\u30FB\u5FA9\u5143\u30D0\u30CA\u30FC\u8868\u793A\u30FB\u4FDD\u5B58\u30A8\u30E9\u30FC\u306E\u30A4\u30D9\u30F3\u30C8\u3067\u4E00\u6642\u7684\u306B\u958B\u304D\u3001\u7121\u64CD\u4F5C\u304C\u7D9A\u304F\u3068\u81EA\u52D5\u3067\u9589\u3058\u307E\u3059\u3002\u30BB\u30F3\u30C1\u30CD\u30EB\u30D0\u30C3\u30B8\uFF08\u300C\u8A18\u9332\u4E2D: \u2026\u300D\uFF09\u306F\u72B6\u614B\u304C\u5909\u308F\u3063\u305F\u3068\u304D\u3060\u3051\u4E00\u6642\u8868\u793A\u3055\u308C\u307E\u3059\uFF08\u901A\u5E385\u79D2\u3001\u300C\u4FDD\u5B58\u5F8C +80\u79D2 \u5B8C\u8D70\u300D\u306F15\u79D2\uFF09\u3002\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u306E\u5F62\u5F0F\u3084\u7DE8\u96C6\u64CD\u4F5C\u306B\u9055\u3044\u306F\u3042\u308A\u307E\u305B\u3093\u3002
   - **\u30D8\u30C3\u30C0\u30FC\u8868\u793A\u306E\u5185\u90E8\u4FEE\u6B63\u3068\u518D\u751F\u30ED\u30B0 (v6.20.34)**: \u30D8\u30C3\u30C0\u30FC\u306E\u30DB\u30D0\u30FC\u8868\u793A\u3068\u30BB\u30F3\u30C1\u30CD\u30EB\u30D0\u30C3\u30B8\u306E\u6319\u52D5\u306F v6.20.33 \u306E\u307E\u307E\u3067\u3059\uFF08v6.20.33 \u3067\u518D\u751F\u6642\u306B\u843D\u3061\u308B\u3053\u3068\u304C\u3042\u3063\u305F\u305F\u3081\u3001\u8868\u793A\u5207\u308A\u66FF\u3048\u306E\u5185\u90E8\u65B9\u5F0F\u3060\u3051\u3092\u5909\u66F4\uFF09\u3002\u30BB\u30C3\u30B7\u30E7\u30F3\u8A18\u9332\u306B\u306F\u518D\u751F\u304C\u62BC\u3055\u308C\u305F\u6642\u70B9\u3067\u300C[\u518D\u751F] \u518D\u751F\u958B\u59CB\u8981\u6C42\u300D\u306E\u884C\u304C\u6B8B\u308A\u3001[\u518D\u751F] \u306E\u884C\u306F\u8AAD\u307F\u8FBC\u307F\u5B8C\u4E86\u5F8C\u3082\u8A18\u9332\u3055\u308C\u7D9A\u3051\u307E\u3059\u3002\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u306E\u5F62\u5F0F\u3084\u7DE8\u96C6\u64CD\u4F5C\u306B\u9055\u3044\u306F\u3042\u308A\u307E\u305B\u3093\u3002
   - **\u8AAD\u307F\u8FBC\u307F\u4E2D\u306E\u518D\u751F\u30AC\u30FC\u30C9 (v6.20.35)**: \u8AAD\u307F\u8FBC\u307F\u30FB\u5FA9\u5143\u304C\u59CB\u307E\u3063\u3066\u304B\u3089\u300C\u5B89\u5B9A\u300D\u3059\u308B\u307E\u3067\u306E\u9593\u306F\u3001\u518D\u751F\u30DC\u30BF\u30F3\u30FB\u30AD\u30FC\u30DC\u30FC\u30C9\u30FB\u7BC4\u56F2\u30D7\u30EC\u30D3\u30E5\u30FC\u30FB\u5404\u30E2\u30FC\u30C0\u30EB\u306E\u8A66\u8074\u306A\u3069\u3001\u3059\u3079\u3066\u306E\u518D\u751F\u958B\u59CB\u304C\u585E\u304C\u308C\u307E\u3059\u3002\u585E\u304C\u308C\u305F\u518D\u751F\u306F\u30BB\u30C3\u30B7\u30E7\u30F3\u8A18\u9332\u306B\u300C[\u518D\u751F] \u8AAD\u8FBC\u4E2D\u306E\u305F\u3081\u518D\u751F\u3092\u4FDD\u7559\u300D\u3068\u6B8B\u308A\u307E\u3059\u3002\u8AAD\u307F\u8FBC\u307F\u30FB\u5FA9\u5143\u306B\u5931\u6557\u3057\u305F\u5834\u5408\u306F\u4F55\u3082\u9069\u7528\u3055\u308C\u3066\u3044\u306A\u3044\u305F\u3081\u3001\u585E\u304E\u306F\u305D\u306E\u5834\u3067\u89E3\u9664\u3055\u308C\u307E\u3059\u3002\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u306E\u5F62\u5F0F\u3084\u7DE8\u96C6\u64CD\u4F5C\u306B\u9055\u3044\u306F\u3042\u308A\u307E\u305B\u3093\u3002
   - **\u9759\u6B62\u753B\uFF08\u30B5\u30E0\u30CD\u30A4\u30EB\uFF0F\u58C1\u7D19\uFF09\u4F5C\u6210\u30D3\u30E5\u30FC (v6.20.36)**: \u30D7\u30ED\u30B8\u30A7\u30AF\u30C8JSON\u306E\u30C8\u30C3\u30D7\u30EC\u30D9\u30EB\u306B \`stills\` \u914D\u5217\u3092\u6301\u3061\u3001\u30B5\u30E0\u30CD\u30A4\u30EB\u30FB\u58C1\u7D19\u306A\u3069\u306E\u9759\u6B62\u753B\u3092\u8907\u6570\u4FDD\u5B58\u3067\u304D\u307E\u3059\u3002\u5404\u9759\u6B62\u753B\u306F \`{ "id", "name", "width", "height", "background": { "type": "color" | "gradient" | "image", "color", "color2", "angle", "assetId" }, "layers": [...] }\` \u3067\u3001\u30EC\u30A4\u30E4\u30FC\u306F\u914D\u5217\u306E\u5148\u982D\u304C\u6700\u80CC\u9762\u3001\u5404\u8981\u7D20\u306F \`{ "id", "type": "image" | "frame" | "text" | "shape", "x", "y", "width", "height", "rotation", "opacity", "visible" }\`\uFF08x/y \u306F\u30AD\u30E3\u30F3\u30D0\u30B9\u4E2D\u5FC3\u5EA7\u6A19\u30FB\u5B9F\u30D4\u30AF\u30BB\u30EB\u3001rotation \u306F\u5EA6\u3067\u6642\u8A08\u56DE\u308A\u304C\u6B63\uFF09\u3092\u6301\u3061\u307E\u3059\u3002image \u306F \`assetId\` \u3068 \`fit: "contain" | "cover" | "stretch"\`\u3001frame\uFF08\u30B3\u30DE\u67A0\uFF09\u306F \`borderWidth\` \`borderColor\` \`fillColor\`\uFF08null\u53EF\uFF09\u3068\u4E2D\u306B cover \u3067\u5207\u308A\u629C\u304F \`childAssetId\` \`childScale\` \`childPanX\` \`childPanY\`\u3001text \u306F \`text\` \`font: "sans" | "serif" | "rounded" | "mono"\` \`fontSize\` \`fontWeight\` \`color\` \`align\` \`lineHeight\` \`strokeWidth\` \`strokeColor\` \u3068\u3001\u4EFB\u610F\u306E \`wrap\` / \`autoFit\`\uFF08v7.0.19\u301C\uFF09\u3092\u6301\u3061\u307E\u3059\u3002shape \u306F \`shape: "rect" | "ellipse"\` \`fillColor\`\uFF08null\u53EF\uFF09 \`borderWidth\` \`borderColor\` \u3092\u6301\u3061\u307E\u3059\u3002\u5DEE\u5206\u30D1\u30C3\u30C1JSON\u306E\u30C8\u30C3\u30D7\u30EC\u30D9\u30EB\u306B \`stills\` \u3092\u7F6E\u304F\u3068\u914D\u5217\u5168\u4F53\u304C\u7F6E\u304D\u63DB\u308F\u308A\u307E\u3059\uFF08\`stillsMode: "merge"\` \u3092\u4ED8\u3051\u308B\u3068\u65E2\u5B58\u3092\u4FDD\u6301\u3057\u3066\u65B0\u898F\u5206\u3060\u3051\u8FFD\u52A0\u3001v7.0.19\u301C\uFF09\u3002\u30BF\u30A4\u30E0\u30E9\u30A4\u30F3\u3068\u306F\u7121\u95A2\u4FC2\u306E\u9759\u7684\u30C7\u30FC\u30BF\u3067\u3001PNG/JPEG \u66F8\u304D\u51FA\u3057\u306F\u30B9\u30BF\u30B8\u30AA\u306E\u300C\u30B5\u30E0\u30CD\u30A4\u30EB\u4F5C\u6210\u300D\u30D3\u30E5\u30FC\u304B\u3089\u306E\u307F\u884C\u3048\u307E\u3059\u3002
   - **\u9759\u6B62\u753B\u30C6\u30AD\u30B9\u30C8\u306E\u81EA\u52D5\u6298\u308A\u8FD4\u3057\u30FB\u81EA\u52D5\u7E2E\u5C0F\u3068\u3001\u30D1\u30C3\u30C1\u306E stills \u30DE\u30FC\u30B8 (v7.0.19)**: text \u30EC\u30A4\u30E4\u30FC\u306E \`wrap: true\` \u306F\u30EC\u30A4\u30E4\u30FC\u306E\u5E45\u306B\u5408\u308F\u305B\u3066\u81EA\u52D5\u3067\u6298\u308A\u8FD4\u3057\uFF08\u884C\u982D\u306E\u53E5\u8AAD\u70B9\u306F\u524D\u306E\u884C\u3078\u3076\u3089\u4E0B\u3052\uFF09\u3001\`autoFit: true\` \u306F\u5168\u884C\u304C\u5E45\u306B\u53CE\u307E\u308A\u884C\u5168\u4F53\u306E\u9AD8\u3055\u304C\u30EC\u30A4\u30E4\u30FC\u306E\u9AD8\u3055\u306B\u53CE\u307E\u308B\u307E\u3067\u30D5\u30A9\u30F3\u30C8\u3092\u81EA\u52D5\u7E2E\u5C0F\u3057\u307E\u3059\uFF08\u4E0B\u96508px\uFF09\u3002\u3069\u3061\u3089\u3082\u672A\u6307\u5B9A\uFF08\u65E2\u5B58\u30C7\u30FC\u30BF\uFF09\u3067\u306F\u5F93\u6765\u63CF\u753B\u3068\u4E00\u81F4\u3057\u3001\u30B9\u30BF\u30B8\u30AA\u3067\u65B0\u898F\u4F5C\u6210\u3059\u308B\u6587\u5B57\u30EC\u30A4\u30E4\u30FC\u306F\u4E21\u65B9ON\u304C\u521D\u671F\u5024\u3067\u3059\u3002\u5DEE\u5206\u30D1\u30C3\u30C1JSON\u306E\u30C8\u30C3\u30D7\u30EC\u30D9\u30EB\u306B \`stillsMode: "merge"\` \u3092\u4ED8\u3051\u308B\u3068\u3001\`stills\` \u306F\u5168\u7F6E\u63DB\u3067\u306F\u306A\u304F\u300C\u65E2\u5B58\u306E\u9759\u6B62\u753B\u3092\u4FDD\u6301\u3057\u3001ID\u304C\u91CD\u306A\u3089\u306A\u3044\u65B0\u898F\u5206\u3060\u3051\u3092\u672B\u5C3E\u3078\u8FFD\u52A0\u300D\u306B\u306A\u308A\u307E\u3059\uFF08\u540CID\u306F\u65E2\u5B58\u512A\u5148\u3067\u30B9\u30AD\u30C3\u30D7\u3055\u308C\u3001\u4EF6\u6570\u304C\u8B66\u544A\u306B\u51FA\u307E\u3059\uFF09\u3002\u624B\u4F5C\u308A\u306E\u9759\u6B62\u753B\u304C\u3042\u308B\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u3078\u9759\u6B62\u753B\u5165\u308A\u306E\u30D1\u30C3\u30C1\u3092\u518D\u9069\u7528\u3059\u308B\u5834\u5408\u306F merge \u3092\u4F7F\u3063\u3066\u304F\u3060\u3055\u3044\u3002\u672A\u6307\u5B9A\u30FB\`"replace"\` \u306F\u5F93\u6765\u3069\u304A\u308A\u5168\u7F6E\u63DB\u3067\u3059\u3002
   - **\u30EA\u30D5\u30A1\u30EC\u30F3\u30B9\uFF08\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u540C\u68B1\u30C9\u30AD\u30E5\u30E1\u30F3\u30C8\uFF09 (v6.20.39)**: \u30D7\u30ED\u30B8\u30A7\u30AF\u30C8JSON\u306E\u30C8\u30C3\u30D7\u30EC\u30D9\u30EB\u306B \`references\` \u914D\u5217\u3092\u6301\u3061\u3001\u697D\u66F2\u60C5\u5831\u30FB\u6B4C\u8A5E\u30E1\u30E2\u30FB\u767B\u5834\u30AD\u30E3\u30E9\u30AF\u30BF\u30FC\u306E\u30EA\u30D5\u30A1\u30EC\u30F3\u30B9\u30B7\u30FC\u30C8\u306A\u3069\u306E\u8CC7\u6599\u3092\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u306B\u540C\u68B1\u3067\u304D\u307E\u3059\u3002\u5404\u9805\u76EE\u306F \`{ "id", "name", "kind": "text" | "image", "file": "references/01_\u2026.md" }\` \u3067\u3001\u5B9F\u30D5\u30A1\u30A4\u30EB\u306F\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8ZIP\u5185\u306E \`references/\` \u30D5\u30A9\u30EB\u30C0\u306B\u683C\u7D0D\u3055\u308C\u3001project.json \u306B\u306F\u53C2\u7167\u3060\u3051\u3092\u6301\u3061\u307E\u3059\uFF08\u30D0\u30A4\u30CA\u30EA\u3092JSON\u3078\u57CB\u3081\u8FBC\u307E\u306A\u3044\uFF09\u3002\u5BFE\u5FDC\u5F62\u5F0F\u306F\u30C6\u30AD\u30B9\u30C8\uFF08\`.md\` / \`.txt\`\uFF09\u3068\u753B\u50CF\uFF08\`.png\` / \`.jpg\` / \`.webp\` / \`.gif\`\uFF09\u3067\u3001\u4E0A\u9650\u306F\u6700\u592750\u4EF6\u30FB\u30C6\u30AD\u30B9\u30C81\u4EF6256KB\u30FB\u753B\u50CF1\u4EF68MB\u30FB\u5168\u4F5332MB\u3067\u3059\u3002\u5DEE\u5206\u30D1\u30C3\u30C1JSON\u306E\u30C8\u30C3\u30D7\u30EC\u30D9\u30EB\u306B \`references\` \u3092\u7F6E\u304F\u3068\u914D\u5217\u5168\u4F53\u304C\u7F6E\u304D\u63DB\u308F\u308A\u307E\u3059\u3002\u30D1\u30C3\u30C1\u3067\u306F\u30C6\u30AD\u30B9\u30C8\u9805\u76EE\u306B \`text\` \u3067\u672C\u6587\u3092\u76F4\u63A5\u5165\u308C\u3089\u308C\u307E\u3059\u304C\u3001\u753B\u50CF\u306E\u5B9F\u30D5\u30A1\u30A4\u30EB\u306FJSON\u306B\u8F09\u305B\u3089\u308C\u306A\u3044\u305F\u3081\u3001\u30D1\u30C3\u30C1ZIP\u306B \`references/\` \u3078\u5B9F\u30D5\u30A1\u30A4\u30EB\u3092\u540C\u68B1\u3057 \`file\` \u3067\u6307\u3057\u3066\u304F\u3060\u3055\u3044\uFF08\u8CBC\u308A\u4ED8\u3051JSON\u3060\u3051\u3067\u306F\u753B\u50CF\u3092\u8FFD\u52A0\u3067\u304D\u307E\u305B\u3093\u3002\u65E2\u5B58\u9805\u76EE\u3068\u540C\u3058 id \u3067 \`file\` \u306E\u307F\u306E\u6307\u5B9A\u306A\u3089\u5185\u5BB9\u306F\u4FDD\u6301\u3055\u308C\u307E\u3059\uFF09\u3002\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u3092\u65B0\u898F\u306B\u4F5C\u308B\u5834\u5408\u306F\u3001project.json \u306E \`references\` \u3068 \`references/\` \u306E\u5B9F\u30D5\u30A1\u30A4\u30EB\u3092\u30BB\u30C3\u30C8\u3067ZIP\u306B\u542B\u3081\u3066\u304F\u3060\u3055\u3044\u3002\u533A\u9593\u5207\u308A\u51FA\u3057\u30FB\u7D9A\u304D\u306E\u9023\u7D50\u3067\u3082\u30EA\u30D5\u30A1\u30EC\u30F3\u30B9\u306F\u305D\u306E\u307E\u307E\u5F15\u304D\u7D99\u304C\u308C\u307E\u3059\uFF08\u9023\u7D50\u6642\u306EID\u885D\u7A81\u306F\u4ED6\u306EID\u3068\u540C\u3058\u304F \`-r2\` \u7B49\u3067\u632F\u308A\u76F4\u3057\uFF09\u3002\u30BF\u30A4\u30E0\u30E9\u30A4\u30F3\u3068\u306F\u7121\u95A2\u4FC2\u306E\u9759\u7684\u30C7\u30FC\u30BF\u3067\u3001\u7DE8\u96C6\u306F\u30B9\u30BF\u30B8\u30AA\u306E\u30D8\u30C3\u30C0\u30FC\u30E1\u30CB\u30E5\u30FC\u300C\u30EA\u30D5\u30A1\u30EC\u30F3\u30B9\u300D\u304B\u3089\u3082\u884C\u3048\u307E\u3059\u3002\u4E0A\u9650\uFF0850\u4EF6\u30FB\u5168\u4F5332MB\uFF09\u306F\u8AAD\u307F\u8FBC\u307F\u30FB\u9023\u7D50\u306E\u6642\u70B9\u3067\u9069\u7528\u3055\u308C\u3001\u8D85\u904E\u5206\u306F\u8B66\u544A\u4ED8\u304D\u3067\u843D\u3068\u3055\u308C\u307E\u3059\uFF08v7.0.1\uFF09\u3002AI\u30EB\u30FC\u30D7\u7528\u30D7\u30ED\u30F3\u30D7\u30C8\u3068AI\u30B5\u30F3\u30D7\u30EBZIP\u306B\u3082\u30EA\u30D5\u30A1\u30EC\u30F3\u30B9\u306E\u4E00\u89A7\u30FB\u30C6\u30AD\u30B9\u30C8\u672C\u6587\uFF08\u30B5\u30F3\u30D7\u30EBZIP\u306F\u5B9F\u30D5\u30A1\u30A4\u30EB\u3082\uFF09\u304C\u8F09\u308A\u307E\u3059\u3002
   - **AI\u5171\u6709\u7528\u306E\u5206\u5272\u4FDD\u5B58\u30FB\u5168\u4F53\u30AB\u30BF\u30ED\u30B0\u30FB\u8981\u6C42JSON (v7.0.22)**: \u5927\u304D\u306A\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u3092 AI \u3078\u6E21\u305B\u308B\u30B5\u30A4\u30BA\u306B\u5206\u3051\u308B\u4ED5\u7D44\u307F\u3067\u3059\u3002(1) \u6642\u9593\u533A\u5207\u308A: \u4FDD\u5B58\u30E1\u30CB\u30E5\u30FC\u300CAI\u5171\u6709\u7528\u306B\u5206\u5272\u3057\u3066\u4FDD\u5B58\u2026\u300D\u3067\u76EE\u6A19\u30B5\u30A4\u30BA\uFF08\u521D\u671F\u502440MB\uFF09\u3092\u9078\u3076\u3068\u3001\u30AF\u30EA\u30C3\u30D7\u306E\u5207\u308C\u76EE\u3092\u512A\u5148\u3057\u3066\u6642\u9593\u7BC4\u56F2\u3092\u81EA\u52D5\u5206\u5272\u3057\u3001\u5404\u30D1\u30FC\u30C8\u304C\u5358\u4F53\u306E\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8ZIP\uFF08\u901A\u5E38\u306E\u4FDD\u5B58\u3068\u540C\u3058\u5F62\u5F0F\uFF09\u3068\u3057\u3066\u66F8\u304D\u51FA\u3055\u308C\u307E\u3059\u3002\u30D5\u30A1\u30A4\u30EB\u540D\u306F \`{\u30D9\u30FC\u30B9\u540D}_part{n}of{N}_{\u958B\u59CB\u79D2}-{\u7D42\u4E86\u79D2}s.zip\`\u3002\u5404\u30D1\u30FC\u30C8\u306E project.json \u306B\u306F\u4EFB\u610F\u30D5\u30A3\u30FC\u30EB\u30C9 \`splitInfo: { "mode": "time", "part": n, "of": N, "originalName": "\u5143\u306E\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u540D", "range": { "start": \u79D2, "end": \u79D2 }, "targetBytes": \u6570\u5024, "estimatedBytes": \u6570\u5024 }\` \u304C\u5165\u308A\u3001\u3069\u306E\u30D1\u30FC\u30C8\u304B\u30FB\u5143\u306E\u5168\u4F53\u306E\u3069\u3053\u304B\u304C\u5206\u304B\u308A\u307E\u3059\u3002\u5168\u30D1\u30FC\u30C8\u3092\u9806\u306B\u300C\u7D9A\u304D\u3092\u9023\u7D50\u3059\u308B\u2026\u300D\u3067\u8AAD\u307F\u8FBC\u3080\u3068\u5143\u306E\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u306B\u623B\u308A\u307E\u3059\u3002(2) \u7D20\u6750\u533A\u5207\u308A: \u7A2E\u5225\u3054\u3068\uFF08\u52D5\u753B\uFF0F\u97F3\u58F0\uFF0F\u753B\u50CF\uFF09\u307E\u305F\u306F\u30B5\u30A4\u30BA\u3067\u8A70\u3081\u305F\u7D20\u6750\u30D1\u30C3\u30AFZIP\uFF08\`vermilion-studio-assets-pack\` \u5F62\u5F0F\u3001\u300C\u7D20\u6750\u30D1\u30C3\u30AF\u53D6\u308A\u8FBC\u307F\u300D\u3067\u8AAD\u3081\u307E\u3059\uFF09\u3067\u3001\u30D5\u30A1\u30A4\u30EB\u540D\u306F \`{\u30D9\u30FC\u30B9\u540D}_assets-{\u7A2E\u5225}_part{n}of{N}.zip\`\u3002(3) \u5168\u4F53\u30AB\u30BF\u30ED\u30B0 catalog.json: \u3059\u3079\u3066\u306E\u5206\u5272\u7269\uFF08\u6642\u9593\u30D1\u30FC\u30C8\u30FB\u7D20\u6750\u30D1\u30C3\u30AF\u30FB\u5DEE\u5206\u30D1\u30C3\u30AF\uFF09\u306E ZIP \u30EB\u30FC\u30C8\u306B\u540C\u68B1\u3055\u308C\u307E\u3059\u3002\u5F62\u5F0F\u306F \`{ "format": "vermilion-studio-catalog", "version": "1.0.0", "projectName": "\u2026", "generatedBy": "VERMILION STUDIO vX.Y.Z", "split": { "mode": "time" | "assets" | "diff", "part": n, "of": N, "range"?: { "start": \u79D2, "end": \u79D2 }, "kind"?: "video" | "audio" | "image" | "mixed" }, "audio": { "name": "\u2026", "duration": \u79D2, "segments": \u533A\u9593\u6570, "size": \u30D0\u30A4\u30C8\u6570 } | null, "assets": [ { "id", "name", "kind": "video" | "image" | "audio", "size": \u30D0\u30A4\u30C8\u6570\uFF08\u4E0D\u660E\u306F 0\uFF09, "included": bool, "missing"?: true } ], "clips": { "total": \u4EF6\u6570, "timeRange": { "start", "end" } | null, "groups": [ { "id", "name", "clipCount" } ] }, "stills": { "count": n } }\` \u3067\u3001\`assets[].included\` \u304C\u300C\u3053\u306EZIP\u306B\u305D\u306E\u7D20\u6750\u306E\u5B9F\u4F53\u304C\u5165\u3063\u3066\u3044\u308B\u304B\u300D\u3092\u793A\u3057\u307E\u3059\u3002\u53CE\u9332\u4E88\u5B9A\u3060\u3063\u305F\u306E\u306B\u5B9F\u4F53\u304C\u7121\u304F\u3066\u5165\u3089\u306A\u304B\u3063\u305F\u7D20\u6750\u306F \`included: false\` \u306B \`missing: true\` \u304C\u4ED8\u304D\u307E\u3059\uFF08\u3069\u306E\u30D1\u30FC\u30C8\u306B\u3082\u5165\u3063\u3066\u3044\u306A\u3044\u7D20\u6750\u3067\u3059\uFF09\u3002\u53D7\u3051\u53D6\u3063\u305F AI \u306F\u307E\u305A catalog.json \u3092\u8AAD\u307F\u3001\u5168\u4F53\u50CF\u3068\u4E0D\u8DB3\u5206\u3092\u628A\u63E1\u3057\u3066\u304F\u3060\u3055\u3044\u3002(4) \u8981\u6C42JSON: \u6B32\u3057\u3044\u7D20\u6750\u304C\u3042\u308B\u5834\u5408\u3001AI \u306F\u6B21\u306E\u5F62\u5F0F\u306E JSON \u3092\u30E6\u30FC\u30B6\u30FC\u3078\u6E21\u3057\u3001\u30B9\u30BF\u30B8\u30AA\u306E AI\u30EB\u30FC\u30D7\u753B\u9762\uFF08AI\u306E\u4FEE\u6B63JSON\u306E\u8CBC\u308A\u4ED8\u3051\uFF0F\u30D5\u30A1\u30A4\u30EB\u9078\u629E\u3001\u30B3\u30FC\u30C9\u30D5\u30A7\u30F3\u30B9\u3084\u524D\u7F6E\u304D\u6587\u4ED8\u304D\u306E\u307E\u307E\u3067\u3082\u53EF\uFF09\u306B\u8AAD\u307F\u8FBC\u307E\u305B\u3066\u304F\u3060\u3055\u3044\u3002\u8AAD\u307F\u8FBC\u3080\u3068\u5B9F\u884C\u8A08\u753B\uFF08\u5BFE\u8C61\u30FB\u751F\u6210\u7269\u540D\u30FB\u898B\u7A4D\u3082\u308A\uFF09\u304C\u8868\u793A\u3055\u308C\u3001\u30E6\u30FC\u30B6\u30FC\u304C\u300C\u5B9F\u884C\u3059\u308B\u300D\u3092\u62BC\u3057\u305F\u3068\u304D\u3060\u3051\u751F\u6210\u3055\u308C\u307E\u3059\uFF08\u81EA\u52D5\u5B9F\u884C\u306F\u3055\u308C\u307E\u305B\u3093\uFF09\u3002\`{ "format": "vermilion-studio-asset-request", "version": "1.0.0", "baseName": "\u4EFB\u610F\u306E\u30D9\u30FC\u30B9\u540D\uFF08\u7701\u7565\u6642\u306F\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u540D\uFF09", "pack": { "assetIds": ["\u7D20\u6750ID", ...], "ranges": [ { "start": \u79D2, "end": \u79D2 } ] }, "usageVideos": { "assetIds": ["\u7D20\u6750ID", ...] } }\`\u3002\`pack.assetIds\` \u306F\u5DEE\u5206\u30D1\u30C3\u30AF\uFF08\u65E2\u5B58\u306E\u30D1\u30C3\u30C1\u9069\u7528\u3067\u53D6\u308A\u8FBC\u3081\u308B\u30D1\u30C3\u30C1ZIP\u3001\`{\u30D9\u30FC\u30B9\u540D}_diff.zip\`\uFF09\u306B\u5165\u308C\u308B\u7D20\u6750ID\u3067\u3059\u3002\`pack.ranges\` \u3092\u4ED8\u3051\u308B\u3068\u3001\u305D\u306E\u6642\u9593\u7BC4\u56F2\u3067\u5BFE\u8C61\u7D20\u6750\u3092\u4F7F\u3063\u3066\u3044\u308B\u30AF\u30EA\u30C3\u30D7\u3082\uFF08\u7D76\u5BFE\u6642\u523B\u306E\u307E\u307E\uFF09\u30D1\u30C3\u30AF\u306B\u542B\u307E\u308C\u307E\u3059\u3002\`usageVideos.assetIds\` \u306F\u3001\u305D\u306E\u7D20\u6750\u306E\u4F7F\u7528\u7B87\u6240\u3060\u3051\u3092\u6642\u7CFB\u5217\u9806\u306B\u7E4B\u3052\u305F\u78BA\u8A8D\u7528\u52D5\u753B\uFF08\`{\u7D20\u6750\u540D}_\u4F7F\u7528\u7B87\u6240.mp4\`\u3001\u672C\u7DE8\u3068\u540C\u3058\u63CF\u753B\u30FB\u97F3\u58F0\u30DF\u30C3\u30AF\u30B9\uFF09\u3092\u7D20\u6750\u3054\u3068\u306B1\u30D5\u30A1\u30A4\u30EB\u66F8\u304D\u51FA\u3059\u8981\u6C42\u3067\u3059\u3002\u4E21\u65B9\u306F1\u3064\u306EJSON\u306B\u6DF7\u5728\u3067\u304D\u3001\u5B58\u5728\u3057\u306A\u3044\u7D20\u6750ID\u306F\u8A08\u753B\u753B\u9762\u306B\u300C\u898B\u3064\u304B\u3089\u306A\u3044\u300D\u3068\u3057\u3066\u8868\u793A\u3055\u308C\u307E\u3059\uFF08\u5168\u4F53\u306F\u6B62\u307E\u308A\u307E\u305B\u3093\uFF09\u3002\u4F7F\u7528\u7B87\u6240\u52D5\u753B\u306F\u30B9\u30BF\u30B8\u30AA\u306E\u30A2\u30BB\u30C3\u30C8\u7BA1\u7406\u300C\u4F7F\u7528\u7B87\u6240\u300D\u30BF\u30D6\u304B\u3089\u624B\u52D5\u3067\u3082\u66F8\u304D\u51FA\u305B\u307E\u3059\u3002\u306A\u304A\u7D20\u6750\u305D\u306E\u3082\u306E\u304C\u6B32\u3057\u3044\u5834\u5408\u306F\u8981\u6C42JSON\u3092\u4F7F\u3044\u3001\u30BF\u30A4\u30E0\u30E9\u30A4\u30F3\u7DE8\u96C6\u306E\u6307\u793A\u306B\u306F\u5F93\u6765\u306E\u5DEE\u5206\u30D1\u30C3\u30C1JSON\u3092\u4F7F\u3063\u3066\u304F\u3060\u3055\u3044\u3002(5) \u898B\u7A4D\u3082\u308A\u306E\u7269\u5DEE\u3057 (v7.0.27): \u30D1\u30FC\u30C8\u306E\u898B\u7A4D\u3082\u308A\uFF08splitInfo.estimatedBytes\uFF09\u306F\u5B9F\u969B\u306BZIP\u3078\u66F8\u304B\u308C\u308B\u30D0\u30A4\u30C8\u6570\u3067\u6570\u3048\u307E\u3059\u3002\u30E1\u30A4\u30F3\u97F3\u6E90\u306F\u751F\u6210\u5074\u3068\u540C\u3058\u6761\u4EF6\u3067MP3\u306E\u30D0\u30A4\u30C8\u5207\u308A\u51FA\u3057\u3068\u3057\u3066\u898B\u7A4D\u3082\u3089\u308C\u3001\u30EA\u30D5\u30A1\u30EC\u30F3\u30B9\u306F\u5168\u30D1\u30FC\u30C8\u306B\u540C\u68B1\u3055\u308C\u308B\u305F\u3081\u3001\u305D\u306E\u5408\u8A08\u304C\u5404\u30D1\u30FC\u30C8\u306E\u6700\u4F4E\u30B5\u30A4\u30BA\u306B\u306A\u308A\u307E\u3059\uFF08\u76EE\u6A19\u3092\u4E0B\u3052\u3066\u3082\u30D1\u30FC\u30C8\u306F\u30EA\u30D5\u30A1\u30EC\u30F3\u30B9\u5408\u8A08\uFF0B\u6700\u5C0F\u69CB\u6210\u3088\u308A\u5C0F\u3055\u304F\u306A\u308A\u307E\u305B\u3093\u3002\u30C0\u30A4\u30A2\u30ED\u30B0\u306B\u3082\u5171\u901A\u5206\u304C\u8868\u793A\u3055\u308C\u307E\u3059\uFF09\u3002
   - **\u66F8\u304D\u51FA\u3057\u97F3\u58F0\u306EAAC\u30AD\u30E3\u30C3\u30B7\u30E5 (v7.0.29)**: \u30D7\u30ED\u30B8\u30A7\u30AF\u30C8ZIP\u306B\u306F \`cache/export-audio.aac\`\uFF08ADTS\uFF09\u3068 project.json \u306E \`audioCache\` \u8A18\u8FF0\u5B50\u304C\u5165\u308B\u3053\u3068\u304C\u3042\u308A\u307E\u3059\u3002\u3053\u308C\u306F\u5168\u5C3A\u306E\u901A\u5E38\u66F8\u304D\u51FA\u3057\u3067\u5B9F\u969B\u306B\u30A8\u30F3\u30B3\u30FC\u30C9\u3057\u305FAAC\u30D5\u30EC\u30FC\u30E0\u5217\u3092\u4FDD\u6301\u3057\u305F**\u518D\u751F\u6210\u53EF\u80FD\u306A\u6D3E\u751F\u30C7\u30FC\u30BF**\u3067\u3001\u7D20\u6750\u3067\u306F\u3042\u308A\u307E\u305B\u3093\u3002\u7DE8\u96C6\u30FB\u5DEE\u5206\u30D1\u30C3\u30AF\u30FB\u30AB\u30BF\u30ED\u30B0\u306E\u5BFE\u8C61\u306B\u542B\u3081\u306A\u3044\u3067\u304F\u3060\u3055\u3044\uFF08\u30D1\u30C3\u30C1\u3092\u9069\u7528\u3059\u308B\u3068\u30AD\u30FC\u7167\u5408\u3067\u81EA\u52D5\u7684\u306B\u5931\u52B9\u3057\u3001\u6B21\u306E\u66F8\u304D\u51FA\u3057\u306F\u901A\u5E38\u7D4C\u8DEF\u306B\u623B\u308A\u307E\u3059\uFF09\u3002\u524A\u9664\u3057\u3066\u3082\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u306F\u7121\u50B7\u3067\u3059\u3002\u5206\u5272\u30D1\u30FC\u30C8\u30FB\u533A\u9593\u5207\u308A\u51FA\u3057\u306EZIP\u306B\u306F\u4ED8\u304D\u307E\u305B\u3093\u3002
   - **\u30D1\u30FC\u30C4\u539F\u5BF8\u63CF\u753B (v6.13.0)**: \u30EA\u30B0\u306E\u5B50\u30D1\u30FC\u30C4\uFF08\u5C0F\u3055\u3044\u76EE\u30FB\u53E3\u30FB\u624BPNG\u7B49\uFF09\u306B\u306F \`"fitMode": "native"\` \u3092\u6307\u5B9A\u3059\u308B\u3068 \`contain\` \u306B\u3088\u308B\u5F37\u5236\u62E1\u5927\u3092\u9632\u304E\u3001\u5143\u30D4\u30AF\u30BB\u30EB\u30B5\u30A4\u30BA\u57FA\u6E96\u3067\u6B63\u78BA\u306B\u7D44\u307F\u7ACB\u3066\u3089\u308C\u307E\u3059\u3002

${AI_ASSET_ADD_GUIDE_MD}

### B. \u30D5\u30EB\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8JSON\uFF08\`vermilion-studio-project\` \u2014 \u5168\u4F53\u69CB\u6210\u30FB\u65B0\u898F\u30BF\u30A4\u30E0\u30E9\u30A4\u30F3\u751F\u6210\uFF09
\`\`\`json
{
  "format": "vermilion-studio-project",
  "version": "2.2.0",
  "stage": {
    "width": 720,
    "height": 1280,
    "fps": 30,
    "bitrate": 6000000,
    "background": { "c1": "#09090b", "c2": "#09090b" }
  },
  "timing": {
    "bpm": 174.55,
    "beatOffset": 0,
    "quantizeEnabled": true
  },
  "audio": {
    "file": "assets/audio.wav",
    "name": "audio.wav",
    "duration": 225.9735
  },
  "assets": [
    { "id": "asset-bg-1", "name": "01 BG", "file": "assets/01_BG.png", "width": 720, "height": 1280 }
  ],
  "clips": [
    {
      "id": "clip-1",
      "assetId": "asset-bg-1",
      "lane": 0,
      "zIndex": 0,
      "zMode": "linear",
      "startTime": 0,
      "endTime": 11.0,
      "fitMode": "cover",
      "transitionIn": "fade",
      "transitionDuration": 0.4,
      "fadeOutDuration": 0,
      "blendMode": "source-over",
      "transform": { "x": 0, "y": 0, "scale": 1, "rotation": 0, "opacity": 1, "flipX": false, "flipY": false },
      "filters": { "brightness": 100, "contrast": 100, "saturate": 100, "hue": 0, "blur": 0 },
      "audioReactive": { "zoom": 0.15, "glow": 0.2 },
      "colorKeys": [],
      "keyframes": [
        {
          "id": "kf-1",
          "time": 0,
          "x": 0,
          "y": 0,
          "scale": 1.0,
          "rotation": 0,
          "opacity": 1.0,
          "easing": "easeOut",
          "zIndex": 0,
          "zMode": "linear",
          "filters": { "brightness": 100, "contrast": 100, "saturate": 100, "hue": 0, "blur": 0 },
          "colorKeys": []
        }
      ]
    }
  ]
}
\`\`\`


### v6.18.44 \u95A2\u7BC0\u56FA\u5B9A\u30AF\u30EA\u30C3\u30D4\u30F3\u30B0\u30DE\u30B9\u30AF\uFF08\`mask.space\` / \`mask.angle\`\uFF09
- \`clip.mask\` \u304A\u3088\u3073 \`keyframes[].mask\` \u306B \`space: "self" | "parent" | "bisector"\` \u3068 \`angle\`\uFF08\`-180\`\u301C\`+180\`\u5EA6\uFF09\u3092\u8FFD\u52A0\u3002
- \`"parent"\`: \u5B50\u306E\u30D4\u30DC\u30C3\u30C8\u4F4D\u7F6E\u3092\u539F\u70B9\u3068\u3057\u3001\u56DE\u8EE2\u65B9\u5411\u3092\u89AA\u30D1\u30FC\u30C4\u306B\u56FA\u5B9A\u3057\u3066\u30AF\u30EA\u30C3\u30D7\uFF08\u8896\u53E3\u30FB\u895F\u5143\u306A\u3069\u306E\u306F\u307F\u51FA\u3057\u9632\u6B62\uFF09\u3002
- \`"bisector"\`: \u89AA\u3068\u5B50\u306E\u56DE\u8EE2\u89D2\u5EA6\u306E\u3061\u3087\u3046\u3069\u534A\u5206\uFF08\`rot / 2\`\uFF09\u306B\u5883\u754C\u7DDA\u3092\u50BE\u3051\u3066\u30AF\u30EA\u30C3\u30D7\uFF08\u8098\u30FB\u819D\u306A\u3069\u306E\u5C48\u66F2\u95A2\u7BC0\u3067\u4E92\u3044\u306E\u3081\u308A\u8FBC\u307F\u306F\u307F\u51FA\u3057\u3092\u9632\u6B62\uFF09\u3002
- \`"parent"\` / \`"bisector"\` \u3067 \`shape: "inset"\` \u3092\u4F7F\u3046\u5834\u5408\u3001\`0\` \u6307\u5B9A\u306E\u8FBA\u306F\u958B\u653E\u3055\u308C\u308B\u305F\u3081\u3001\u8155\u3084\u811A\u304C\u5927\u304D\u304F\u56DE\u8EE2\u3057\u3066\u3082\u5148\u7AEF\u304C\u5207\u308C\u305A\u306B\u534A\u5E73\u9762\u30AB\u30C3\u30C8\u3067\u304D\u308B\uFF08\u4F8B: \`{ "shape": "inset", "space": "bisector", "top": 50, "angle": 0 }\`\uFF09\u3002

### v6.18.47 \u95A2\u7BC0\u30AB\u30C3\u30C8\uFF08\`jointCut\`\u30FB\u89AA\u30D1\u30FC\u30C4\u5074\u3092\u5B50\u306E\u66F2\u3052\u89D2\u3067\u5207\u308B\uFF09
- \`mask.space: "bisector"\` \u306F\u5B50\u30D1\u30FC\u30C4\uFF08\u524D\u8155\u30FB\u3059\u306D\uFF09\u5074\u3057\u304B\u5207\u308C\u306A\u3044\u305F\u3081\u3001\u3072\u3058\u30FB\u3072\u3056\u3092\u6DF1\u304F\u66F2\u3052\u308B\u3068\u89AA\u30D1\u30FC\u30C4\uFF08\u4E0A\u8155\u30FB\u3082\u3082\uFF09\u306E\u5148\u7AEF\u304C\u95A2\u7BC0\u306E\u5916\u3078\u306F\u307F\u51FA\u3057\u3066\u898B\u3048\u308B\u3002
- \u89AA\u30D1\u30FC\u30C4\u306E\u30AF\u30EA\u30C3\u30D7\u306B \`"jointCut": { "childId": "<\u5B50\u30D1\u30FC\u30C4\u306E\u30AF\u30EA\u30C3\u30D7ID>", "overlap": 1.5 }\` \u3092\u4ED8\u3051\u308B\u3068\u3001\u5B50\u306E\u30D4\u30DC\u30C3\u30C8\uFF08\uFF1D\u95A2\u7BC0\uFF09\u3092\u901A\u308A\u3001\u5B50\u306E\u56DE\u8EE2\u89D2\u306E\u534A\u5206\u3060\u3051\u50BE\u3044\u305F\u7DDA\u3067\u89AA\u3092\u5207\u308A\u3001\u5B50\u306E\u5074\u306B\u306F\u307F\u51FA\u3057\u305F\u90E8\u5206\u3092\u6D88\u3059\uFF08\u6BCE\u30D5\u30EC\u30FC\u30E0\u5B50\u306E\u56DE\u8EE2\u306B\u8FFD\u5F93\uFF09\u3002\`overlap\` \u306F\u7D99\u304E\u76EE\u306B\u7D30\u3044\u9699\u9593\u304C\u51FA\u306A\u3044\u3088\u3046\u91CD\u306D\u308B\u5E45\uFF08px\u3001\u65E2\u5B9A 1.5\uFF09\u3002
- \u5B50\u30D1\u30FC\u30C4\u306B\u306F \`"mask": { "shape": "inset", "space": "bisector", "top": 50 }\` \u3092\u4ED8\u3051\u308B\u3002\u89AA\u306F\u7DDA\u306E\u624B\u524D\u5074\u3001\u5B50\u306F\u7DDA\u306E\u5411\u3053\u3046\u5074\u3060\u3051\u304C\u6B8B\u308B\u306E\u3067\u3001\u7D99\u304E\u76EE\u306A\u304F\u3064\u306A\u304C\u308B\u3002
- \u524D\u63D0: \u95A2\u7BC0\u306E\u4F4D\u7F6E\uFF08\u5B50\u306E \`x\` / \`y\`\uFF09\u304C\u89AA\u306E\u8155\u306E\u4E2D\u5FC3\u7DDA\u4E0A\u306B\u3042\u308A\u3001\u5B50\u306E \`anchorX\` / \`anchorY\` \u304C\u5B50\u306E\u8155\u306E\u4E2D\u5FC3\u7DDA\u4E0A\u306B\u3042\u308B\u3053\u3068\u3002\u305A\u308C\u3066\u3044\u308B\u3068\u4F38\u3070\u3057\u305F\u3068\u304D\u306B\u6BB5\u5DEE\u304C\u51FA\u308B\u3002
- \u5DEE\u5206\u30D1\u30C3\u30C1\u3067 \`"jointCut": null\` \u3092\u9001\u308B\u3068\u89E3\u9664\u3002
- v6.18.50 \u304B\u3089\u3001\u753B\u9762\uFF08\u30A8\u30D5\u30A7\u30AF\u30C8\u6B04\u306E\u300C\u95A2\u7BC0\u30AB\u30C3\u30C8\uFF08\u4E0A\u8155\u30FB\u3082\u3082\u5074\uFF09\u300D\uFF09\u3067\u3082ON/OFF\u30FB\u91CD\u306D\u5E45\u30FB\u5207\u308A\u53E3\u307C\u304B\u3057\u30FB\u30AD\u30E3\u30C3\u30D7\u3092\u8A2D\u5B9A\u3067\u304D\u308B\uFF08\u5B50\u30D1\u30FC\u30C4\u3092\u6301\u3064\u30D1\u30FC\u30C4\u3092\u9078\u3093\u3060\u3068\u304D\u306B\u8868\u793A\uFF09\u3002

### v6.18.48 \u95A2\u7BC0\u306E\u307C\u304B\u3057\uFF08\`feather\`\uFF09\u3068\u30B8\u30E7\u30A4\u30F3\u30C8\u30AD\u30E3\u30C3\u30D7\uFF08\`jointCut.cap\`\uFF09
- \`mask\`\uFF08\`space: "parent" | "bisector"\` \u304B\u3064 \`shape: "inset"\`\u3001\u53CD\u8EE2\u306A\u3057\uFF09\u306B \`feather\`\uFF080\u301C24\u3001\u753B\u50CFpx\uFF09\u3092\u8FFD\u52A0\u3002\u5207\u308A\u53E3\u306E\u7DDA\u3092\u4E2D\u5FC3\u306B \xB1feather \u306E\u5E45\u3067\u900F\u660E\u3078\u306E\u30B0\u30E9\u30C7\u30FC\u30B7\u30E7\u30F3\u306B\u3059\u308B\u3002\u30AD\u30FC\u30D5\u30EC\u30FC\u30E0\u306E mask \u3067\u3082\u88DC\u9593\u3055\u308C\u308B\u3002
- \u5B50\u306E bisector \u30DE\u30B9\u30AF\u306B feather \u304C\u3042\u308A\u3001\u89AA\u306E \`jointCut.feather\` \u304C 0 \u306E\u3068\u304D\u306F\u3001\u89AA\u306E\u5207\u308A\u53E3\u3092\u81EA\u52D5\u3067 \`max(overlap, feather + 0.5)\` \u307E\u3067\u4F38\u3070\u3059\uFF08\u4E0A\u306B\u91CD\u306A\u308B\u5B50\u3060\u3051\u304C\u307C\u3051\u3001\u4E0B\u306E\u89AA\u306F\u4E0D\u900F\u660E\u306E\u307E\u307E\uFF1D\u80CC\u666F\u304C\u900F\u3051\u306A\u3044\uFF09\u3002
- \`jointCut.feather\`: \u89AA\u5074\u306E\u5207\u308A\u53E3\u3092\u307C\u304B\u3059\uFF08\u89AA\u304C\u5B50\u3088\u308A\u624B\u524D\u306B\u63CF\u304B\u308C\u308B\u5834\u5408\u306B\u4F7F\u3046\uFF09\u3002
- \`jointCut.cap\`: \`true\`\uFF08\u307E\u305F\u306F \`"auto"\`\uFF09\u3067\u3001\u95A2\u7BC0\uFF08\u5B50\u306E\u30D4\u30DC\u30C3\u30C8\uFF09\u3092\u4E2D\u5FC3\u3068\u3059\u308B\u5186\u306E\u4E2D\u3060\u3051\u89AA\u306E\u7D75\u3092\u5207\u3089\u305A\u306B\u6B8B\u3059\u3002\u534A\u5F84\u306F\u89AA\u753B\u50CF\u306E\u4E0D\u900F\u660E\u90E8\u5206\u306E\u5E45\uFF08\u8155\u306E\u5411\u304D\u306B\u76F4\u4EA4\u3059\u308B\u65B9\u5411\uFF09\u304B\u3089\u81EA\u52D5\u3067\u6E2C\u3063\u305F\u5024\u306E0.9\u500D\u3002\u6570\u5024\u306A\u3089\u534A\u5F84px\u3001\`capScale\`\uFF080\u301C3\uFF09\u3067\u500D\u7387\u3002\u5B50\u304C\u4E0A\u306B\u91CD\u306A\u308B\u306E\u3067\u3001\u5186\u306E\u3046\u3061\u5B50\u306E\u5916\u5074\u306B\u51FA\u305F\u90E8\u5206\u3060\u3051\u304C\u898B\u3048\u3001\u6DF1\u304F\u66F2\u3052\u305F\u3068\u304D\u306E\u3072\u3058\u5916\u5074\u306E\u89D2\u3092\u4E38\u304F\u57CB\u3081\u308B\u3002
- \u63A8\u5968: \u5B50 \`"mask": { "shape": "inset", "space": "bisector", "top": 50, "feather": 4 }\`\u3001\u89AA \`"jointCut": { "childId": "...", "overlap": 1.5, "cap": true }\`\u3002
- \u30D7\u30EC\u30D3\u30E5\u30FC\u306E\u8EFD\u91CF\u30E2\u30FC\u30C9\uFF08fastMode\uFF09\u3067\u306F\u30DE\u30B9\u30AF\u30FB\u95A2\u7BC0\u30AB\u30C3\u30C8\u3068\u540C\u69D8\u306B\u7701\u7565\u3055\u308C\u308B\u3002

### v6.18.49 \u30AD\u30FC\u30D5\u30EC\u30FC\u30E0\u306E\u4E00\u62EC\u5909\u66F4\uFF08\`keyframesEdit\`\uFF09\u3068AI\u78BA\u8A8D\u7528\u30CF\u30F3\u30C9\u30AA\u30D5\u306E\u30EA\u30B0\u8A73\u7D30
- **\u30AD\u30FC\u30D5\u30EC\u30FC\u30E0\u304C\u3042\u308B\u30AF\u30EA\u30C3\u30D7\u306F\u3001\u8868\u793A\u306B \`transform\` \u306E x / y / scale / rotation \u3067\u306F\u306A\u304F\u30AD\u30FC\u30D5\u30EC\u30FC\u30E0\u306E\u5024\u304C\u4F7F\u308F\u308C\u308B\u3002** \`transform\` \u3060\u3051\u3092\u5909\u3048\u308B\u30D1\u30C3\u30C1\u306F\u898B\u305F\u76EE\u304C\u5909\u308F\u3089\u306A\u3044\uFF08\u9069\u7528\u6642\u306B\u8B66\u544A\u304C\u51FA\u308B\uFF09\u3002
- \`keyframes\` \u306F\u914D\u5217\u307E\u308B\u3054\u3068\u7F6E\u304D\u63DB\u3048\u306A\u306E\u3067\u3001\u5168\u4EF6\u3092\u77E5\u3089\u306A\u3044\u3068\u66F8\u3051\u306A\u3044\u3002\u5DEE\u5206\u30D1\u30C3\u30C1\u306E \`clips[]\` \u306B \`keyframesEdit\` \u3092\u66F8\u304F\u3068\u3001\u65E2\u5B58\u30AD\u30FC\u30D5\u30EC\u30FC\u30E0\u306E\u5024\u3060\u3051\u3092\u5909\u3048\u3089\u308C\u308B\uFF08\u6642\u9593\u30FB\u500B\u6570\u30FB\u30A4\u30FC\u30B8\u30F3\u30B0\u30FB\u30DE\u30B9\u30AF\u7B49\u306F\u305D\u306E\u307E\u307E\uFF09\u3002
  - \u5F62\u5F0F: \u30AA\u30D6\u30B8\u30A7\u30AF\u30C81\u3064\u3001\u307E\u305F\u306F\u914D\u5217\uFF08\u4E0A\u304B\u3089\u9806\u306B\u9069\u7528\uFF09\u3002\u5404\u9805\u76EE\u306F \`{ "fromTime"?: \u79D2, "toTime"?: \u79D2, "set"?: {\u2026}, "add"?: {\u2026} }\`\u3002
  - \`set\` \u306F\u7F6E\u304D\u63DB\u3048\u3001\`add\` \u306F\u8DB3\u3057\u7B97\u3002\u9805\u76EE: x / y / scale / scaleX / scaleY / rotation / skewX / skewY / opacity\u3002
  - \`fromTime\` / \`toTime\` \u306F\u30AF\u30EA\u30C3\u30D7\u958B\u59CB\u304B\u3089\u306E\u76F8\u5BFE\u79D2\uFF08\u4E21\u7AEF\u3092\u542B\u3080\uFF09\u3002\u7701\u7565\u3067\u5168\u30AD\u30FC\u30D5\u30EC\u30FC\u30E0\u3002
  - \u30AD\u30FC\u30D5\u30EC\u30FC\u30E0\u304C\u7121\u3044\u30AF\u30EA\u30C3\u30D7\u3067\u306F \`transform\` \u306E\u5024\u306B\u9069\u7528\uFF08\u7BC4\u56F2\u306F\u7121\u8996\uFF09\u3002\u540C\u3058\u30D1\u30C3\u30C1\u306B \`keyframes\` \u914D\u5217\u3082\u3042\u308C\u3070\u3001\u7F6E\u304D\u63DB\u3048\u5F8C\u306B\u9069\u7528\u3002
  - \u4F8B\uFF08\u524D\u8155\u306E\u4ED8\u304F\u4F4D\u7F6E\u3092\u5168\u30AD\u30FC\u30D5\u30EC\u30FC\u30E0\u3067\u5909\u3048\u3001\u89D2\u5EA6\u309220\xB0\u8DB3\u3057\u300136\u301C40\u79D2\u3060\u3051\u3055\u3089\u306B84\xB0\u8DB3\u3059\uFF09: \`{ "id": "part-arm-l", "keyframesEdit": [ { "set": { "x": -21, "y": 150 } }, { "add": { "rotation": 20 } }, { "fromTime": 36, "toTime": 40, "add": { "rotation": 84 } } ] }\`
- AI\u78BA\u8A8D\u7528\u306E\u30CF\u30F3\u30C9\u30AA\u30D5\u4ED5\u69D8\uFF08\u300CAI\u4F9D\u983C\u30D7\u30ED\u30F3\u30D7\u30C8\u3092\u30B3\u30D4\u30FC\u300D\uFF09\u306B\u300C\u30EA\u30B0\u306E\u30D1\u30FC\u30C4\u8A73\u7D30\u300D\u3092\u8FFD\u52A0\u3002\u7BC4\u56F2\u5185\u306E\u30EA\u30B0\u3068\u5B50\u30D1\u30FC\u30C4\u30921\u884C1\u30D1\u30FC\u30C4\u306EJSON\u3067\u8F09\u305B\u308B: \`parentId\`\u30FB\u7D20\u6750\u540D\u30FB\u7D20\u6750\u306E\u539F\u5BF8 \`px\`\u30FB\`fitMode\`\uFF08\u30D1\u30FC\u30C4\u306F\u7701\u7565\u6642 native\uFF09\u30FB\`z\`\u30FB\`transform\`\uFF08x/y\u30FBanchorX/anchorY\u3001scale 1 \u3068 rotation 0 \u306F\u7701\u7565\uFF09\u30FB\`mask\`\u30FB\`jointCut\`\u30FB\u30DD\u30FC\u30BA/\u8868\u60C5\u306EID\u30FB\u30AD\u30FC\u30D5\u30EC\u30FC\u30E0\u8981\u7D04\uFF08\`count\`\u3001\u5168\u4EF6\u5171\u901A\u306E\u5024 \`sameInAll\`\u3001\u6700\u5C0F\u301C\u6700\u5927 \`range\`\u3001\u5BFE\u8C61\u533A\u9593\u306E\u4E2D\u306E\u5024 \`inRange\`\uFF09\u3002
- \u30EA\u30B0\u8A73\u7D30\u304C\u7D043\u4E07\u6587\u5B57\u3092\u8D85\u3048\u308B\u3068\u304D\u306F\u3001\u76F4\u8FD1\u306EAI\u7DE8\u96C6\u5C65\u6B74\u3067\u89E6\u3063\u305F\u30EA\u30B0\u3092\u512A\u5148\u3057\u3066\u8F09\u305B\u3001\u6B8B\u308A\u306F\u300C\u7701\u7565\u3057\u305F\u30EA\u30B0\u300D\u3068\u3057\u3066\u540D\u524D\u3060\u3051\u8F09\u305B\u308B\uFF08\u5BFE\u8C61\u30B0\u30EB\u30FC\u30D7\u3092\u7D5E\u3063\u3066\u30B3\u30D4\u30FC\u3059\u308C\u3070\u5168\u90E8\u8F09\u308B\uFF09\u3002
- \u300C\u5BFE\u8C61\u533A\u9593\u306E\u73FE\u5728\u306E\u30AF\u30EA\u30C3\u30D7\u5B9A\u7FA9\u300D\u306F1\u30AF\u30EA\u30C3\u30D71\u884C\u3067\u51FA\u529B\uFF08\u4E2D\u8EAB\u306F\u5F93\u6765\u3068\u540C\u3058\uFF09\u3002
### v6.19.0 \u30D7\u30ED\u66F8\u304D\u51FA\u3057\u8A2D\u5B9A\uFF08\`stage.proExport\`\uFF09
- \`project.json\` \u306E \`stage.proExport\` \u306B\u30D7\u30ED\u66F8\u304D\u51FA\u3057\u8A2D\u5B9A\uFF08\`container\`: \`"mp4"|"webm"|"mkv"\`\u3001\`videoCodec\`: \`"avc"|"hevc"|"vp9"|"av1"|"vp8"\`\u3001\`h264Profile\`: \`"auto"|"high"|"main"|"baseline"\`\u3001\`bitrateMode\`: \`"variable"|"constant"\`\u3001\`keyFrameIntervalSec\`: 1\u301C10\u3001\`hardwareAcceleration\`: \`"no-preference"|"prefer-hardware"|"prefer-software"\`\u3001\`audioCodec\`: \`"aac"|"opus"|"none"\`\u3001\`audioBitrate\`: 32000\u301C512000\u3001\`audioSampleRate\`: 48000|44100\u3001\`audioChannels\`: 1|2\uFF09\u304C\u4FDD\u5B58\u30FB\u5FA9\u5143\u3055\u308C\u307E\u3059\u3002\u89E3\u50CF\u5EA6\u306B\u306F \`"1080p"\`\uFF081080\xD71920\uFF09\u3082\u6307\u5B9A\u53EF\u80FD\u3067\u3059\u3002

### v6.20.0 \u30EA\u30B0PSD\u66F8\u304D\u51FA\u3057\uFF06\u52D5\u304D\u30EA\u30D5\u30A1\u30EC\u30F3\u30B9\u81EA\u52D5\u5FA9\u5143\uFF08\`__VST_RIG_REF__\`\uFF09
- \u30EA\u30B0\u7D44\u7ACB\u30B9\u30BF\u30B8\u30AA\u304B\u3089\u30EA\u30B0\u3092 PSD \u66F8\u304D\u51FA\u3057\u3059\u308B\u969B\u3001\u975E\u8868\u793A\u30D5\u30A9\u30EB\u30C0 \`__VST_RIG_REF__\`\uFF08\u8996\u899A\u30AC\u30A4\u30C9 \`__VST_MOTION_GUIDE__\`\uFF0B\u30C6\u30AD\u30B9\u30C8\u30E1\u30BF \`__VST_RIG_META__\`\uFF09\u304A\u3088\u3073 PSD \u306E IPTC \u30AD\u30E3\u30D7\u30B7\u30E7\u30F3\u3078 \`VST_RIG_REF_V1:<JSON>\` \u3092\u57CB\u3081\u8FBC\u307F\u307E\u3059\u3002
- \u65B0\u898F\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u3067\u305D\u306E PSD \u3092\u8AAD\u307F\u8FBC\u3080\u3068\u3001\u30EA\u30D5\u30A1\u30EC\u30F3\u30B9\u30EC\u30A4\u30E4\u30FC\u306F\u30D1\u30FC\u30C4\u5316\u305B\u305A\u30B9\u30AD\u30C3\u30D7\u3057\u3001\u30D1\u30FC\u30C4\u540D\u7167\u5408\u3067 \`anchorX/Y\`\u30FB\`parallaxDepth\`\u30FB\`springFollow\`\u30FB\`autoEyeSaccade\`\u30FB\`mask\`\u30FB\`jointCut\`\u30FB\`poses\`\u30FB\`expressions\`\u30FBAI\u5F15\u304D\u7D99\u304E\u30E1\u30E2\uFF08\`rigClip.aiComment\`\uFF09\u3092\u81EA\u52D5\u5FA9\u5143\u3057\u307E\u3059\u3002

### v6.20.1 \u30EA\u30B0PSD\u66F8\u304D\u51FA\u3057\uFF0F\u8AAD\u8FBC\u306E\u4FEE\u6B63
- \u66F8\u304D\u51FA\u3057\u306F\u30DC\u30FC\u30F3\uFF08isRig\uFF09\u3060\u3051\u3092\u30D5\u30A9\u30EB\u30C0\u306B\u3057\u3001\u30D1\u30FC\u30C4\u306E\u5B50\u30D1\u30FC\u30C4\uFF08\u80F4\u4F53\u2192\u982D\u2192\u76EE \u306A\u3069\uFF09\u3082\u542B\u3081\u3066Z\u9806\uFF08\u5965\u2192\u624B\u524D\uFF09\u306B1\u5217\u3067\u4E26\u3079\u308B\u3002\u89AA\u5B50\u306F \`__VST_RIG_META__\` \u306E\u5404\u30D1\u30FC\u30C4\u306E \`parentName\`\u30FB\`parentKind\`\uFF08\`part\`|\`bone\`|\`root\`\uFF09\u30FB\`pivot\`\uFF08PSD\u5EA7\u6A19\u306E\u30D4\u30DC\u30C3\u30C8\uFF09\u30FB\`exportRotation\`\uFF08\u66F8\u304D\u51FA\u3057\u6642\u306E\u56DE\u8EE2\u3002\u7D75\u306B\u713C\u304D\u8FBC\u307F\u6E08\u307F\uFF09\u3067\u8AAD\u8FBC\u6642\u306B\u7D44\u307F\u76F4\u3059\u3002
- PSD\u306B\u5408\u6210\u753B\u50CF\uFF08\u7D71\u5408\u30A4\u30E1\u30FC\u30B8\uFF09\u3092\u5165\u308C\u308B\u3002\u8868\u60C5\u3067\u4F7F\u3046\u5DEE\u5206\u7D20\u6750\u3082\u975E\u8868\u793A\u30EC\u30A4\u30E4\u30FC\u3067\u540C\u68B1\u3002
- \u30E1\u30BF\u306E \`poses\` \u306F \`transformsByName\`\uFF08\u30D1\u30FC\u30C4\u540D\u2192{x,y,scale,rotation}\uFF09\u3001\`expressions\` \u306F \`partsByName\`\uFF08\u30D1\u30FC\u30C4\u540D\u2192\u7D20\u6750\u540D\uFF09\u3002\u8AAD\u8FBC\u6642\u306E\u30DD\u30FC\u30BA\u306F\u56DE\u8EE2\u3060\u3051\u5F15\u304D\u7D99\u304E\uFF08\`\u5143\u306E\u56DE\u8EE2 \u2212 exportRotation\`\uFF09\u3001\u4F4D\u7F6E\u30FB\u5927\u304D\u3055\u306F\u8AAD\u8FBC\u5F8C\u306E\u30D1\u30FC\u30C4\u306E\u5024\u3002
- \u8AAD\u8FBC\u6642\u3001\u30D1\u30FC\u30C4\u306F\u30D4\u30DC\u30C3\u30C8\u4F4D\u7F6E\u306B\u7F6E\u304D\u3001\`anchorX/Y\` \u306F\u7D75\u304C\u52D5\u304B\u306A\u3044\u3088\u3046\u9006\u7B97\u3059\u308B\uFF08\xB150%\u3067\u982D\u6253\u3061\uFF09\u3002\u65E7\u5F62\u5F0F\uFF08pivot\u7121\u3057\uFF09\u306EPSD\u3082\u8EF8\u306E\u5206\u3060\u3051\u4F4D\u7F6E\u3092\u88DC\u6B63\u3002\`castShadow\`\u30FB\`rigLight\`\u30FB\`rigZOrder\` \u3082\u5F15\u304D\u7D99\u3050\u3002
- \u30AD\u30FC\u30D5\u30EC\u30FC\u30E0\uFF08\u30A2\u30CB\u30E1\u30FC\u30B7\u30E7\u30F3\uFF09\u306F\u5F15\u304D\u7D99\u304C\u306A\u3044\u3002PSD\u306F\u66F8\u304D\u51FA\u3057\u6642\u70B9\u306E1\u30DD\u30FC\u30BA\u306E\u307F\u3002

### v8.0.0 MIDI\u30E1\u30A4\u30F3\u3068MIDI\u30B9\u30C6\u30FC\u30B8\uFF08\u540C\u68B1\u30D7\u30EC\u30A4\u30E4\u30FC\uFF09
- **\u30E1\u30A4\u30F3\u97F3\u6E90\u306B MIDI**: \`project.json\` \u306E \`audio.kind: "midi"\` \u306E\u3068\u304D\u3001\`audio.file\` \u306F .mid \u30D5\u30A1\u30A4\u30EB\u3092\u6307\u3057\u3001\`audio.midi\` \u306B\u30D1\u30FC\u30C8\u8A2D\u5B9A \`{ "groups": [{ "volume": 0\u301C1.5, "muted": bool } \xD7 8], "ahead": \u79D2 }\` \u304C\u5165\u308B\u3002\u518D\u751F\u30FB\u66F8\u304D\u51FA\u3057\u306E\u97F3\u306F\u8AAD\u307F\u8FBC\u307F\u5074\u304C PCM \u306B\u713C\u3044\u3066\uFF08\u30D9\u30A4\u30AF\uFF09\u751F\u6210\u3059\u308B\u6D3E\u751F\u30C7\u30FC\u30BF\u3067\u3001\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u306B\u306F\u4FDD\u5B58\u3055\u308C\u306A\u3044\u3002\u5DEE\u5206\u30D1\u30C3\u30C1\u3067\u30E1\u30A4\u30F3\u97F3\u6E90\u305D\u306E\u3082\u306E\u3092\u5DEE\u3057\u66FF\u3048\u308B\u3053\u3068\u306F\u3067\u304D\u306A\u3044\uFF08MIDI\u30E1\u30A4\u30F3\u5316\u306F\u30A2\u30D7\u30EA\u306E\u97F3\u6E90\u8AAD\u307F\u8FBC\u307F\u304B\u3089\u306E\u307F\uFF09\u3002
- **MIDI\u30B9\u30C6\u30FC\u30B8\u7D20\u6750**: \`assets[]\` \u306B \`mediaType: "midi"\` \u306E\u7D20\u6750\u3092\u6301\u3066\u308B\u3002\u5B9F\u4F53\u306F .mid \u30D5\u30A1\u30A4\u30EB\u3002\`isMainMidi: true\` \u306E\u7D20\u6750\u306F\u30E1\u30A4\u30F3\u97F3\u6E90\u306E\u30DF\u30E9\u30FC\u3067\u3001\u5B9F\u4F53\u306F \`audio.file\` \u3068\u5171\u6709\u3057\u3001\u30D1\u30FC\u30C8\u8A2D\u5B9A\u306F \`audio.midi\` \u304C\u6B63\uFF08\u7D20\u6750\u5074\u306B\u8A2D\u5B9A\u306F\u66F8\u304B\u306A\u3044\uFF09\u3002\u72EC\u7ACB\u7D20\u6750\u306F \`midiSettings\`\uFF08\u30D1\u30FC\u30C8\u8A2D\u5B9A\uFF09\u3068\u4EFB\u610F\u3067 \`midiBg: "night" | "none"\` \u3092\u6301\u3064\u3002\u30D1\u30C3\u30C1JSON\uFF08\u8CBC\u308A\u4ED8\u3051\uFF09\u3067\u306F\u7D20\u6750\u306E\u30D0\u30A4\u30C8\u5217\u3092\u8FFD\u52A0\u3067\u304D\u306A\u3044\u305F\u3081\u3001MIDI\u7D20\u6750\u306E\u65B0\u898F\u8FFD\u52A0\u306F\u30D1\u30C3\u30C1ZIP\uFF08patch.json + assets/\uFF09\u3067\u306E\u307F\u53EF\u80FD\u3002
- **MIDI\u30B9\u30C6\u30FC\u30B8\u30AF\u30EA\u30C3\u30D7**: \u7D20\u6750\u304C MIDI \u306E\u30AF\u30EA\u30C3\u30D7\u306B\u306F \`isMidiStage: true\` \u3092\u4ED8\u3051\u3001\u4EFB\u610F\u3067 \`midiStageOffset\`\uFF08\u66F2\u6642\u523B\u306E\u305A\u3089\u3057\u79D2\u3001\u65E2\u5B9A0\uFF09\u3092\u6307\u5B9A\u3067\u304D\u308B\u3002\u63CF\u753B\u3055\u308C\u308B\u66F2\u6642\u523B\u306F\u300C\u7D76\u5BFE\u6642\u523B \u2212 startTime + midiStageOffset\u300D\u3002\u7D75\u306F 1920\xD71080\uFF0816:9\uFF09\u306E\u6F14\u594F\u753B\u9762\u3067\u3001\u901A\u5E38\u306E\u753B\u50CF\u30AF\u30EA\u30C3\u30D7\u3068\u540C\u3058\u304F fitMode / transform / keyframes / blendMode \u304C\u52B9\u304F\u3002
- **\u30D1\u30FC\u30C8\u306E\u30B0\u30EB\u30FC\u30D7\u756A\u53F7**: 0=\u30C8\u30E9\u30F3\u30DA\u30C3\u30C8\u30011=\u9375\u76E4\u30012=\u30D9\u30FC\u30B9\u30013=\u5F26\u30FB\u5408\u5531\u30014=\u7B1B\u30FB\u30B7\u30F3\u30BB\u30015=\u30AE\u30BF\u30FC\u30016=\u9418\u30FB\u30C6\u30A3\u30F3\u30D1\u30CB\u30017=\u30C9\u30E9\u30E0\u3002\u30DF\u30E5\u30FC\u30C8\u3057\u305F\u30B0\u30EB\u30FC\u30D7\u306F\u6620\u50CF\u3067\u3082\u8868\u793A\u3055\u308C\u305A\u3001\u30D9\u30A4\u30AF\u97F3\u304B\u3089\u3082\u6D88\u3048\u308B\uFF08\u9023\u52D5\uFF09\u3002
- **\u4E92\u63DB**: \u5F62\u5F0F\u30D0\u30FC\u30B8\u30E7\u30F3\u306F 3.0.0\u3002\u65E7\u7248\uFF08\u301Cv7.0.40\uFF09\u306F \`kind: "midi"\` \u3092\u77E5\u3089\u305A .mid \u3092\u97F3\u58F0\u30C7\u30B3\u30FC\u30C9\u3057\u3088\u3046\u3068\u3057\u3066\u8AAD\u307F\u8FBC\u307F\u306B\u5931\u6557\u3059\u308B\u3002\u97F3\u6E90\u30D5\u30A1\u30A4\u30EB\u30E1\u30A4\u30F3\u306E\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u306F\u5F93\u6765\u3069\u304A\u308A\u3002
- **\u97F3\u6E90\u30D0\u30F3\u30AF (v8.1.1\u301C)**: \u30D9\u30A4\u30AF\u306B\u4F7F\u3046 SF2 \u30D0\u30F3\u30AF\u306F\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u306B\u542B\u307E\u308C\u306A\u3044\u7AEF\u672B\u30ED\u30FC\u30AB\u30EB\u306E\u767B\u9332\uFF08\u8A2D\u5B9A\u306E\u300CMIDI\u97F3\u6E90\u30D0\u30F3\u30AF\u300D\u3067 .sf2 \u3092\u4E00\u5EA6\u767B\u9332\u3059\u308B\u3068\u7AEF\u672B\u5185\u306B\u4FDD\u6301\u3055\u308C\u308B\uFF09\u3002\u672A\u767B\u9332\u3067\u30B5\u30FC\u30D0\u30FC\u306B\u3082\u97F3\u6E90\u304C\u7121\u3044\u74B0\u5883\u3067\u306F\u30D9\u30A4\u30AF\u304C\u7406\u7531\u3064\u304D\u3067\u5931\u6557\u3059\u308B\u3002AI \u306F\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u3084\u30D1\u30C3\u30C1\u3067\u30D0\u30F3\u30AF\u3092\u6271\u3048\u306A\u3044\uFF08\u5229\u7528\u8005\u306B\u8A2D\u5B9A\u753B\u9762\u3067\u306E\u767B\u9332\u3092\u6848\u5185\u3059\u308B\u3053\u3068\uFF09\u3002MIDI\u30B9\u30C6\u30FC\u30B8\u306E\u80CC\u666F\u753B \`midiBg: "night"\` \u3082\u7AEF\u672B\u5185\u767B\u9332\u306E\u753B\u50CF\u3092\u6307\u3057\u3001\u672A\u767B\u9332\u306A\u3089\u80CC\u666F\u306A\u3057\u3067\u63CF\u304B\u308C\u308B\u3002

### v8.0.1 \u67A0\u7DDA\uFF0B\u30C9\u30ED\u30C3\u30D7\u30B7\u30E3\u30C9\u30A6\uFF08frameStyle\uFF09
- **\u5BFE\u8C61**: \u753B\u50CF\u30FB\u52D5\u753B\u30FBMIDI\u30B9\u30C6\u30FC\u30B8\u306E\u30AF\u30EA\u30C3\u30D7\u306E\u307F\u3002\u30C6\u30AD\u30B9\u30C8\u30FB\u56F3\u5F62\u30AF\u30EA\u30C3\u30D7\u306B\u4ED8\u3044\u305F \`frameStyle\` \u306F\u8AAD\u307F\u8FBC\u307F\u6642\u306B\u8B66\u544A\u3057\u3066\u7121\u8996\u3055\u308C\u308B\u3002
- **\u9805\u76EE**: \`borderWidth\`\uFF080\u301C64px\uFF09/ \`borderColor\`\uFF08\`#rrggbb\`\uFF09/ \`borderRadius\`\uFF080\u301C128px\uFF09/ \`shadowBlur\`\uFF080\u301C128px\uFF09/ \`shadowOffsetX\`\u30FB\`shadowOffsetY\`\uFF08-256\u301C256px\uFF09/ \`shadowColor\`\uFF08\`rgba()\` \u53EF\uFF09\u3002\u7BC4\u56F2\u5916\u306F\u30AF\u30E9\u30F3\u30D7\u3055\u308C\u3001\u8272\u304C\u4E0D\u6B63\u306A\u5834\u5408\u306F\u8B66\u544A\u306E\u3046\u3048\u65E2\u5B9A\u8272\u306B\u306A\u308B\u3002
- **\u63CF\u753B**: \u5F71 \u2192 \u672C\u4F53\uFF08borderRadius \u3067\u89D2\u4E38\u306B\u30AF\u30EA\u30C3\u30D7\uFF09\u2192 \u67A0\u7DDA\uFF08\u77E9\u5F62\u306E\u5185\u5074\uFF09\u306E\u9806\u3002\u30D7\u30EC\u30D3\u30E5\u30FC\u30FB\u66F8\u304D\u51FA\u3057\u30FB\u30D7\u30EC\u30A4\u30E4\u30FC\u30E2\u30FC\u30C9\u3067\u540C\u3058\u63CF\u753B\uFF08renderer \u5171\u901A\uFF09\u3002\u5F71\u306E\u307C\u304B\u3057\u306F iPhone Safari \u3067\u3082\u52B9\u304F\u7D4C\u8DEF\u3067\u4F5C\u308B\u3002
- **\u4E92\u63DB**: \u5F62\u5F0F\u30D0\u30FC\u30B8\u30E7\u30F3\u306F 3.0.0 \u306E\u307E\u307E\u3002\`frameStyle\` \u3092\u4F7F\u3063\u3066\u3044\u306A\u3044\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u306E\u4FDD\u5B58\u30D0\u30A4\u30C8\u306F v8.0.0 \u3068\u4E00\u81F4\u3059\u308B\u3002\u4F7F\u3063\u305F\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u3092 v8.0.0 \u4EE5\u524D\u3067\u958B\u304F\u3068 \`frameStyle\` \u306F\u7121\u8996\u3055\u308C\u3001\u4FDD\u5B58\u3057\u76F4\u3059\u3068\u6D88\u3048\u308B\u3002

### v8.1.0 \u30B9\u30C6\u30FC\u30B8\u30B5\u30A4\u30BA
- **\u30B9\u30C6\u30FC\u30B8\u5BF8\u6CD5**: \`stage.width\` / \`stage.height\`\uFF08\u540416\u301C4096\u3001\u65E2\u5B9A 720\xD71280\uFF09\u304C\u5EA7\u6A19\u7CFB\u306E\u6B63\u3002\u5EA7\u6A19\u306F\u30B9\u30C6\u30FC\u30B8\u5BF8\u6CD5\u306B\u5BFE\u3059\u308B\u4E2D\u5FC3\u539F\u70B9\u306E\u8AD6\u7406\u5EA7\u6A19\u3067\u3001\u66F8\u304D\u51FA\u3057\u89E3\u50CF\u5EA6\u306F\u30B9\u30C6\u30FC\u30B8\u306B\u5BFE\u3059\u308B\u500D\u7387\u306B\u3059\u304E\u306A\u3044\u3002MIDI\u30B9\u30C6\u30FC\u30B8\u306E\u7D75\u306F\u5F93\u6765\u3069\u304A\u308A 1920\xD71080 \u306E\u7D20\u6750\u3068\u3057\u3066 fit \u3055\u308C\u308B\uFF08\u30B9\u30C6\u30FC\u30B8\u5BF8\u6CD5\u306B\u306F\u4F9D\u5B58\u3057\u306A\u3044\uFF09\u3002
- **\u30D1\u30C3\u30C1\u3067\u306E\u5909\u66F4**: \`stage: { "width": W, "height": H }\` \u3067\u30B5\u30A4\u30BA\u3060\u3051\u3092\u5909\u66F4\u3067\u304D\u308B\uFF08\u30AF\u30EA\u30C3\u30D7\u306E\u5EA7\u6A19\u306F\u5909\u63DB\u3055\u308C\u306A\u3044\u3002\u5024\u306F\u7D76\u5BFE\u5024\u306A\u306E\u3067\u518D\u9069\u7528\u306F\u51AA\u7B49\uFF09\u3002\u5EA7\u6A19\u3054\u3068\u62E1\u7E2E\u3059\u308B\u5909\u66F4\u306F\u30A2\u30D7\u30EA\u306E\u30B9\u30C6\u30FC\u30B8\u30B5\u30A4\u30BA\u5909\u66F4\uFF08\u57FA\u6E96\u70B99\u70B9 \xD7 \u7D76\u5BFE\u5EA7\u6A19\uFF0F\u6BD4\u7387\u3001\u30AD\u30FC\u30D5\u30EC\u30FC\u30E0\u3082\u5909\u63DB\uFF09\u3067\u306E\u307F\u53EF\u80FD\u3002
- **\u4E92\u63DB**: \u5F62\u5F0F\u30D0\u30FC\u30B8\u30E7\u30F3\u306F 3.0.0 \u306E\u307E\u307E\u3002\u65E2\u5B9A\u30B5\u30A4\u30BA\u306E\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u306E\u4FDD\u5B58\u30D0\u30A4\u30C8\u306F v8.0.1 \u3068\u4E00\u81F4\u3059\u308B\u3002\u65E7\u7248\uFF08\u301Cv8.0.1\uFF09\u306F\u5BF8\u6CD5\u3092\u7121\u8996\u3057\u3066 720\xD71280 \u3067\u958B\u304D\u3001\u4FDD\u5B58\u3057\u76F4\u3059\u3068\u5BF8\u6CD5\u306F 720\xD71280 \u306B\u623B\u308B\u3002

`;

// src/glBlur.js?ver=8.1.1
var nativeFilterOk = null;
function canvasBlurFilterSupported(makeCanvas2) {
  if (nativeFilterOk !== null) return nativeFilterOk;
  try {
    const c = makeCanvas2();
    c.width = 24;
    c.height = 24;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.filter = "blur(3px)";
    x.fillStyle = "#000";
    x.fillRect(9, 9, 6, 6);
    x.filter = "none";
    const a = x.getImageData(4, 12, 1, 1).data[3];
    nativeFilterOk = a > 0;
  } catch (_) {
    nativeFilterOk = false;
  }
  return nativeFilterOk;
}
var autoShadowCpu = null;
function shadowCanvasCpu(makeCanvas2) {
  const f = globalThis.__VST_SHADOW_CPU;
  if (f === true || f === false) return f;
  if (autoShadowCpu === null) {
    autoShadowCpu = !canvasBlurFilterSupported(
      makeCanvas2 || (() => typeof document !== "undefined" && document.createElement ? document.createElement("canvas") : new OffscreenCanvas(1, 1))
    );
  }
  return autoShadowCpu;
}
var MAX_TAPS = 32;
var VS = `
attribute vec2 a_pos;
uniform float u_flip;
uniform vec2 u_uvScale;
varying vec2 v_uv;
void main() {
  vec2 uv = vec2(a_pos.x * 0.5 + 0.5, u_flip > 0.5 ? 0.5 - a_pos.y * 0.5 : a_pos.y * 0.5 + 0.5);
  v_uv = uv * u_uvScale;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;
var FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D u_tex;
uniform vec2 u_dir;
uniform float u_w[${MAX_TAPS + 1}];
uniform int u_n;
varying vec2 v_uv;
void main() {
  vec4 c = texture2D(u_tex, v_uv) * u_w[0];
  for (int i = 1; i <= ${MAX_TAPS}; i++) {
    if (i > u_n) break;
    vec2 o = u_dir * float(i);
    c += (texture2D(u_tex, v_uv + o) + texture2D(u_tex, v_uv - o)) * u_w[i];
  }
  gl_FragColor = c;
}`;
var G = null;
var glFailed = false;
function makeCanvas(w, h) {
  if (typeof document !== "undefined" && document.createElement) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }
  return new OffscreenCanvas(w, h);
}
function initGL() {
  if (G || glFailed) return G;
  try {
    const canvas2 = makeCanvas(64, 64);
    const gl = canvas2.getContext("webgl", { premultipliedAlpha: true, alpha: true, antialias: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error("webgl unavailable");
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "shader error");
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || "link error");
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog, "a_pos");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    const mkTex = () => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    const texSrc = mkTex();
    const texMid = mkTex();
    const fbo = gl.createFramebuffer();
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.disable(gl.BLEND);
    G = {
      canvas: canvas2,
      gl,
      prog,
      texSrc,
      texMid,
      fbo,
      midW: 0,
      midH: 0,
      scratch: null,
      scratchPool: /* @__PURE__ */ new Map(),
      loc: {
        flip: gl.getUniformLocation(prog, "u_flip"),
        tex: gl.getUniformLocation(prog, "u_tex"),
        dir: gl.getUniformLocation(prog, "u_dir"),
        w: gl.getUniformLocation(prog, "u_w"),
        n: gl.getUniformLocation(prog, "u_n"),
        uvScale: gl.getUniformLocation(prog, "u_uvScale")
      }
    };
    gl.uniform1i(G.loc.tex, 0);
    return G;
  } catch (err) {
    console.warn("[VERMILION] WebGL\u307C\u304B\u3057\u3092\u4F7F\u3048\u307E\u305B\u3093\uFF08\u5F71\u306F\u307C\u304B\u3057\u7121\u3057\u306B\u306A\u308A\u307E\u3059\uFF09:", err);
    glFailed = true;
    G = null;
    return null;
  }
}
function getScratch(g, w, h) {
  const key = `${w}x${h}`;
  let e = g.scratchPool.get(key);
  if (e) {
    g.scratchPool.delete(key);
    g.scratchPool.set(key, e);
    return e;
  }
  while (g.scratchPool.size >= 24) g.scratchPool.delete(g.scratchPool.keys().next().value);
  const canvas2 = makeCanvas(w, h);
  e = { canvas: canvas2, ctx: canvas2.getContext("2d") };
  g.scratchPool.set(key, e);
  return e;
}
var weightCache = /* @__PURE__ */ new Map();
function gaussWeights(sigma, taps) {
  const key = `${sigma.toFixed(3)}|${taps}`;
  let w = weightCache.get(key);
  if (w) return w;
  w = new Float32Array(MAX_TAPS + 1);
  let sum = 0;
  for (let i = 0; i <= taps; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    w[i] = v;
    sum += i === 0 ? v : 2 * v;
  }
  for (let i = 0; i <= taps; i++) w[i] /= sum;
  if (weightCache.size > 64) weightCache.clear();
  weightCache.set(key, w);
  return w;
}
function glBlurRegion(src, r, blurPx) {
  const g = initGL();
  if (!g || !r || r.w <= 0 || r.h <= 0) return null;
  const { gl } = g;
  if (gl.isContextLost && gl.isContextLost()) {
    G = null;
    return null;
  }
  const pad = Math.ceil(blurPx * 3) + 1;
  const scale = Math.max(1, Math.floor(blurPx / 3), Math.ceil(blurPx * 3 / MAX_TAPS));
  const sigma = blurPx / scale;
  const taps = Math.min(MAX_TAPS, Math.ceil(sigma * 3));
  const fullW = r.w + pad * 2;
  const fullH = r.h + pad * 2;
  const w = Math.max(1, Math.ceil(fullW / scale));
  const h = Math.max(1, Math.ceil(fullH / scale));
  const scr = getScratch(g, Math.ceil(w / 32) * 32, Math.ceil(h / 32) * 32);
  g.scratch = scr.canvas;
  const sctx = scr.ctx;
  sctx.setTransform(1, 0, 0, 1, 0, 0);
  sctx.globalAlpha = 1;
  sctx.globalCompositeOperation = "source-over";
  sctx.clearRect(0, 0, g.scratch.width, g.scratch.height);
  sctx.imageSmoothingEnabled = scale > 1;
  sctx.drawImage(src, r.x, r.y, r.w, r.h, pad / scale, pad / scale, r.w / scale, r.h / scale);
  if (g.canvas.width < w || g.canvas.height < h) {
    g.canvas.width = Math.max(g.canvas.width, w);
    g.canvas.height = Math.max(g.canvas.height, h);
  }
  gl.activeTexture(gl.TEXTURE0);
  if (g.midW < w || g.midH < h) {
    g.midW = Math.max(g.midW, w);
    g.midH = Math.max(g.midH, h);
    gl.bindTexture(gl.TEXTURE_2D, g.texMid);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, g.midW, g.midH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, g.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, g.texMid, 0);
  }
  gl.bindTexture(gl.TEXTURE_2D, g.texSrc);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, g.scratch);
  const tw = g.scratch.width;
  const th = g.scratch.height;
  const wts = gaussWeights(sigma, taps);
  gl.uniform1fv(g.loc.w, wts);
  gl.uniform1i(g.loc.n, taps);
  gl.bindFramebuffer(gl.FRAMEBUFFER, g.fbo);
  gl.viewport(0, 0, g.midW, g.midH);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.viewport(0, 0, w, h);
  gl.uniform1f(g.loc.flip, 0);
  gl.uniform2f(g.loc.dir, 1 / tw, 0);
  gl.uniform2f(g.loc.uvScale, w / tw, h / th);
  gl.bindTexture(gl.TEXTURE_2D, g.texSrc);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const ch = g.canvas.height;
  gl.viewport(0, ch - h, w, h);
  gl.clearColor(0, 0, 0, 0);
  gl.enable(gl.SCISSOR_TEST);
  gl.scissor(0, ch - h, w, h);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.disable(gl.SCISSOR_TEST);
  gl.uniform1f(g.loc.flip, 1);
  gl.uniform2f(g.loc.dir, 0, 1 / g.midH);
  gl.uniform2f(g.loc.uvScale, w / g.midW, h / g.midH);
  gl.bindTexture(gl.TEXTURE_2D, g.texMid);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  return { canvas: g.canvas, sx: 0, sy: 0, sw: w, sh: h, pad, scale };
}
var C2D_POOL = /* @__PURE__ */ new Map();
function getC2D(key, w, h) {
  const cpu = shadowCanvasCpu();
  const k = `${key}|${w}x${h}${cpu ? "|cpu" : ""}`;
  let e = C2D_POOL.get(k);
  if (e) {
    C2D_POOL.delete(k);
    C2D_POOL.set(k, e);
    return e;
  }
  while (C2D_POOL.size >= 48) C2D_POOL.delete(C2D_POOL.keys().next().value);
  const canvas2 = makeCanvas(w, h);
  e = { canvas: canvas2, ctx: canvas2.getContext("2d", cpu ? { willReadFrequently: true } : void 0) };
  C2D_POOL.set(k, e);
  return e;
}
var c2dWeightCache = /* @__PURE__ */ new Map();
function c2dWeights(sigma, radius) {
  const key = `${sigma.toFixed(3)}|${radius}`;
  let w = c2dWeightCache.get(key);
  if (w) return w;
  w = [];
  let sum = 0;
  for (let i = 0; i <= radius; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    w.push(v);
    sum += i === 0 ? v : 2 * v;
  }
  for (let i = 0; i <= radius; i++) w[i] /= sum;
  if (c2dWeightCache.size > 64) c2dWeightCache.clear();
  c2dWeightCache.set(key, w);
  return w;
}
function canvasBlurRegion(src, r, blurPx) {
  if (!r || r.w <= 0 || r.h <= 0 || !(blurPx > 0)) return null;
  const pad = Math.ceil(blurPx * 3) + 1;
  const scale = Math.max(1, Math.floor(blurPx / 1.5));
  const sigma = blurPx / scale;
  const radius = Math.max(1, Math.ceil(sigma * 3));
  const fullW = r.w + pad * 2;
  const fullH = r.h + pad * 2;
  const w = Math.max(1, Math.ceil(fullW / scale));
  const h = Math.max(1, Math.ceil(fullH / scale));
  const bw = Math.ceil(w / 16) * 16;
  const bh = Math.ceil(h / 16) * 16;
  const A = getC2D("a", bw, bh);
  const B = getC2D("b", bw, bh);
  const C = getC2D("c", bw, bh);
  const reset = (x) => {
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.globalAlpha = 1;
    x.globalCompositeOperation = "source-over";
    x.filter = "none";
    x.clearRect(0, 0, bw, bh);
  };
  reset(A.ctx);
  A.ctx.imageSmoothingEnabled = scale > 1;
  A.ctx.drawImage(src, r.x, r.y, r.w, r.h, pad / scale, pad / scale, r.w / scale, r.h / scale);
  const wt = c2dWeights(sigma, radius);
  reset(B.ctx);
  B.ctx.globalCompositeOperation = "lighter";
  for (let k = -radius; k <= radius; k++) {
    B.ctx.globalAlpha = wt[Math.abs(k)];
    B.ctx.drawImage(A.canvas, 0, 0, w, h, k, 0, w, h);
  }
  reset(C.ctx);
  C.ctx.globalCompositeOperation = "lighter";
  for (let k = -radius; k <= radius; k++) {
    C.ctx.globalAlpha = wt[Math.abs(k)];
    C.ctx.drawImage(B.canvas, 0, 0, w, h, 0, k, w, h);
  }
  B.ctx.globalCompositeOperation = "source-over";
  C.ctx.globalCompositeOperation = "source-over";
  B.ctx.globalAlpha = 1;
  C.ctx.globalAlpha = 1;
  return { canvas: C.canvas, sx: 0, sy: 0, sw: w, sh: h, pad, scale };
}

// src/renderer.js?ver=8.1.1
var STAGE_WIDTH = 720;
var STAGE_HEIGHT = 1280;
function normalizeStageSize(value) {
  if (!value) return null;
  let w;
  let h;
  if (Array.isArray(value)) {
    w = Number(value[0]);
    h = Number(value[1]);
  } else if (typeof value === "object") {
    w = Number(value.width ?? value.w);
    h = Number(value.height ?? value.h);
  }
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  const clampSide = (n) => Math.max(16, Math.min(4096, Math.round(n)));
  return { width: clampSide(w), height: clampSide(h) };
}
function getStageSize() {
  return { width: STAGE_WIDTH, height: STAGE_HEIGHT };
}
function setStageSize(value) {
  const norm = normalizeStageSize(value);
  if (norm) {
    STAGE_WIDTH = norm.width;
    STAGE_HEIGHT = norm.height;
  }
  return getStageSize();
}
var SHAPE_TYPES = [
  { id: "rect", label: "\u77E9\u5F62\u30FB\u67A0" },
  { id: "circle", label: "\u5186\u30FB\u30EA\u30F3\u30B0" },
  { id: "triangle", label: "\u4E09\u89D2\u30FBV\u5B57" },
  { id: "stripe", label: "\u659C\u7DDA\u30B9\u30C8\u30E9\u30A4\u30D7" },
  { id: "checker", label: "\u30C1\u30A7\u30C3\u30AB\u30FC\u67C4" },
  { id: "halftone", label: "\u7DB2\u70B9\u30C9\u30C3\u30C8" },
  { id: "burst", label: "\u96C6\u4E2D\u7DDA\u30FB\u653E\u5C04" },
  { id: "hudFrame", label: "HUD\u30B5\u30A4\u30D0\u30FC\u67A0" },
  { id: "waveform", label: "\u97F3\u5727\u6CE2\u5F62\u30EA\u30F3\u30B0" }
];
function normalizeShapeStyle(sh) {
  if (!sh || typeof sh !== "object") return null;
  const validType = SHAPE_TYPES.some((t) => t.id === sh.type) ? sh.type : "stripe";
  return {
    type: validType,
    color: String(sh.color || "#f43f5e"),
    accentColor: String(sh.accentColor || "#38bdf8"),
    strokeWidth: Math.max(0, Math.min(32, Number(sh.strokeWidth ?? 6) || 0)),
    fillOpacity: Math.max(0, Math.min(1, Number(sh.fillOpacity ?? 0.85))),
    speed: Math.max(-5, Math.min(5, Number(sh.speed ?? 1) || 0)),
    density: Math.max(2, Math.min(32, Math.round(Number(sh.density ?? 8) || 8))),
    width: Math.max(40, Math.min(1600, Math.round(Number(sh.width ?? STAGE_WIDTH) || STAGE_WIDTH))),
    height: Math.max(40, Math.min(2e3, Math.round(Number(sh.height ?? STAGE_HEIGHT) || STAGE_HEIGHT)))
  };
}
var FRAME_STYLE_DEFAULTS = {
  borderWidth: 0,
  borderColor: "#ffffff",
  borderRadius: 0,
  shadowBlur: 0,
  shadowOffsetX: 0,
  shadowOffsetY: 0,
  shadowColor: "rgba(0,0,0,0.45)"
};
function isFrameColorValue(v) {
  if (typeof v !== "string") return false;
  const s = v.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s) || /^#[0-9a-fA-F]{3}$/.test(s)) return true;
  const m = s.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*(0|1|0?\.\d+)\s*)?\)$/);
  if (!m) return false;
  return Number(m[1]) <= 255 && Number(m[2]) <= 255 && Number(m[3]) <= 255;
}
function frameColorOr(v, fallback) {
  return isFrameColorValue(v) ? String(v).trim() : fallback;
}
function clampFrameNum(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}
function normalizeFrameStyle(raw) {
  if (!raw || typeof raw !== "object") return null;
  return {
    borderWidth: Math.round(clampFrameNum(raw.borderWidth, 0, 64, FRAME_STYLE_DEFAULTS.borderWidth)),
    borderColor: frameColorOr(raw.borderColor, FRAME_STYLE_DEFAULTS.borderColor),
    borderRadius: Math.round(clampFrameNum(raw.borderRadius, 0, 128, FRAME_STYLE_DEFAULTS.borderRadius)),
    shadowBlur: Math.round(clampFrameNum(raw.shadowBlur, 0, 128, FRAME_STYLE_DEFAULTS.shadowBlur)),
    shadowOffsetX: Math.round(clampFrameNum(raw.shadowOffsetX, -256, 256, FRAME_STYLE_DEFAULTS.shadowOffsetX)),
    shadowOffsetY: Math.round(clampFrameNum(raw.shadowOffsetY, -256, 256, FRAME_STYLE_DEFAULTS.shadowOffsetY)),
    shadowColor: frameColorOr(raw.shadowColor, FRAME_STYLE_DEFAULTS.shadowColor)
  };
}
function traceRoundedRectPath(c, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(Number(r) || 0, w / 2, h / 2));
  c.beginPath();
  if (rr <= 0) {
    c.rect(x, y, w, h);
    return;
  }
  c.moveTo(x + rr, y);
  c.lineTo(x + w - rr, y);
  c.arcTo(x + w, y, x + w, y + rr, rr);
  c.lineTo(x + w, y + h - rr);
  c.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  c.lineTo(x + rr, y + h);
  c.arcTo(x, y + h, x, y + h - rr, rr);
  c.lineTo(x, y + rr);
  c.arcTo(x, y, x + rr, y, rr);
  c.closePath();
}
var frameShadowScratch = null;
function getFrameShadowScratch(w, h) {
  if (!frameShadowScratch) frameShadowScratch = createScratchCanvas();
  const cw = Math.max(1, Math.round(w));
  const ch = Math.max(1, Math.round(h));
  if (frameShadowScratch.width !== cw || frameShadowScratch.height !== ch) {
    frameShadowScratch.width = cw;
    frameShadowScratch.height = ch;
  }
  return frameShadowScratch;
}
function drawFrameStyleShadow(ctx2, drawW, drawH, fs) {
  const blur = Math.max(0, Number(fs.shadowBlur) || 0);
  const offX = Number(fs.shadowOffsetX) || 0;
  const offY = Number(fs.shadowOffsetY) || 0;
  if (blur <= 0 && offX === 0 && offY === 0) return;
  const radius = Math.max(0, Number(fs.borderRadius) || 0);
  const pad = Math.ceil(blur * 1.6) + Math.ceil(Math.max(Math.abs(offX), Math.abs(offY))) + 2;
  const sw = Math.max(1, Math.ceil(drawW + pad * 2));
  const sh = Math.max(1, Math.ceil(drawH + pad * 2));
  const scratch = getFrameShadowScratch(sw, sh);
  const sCtx = scratch.getContext("2d");
  sCtx.setTransform(1, 0, 0, 1, 0, 0);
  sCtx.globalCompositeOperation = "source-over";
  sCtx.globalAlpha = 1;
  sCtx.filter = "none";
  sCtx.clearRect(0, 0, sw, sh);
  sCtx.fillStyle = String(fs.shadowColor || FRAME_STYLE_DEFAULTS.shadowColor);
  traceRoundedRectPath(sCtx, pad, pad, drawW, drawH, radius);
  sCtx.fill();
  const dx = -drawW / 2 - pad + offX;
  const dy = -drawH / 2 - pad + offY;
  if (blur > 0) {
    const out = canvasBlurRegion(scratch, { x: 0, y: 0, w: sw, h: sh }, blur);
    if (out) {
      ctx2.drawImage(out.canvas, out.sx, out.sy, out.sw, out.sh, dx - out.pad, dy - out.pad, out.sw * out.scale, out.sh * out.scale);
      return;
    }
  }
  ctx2.drawImage(scratch, dx, dy, sw, sh);
}
function renderProceduralShapeToContext(ctx2, drawW, drawH, rawShapeStyle, { elapsed = 0, clipProgress = 0, audioLevel = 0 } = {}) {
  const sh = normalizeShapeStyle(rawShapeStyle);
  if (!sh) return;
  const hw = drawW / 2;
  const hh = drawH / 2;
  const phase = elapsed * sh.speed;
  const energy = Math.max(0, Math.min(1, audioLevel));
  ctx2.save();
  ctx2.lineJoin = "round";
  ctx2.lineCap = "round";
  switch (sh.type) {
    case "rect": {
      ctx2.fillStyle = sh.color;
      ctx2.globalAlpha *= sh.fillOpacity;
      ctx2.fillRect(-hw, -hh, drawW, drawH);
      if (sh.strokeWidth > 0) {
        ctx2.globalAlpha = 1;
        ctx2.strokeStyle = sh.accentColor;
        ctx2.lineWidth = sh.strokeWidth;
        ctx2.strokeRect(-hw + sh.strokeWidth / 2, -hh + sh.strokeWidth / 2, drawW - sh.strokeWidth, drawH - sh.strokeWidth);
      }
      break;
    }
    case "circle": {
      const r = Math.min(hw, hh) * 0.92;
      ctx2.beginPath();
      ctx2.arc(0, 0, r, 0, Math.PI * 2);
      if (sh.fillOpacity > 0.01) {
        ctx2.save();
        ctx2.globalAlpha *= sh.fillOpacity;
        ctx2.fillStyle = sh.color;
        ctx2.fill();
        ctx2.restore();
      }
      if (sh.strokeWidth > 0) {
        ctx2.strokeStyle = sh.accentColor;
        ctx2.lineWidth = sh.strokeWidth;
        ctx2.stroke();
      }
      break;
    }
    case "triangle": {
      const r = Math.min(hw, hh) * 0.92;
      ctx2.beginPath();
      ctx2.moveTo(0, -r);
      ctx2.lineTo(r * 0.95, r * 0.82);
      ctx2.lineTo(-r * 0.95, r * 0.82);
      ctx2.closePath();
      if (sh.fillOpacity > 0.01) {
        ctx2.save();
        ctx2.globalAlpha *= sh.fillOpacity;
        ctx2.fillStyle = sh.color;
        ctx2.fill();
        ctx2.restore();
      }
      if (sh.strokeWidth > 0) {
        ctx2.strokeStyle = sh.accentColor;
        ctx2.lineWidth = sh.strokeWidth;
        ctx2.stroke();
      }
      break;
    }
    case "stripe": {
      ctx2.beginPath();
      ctx2.rect(-hw, -hh, drawW, drawH);
      ctx2.clip();
      const diag = Math.hypot(drawW, drawH);
      const step = Math.max(24, diag / Math.max(2, sh.density));
      const scroll = (phase * 90 % (step * 2) + step * 2) % (step * 2);
      ctx2.rotate(-Math.PI / 4);
      ctx2.globalAlpha *= sh.fillOpacity;
      let idx = 0;
      for (let x = -diag - step * 2 + scroll; x < diag + step * 2; x += step) {
        ctx2.fillStyle = idx % 2 === 0 ? sh.color : sh.accentColor;
        ctx2.fillRect(x, -diag, step * 0.55, diag * 2);
        idx++;
      }
      break;
    }
    case "checker": {
      ctx2.beginPath();
      ctx2.rect(-hw, -hh, drawW, drawH);
      ctx2.clip();
      const cell = Math.max(24, Math.min(drawW, drawH) / Math.max(2, sh.density));
      const offX = (phase * 60 % (cell * 2) + cell * 2) % (cell * 2);
      const offY = (phase * 40 % (cell * 2) + cell * 2) % (cell * 2);
      ctx2.globalAlpha *= sh.fillOpacity;
      const startX = -hw - cell * 2 + offX;
      const startY = -hh - cell * 2 + offY;
      let row = 0;
      for (let y = startY; y < hh + cell * 2; y += cell) {
        let col = 0;
        for (let x = startX; x < hw + cell * 2; x += cell) {
          ctx2.fillStyle = (row + col) % 2 === 0 ? sh.color : sh.accentColor;
          ctx2.fillRect(x, y, cell + 0.5, cell + 0.5);
          col++;
        }
        row++;
      }
      break;
    }
    case "halftone": {
      ctx2.beginPath();
      ctx2.rect(-hw, -hh, drawW, drawH);
      ctx2.clip();
      const step = Math.max(22, Math.min(drawW, drawH) / Math.max(3, sh.density));
      const pulse = 0.72 + Math.sin(phase * 3.5) * 0.16 + energy * 0.28;
      const maxR = step * 0.38 * pulse;
      ctx2.globalAlpha *= sh.fillOpacity;
      const offY = (phase * 35 % step + step) % step;
      let row = 0;
      for (let y = -hh - step + offY; y < hh + step; y += step) {
        const shiftX = row % 2 === 0 ? 0 : step * 0.5;
        for (let x = -hw - step + shiftX; x < hw + step; x += step) {
          const distNorm = Math.min(1, Math.hypot(x, y) / Math.max(1, Math.hypot(hw, hh)));
          const r = Math.max(2, maxR * (1.1 - distNorm * 0.55));
          ctx2.fillStyle = row % 2 === 0 ? sh.color : sh.accentColor;
          ctx2.beginPath();
          ctx2.arc(x, y, r, 0, Math.PI * 2);
          ctx2.fill();
        }
        row++;
      }
      break;
    }
    case "burst": {
      const rays = Math.max(6, sh.density * 2);
      const radius = Math.hypot(hw, hh) * 1.15;
      const rot = phase * 0.45;
      ctx2.rotate(rot);
      ctx2.globalAlpha *= sh.fillOpacity;
      const slice = Math.PI * 2 / rays;
      for (let i = 0; i < rays; i++) {
        const a0 = i * slice;
        const a1 = a0 + slice * 0.48;
        ctx2.fillStyle = i % 2 === 0 ? sh.color : sh.accentColor;
        ctx2.beginPath();
        ctx2.moveTo(0, 0);
        ctx2.arc(0, 0, radius, a0, a1);
        ctx2.closePath();
        ctx2.fill();
      }
      break;
    }
    case "hudFrame": {
      const pad = 28;
      const x0 = -hw + pad;
      const y0 = -hh + pad;
      const fw = drawW - pad * 2;
      const fh = drawH - pad * 2;
      const corner = Math.min(72, Math.min(fw, fh) * 0.18);
      const lw = Math.max(2, sh.strokeWidth || 4);
      if (sh.fillOpacity > 0.01) {
        ctx2.save();
        ctx2.globalAlpha *= sh.fillOpacity * 0.18;
        ctx2.fillStyle = sh.color;
        ctx2.fillRect(x0, y0, fw, fh);
        ctx2.restore();
      }
      ctx2.strokeStyle = sh.color;
      ctx2.lineWidth = lw;
      const corners = [
        [x0, y0, 1, 1],
        [x0 + fw, y0, -1, 1],
        [x0, y0 + fh, 1, -1],
        [x0 + fw, y0 + fh, -1, -1]
      ];
      corners.forEach(([cx, cy, dx, dy]) => {
        ctx2.beginPath();
        ctx2.moveTo(cx + dx * corner, cy);
        ctx2.lineTo(cx, cy);
        ctx2.lineTo(cx, cy + dy * corner);
        ctx2.stroke();
      });
      const scanY = y0 + (phase * 180 % fh + fh) % fh;
      ctx2.strokeStyle = sh.accentColor;
      ctx2.lineWidth = Math.max(1.5, lw * 0.45);
      ctx2.beginPath();
      ctx2.moveTo(x0, scanY);
      ctx2.lineTo(x0 + fw, scanY);
      ctx2.stroke();
      const ticks = Math.max(4, sh.density);
      for (let i = 1; i < ticks; i++) {
        const ty = y0 + fh * i / ticks;
        ctx2.beginPath();
        ctx2.moveTo(x0, ty);
        ctx2.lineTo(x0 + 14, ty);
        ctx2.moveTo(x0 + fw - 14, ty);
        ctx2.lineTo(x0 + fw, ty);
        ctx2.stroke();
      }
      break;
    }
    case "waveform": {
      const bars = Math.max(16, sh.density * 4);
      const baseR = Math.min(hw, hh) * 0.48;
      const maxAmp = Math.min(hw, hh) * (0.28 + energy * 0.45);
      ctx2.strokeStyle = sh.color;
      ctx2.lineWidth = Math.max(3, sh.strokeWidth || 6);
      for (let i = 0; i < bars; i++) {
        const ang = i / bars * Math.PI * 2 + phase * 0.6;
        const wave = 0.35 + 0.35 * Math.sin(i * 0.9 + phase * 6.5) + 0.3 * Math.cos(i * 1.7 - phase * 4.2);
        const len = Math.max(8, maxAmp * Math.abs(wave) * (0.45 + energy * 1.1));
        ctx2.strokeStyle = i % 2 === 0 ? sh.color : sh.accentColor;
        ctx2.beginPath();
        ctx2.moveTo(Math.cos(ang) * baseR, Math.sin(ang) * baseR);
        ctx2.lineTo(Math.cos(ang) * (baseR + len), Math.sin(ang) * (baseR + len));
        ctx2.stroke();
      }
      ctx2.beginPath();
      ctx2.arc(0, 0, baseR * 0.92, 0, Math.PI * 2);
      ctx2.strokeStyle = sh.accentColor;
      ctx2.lineWidth = Math.max(2, (sh.strokeWidth || 6) * 0.5);
      ctx2.stroke();
      break;
    }
  }
  ctx2.restore();
}
function getDefaultZIndexForLane(lane = 0, isText = false) {
  const l = Number(lane) || 0;
  if (l === 0) return 0;
  if (l === 1) return 100;
  if (l === 2) return isText ? 310 : 200;
  return 250;
}
function getClipZIndex(clip) {
  if (clip && clip.zIndex !== void 0 && clip.zIndex !== null && clip.zIndex !== "" && !Number.isNaN(Number(clip.zIndex))) {
    return Math.round(Number(clip.zIndex));
  }
  return getDefaultZIndexForLane(clip?.lane, Boolean(clip?.textStyle));
}
function normalizeZMode(mode) {
  return mode === "step" ? "step" : "linear";
}
function kfSorted(kfs) {
  for (let i = 1; i < kfs.length; i++) {
    if (kfs[i].time < kfs[i - 1].time) return [...kfs].sort((a, b) => a.time - b.time);
  }
  return kfs;
}
function kfSegmentIndex(sorted, relT) {
  let lo = 1;
  let hi = sorted.length - 1;
  let j = sorted.length;
  while (lo <= hi) {
    const mid = lo + hi >> 1;
    if (sorted[mid].time >= relT) {
      j = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  if (j >= sorted.length) return -1;
  const i = j - 1;
  return relT >= sorted[i].time ? i : -1;
}
var frameTransformCache = null;
function isRigZOrderEnabled(clip) {
  return Boolean(clip && clip.isRig && clip.rigZOrder);
}
function buildRenderOrderKey(clip, clipById, zOf) {
  const own = zOf(clip);
  if (!clip?.parentId || !clipById) return [own];
  const rigs = [];
  let cur = clip;
  const seen = /* @__PURE__ */ new Set();
  while (cur && cur.parentId && !seen.has(cur.id) && seen.size < 32) {
    seen.add(cur.id);
    const p = clipById.get(cur.parentId);
    if (!p) break;
    if (isRigZOrderEnabled(p) && Number(p.lane) === Number(clip.lane)) rigs.push(p);
    cur = p;
  }
  if (rigs.length === 0) return [own];
  const key = [];
  for (let i = rigs.length - 1; i >= 0; i--) key.push(zOf(rigs[i]));
  key.push(own);
  return key;
}
function compareRenderOrderKeys(ka, kb) {
  const n = Math.min(ka.length, kb.length);
  for (let i = 0; i < n; i++) {
    const d = ka[i] - kb[i];
    if (d) return d;
  }
  return ka.length - kb.length;
}
function makeRenderOrderComparator(clips, currentTime, clipByIdIn = null) {
  const zCache = /* @__PURE__ */ new Map();
  const zOf = (c) => {
    let z = zCache.get(c);
    if (z === void 0) {
      z = evaluateClipZIndex(c, currentTime);
      zCache.set(c, z);
    }
    return z;
  };
  const list = clips || [];
  const anyRigZ = list.some(isRigZOrderEnabled);
  if (!anyRigZ) {
    const cmp2 = (a, b) => zOf(a) - zOf(b) || a.lane - b.lane || a.startTime - b.startTime;
    cmp2.keyOnly = (a, b) => zOf(a) - zOf(b);
    return cmp2;
  }
  let clipById = clipByIdIn;
  if (!clipById) {
    clipById = /* @__PURE__ */ new Map();
    list.forEach((c) => clipById.set(c.id, c));
  }
  const keyCache = /* @__PURE__ */ new Map();
  const keyOf = (c) => {
    let k = keyCache.get(c);
    if (k === void 0) {
      k = buildRenderOrderKey(c, clipById, zOf);
      keyCache.set(c, k);
    }
    return k;
  };
  const cmp = (a, b) => compareRenderOrderKeys(keyOf(a), keyOf(b)) || a.lane - b.lane || a.startTime - b.startTime;
  cmp.keyOnly = (a, b) => compareRenderOrderKeys(keyOf(a), keyOf(b));
  return cmp;
}
function evaluateClipZIndex(clip, currentTime) {
  const baseZ = getClipZIndex(clip);
  const defaultMode = normalizeZMode(clip?.zMode);
  const kfs = Array.isArray(clip?.keyframes) ? clip.keyframes.filter((k) => k && k.zIndex !== void 0 && k.zIndex !== null && !Number.isNaN(Number(k.zIndex))) : [];
  if (kfs.length === 0) return baseZ;
  const sorted = kfSorted(kfs);
  const relT = currentTime - clip.startTime;
  if (relT <= sorted[0].time + 1e-4) {
    return Number(sorted[0].zIndex);
  }
  const last = sorted[sorted.length - 1];
  if (relT >= last.time - 1e-4) {
    return Number(last.zIndex);
  }
  {
    const i = kfSegmentIndex(sorted, relT);
    const k0 = sorted[i];
    const k1 = sorted[i + 1];
    if (i >= 0 && relT >= k0.time && relT <= k1.time) {
      const mode = normalizeZMode(k1.zMode ?? defaultMode);
      const z0 = Number(k0.zIndex);
      if (mode === "step") {
        return relT >= k1.time - 1e-4 ? Number(k1.zIndex) : z0;
      }
      const z1 = Number(k1.zIndex);
      const span = Math.max(1e-4, k1.time - k0.time);
      const t = Math.max(0, Math.min(1, (relT - k0.time) / span));
      return z0 + (z1 - z0) * t;
    }
  }
  return baseZ;
}
function applyEasing(t, easing = "easeOut") {
  const c = Math.max(0, Math.min(1, t));
  switch (easing) {
    case "step":
      return c >= 1 ? 1 : 0;
    case "linear":
      return c;
    case "easeIn":
      return c * c * c;
    case "easeInOut":
      return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
    // v7.0.33: イージング拡張（MV制作側の要望）。expoOut は勢いよく入って
    // ピタッと止まる指数カーブ、backOut は終端で行き過ぎて戻る
    // オーバーシュート、quartOut は easeOut（3次）より強い4次。
    // cubicOut は easeOut と同一関数（1-(1-t)^3）の別名として受理する。
    case "expoOut":
      return c >= 1 ? 1 : 1 - Math.pow(2, -10 * c);
    case "backOut": {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
    }
    case "quartOut":
      return 1 - Math.pow(1 - c, 4);
    case "cubicOut":
    case "easeOut":
    default:
      return 1 - Math.pow(1 - c, 3);
  }
}
function evaluateClipTransform(clip, currentTime) {
  const fc = frameTransformCache;
  if (fc && clip && currentTime === fc.time) {
    let hit = fc.map.get(clip);
    if (!hit) {
      hit = evaluateClipTransformRaw(clip, currentTime);
      fc.map.set(clip, hit);
    }
    return { ...hit };
  }
  return evaluateClipTransformRaw(clip, currentTime);
}
function evaluateClipTransformRaw(clip, currentTime) {
  const base = {
    x: clip.x ?? 0,
    y: clip.y ?? 0,
    scale: clip.scale ?? 1,
    scaleX: clip.scaleX ?? 1,
    scaleY: clip.scaleY ?? 1,
    rotation: clip.rotation ?? 0,
    skewX: clip.skewX ?? 0,
    skewY: clip.skewY ?? 0,
    opacity: clip.opacity ?? 1,
    flipX: Boolean(clip.flipX),
    flipY: Boolean(clip.flipY)
  };
  const kfs = clip.keyframes;
  if (!kfs || kfs.length === 0) return base;
  const sorted = kfSorted(kfs);
  const relT = currentTime - clip.startTime;
  if (relT <= sorted[0].time) {
    return {
      ...base,
      x: sorted[0].x,
      y: sorted[0].y,
      scale: sorted[0].scale,
      scaleX: sorted[0].scaleX ?? base.scaleX,
      scaleY: sorted[0].scaleY ?? base.scaleY,
      rotation: sorted[0].rotation,
      skewX: sorted[0].skewX ?? base.skewX,
      skewY: sorted[0].skewY ?? base.skewY,
      opacity: sorted[0].opacity
    };
  }
  const last = sorted[sorted.length - 1];
  if (relT >= last.time) {
    return {
      ...base,
      x: last.x,
      y: last.y,
      scale: last.scale,
      scaleX: last.scaleX ?? base.scaleX,
      scaleY: last.scaleY ?? base.scaleY,
      rotation: last.rotation,
      skewX: last.skewX ?? base.skewX,
      skewY: last.skewY ?? base.skewY,
      opacity: last.opacity
    };
  }
  {
    const i = kfSegmentIndex(sorted, relT);
    const k0 = sorted[i];
    const k1 = sorted[i + 1];
    if (i >= 0 && relT >= k0.time && relT <= k1.time) {
      const span = Math.max(1e-4, k1.time - k0.time);
      const raw = (relT - k0.time) / span;
      const t = applyEasing(raw, k1.easing || "easeOut");
      const sx0 = k0.skewX ?? base.skewX;
      const sx1 = k1.skewX ?? base.skewX;
      const sy0 = k0.skewY ?? base.skewY;
      const sy1 = k1.skewY ?? base.skewY;
      const scx0 = k0.scaleX ?? base.scaleX;
      const scx1 = k1.scaleX ?? base.scaleX;
      const scy0 = k0.scaleY ?? base.scaleY;
      const scy1 = k1.scaleY ?? base.scaleY;
      return {
        ...base,
        x: k0.x + (k1.x - k0.x) * t,
        y: k0.y + (k1.y - k0.y) * t,
        scale: k0.scale + (k1.scale - k0.scale) * t,
        scaleX: scx0 + (scx1 - scx0) * t,
        scaleY: scy0 + (scy1 - scy0) * t,
        rotation: k0.rotation + (k1.rotation - k0.rotation) * t,
        skewX: sx0 + (sx1 - sx0) * t,
        skewY: sy0 + (sy1 - sy0) * t,
        opacity: k0.opacity + (k1.opacity - k0.opacity) * t
      };
    }
  }
  return base;
}
function normalizeFilters(flt) {
  const f = flt && typeof flt === "object" ? flt : {};
  const rawSilCol = String(f.silhouetteColor || "").trim();
  return {
    brightness: Number(f.brightness ?? 100),
    contrast: Number(f.contrast ?? 100),
    saturate: Number(f.saturate ?? 100),
    hue: Number(f.hue ?? 0),
    blur: Number(f.blur ?? 0),
    rgbSplit: Math.max(0, Math.min(30, Number(f.rgbSplit ?? 0) || 0)),
    glitch: Math.max(0, Math.min(100, Number(f.glitch ?? 0) || 0)),
    waveDistort: Math.max(0, Math.min(100, Number(f.waveDistort ?? 0) || 0)),
    waveFreq: Math.max(1, Math.min(30, Number(f.waveFreq ?? 8) || 8)),
    silhouetteColor: /^#[0-9a-fA-F]{6}$/.test(rawSilCol) ? rawSilCol.toLowerCase() : "#000000",
    silhouetteStrength: Math.max(0, Math.min(100, Number(f.silhouetteStrength ?? 0) || 0))
  };
}
function evaluateClipFilters(clip, currentTime) {
  const base = normalizeFilters(clip?.filters);
  const kfs = Array.isArray(clip?.keyframes) ? clip.keyframes.filter((k) => k && k.filters && typeof k.filters === "object") : [];
  if (kfs.length === 0) return base;
  const sorted = kfSorted(kfs);
  const relT = currentTime - clip.startTime;
  if (relT <= sorted[0].time) {
    return normalizeFilters(sorted[0].filters);
  }
  const last = sorted[sorted.length - 1];
  if (relT >= last.time) {
    return normalizeFilters(last.filters);
  }
  {
    const i = kfSegmentIndex(sorted, relT);
    const k0 = sorted[i];
    const k1 = sorted[i + 1];
    if (i >= 0 && relT >= k0.time && relT <= k1.time) {
      const span = Math.max(1e-4, k1.time - k0.time);
      const raw = (relT - k0.time) / span;
      const t = applyEasing(raw, k1.easing || "easeOut");
      const f0 = normalizeFilters(k0.filters);
      const f1 = normalizeFilters(k1.filters);
      const s0 = f0.silhouetteStrength;
      const s1 = f1.silhouetteStrength;
      const silRgb0 = hexToRgb(f0.silhouetteColor);
      const silRgb1 = hexToRgb(f1.silhouetteColor);
      const silCol = s0 > 0.01 && s1 > 0.01 ? rgbToHex(
        silRgb0.r + (silRgb1.r - silRgb0.r) * t,
        silRgb0.g + (silRgb1.g - silRgb0.g) * t,
        silRgb0.b + (silRgb1.b - silRgb0.b) * t
      ) : s0 > 0.01 ? f0.silhouetteColor : f1.silhouetteColor;
      return {
        brightness: f0.brightness + (f1.brightness - f0.brightness) * t,
        contrast: f0.contrast + (f1.contrast - f0.contrast) * t,
        saturate: f0.saturate + (f1.saturate - f0.saturate) * t,
        hue: f0.hue + (f1.hue - f0.hue) * t,
        blur: f0.blur + (f1.blur - f0.blur) * t,
        rgbSplit: f0.rgbSplit + (f1.rgbSplit - f0.rgbSplit) * t,
        glitch: f0.glitch + (f1.glitch - f0.glitch) * t,
        waveDistort: f0.waveDistort + (f1.waveDistort - f0.waveDistort) * t,
        waveFreq: f0.waveFreq + (f1.waveFreq - f0.waveFreq) * t,
        silhouetteColor: silCol,
        silhouetteStrength: s0 + (s1 - s0) * t
      };
    }
  }
  return base;
}
function normalizeMask(mask) {
  const m = mask && typeof mask === "object" ? mask : {};
  const validShapes = ["none", "rect", "circle", "inset"];
  const shape = validShapes.includes(m.shape) ? m.shape : "none";
  const validSpaces = ["self", "parent", "bisector"];
  const space = validSpaces.includes(m.space) ? m.space : "self";
  return {
    shape,
    space,
    angle: Math.max(-180, Math.min(180, Number(m.angle ?? 0) || 0)),
    x: Math.max(-100, Math.min(100, Number(m.x ?? 0) || 0)),
    y: Math.max(-100, Math.min(100, Number(m.y ?? 0) || 0)),
    w: Math.max(1, Math.min(100, Number(m.w ?? 100) || 100)),
    h: Math.max(1, Math.min(100, Number(m.h ?? 100) || 100)),
    top: Math.max(0, Math.min(100, Number(m.top ?? 0) || 0)),
    right: Math.max(0, Math.min(100, Number(m.right ?? 0) || 0)),
    bottom: Math.max(0, Math.min(100, Number(m.bottom ?? 0) || 0)),
    left: Math.max(0, Math.min(100, Number(m.left ?? 0) || 0)),
    invert: Boolean(m.invert),
    // v6.18.48: 関節空間(parent/bisector)の inset の辺をぼかす幅（0 = 従来の硬い切り口）
    ...Number(m.feather) > 0 ? { feather: Math.min(24, Number(m.feather)) } : {}
  };
}
function evaluateClipMask(clip, currentTime) {
  const base = normalizeMask(clip?.mask);
  const kfs = Array.isArray(clip?.keyframes) ? clip.keyframes.filter((k) => k && k.mask && typeof k.mask === "object") : [];
  if (kfs.length === 0) return base;
  const sorted = kfSorted(kfs);
  const relT = currentTime - clip.startTime;
  if (relT <= sorted[0].time) return normalizeMask(sorted[0].mask);
  const last = sorted[sorted.length - 1];
  if (relT >= last.time) return normalizeMask(last.mask);
  {
    const i = kfSegmentIndex(sorted, relT);
    const k0 = sorted[i];
    const k1 = sorted[i + 1];
    if (i >= 0 && relT >= k0.time && relT <= k1.time) {
      const span = Math.max(1e-4, k1.time - k0.time);
      const raw = (relT - k0.time) / span;
      const t = applyEasing(raw, k1.easing || "easeOut");
      const m0 = normalizeMask(k0.mask);
      const m1 = normalizeMask(k1.mask);
      return {
        shape: t < 0.5 ? m0.shape : m1.shape,
        space: t < 0.5 ? m0.space : m1.space,
        angle: m0.angle + (m1.angle - m0.angle) * t,
        x: m0.x + (m1.x - m0.x) * t,
        y: m0.y + (m1.y - m0.y) * t,
        w: m0.w + (m1.w - m0.w) * t,
        h: m0.h + (m1.h - m0.h) * t,
        top: m0.top + (m1.top - m0.top) * t,
        right: m0.right + (m1.right - m0.right) * t,
        bottom: m0.bottom + (m1.bottom - m0.bottom) * t,
        left: m0.left + (m1.left - m0.left) * t,
        invert: t < 0.5 ? m0.invert : m1.invert,
        ...m0.feather || m1.feather ? { feather: (m0.feather || 0) + ((m1.feather || 0) - (m0.feather || 0)) * t } : {}
      };
    }
  }
  return base;
}
var MAX_COLOR_KEYS = 5;
function hexToRgb(hex) {
  const clean = String(hex || "#00ff00").replace("#", "").trim();
  const full = clean.length === 3 ? clean.split("").map((ch) => ch + ch).join("") : clean.padEnd(6, "0").slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { r: 0, g: 255, b: 0 };
  return { r: num >> 16 & 255, g: num >> 8 & 255, b: num & 255 };
}
function rgbToHex(r, g, b) {
  const toHex = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}
function normalizeColorKeys(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, MAX_COLOR_KEYS).map((k, idx) => ({
    id: k?.id || `ck-${idx + 1}`,
    enabled: k?.enabled !== void 0 ? Boolean(k.enabled) : true,
    color: /^#[0-9a-fA-F]{6}$/.test(String(k?.color || "")) ? String(k.color).toLowerCase() : "#00ff00",
    tolerance: Math.max(0, Math.min(100, Number(k?.tolerance ?? 20) || 0)),
    strength: Math.max(0, Math.min(100, Number(k?.strength ?? 100) || 0))
  }));
}
function evaluateClipColorKeys(clip, currentTime) {
  const baseKeys = normalizeColorKeys(clip?.colorKeys);
  const kfs = Array.isArray(clip?.keyframes) ? clip.keyframes.filter((k) => Array.isArray(k.colorKeys)) : [];
  if (kfs.length === 0) return baseKeys;
  const sorted = kfSorted(kfs);
  const relT = currentTime - clip.startTime;
  if (relT <= sorted[0].time) {
    return normalizeColorKeys(sorted[0].colorKeys);
  }
  const last = sorted[sorted.length - 1];
  if (relT >= last.time) {
    return normalizeColorKeys(last.colorKeys);
  }
  {
    const i = kfSegmentIndex(sorted, relT);
    const k0 = sorted[i];
    const k1 = sorted[i + 1];
    if (i >= 0 && relT >= k0.time && relT <= k1.time) {
      const span = Math.max(1e-4, k1.time - k0.time);
      const t = Math.max(0, Math.min(1, (relT - k0.time) / span));
      const list0 = normalizeColorKeys(k0.colorKeys);
      const list1 = normalizeColorKeys(k1.colorKeys);
      const count = Math.min(MAX_COLOR_KEYS, Math.max(list0.length, list1.length));
      const result = [];
      for (let slot = 0; slot < count; slot++) {
        const a = list0[slot];
        const b = list1[slot];
        if (a && b) {
          const rgbA = hexToRgb(a.color);
          const rgbB = hexToRgb(b.color);
          const sA = a.enabled ? a.strength : 0;
          const sB = b.enabled ? b.strength : 0;
          const r = a.enabled && b.enabled ? rgbA.r + (rgbB.r - rgbA.r) * t : a.enabled ? rgbA.r : rgbB.r;
          const g = a.enabled && b.enabled ? rgbA.g + (rgbB.g - rgbA.g) * t : a.enabled ? rgbA.g : rgbB.g;
          const bl = a.enabled && b.enabled ? rgbA.b + (rgbB.b - rgbA.b) * t : a.enabled ? rgbA.b : rgbB.b;
          const tol = a.enabled && b.enabled ? a.tolerance + (b.tolerance - a.tolerance) * t : a.enabled ? a.tolerance : b.tolerance;
          result.push({
            id: a.id || b.id || `ck-${slot + 1}`,
            enabled: Boolean(a.enabled || b.enabled),
            color: rgbToHex(r, g, bl),
            tolerance: Number(tol.toFixed(2)),
            strength: Number((sA + (sB - sA) * t).toFixed(2))
          });
        } else if (a) {
          result.push({
            ...a,
            strength: Number(((a.enabled ? a.strength : 0) * (1 - t)).toFixed(2))
          });
        } else if (b) {
          result.push({
            ...b,
            strength: Number(((b.enabled ? b.strength : 0) * t).toFixed(2))
          });
        }
      }
      return result;
    }
  }
  return baseKeys;
}
var sourcePixelCache = /* @__PURE__ */ new WeakMap();
var keyedCanvasCache = /* @__PURE__ */ new WeakMap();
var clipTextBitmapCache = /* @__PURE__ */ new WeakMap();
var TEXT_BITMAP_CACHE_MAX_PIXELS = 4 * 1024 * 1024;
var textBitmapCacheLru = /* @__PURE__ */ new Map();
var textBitmapCachePixels = 0;
function releaseTextBitmapCanvas(canvas2) {
  try {
    canvas2.width = 1;
    canvas2.height = 1;
  } catch (_) {
  }
}
function removeTextBitmapCacheEntry(entry, { release = false } = {}) {
  if (textBitmapCacheLru.delete(entry)) textBitmapCachePixels -= entry.pixels || 0;
  const clip = entry.clipRef?.deref();
  if (clip && clipTextBitmapCache.get(clip) === entry) clipTextBitmapCache.delete(clip);
  if (release) releaseTextBitmapCanvas(entry.canvas);
}
function untrackTextBitmapCacheEntry(entry) {
  if (textBitmapCacheLru.delete(entry)) textBitmapCachePixels -= entry.pixels || 0;
  entry.pixels = 0;
}
function trackTextBitmapCacheEntry(clip, entry) {
  const pixels = (entry.canvas?.width || 0) * (entry.canvas?.height || 0);
  if (textBitmapCacheLru.has(entry)) {
    textBitmapCachePixels += pixels - (entry.pixels || 0);
    entry.pixels = pixels;
    textBitmapCacheLru.delete(entry);
    textBitmapCacheLru.set(entry, true);
  } else {
    entry.pixels = pixels;
    entry.clipRef = weakRefTo(clip);
    textBitmapCacheLru.set(entry, true);
    textBitmapCachePixels += pixels;
  }
  while (textBitmapCachePixels > TEXT_BITMAP_CACHE_MAX_PIXELS) {
    let victim = null;
    for (const e of textBitmapCacheLru.keys()) {
      if (e !== entry) {
        victim = e;
        break;
      }
    }
    if (!victim) break;
    removeTextBitmapCacheEntry(victim, { release: true });
  }
}
function touchTextBitmapCacheEntry(entry) {
  if (!textBitmapCacheLru.has(entry)) return;
  textBitmapCacheLru.delete(entry);
  textBitmapCacheLru.set(entry, true);
}
function getSourceImageData(srcCanvas) {
  const cached = sourcePixelCache.get(srcCanvas);
  if (cached && cached.width === srcCanvas.width && cached.height === srcCanvas.height) {
    return cached;
  }
  const sCtx = srcCanvas.getContext("2d", { willReadFrequently: true });
  const imgData = sCtx.getImageData(0, 0, srcCanvas.width, srcCanvas.height);
  const entry = { width: srcCanvas.width, height: srcCanvas.height, data: imgData.data };
  sourcePixelCache.set(srcCanvas, entry);
  return entry;
}
function createScratchCanvas() {
  if (typeof document !== "undefined" && document.createElement) return document.createElement("canvas");
  return new OffscreenCanvas(1, 1);
}
var DOWNSCALE_STEP_TRIGGER = 2;
var DOWNSCALE_MAX_STEPS = 4;
var downscaleScratchA = null;
var downscaleScratchB = null;
function getDownscaleScratch(which) {
  let c = which === 0 ? downscaleScratchA : downscaleScratchB;
  if (!c) {
    c = createScratchCanvas();
    if (which === 0) downscaleScratchA = c;
    else downscaleScratchB = c;
  }
  return c;
}
var DOWNSCALE_CACHE_MAX_ENTRIES = 128;
var DOWNSCALE_CACHE_MAX_PIXELS = 4 * 1024 * 1024;
var downscaleCacheByDrawable = /* @__PURE__ */ new WeakMap();
var downscaleCacheLru = /* @__PURE__ */ new Map();
var downscaleCachePixels = 0;
function downscaleStepCount(src, dev) {
  let k = 0;
  let cur = src;
  while (k < DOWNSCALE_MAX_STEPS && cur > dev * DOWNSCALE_STEP_TRIGGER) {
    const nw = Math.max(1, Math.round(cur / 2));
    if (nw === cur) break;
    cur = nw;
    k++;
  }
  return k;
}
function downscaleSteppedSize(src, k) {
  let cur = src;
  for (let i = 0; i < k; i++) cur = Math.max(1, Math.round(cur / 2));
  return cur;
}
function weakRefTo(obj) {
  return typeof WeakRef === "function" ? new WeakRef(obj) : { deref: () => obj };
}
function releaseDownscaleCanvas(canvas2) {
  try {
    canvas2.width = 1;
    canvas2.height = 1;
  } catch (_) {
  }
}
function removeDownscaleCacheEntry(entry, { release = false } = {}) {
  if (downscaleCacheLru.delete(entry)) downscaleCachePixels -= entry.pixels;
  const drawable = entry.drawableRef?.deref();
  if (drawable) {
    const byBucket = downscaleCacheByDrawable.get(drawable);
    if (byBucket && byBucket.get(entry.bucketKey) === entry) byBucket.delete(entry.bucketKey);
  }
  if (release) releaseDownscaleCanvas(entry.canvas);
}
function pruneDeadDownscaleEntries() {
  for (const entry of [...downscaleCacheLru.keys()]) {
    if (!entry.drawableRef?.deref()) removeDownscaleCacheEntry(entry, { release: true });
  }
}
function getSteppedDownCanvas(drawable, srcW, srcH, devW, devH) {
  const kW = downscaleStepCount(srcW, devW);
  const kH = downscaleStepCount(srcH, devH);
  if (kW === 0 && kH === 0) return null;
  const w = downscaleSteppedSize(srcW, kW);
  const h = downscaleSteppedSize(srcH, kH);
  const version = drawable.__vsContentVersion || 0;
  const bucketKey = `${kW}:${kH}`;
  let byBucket = downscaleCacheByDrawable.get(drawable);
  const existing = byBucket?.get(bucketKey);
  if (existing && !existing.cleared && existing.srcW === srcW && existing.srcH === srcH && existing.version === version && existing.canvas.width === w && existing.canvas.height === h) {
    downscaleCacheLru.delete(existing);
    downscaleCacheLru.set(existing, true);
    return existing.canvas;
  }
  pruneDeadDownscaleEntries();
  const canvas2 = existing?.canvas || createScratchCanvas();
  if (existing) removeDownscaleCacheEntry(existing);
  let cur = drawable;
  let curW = srcW;
  let curH = srcH;
  const steps = Math.max(kW, kH);
  for (let step = 0; step < steps; step++) {
    const nw = step < kW ? Math.max(1, Math.round(curW / 2)) : curW;
    const nh = step < kH ? Math.max(1, Math.round(curH / 2)) : curH;
    const dest = step === steps - 1 ? canvas2 : getDownscaleScratch(step % 2);
    if (dest.width !== nw || dest.height !== nh) {
      dest.width = nw;
      dest.height = nh;
    }
    const dctx = dest.getContext("2d");
    dctx.globalCompositeOperation = "source-over";
    dctx.globalAlpha = 1;
    dctx.filter = "none";
    dctx.imageSmoothingEnabled = true;
    try {
      dctx.imageSmoothingQuality = "high";
    } catch (_) {
    }
    dctx.clearRect(0, 0, nw, nh);
    dctx.drawImage(cur, 0, 0, nw, nh);
    cur = dest;
    curW = nw;
    curH = nh;
  }
  const entry = { drawableRef: weakRefTo(drawable), bucketKey, canvas: canvas2, srcW, srcH, version, pixels: w * h };
  if (!byBucket) {
    byBucket = /* @__PURE__ */ new Map();
    downscaleCacheByDrawable.set(drawable, byBucket);
  }
  byBucket.set(bucketKey, entry);
  downscaleCacheLru.set(entry, true);
  downscaleCachePixels += entry.pixels;
  while ((downscaleCacheLru.size > DOWNSCALE_CACHE_MAX_ENTRIES || downscaleCachePixels > DOWNSCALE_CACHE_MAX_PIXELS) && downscaleCacheLru.size > 1) {
    const oldest = downscaleCacheLru.keys().next().value;
    if (!oldest || oldest === entry) break;
    removeDownscaleCacheEntry(oldest, { release: true });
  }
  return canvas2;
}
function drawDownscaledImageSmooth(ctx2, drawable, targetW, targetH) {
  const srcW = Number(drawable?.width) || 0;
  const srcH = Number(drawable?.height) || 0;
  if (!(srcW > 0) || !(srcH > 0) || !(targetW > 0) || !(targetH > 0)) {
    ctx2.drawImage(drawable, -targetW / 2, -targetH / 2, targetW, targetH);
    return;
  }
  let devScaleX = 1;
  let devScaleY = 1;
  if (typeof ctx2.getTransform === "function") {
    try {
      const m = ctx2.getTransform();
      if (m) {
        devScaleX = Math.hypot(m.a, m.b) || 1;
        devScaleY = Math.hypot(m.c, m.d) || 1;
      }
    } catch (_) {
    }
  }
  const devW = Math.max(1, targetW * devScaleX);
  const devH = Math.max(1, targetH * devScaleY);
  const ratio = Math.max(srcW / devW, srcH / devH);
  if (ratio <= 1.05) {
    ctx2.drawImage(drawable, -targetW / 2, -targetH / 2, targetW, targetH);
    return;
  }
  let cur = drawable;
  const stepped = getSteppedDownCanvas(drawable, srcW, srcH, devW, devH);
  if (stepped) cur = stepped;
  const prevSmoothing = ctx2.imageSmoothingEnabled;
  const prevQuality = ctx2.imageSmoothingQuality;
  ctx2.imageSmoothingEnabled = true;
  try {
    ctx2.imageSmoothingQuality = "high";
  } catch (_) {
  }
  ctx2.drawImage(cur, -targetW / 2, -targetH / 2, targetW, targetH);
  ctx2.imageSmoothingEnabled = prevSmoothing;
  try {
    ctx2.imageSmoothingQuality = prevQuality;
  } catch (_) {
  }
}
var sharedVideoKeySrcCanvas = null;
var sharedVideoKeyOutEntry = null;
function getColorKeyedCanvas(srcDrawable, colorKeys) {
  const active = (colorKeys || []).filter((k) => k.enabled && k.strength > 0.01);
  if (active.length === 0) return srcDrawable;
  const signature = active.map((k) => `${k.color}:${Math.round(k.tolerance)}:${Math.round(k.strength)}`).join("|");
  const isCanvas = typeof srcDrawable.getContext === "function";
  let src;
  let w;
  let h;
  let entry;
  if (isCanvas) {
    entry = keyedCanvasCache.get(srcDrawable);
    if (entry && entry.signature === signature && entry.canvas.width === srcDrawable.width && entry.canvas.height === srcDrawable.height) {
      return entry.canvas;
    }
    src = getSourceImageData(srcDrawable);
    w = src.width;
    h = src.height;
    if (!entry || entry.canvas.width !== w || entry.canvas.height !== h) {
      const c = createScratchCanvas();
      c.width = w;
      c.height = h;
      const cCtx = c.getContext("2d");
      entry = { canvas: c, ctx: cCtx, outData: cCtx.createImageData(w, h), signature: "" };
      keyedCanvasCache.set(srcDrawable, entry);
    }
  } else {
    w = srcDrawable.naturalWidth || srcDrawable.width || 1;
    h = srcDrawable.naturalHeight || srcDrawable.height || 1;
    if (sharedVideoKeyOutEntry && sharedVideoKeyOutEntry.lastDrawable === srcDrawable && sharedVideoKeyOutEntry.signature === signature && sharedVideoKeyOutEntry.canvas.width === w && sharedVideoKeyOutEntry.canvas.height === h) {
      return sharedVideoKeyOutEntry.canvas;
    }
    if (!sharedVideoKeySrcCanvas) {
      sharedVideoKeySrcCanvas = createScratchCanvas();
    }
    if (sharedVideoKeySrcCanvas.width !== w || sharedVideoKeySrcCanvas.height !== h) {
      sharedVideoKeySrcCanvas.width = w;
      sharedVideoKeySrcCanvas.height = h;
    }
    const sCtx = sharedVideoKeySrcCanvas.getContext("2d", { willReadFrequently: true });
    sCtx.clearRect(0, 0, w, h);
    sCtx.drawImage(srcDrawable, 0, 0, w, h);
    src = { width: w, height: h, data: sCtx.getImageData(0, 0, w, h).data };
    if (!sharedVideoKeyOutEntry || sharedVideoKeyOutEntry.canvas.width !== w || sharedVideoKeyOutEntry.canvas.height !== h) {
      const c = sharedVideoKeyOutEntry?.canvas || createScratchCanvas();
      c.width = w;
      c.height = h;
      const cCtx = c.getContext("2d");
      sharedVideoKeyOutEntry = { canvas: c, ctx: cCtx, outData: cCtx.createImageData(w, h), signature: "", lastDrawable: null };
    }
    entry = sharedVideoKeyOutEntry;
    entry.lastDrawable = srcDrawable;
  }
  const srcBytes = src.data;
  const dstBytes = entry.outData.data;
  const maxRgbDist = 441.67295593;
  const compiled = active.map((k) => {
    const { r, g, b } = hexToRgb(k.color);
    const fullAll = k.tolerance >= 100;
    const tolDist = k.tolerance / 100 * maxRgbDist;
    const innerDist = tolDist * 0.78;
    return {
      r,
      g,
      b,
      fullAll,
      tolDist,
      tolDistSq: tolDist * tolDist,
      innerDist,
      featherSpan: Math.max(1e-4, tolDist - innerDist),
      strength: Math.max(0, Math.min(1, k.strength / 100))
    };
  });
  const kLen = compiled.length;
  for (let i = 0; i < srcBytes.length; i += 4) {
    const r = srcBytes[i];
    const g = srcBytes[i + 1];
    const b = srcBytes[i + 2];
    const a = srcBytes[i + 3];
    dstBytes[i] = r;
    dstBytes[i + 1] = g;
    dstBytes[i + 2] = b;
    if (a === 0) {
      dstBytes[i + 3] = 0;
      continue;
    }
    let remainAlpha = 1;
    for (let j = 0; j < kLen; j++) {
      const ck = compiled[j];
      if (ck.fullAll) {
        remainAlpha *= 1 - ck.strength;
      } else {
        const dr = r - ck.r;
        const dg = g - ck.g;
        const db = b - ck.b;
        const distSq = dr * dr + dg * dg + db * db;
        if (distSq <= ck.tolDistSq) {
          let matchRatio = 1;
          if (ck.tolDist > 0) {
            const dist = Math.sqrt(distSq);
            if (dist > ck.innerDist) {
              matchRatio = Math.max(0, (ck.tolDist - dist) / ck.featherSpan);
            }
          }
          remainAlpha *= 1 - matchRatio * ck.strength;
        }
      }
      if (remainAlpha <= 1e-3) {
        remainAlpha = 0;
        break;
      }
    }
    dstBytes[i + 3] = Math.round(a * remainAlpha);
  }
  entry.ctx.putImageData(entry.outData, 0, 0);
  entry.signature = signature;
  entry.canvas.__vsContentVersion = (entry.canvas.__vsContentVersion || 0) + 1;
  return entry.canvas;
}
function getVideoAssetFrameAt(asset, clip, elapsed, clipProgress) {
  if (!asset || !asset.isVideo || !Array.isArray(asset.frames) || asset.frames.length === 0) {
    return asset?.canvas || null;
  }
  const vidDur = Math.max(0.05, Number(asset.duration) || 1);
  const trimStart = Math.max(0, Math.min(vidDur - 0.02, Number(clip?.videoTrimStart ?? 0) || 0));
  const rawEnd = clip?.videoTrimEnd !== void 0 && clip?.videoTrimEnd !== null ? Number(clip.videoTrimEnd) : vidDur;
  const trimEnd = Math.max(trimStart + 0.02, Math.min(vidDur, Number.isFinite(rawEnd) ? rawEnd : vidDur));
  const segDur = Math.max(0.02, trimEnd - trimStart);
  const loopMode = clip?.videoLoopMode || "fit";
  let localT = 0;
  if (loopMode === "fit") {
    localT = Math.max(0, Math.min(0.9999, clipProgress)) * segDur;
  } else if (loopMode === "hold") {
    localT = Math.max(0, Math.min(segDur - 1e-3, elapsed));
  } else {
    localT = (elapsed % segDur + segDur) % segDur;
  }
  const vidTime = Math.max(0, Math.min(vidDur - 1e-4, trimStart + localT));
  const idx = Math.min(asset.frames.length - 1, Math.max(0, Math.floor(vidTime / vidDur * asset.frames.length)));
  return asset.frames[idx] || asset.canvas;
}
function computeClipRenderState({ clip, asset, effectiveTextStyle, effectiveShapeStyle = null, currentTime, width, height, audioLevel = 0 }) {
  const transform = evaluateClipTransform(clip, currentTime);
  const elapsed = currentTime - clip.startTime;
  const clipDuration = Math.max(0.01, clip.endTime - clip.startTime);
  const clipProgress = Math.max(0, Math.min(1, elapsed / clipDuration));
  const remaining = clip.endTime - currentTime;
  const inDur = Math.max(1e-3, clip.transitionDuration || 0.16);
  const inRaw = Math.max(0, Math.min(1, elapsed / inDur));
  const inEase = applyEasing(inRaw, "easeOut");
  const outDur = clip.fadeOutDuration || 0;
  const outFactor = outDur > 0 && remaining < outDur ? Math.max(0, remaining / outDur) : 1;
  const srcW = effectiveTextStyle ? width || STAGE_WIDTH : effectiveShapeStyle ? Number(effectiveShapeStyle.width || STAGE_WIDTH) : asset.logicalWidth || asset.canvas?.width || STAGE_WIDTH;
  const srcH = effectiveTextStyle ? 960 : effectiveShapeStyle ? Number(effectiveShapeStyle.height || STAGE_HEIGHT) : asset.logicalHeight || asset.canvas?.height || STAGE_HEIGHT;
  const fitMode = clip.fitMode || "contain";
  const fitScale = effectiveTextStyle || effectiveShapeStyle || fitMode === "native" || fitMode === "none" ? 1 : fitMode === "cover" ? Math.max(width / srcW, height / srcH) : Math.min(width * 0.85 / srcW, height * 0.85 / srcH);
  const drawW = srcW * fitScale;
  const drawH = srcH * fitScale;
  const reactZoom = Number(clip.audioReactive?.zoom || 0);
  const reactGlow = Number(clip.audioReactive?.glow || 0);
  const reactGlitch = Number(clip.audioReactive?.glitch || 0);
  const reactShake = Number(clip.audioReactive?.shake || 0);
  const energy = Math.max(0, Math.min(1, audioLevel));
  let tx = width / 2 + transform.x;
  let ty = height / 2 + transform.y;
  let sc = transform.scale * (1 + reactZoom * energy * 0.35);
  let rot = transform.rotation * Math.PI / 180;
  let alpha = transform.opacity * outFactor;
  if (reactShake > 5e-3 && energy > 0.05) {
    const shakeAmp = reactShake * energy * 34;
    const step = Math.floor(currentTime * 30);
    const px = Math.sin(step * 17.31 + clip.startTime * 5.1);
    const py = Math.cos(step * 23.77 + clip.startTime * 3.7);
    tx += px * shakeAmp;
    ty += py * shakeAmp * 0.85;
    rot += px * reactShake * energy * 0.06;
  }
  const textAnim = clip.textAnim || "none";
  const animSpeed = Math.max(0.25, Number(clip.animSpeed) || 1);
  if (effectiveTextStyle) {
    if (textAnim === "bounce") {
      ty -= Math.abs(Math.sin(elapsed * 6.5 * animSpeed)) * 28;
      sc *= 1 + Math.abs(Math.sin(elapsed * 6.5 * animSpeed)) * 0.06;
    } else if (textAnim === "blink") {
      alpha *= 0.65 + 0.35 * Math.sin(elapsed * 12 * animSpeed);
    }
  }
  switch (clip.transitionIn) {
    case "fade":
      alpha *= inEase;
      break;
    case "zoomIn":
      sc *= 1.35 - 0.35 * inEase;
      break;
    case "zoomOut":
      sc *= 0.65 + 0.35 * inEase;
      break;
    case "slideUp":
      ty += (1 - inEase) * height * 0.22;
      alpha *= inEase;
      break;
    case "slideDown":
      ty -= (1 - inEase) * height * 0.22;
      alpha *= inEase;
      break;
    case "slideLeft":
      tx += (1 - inEase) * width * 0.35;
      alpha *= inEase;
      break;
    case "slideRight":
      tx -= (1 - inEase) * width * 0.35;
      alpha *= inEase;
      break;
    case "spinIn":
      rot += (1 - inEase) * Math.PI * 0.5;
      sc *= 0.45 + 0.55 * inEase;
      alpha *= inEase;
      break;
    case "shake":
      if (inRaw < 1) {
        const decay = 1 - inRaw;
        tx += Math.sin(elapsed * 85) * 28 * decay;
        ty += Math.cos(elapsed * 70) * 18 * decay;
      }
      break;
    case "glitch":
      if (inRaw < 1) {
        const decay = 1 - inRaw;
        const step = Math.floor(elapsed * 45);
        const pseudo = Math.sin(step * 12.9898) * 43758.5453;
        const jitter = (pseudo - Math.floor(pseudo) - 0.5) * 2;
        tx += jitter * 42 * decay;
        ty += (step % 2 === 0 ? 1 : -1) * 8 * decay;
      }
      break;
    case "cut":
    default:
      break;
  }
  return {
    transform,
    elapsed,
    clipProgress,
    inRaw,
    inEase,
    drawW,
    drawH,
    tx,
    ty,
    sc,
    rot,
    alpha,
    reactGlow,
    reactGlitch,
    energy,
    textAnim,
    animSpeed
  };
}
var silhouetteScratchCanvas = null;
function getSilhouetteScratchCanvas(w, h) {
  if (!silhouetteScratchCanvas) {
    silhouetteScratchCanvas = createScratchCanvas();
  }
  const cw = Math.max(1, Math.round(w));
  const ch = Math.max(1, Math.round(h));
  if (silhouetteScratchCanvas.width !== cw || silhouetteScratchCanvas.height !== ch) {
    silhouetteScratchCanvas.width = cw;
    silhouetteScratchCanvas.height = ch;
  }
  return silhouetteScratchCanvas;
}
var glitchScratchCanvas = null;
function getGlitchScratchCanvas(w, h) {
  if (!glitchScratchCanvas) {
    glitchScratchCanvas = createScratchCanvas();
  }
  const cw = Math.max(1, Math.round(w));
  const ch = Math.max(1, Math.round(h));
  if (glitchScratchCanvas.width !== cw || glitchScratchCanvas.height !== ch) {
    glitchScratchCanvas.width = cw;
    glitchScratchCanvas.height = ch;
  }
  return glitchScratchCanvas;
}
function drawSlicedGlitch(ctx2, srcCanvas, drawW, drawH, glitchAmount, currentTime) {
  const intensity = Math.max(0, Math.min(1, glitchAmount / 100));
  const bands = 6 + Math.floor(intensity * 10);
  const srcW = srcCanvas.width;
  const srcH = srcCanvas.height;
  const bandSrcH = srcH / bands;
  const bandDstH = drawH / bands;
  const tick = Math.floor(currentTime * 24);
  for (let i = 0; i < bands; i++) {
    const seed = Math.sin((tick * 13.7 + i * 91.3) * 12.9898) * 43758.5453;
    const rnd = seed - Math.floor(seed);
    const trigger = rnd > 1 - intensity * 0.72;
    const shiftX = trigger ? (rnd - 0.5) * 2 * drawW * 0.14 * intensity : 0;
    const sy = i * bandSrcH;
    const dy = -drawH / 2 + i * bandDstH;
    ctx2.drawImage(srcCanvas, 0, sy, srcW, bandSrcH, -drawW / 2 + shiftX, dy, drawW, bandDstH + 0.6);
  }
}
function drawWaveDistort(ctx2, srcCanvas, drawW, drawH, waveAmount, waveFreq, currentTime) {
  const intensity = Math.max(0, Math.min(1, waveAmount / 100));
  const freq = Math.max(1, Math.min(30, Number(waveFreq) || 8));
  const strips = Math.min(160, Math.max(40, Math.round(drawH / 4)));
  const srcW = srcCanvas.width;
  const srcH = srcCanvas.height;
  const stripSrcH = srcH / strips;
  const stripDstH = drawH / strips;
  const ampX = drawW * 0.12 * intensity;
  const phase = currentTime * 5.2;
  for (let i = 0; i < strips; i++) {
    const normY = i / strips;
    const wave1 = Math.sin(normY * Math.PI * 2 * (freq * 0.45) + phase);
    const wave2 = Math.cos(normY * Math.PI * 2 * (freq * 0.95) - phase * 1.45) * 0.45;
    const shiftX = (wave1 + wave2) * ampX;
    const sy = i * stripSrcH;
    const dy = -drawH / 2 + i * stripDstH;
    ctx2.drawImage(srcCanvas, 0, sy, srcW, stripSrcH, -drawW / 2 + shiftX, dy, drawW, stripDstH + 0.7);
  }
}
function affPlain(t) {
  return { a: t.a, b: t.b, c: t.c, d: t.d, e: t.e, f: t.f };
}
function affMul(m, n) {
  return {
    a: m.a * n.a + m.c * n.b,
    b: m.b * n.a + m.d * n.b,
    c: m.a * n.c + m.c * n.d,
    d: m.b * n.c + m.d * n.d,
    e: m.a * n.e + m.c * n.f + m.e,
    f: m.b * n.e + m.d * n.f + m.f
  };
}
function affInv(m) {
  const det = m.a * m.d - m.b * m.c;
  if (!det || !Number.isFinite(det)) return null;
  return {
    a: m.d / det,
    b: -m.b / det,
    c: -m.c / det,
    d: m.a / det,
    e: (m.c * m.f - m.d * m.e) / det,
    f: (m.b * m.e - m.a * m.f) / det
  };
}
var jointFeatherScratch = null;
function getJointFeatherScratch(w, h) {
  if (!jointFeatherScratch) jointFeatherScratch = createScratchCanvas();
  if (jointFeatherScratch.width !== w) jointFeatherScratch.width = w;
  if (jointFeatherScratch.height !== h) jointFeatherScratch.height = h;
  return jointFeatherScratch;
}
var jointCapRadiusCache = /* @__PURE__ */ new WeakMap();
var jointCapAlphaCache = /* @__PURE__ */ new WeakMap();
function measureJointCapRadius(srcCanvas, drawW, drawH, cx, cy, px0, py0) {
  const fallback = Math.max(2, Math.min(drawW, drawH) * 0.08);
  if (!srcCanvas || !srcCanvas.width || !srcCanvas.height) return fallback;
  const cw = srcCanvas.width;
  const ch = srcCanvas.height;
  const sx = cw / drawW;
  const sy = ch / drawH;
  const ix = (cx + drawW / 2) * sx;
  const iy = (cy + drawH / 2) * sy;
  let dx = (cx - px0) * sx;
  let dy = (cy - py0) * sy;
  let dl = Math.hypot(dx, dy);
  if (dl < 1e-3) {
    dx = 0;
    dy = 1;
    dl = 1;
  }
  const nx = -dy / dl;
  const ny = dx / dl;
  let byKey = jointCapRadiusCache.get(srcCanvas);
  if (!byKey) {
    byKey = /* @__PURE__ */ new Map();
    jointCapRadiusCache.set(srcCanvas, byKey);
  }
  const key = `${Math.round(ix)},${Math.round(iy)},${nx.toFixed(2)},${ny.toFixed(2)},${sx.toFixed(3)}`;
  if (byKey.size > 512) byKey.clear();
  if (byKey.has(key)) return byKey.get(key);
  let result = fallback;
  try {
    if (typeof srcCanvas.getContext === "function") {
      let data = jointCapAlphaCache.get(srcCanvas);
      if (!data || data.length !== cw * ch * 4) {
        data = srcCanvas.getContext("2d").getImageData(0, 0, cw, ch).data;
        jointCapAlphaCache.set(srcCanvas, data);
      }
      const opaqueAt = (x, y) => {
        const xi = Math.round(x);
        const yi = Math.round(y);
        if (xi < 0 || yi < 0 || xi >= cw || yi >= ch) return false;
        return data[(yi * cw + xi) * 4 + 3] > 40;
      };
      const back = Math.min(dl * 0.15, 12);
      const ox = ix - dx / dl * back;
      const oy = iy - dy / dl * back;
      if (opaqueAt(ox, oy)) {
        let lo = 0;
        let hi = 0;
        const maxR = Math.max(cw, ch);
        while (lo < maxR && opaqueAt(ox - nx * (lo + 0.5), oy - ny * (lo + 0.5))) lo += 0.5;
        while (hi < maxR && opaqueAt(ox + nx * (hi + 0.5), oy + ny * (hi + 0.5))) hi += 0.5;
        const widthImg = lo + hi;
        const unit = Math.hypot(nx / sx, ny / sy);
        if (widthImg > 1) result = Math.max(1, widthImg * unit / 2);
      }
    }
  } catch (_) {
    result = fallback;
  }
  byKey.set(key, result);
  return result;
}
function collectJointInsetFades(ctx2, drawW, drawH, mask, out) {
  const halfW = drawW / 2;
  const halfH = drawH / 2;
  const angRad = Math.abs(mask.angle || 0) > 0.05 ? (mask.angle || 0) * Math.PI / 180 : 0;
  if (angRad) ctx2.rotate(angRad);
  const dev = affPlain(ctx2.getTransform());
  if (angRad) ctx2.rotate(-angRad);
  const f = mask.feather;
  if (mask.top > 0.01) out.push({ dev, axis: "y", edge: -halfH + drawH * mask.top / 100, sign: -1, feather: f });
  if (mask.bottom > 0.01) out.push({ dev, axis: "y", edge: halfH - drawH * mask.bottom / 100, sign: 1, feather: f });
  if (mask.left > 0.01) out.push({ dev, axis: "x", edge: -halfW + drawW * mask.left / 100, sign: -1, feather: f });
  if (mask.right > 0.01) out.push({ dev, axis: "x", edge: halfW - drawW * mask.right / 100, sign: 1, feather: f });
}
function eraseJointFades(sctx, base, fades) {
  const W = sctx.canvas.width;
  const H = sctx.canvas.height;
  for (const fd of fades) {
    if (!fd.local) continue;
    let M = affMul(base, fd.local);
    if (fd.axis === "x") M = affMul(M, { a: 0, b: 1, c: 1, d: 0, e: 0, f: 0 });
    let e = fd.edge;
    if (fd.sign < 0) {
      M = affMul(M, { a: 1, b: 0, c: 0, d: -1, e: 0, f: 0 });
      e = -e;
    }
    const P0x = M.c * e + M.e;
    const P0y = M.d * e + M.f;
    const tx = M.a;
    const ty = M.b;
    const tl = Math.hypot(tx, ty);
    if (tl < 1e-9) continue;
    let nx = -ty / tl;
    let ny = tx / tl;
    if (nx * M.c + ny * M.d < 0) {
      nx = -nx;
      ny = -ny;
    }
    const fwPx = Math.max(0.35, Math.abs(nx * M.c + ny * M.d) * Math.max(0.01, fd.feather));
    const sd = (x, y) => (x - P0x) * nx + (y - P0y) * ny + fwPx;
    const rect = [[0, 0], [W, 0], [W, H], [0, H]];
    const poly = [];
    for (let i = 0; i < rect.length; i++) {
      const A = rect[i];
      const B = rect[(i + 1) % rect.length];
      const da = sd(A[0], A[1]);
      const db = sd(B[0], B[1]);
      if (da >= 0) poly.push(A);
      if (da >= 0 !== db >= 0) {
        const t = da / (da - db);
        poly.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]);
      }
    }
    if (poly.length < 3) continue;
    sctx.save();
    sctx.setTransform(1, 0, 0, 1, 0, 0);
    sctx.globalCompositeOperation = "destination-out";
    if (fd.cap && fd.cap.r > 0) {
      sctx.beginPath();
      sctx.rect(0, 0, W, H);
      sctx.setTransform(M.a, M.b, M.c, M.d, M.e, M.f);
      const cy = fd.sign < 0 ? -fd.cap.y : fd.cap.y;
      const cx0 = fd.axis === "x" ? cy : fd.cap.x;
      const cy0 = fd.axis === "x" ? fd.cap.x : cy;
      sctx.moveTo(cx0 + fd.cap.r, cy0);
      sctx.arc(cx0, cy0, fd.cap.r, 0, Math.PI * 2);
      sctx.setTransform(1, 0, 0, 1, 0, 0);
      sctx.clip("evenodd");
    }
    const g = sctx.createLinearGradient(P0x - nx * fwPx, P0y - ny * fwPx, P0x + nx * fwPx, P0y + ny * fwPx);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(0,0,0,1)");
    sctx.fillStyle = g;
    sctx.beginPath();
    sctx.moveTo(poly[0][0], poly[0][1]);
    for (let i = 1; i < poly.length; i++) sctx.lineTo(poly[i][0], poly[i][1]);
    sctx.closePath();
    sctx.fill();
    sctx.restore();
  }
}
function applyClipMaskPath(ctx2, drawW, drawH, mask) {
  if (!mask || mask.shape === "none") return;
  const halfW = drawW / 2;
  const halfH = drawH / 2;
  const isJointSpace = mask.space === "parent" || mask.space === "bisector";
  const angRad = Math.abs(mask.angle || 0) > 0.05 ? (mask.angle || 0) * Math.PI / 180 : 0;
  if (angRad) ctx2.rotate(angRad);
  ctx2.beginPath();
  if (mask.invert) {
    if (isJointSpace) {
      ctx2.rect(-4096, -4096, 8192, 8192);
    } else {
      ctx2.rect(-halfW - 2, -halfH - 2, drawW + 4, drawH + 4);
    }
  }
  if (mask.shape === "rect") {
    const mw = drawW * mask.w / 100;
    const mh = drawH * mask.h / 100;
    const mx = drawW * mask.x / 100 - mw / 2;
    const my = drawH * mask.y / 100 - mh / 2;
    ctx2.rect(mx, my, mw, mh);
  } else if (mask.shape === "circle") {
    const rx = drawW * mask.w / 200;
    const ry = drawH * mask.h / 200;
    const mx = drawW * mask.x / 100;
    const my = drawH * mask.y / 100;
    ctx2.ellipse(mx, my, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
  } else if (mask.shape === "inset") {
    const tPx = drawH * mask.top / 100;
    const rPx = drawW * mask.right / 100;
    const bPx = drawH * mask.bottom / 100;
    const lPx = drawW * mask.left / 100;
    if (isJointSpace) {
      const x0 = mask.left > 0.01 ? -halfW + lPx : -4e3;
      const x1 = mask.right > 0.01 ? halfW - rPx : 4e3;
      const y0 = mask.top > 0.01 ? -halfH + tPx : -4e3;
      const y1 = mask.bottom > 0.01 ? halfH - bPx : 4e3;
      ctx2.rect(x0, y0, Math.max(0, x1 - x0), Math.max(0, y1 - y0));
    } else {
      const x0 = -halfW + lPx;
      const y0 = -halfH + tPx;
      const rw = Math.max(0, drawW - lPx - rPx);
      const rh = Math.max(0, drawH - tPx - bPx);
      ctx2.rect(x0, y0, rw, rh);
    }
  }
  ctx2.clip(mask.invert ? "evenodd" : "nonzero");
  if (angRad) ctx2.rotate(-angRad);
}
function deterministicHash01(seed) {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}
function resolveClipAssetId(clip, currentTime, audioLevel = 0) {
  if (!clip) return "";
  const relT = Math.max(0, currentTime - (clip.startTime || 0));
  const swaps = Array.isArray(clip.assetSwaps) && clip.assetSwaps.length > 0 ? clip.assetSwaps : null;
  let manualAssetId = null;
  if (swaps) {
    for (let i = swaps.length - 1; i >= 0; i--) {
      if (relT >= swaps[i].time - 1e-4) {
        manualAssetId = swaps[i].assetId;
        break;
      }
    }
  }
  const lip = clip.autoLipSync;
  if (lip && lip.enabled) {
    const lipSet = new Set([lip.closedId, lip.halfId, lip.openId, clip.assetId].filter(Boolean));
    if (!manualAssetId || lipSet.has(manualAssetId)) {
      const e = Math.max(0, Math.min(1, Number(audioLevel) || 0));
      const low = Number(lip.thresholdLow ?? 0.12);
      const high = Number(lip.thresholdHigh ?? 0.34);
      if (e >= high && lip.openId) return lip.openId;
      if (e >= low && (lip.halfId || lip.openId)) return lip.halfId || lip.openId;
      if (lip.closedId) return lip.closedId;
    }
  }
  const blink = clip.autoBlink;
  if (blink && blink.enabled && blink.closedId) {
    const blinkSet = new Set([blink.openId, blink.halfId, blink.closedId, clip.assetId].filter(Boolean));
    if (!manualAssetId || blinkSet.has(manualAssetId)) {
      const interval = Math.max(0.8, Number(blink.intervalSec ?? 3.6) || 3.6);
      const jitter = Math.max(0, Number(blink.jitterSec ?? 1.4) || 0);
      const closeDur = Math.max(0.06, Number(blink.closeDur ?? 0.14) || 0.14);
      const seedBase = (Number(clip.startTime) || 0) * 13.37 + 1;
      const cycleIdx = Math.floor(relT / interval);
      const cycleStart = cycleIdx * interval;
      const offsetFrac = 0.25 + deterministicHash01(seedBase + cycleIdx * 7.13) * 0.55;
      const blinkCenter = cycleStart + Math.min(interval - closeDur, interval * offsetFrac + (deterministicHash01(seedBase + cycleIdx * 3.7) - 0.5) * jitter * 0.35);
      const dist = Math.abs(relT - blinkCenter);
      if (dist <= closeDur * 0.38) {
        return blink.closedId;
      }
      if (dist <= closeDur * 0.72 && blink.halfId) {
        return blink.halfId;
      }
      return blink.openId || manualAssetId || clip.assetId;
    }
  }
  return manualAssetId || clip.assetId;
}
function normalizeAutoEyeSaccade(cfg) {
  if (!cfg || typeof cfg !== "object") {
    return { enabled: false, rangeX: 12, rangeY: 6, intervalSec: 2.8 };
  }
  return {
    enabled: Boolean(cfg.enabled),
    rangeX: Math.max(2, Math.min(48, Number(cfg.rangeX ?? 12) || 12)),
    rangeY: Math.max(1, Math.min(36, Number(cfg.rangeY ?? 6) || 6)),
    intervalSec: Math.max(0.8, Math.min(12, Number(cfg.intervalSec ?? 2.8) || 2.8))
  };
}
function evaluateEyeSaccadeOffset(clip, currentTime, fastMode = false) {
  if (fastMode || !clip?.autoEyeSaccade?.enabled) return { dx: 0, dy: 0 };
  const cfg = normalizeAutoEyeSaccade(clip.autoEyeSaccade);
  const relT = Math.max(0, currentTime - (Number(clip.startTime) || 0));
  const interval = cfg.intervalSec;
  const idx = Math.floor(relT / interval);
  const localT = relT - idx * interval;
  const seedBase = (Number(clip.startTime) || 0) * 19.1 + 7.3;
  const targetAt = (k) => {
    const rCenter = deterministicHash01(seedBase + k * 5.31);
    if (rCenter < 0.4) return { x: 0, y: 0 };
    const rx = (deterministicHash01(seedBase + k * 11.73) * 2 - 1) * cfg.rangeX;
    const ry = (deterministicHash01(seedBase + k * 17.41) * 2 - 1) * cfg.rangeY;
    return { x: rx, y: ry };
  };
  const prev = targetAt(Math.max(0, idx - 1));
  const cur = targetAt(idx);
  const moveDur = Math.min(0.18, interval * 0.25);
  const rawP = moveDur > 0 ? Math.max(0, Math.min(1, localT / moveDur)) : 1;
  const p = 1 - Math.pow(1 - rawP, 3);
  return {
    dx: prev.x + (cur.x - prev.x) * p,
    dy: prev.y + (cur.y - prev.y) * p
  };
}
function normalizeSpringFollow(cfg) {
  if (!cfg || typeof cfg !== "object") {
    return { enabled: false, intensity: 1, lagSec: 0.09, maxDeg: 18 };
  }
  return {
    enabled: Boolean(cfg.enabled),
    intensity: Math.max(0.1, Math.min(3, Number(cfg.intensity ?? 1) || 1)),
    lagSec: Math.max(0.03, Math.min(0.3, Number(cfg.lagSec ?? 0.09) || 0.09)),
    maxDeg: Math.max(2, Math.min(45, Number(cfg.maxDeg ?? 18) || 18))
  };
}
function evaluateSpringOffset(clip, clipById, currentTime, audioLevel = 0, fastMode = false) {
  if (fastMode || !clip?.springFollow?.enabled || !clip?.parentId || !clipById) {
    return { dRotRad: 0, dY: 0 };
  }
  const pClip = clipById.get(clip.parentId);
  if (!pClip) return { dRotRad: 0, dY: 0 };
  const cfg = normalizeSpringFollow(clip.springFollow);
  const dt = cfg.lagSec;
  const tNow = evaluateClipTransform(pClip, currentTime);
  const tPrev1 = evaluateClipTransform(pClip, Math.max(0, currentTime - dt));
  const tPrev2 = evaluateClipTransform(pClip, Math.max(0, currentTime - dt * 2.1));
  const vx = (tNow.x - tPrev1.x) * 0.72 + (tPrev1.x - tPrev2.x) * 0.28;
  const vy = (tNow.y - tPrev1.y) * 0.72 + (tPrev1.y - tPrev2.y) * 0.28;
  const vRot = (tNow.rotation - tPrev1.rotation) * 0.72 + (tPrev1.rotation - tPrev2.rotation) * 0.28;
  const beatSway = Math.sin(currentTime * 5.2 + (Number(clip.x) || 0) * 0.03) * Math.min(1, audioLevel) * 2.4;
  const rawDeg = (-vx * 0.45 - vRot * 0.85 + beatSway) * cfg.intensity;
  const clampedDeg = Math.max(-cfg.maxDeg, Math.min(cfg.maxDeg, rawDeg));
  const dY = Math.max(-24, Math.min(24, -vy * 0.22 * cfg.intensity));
  return {
    dRotRad: clampedDeg * Math.PI / 180,
    dY
  };
}
function evaluateParentChain(clip, clipById, currentTime, audioLevel = 0, fastMode = false) {
  if (!clip?.parentId || !clipById) return [];
  const chain = [];
  const visited = /* @__PURE__ */ new Set([clip.id]);
  let curParentId = clip.parentId;
  while (curParentId && !visited.has(curParentId) && chain.length < 12) {
    const pClip = clipById.get(curParentId);
    if (!pClip) break;
    visited.add(pClip.id);
    const pt = evaluateClipTransform(pClip, currentTime);
    const pReactZoom = fastMode ? 0 : Number(pClip.audioReactive?.zoom || 0);
    const pReactShake = fastMode ? 0 : Number(pClip.audioReactive?.shake || 0);
    const energy = fastMode ? 0 : Math.max(0, Math.min(1, audioLevel));
    let px = pt.x;
    let py = pt.y;
    let psc = pt.scale * (1 + pReactZoom * energy * 0.35);
    let prot = pt.rotation * Math.PI / 180;
    if (pReactShake > 5e-3 && energy > 0.05) {
      const amp = pReactShake * energy * 34;
      const step = Math.floor(currentTime * 30);
      px += Math.sin(step * 17.31 + pClip.startTime * 5.1) * amp;
      py += Math.cos(step * 23.77 + pClip.startTime * 3.7) * amp * 0.85;
      prot += Math.sin(step * 17.31 + pClip.startTime * 5.1) * pReactShake * energy * 0.06;
    }
    chain.unshift({
      x: px,
      y: py,
      scale: psc,
      scaleX: Math.max(0.1, Math.min(4, Number(pt.scaleX ?? 1) || 1)),
      scaleY: Math.max(0.1, Math.min(4, Number(pt.scaleY ?? 1) || 1)),
      rotation: prot,
      skewX: Math.max(-75, Math.min(75, Number(pt.skewX) || 0)),
      skewY: Math.max(-75, Math.min(75, Number(pt.skewY) || 0)),
      flipX: Boolean(pt.flipX),
      flipY: Boolean(pt.flipY),
      opacity: Math.max(0, Math.min(1, pt.opacity))
    });
    curParentId = pClip.parentId;
  }
  return chain;
}
function normalizeRigLight(cfg) {
  const c = cfg && typeof cfg === "object" ? cfg : {};
  const ang = Number(c.angle ?? 315);
  const color = typeof c.color === "string" && /^#[0-9a-fA-F]{6}$/.test(c.color) ? c.color : "#1a1030";
  const blendMode = c.blendMode === "multiply" ? "multiply" : "normal";
  return {
    enabled: Boolean(c.enabled),
    angle: ((Number.isFinite(ang) ? ang : 315) % 360 + 360) % 360,
    distance: Math.max(0, Math.min(120, Number(c.distance ?? 14) || 0)),
    opacity: Math.max(0, Math.min(1, Number(c.opacity ?? 0.35))),
    blur: Math.max(0, Math.min(40, Number(c.blur ?? 6) || 0)),
    color,
    blendMode
  };
}
var shadowLayerPool = /* @__PURE__ */ new Map();
function makeLayerCanvas(w, h) {
  const c = createScratchCanvas();
  c.width = w;
  c.height = h;
  return c;
}
function shadowCtxOpts() {
  return shadowCanvasCpu(createScratchCanvas) ? { willReadFrequently: true } : void 0;
}
function getShadowLayerSet(w, h) {
  const key = `${w}x${h}${shadowCanvasCpu(createScratchCanvas) ? "|cpu" : ""}`;
  let set = shadowLayerPool.get(key);
  if (set) {
    shadowLayerPool.delete(key);
    shadowLayerPool.set(key, set);
  } else {
    while (shadowLayerPool.size >= 4) shadowLayerPool.delete(shadowLayerPool.keys().next().value);
    const layer = makeLayerCanvas(w, h);
    const part = makeLayerCanvas(w, h);
    const tint = makeLayerCanvas(w, h);
    const blurBuf = makeLayerCanvas(w, h);
    const shadowBuf = makeLayerCanvas(w, h);
    const blendBuf = makeLayerCanvas(w, h);
    const recvMask = makeLayerCanvas(w, h);
    set = {
      w,
      h,
      layer,
      part,
      tint,
      blurBuf,
      shadowBuf,
      blendBuf,
      recvMask,
      layerCtx: layer.getContext("2d", shadowCtxOpts()),
      partCtx: part.getContext("2d", shadowCtxOpts()),
      tintCtx: tint.getContext("2d", shadowCtxOpts()),
      blurBufCtx: blurBuf.getContext("2d", shadowCtxOpts()),
      shadowBufCtx: shadowBuf.getContext("2d", shadowCtxOpts()),
      blendBufCtx: blendBuf.getContext("2d", shadowCtxOpts()),
      recvMaskCtx: recvMask.getContext("2d", shadowCtxOpts()),
      groupMasks: /* @__PURE__ */ new Map(),
      // v6.17.1: 各キャンバスの「中身があるかもしれない範囲」（null=空）。初回は全面扱い
      dirty: {
        layer: { x: 0, y: 0, w, h },
        part: { x: 0, y: 0, w, h },
        tint: { x: 0, y: 0, w, h },
        blurBuf: { x: 0, y: 0, w, h },
        shadowBuf: { x: 0, y: 0, w, h },
        blendBuf: { x: 0, y: 0, w, h },
        recvMask: { x: 0, y: 0, w, h }
      }
    };
    shadowLayerPool.set(key, set);
  }
  return set;
}
function getShadowGroupMask(set, groupName) {
  let entry = set.groupMasks.get(groupName);
  if (!entry) {
    const canvas2 = makeLayerCanvas(set.w, set.h);
    entry = { canvas: canvas2, ctx: canvas2.getContext("2d", shadowCtxOpts()), dirty: { x: 0, y: 0, w: set.w, h: set.h } };
    set.groupMasks.set(groupName, entry);
  }
  return entry;
}
function srRect(x0, y0, x1, y1, w, h) {
  const x = Math.max(0, Math.floor(x0));
  const y = Math.max(0, Math.floor(y0));
  const r = Math.min(w, Math.ceil(x1));
  const b = Math.min(h, Math.ceil(y1));
  if (r <= x || b <= y) return null;
  return { x, y, w: r - x, h: b - y };
}
function srUnion(a, b) {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}
function srExpand(r, padX, padY, w, h) {
  if (!r) return null;
  return srRect(r.x - padX, r.y - padY, r.x + r.w + padX, r.y + r.h + padY, w, h);
}
function srResetCtx(c) {
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalAlpha = 1;
  c.globalCompositeOperation = "source-over";
  c.filter = "none";
}
function srClear(set, name, c, baseT) {
  srResetCtx(c);
  const d = set.dirty[name];
  if (d) c.clearRect(d.x, d.y, d.w, d.h);
  set.dirty[name] = null;
  if (baseT !== void 0) c.setTransform(baseT || { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
}
function srDraw(c, src, r, dx = 0, dy = 0) {
  if (!r) return;
  c.drawImage(src, r.x, r.y, r.w, r.h, r.x + dx, r.y + dy, r.w, r.h);
}
function blurShadowDraw(c, src, r, dx, dy, blurPx) {
  if (!r) return;
  if (!(blurPx > 0)) {
    c.filter = "none";
    srDraw(c, src, r, dx, dy);
    return;
  }
  const forced = globalThis.__VST_FORCE_BLUR || (globalThis.__VST_FORCE_GL_BLUR ? "webgl" : "");
  if (!forced && canvasBlurFilterSupported(createScratchCanvas)) {
    const pb02 = renderProfile.on ? profNow() : 0;
    c.filter = `blur(${blurPx.toFixed(2)}px)`;
    srDraw(c, src, r, dx, dy);
    c.filter = "none";
    if (renderProfile.on) renderProfile.ms.blur += profNow() - pb02;
    return;
  }
  c.filter = "none";
  const pb0 = renderProfile.on ? profNow() : 0;
  const out = forced === "webgl" ? glBlurRegion(src, r, blurPx) : canvasBlurRegion(src, r, blurPx);
  if (renderProfile.on) renderProfile.ms.blur += profNow() - pb0;
  if (!out) {
    srDraw(c, src, r, dx, dy);
    return;
  }
  c.drawImage(out.canvas, out.sx, out.sy, out.sw, out.sh, r.x + dx - out.pad, r.y + dy - out.pad, out.sw * out.scale, out.sh * out.scale);
}
function srClipped(c, r, fn) {
  if (!r) return;
  c.save();
  c.beginPath();
  c.rect(r.x, r.y, r.w, r.h);
  c.clip();
  fn();
  c.restore();
}
var renderProfile = {
  on: false,
  frames: 0,
  ms: { total: 0, plain: 0, rigBody: 0, castBody: 0, castShadow: 0, blur: 0, flush: 0 },
  casters: 0,
  reset() {
    this.frames = 0;
    this.casters = 0;
    for (const k of Object.keys(this.ms)) this.ms[k] = 0;
  }
};
var profNow = () => typeof performance !== "undefined" ? performance.now() : Date.now();
function renderStageFrame(opts) {
  frameTransformCache = { time: opts?.currentTime, map: /* @__PURE__ */ new Map() };
  const t0 = renderProfile.on ? profNow() : 0;
  try {
    return renderStageFrameImpl(opts);
  } finally {
    frameTransformCache = null;
    if (renderProfile.on) {
      renderProfile.ms.total += profNow() - t0;
      renderProfile.frames += 1;
    }
  }
}
function renderStageFrameImpl({
  ctx: ctx2,
  width,
  height,
  currentTime,
  clips,
  deckMap,
  mutedLanes,
  soloLanes = [false, false, false, false],
  soloGroupIds = null,
  selectedClipId,
  snapGuides,
  showSafeZone = false,
  bgConfig = { c1: "#09090b", c2: "#09090b" },
  audioLevel = 0,
  vocalAudioLevel = null,
  isExport = false,
  fastMode = false,
  textOnly = false,
  transparentBg = false,
  stageWidth = null,
  // v8.1.0: 論理ステージ幅の明示指定 (省略時はモジュール状態)
  stageHeight = null,
  // v8.1.0: 論理ステージ高さの明示指定 (省略時はモジュール状態)
  shadowQuality = "full"
  // v6.18.8: 'full'（本番どおり）| 'lite'（影だけ半分の解像度）| 'off'（影なし）。書き出しは常に 'full'
}) {
  const stageOverride = normalizeStageSize({ width: stageWidth, height: stageHeight });
  const stageW = stageOverride?.width ?? STAGE_WIDTH;
  const stageH = stageOverride?.height ?? STAGE_HEIGHT;
  const scaleX = width / stageW;
  const scaleY = height / stageH;
  const isScaledStage = Math.abs(scaleX - 1) > 1e-3 || Math.abs(scaleY - 1) > 1e-3;
  ctx2.save();
  if (isScaledStage) {
    ctx2.scale(scaleX, scaleY);
  }
  if (transparentBg && !textOnly) {
    ctx2.clearRect(0, 0, stageW, stageH);
  } else {
    const c1 = textOnly ? "#09090b" : bgConfig?.c1 || "#09090b";
    const c2 = textOnly ? "#09090b" : bgConfig?.c2 || c1;
    if (c1 === c2) {
      ctx2.fillStyle = c1;
      ctx2.fillRect(0, 0, stageW, stageH);
    } else {
      const bgGrad = ctx2.createLinearGradient(0, 0, 0, stageH);
      bgGrad.addColorStop(0, c1);
      bgGrad.addColorStop(1, c2);
      ctx2.fillStyle = bgGrad;
      ctx2.fillRect(0, 0, stageW, stageH);
    }
  }
  if (!isExport) {
    ctx2.strokeStyle = "rgba(255,255,255,0.04)";
    ctx2.lineWidth = 1;
    for (let x = 90; x < stageW; x += 90) {
      ctx2.beginPath();
      ctx2.moveTo(x, 0);
      ctx2.lineTo(x, stageH);
      ctx2.stroke();
    }
    for (let y = 160; y < stageH; y += 160) {
      ctx2.beginPath();
      ctx2.moveTo(0, y);
      ctx2.lineTo(stageW, y);
      ctx2.stroke();
    }
  }
  const hasSolo = Array.isArray(soloLanes) && soloLanes.some(Boolean);
  const soloGroupSet = Array.isArray(soloGroupIds) && soloGroupIds.length > 0 ? new Set(soloGroupIds) : null;
  const clipById = /* @__PURE__ */ new Map();
  (clips || []).forEach((c) => clipById.set(c.id, c));
  const renderOrder = makeRenderOrderComparator(clips, currentTime, clipById);
  const sortedClips = [...clips].filter((c) => {
    if (soloGroupSet && !soloGroupSet.has(c.groupId)) return false;
    if (hasSolo) {
      if (!soloLanes[c.lane]) return false;
    } else if (mutedLanes[c.lane]) {
      return false;
    }
    if (textOnly) {
      const a = deckMap[c.assetId];
      if (!c.textStyle && !a?.textStyle) return false;
    }
    return currentTime >= c.startTime && currentTime <= c.endTime;
  }).sort(renderOrder);
  const mainCtx = ctx2;
  const shadowBaseT = typeof mainCtx.getTransform === "function" ? mainCtx.getTransform() : null;
  const shadowSX = shadowBaseT ? Math.hypot(shadowBaseT.a, shadowBaseT.b) : isScaledStage ? scaleX : 1;
  const shadowSY = shadowBaseT ? Math.hypot(shadowBaseT.c, shadowBaseT.d) : isScaledStage ? scaleY : 1;
  const rigRootCache = /* @__PURE__ */ new Map();
  const findShadowRig = (c) => {
    if (!c) return null;
    if (rigRootCache.has(c.id)) return rigRootCache.get(c.id);
    let cur = c;
    let root = c.isRig && !c.parentId ? c : null;
    const seen = /* @__PURE__ */ new Set();
    while (cur && cur.parentId && !seen.has(cur.id) && seen.size < 16) {
      seen.add(cur.id);
      const p = clipById.get(cur.parentId);
      if (!p) break;
      if (p.isRig) root = p;
      cur = p;
    }
    const res = root && root.rigLight?.enabled && shadowQuality !== "off" ? root : null;
    rigRootCache.set(c.id, res);
    return res;
  };
  let activeShadowRig = null;
  let shadowLayer = null;
  const flushShadowLayer = () => {
    if (!activeShadowRig || !shadowLayer) return;
    const pf0 = renderProfile.on ? profNow() : 0;
    mainCtx.save();
    mainCtx.setTransform(1, 0, 0, 1, 0, 0);
    mainCtx.globalAlpha = 1;
    mainCtx.globalCompositeOperation = "source-over";
    mainCtx.filter = "none";
    srDraw(mainCtx, shadowLayer.layer, shadowLayer.dirty.layer);
    mainCtx.restore();
    ctx2 = mainCtx;
    activeShadowRig = null;
    if (renderProfile.on) renderProfile.ms.flush += profNow() - pf0;
  };
  let lastDrawBounds = null;
  let profBodyMs = 0;
  const drawClipBody = (clip) => {
    if (!renderProfile.on) return drawClipBodyRaw(clip);
    const t = profNow();
    try {
      return drawClipBodyRaw(clip);
    } finally {
      profBodyMs = profNow() - t;
    }
  };
  const drawClipBodyRaw = (clip) => {
    lastDrawBounds = null;
    if (clip.hidden) {
      lastDrawBounds = false;
      return;
    }
    if (clip.isRig) {
      if (!isExport && clip.id === selectedClipId) {
        const rigParentChain = evaluateParentChain(clip, clipById, currentTime, audioLevel, fastMode);
        const rigT = evaluateClipTransform(clip, currentTime);
        ctx2.save();
        ctx2.translate(stageW / 2, stageH / 2);
        for (const p of rigParentChain) {
          ctx2.translate(p.x, p.y);
          ctx2.rotate(p.rotation);
          ctx2.scale(p.scale * p.scaleX * (p.flipX ? -1 : 1), p.scale * p.scaleY * (p.flipY ? -1 : 1));
        }
        ctx2.translate(rigT.x, rigT.y);
        ctx2.rotate(rigT.rotation * Math.PI / 180);
        ctx2.strokeStyle = "#22d3ee";
        ctx2.lineWidth = 3;
        ctx2.beginPath();
        ctx2.moveTo(-26, 0);
        ctx2.lineTo(26, 0);
        ctx2.moveTo(0, -26);
        ctx2.lineTo(0, 26);
        ctx2.stroke();
        ctx2.beginPath();
        ctx2.arc(0, 0, 14, 0, Math.PI * 2);
        ctx2.stroke();
        ctx2.fillStyle = "rgba(8, 51, 68, 0.85)";
        ctx2.fillRect(-72, -52, 144, 24);
        ctx2.fillStyle = "#67e8f9";
        ctx2.font = "bold 14px ui-monospace, monospace";
        ctx2.textAlign = "center";
        ctx2.textBaseline = "middle";
        ctx2.fillText(`RIG: ${clip.rigName || clip.id}`.slice(0, 18), 0, -40);
        ctx2.restore();
      } else {
        lastDrawBounds = false;
      }
      return;
    }
    const lipLevel = vocalAudioLevel !== null && vocalAudioLevel !== void 0 ? vocalAudioLevel : audioLevel;
    const resolvedAssetId = resolveClipAssetId(clip, currentTime, fastMode ? 0 : lipLevel);
    const asset = deckMap[resolvedAssetId] || deckMap[clip.assetId];
    const effectiveTextStyle = clip.textStyle || asset?.textStyle || null;
    const effectiveShapeStyle = !effectiveTextStyle ? clip.shapeStyle || asset?.shapeStyle || null : null;
    const clipFrameStyle = !effectiveTextStyle && !effectiveShapeStyle ? normalizeFrameStyle(clip.frameStyle) : null;
    if (!asset && !effectiveTextStyle && !effectiveShapeStyle) {
      lastDrawBounds = false;
      return;
    }
    if (asset?.isAudio && !effectiveTextStyle && !effectiveShapeStyle) {
      lastDrawBounds = false;
      return;
    }
    const {
      transform,
      elapsed,
      clipProgress,
      inRaw,
      inEase,
      drawW,
      drawH,
      tx,
      ty,
      sc,
      rot,
      alpha,
      reactGlow,
      reactGlitch,
      energy,
      textAnim,
      animSpeed
    } = computeClipRenderState({
      clip,
      asset,
      effectiveTextStyle,
      effectiveShapeStyle,
      currentTime,
      width: stageW,
      height: stageH,
      audioLevel: fastMode ? 0 : audioLevel
    });
    ctx2.save();
    ctx2.globalCompositeOperation = fastMode ? "source-over" : clip.blendMode || "source-over";
    let effectiveRgbSplit = 0;
    let effectiveGlitch = 0;
    let effectiveWaveDistort = 0;
    let effectiveWaveFreq = 8;
    let effectiveSilhouetteColor = "#000000";
    let effectiveSilhouetteStrength = 0;
    let baseFilterStr = "";
    let filterPadStage = 0;
    if (!fastMode) {
      const flt = evaluateClipFilters(clip, currentTime);
      const brightness = flt.brightness + reactGlow * energy * 55;
      const contrast = flt.contrast;
      const saturate = flt.saturate;
      const hue = flt.hue;
      const blur = flt.blur;
      filterPadStage = Math.max(0, blur) * 3 + 2;
      effectiveRgbSplit = Math.min(35, flt.rgbSplit + reactGlitch * energy * 18);
      effectiveGlitch = Math.min(100, flt.glitch + reactGlitch * energy * 85);
      effectiveWaveDistort = Math.max(0, Math.min(100, flt.waveDistort || 0));
      effectiveWaveFreq = Math.max(1, Math.min(30, flt.waveFreq || 8));
      effectiveSilhouetteColor = flt.silhouetteColor || "#000000";
      effectiveSilhouetteStrength = Math.max(0, Math.min(100, flt.silhouetteStrength || 0));
      const parts = [];
      if (Math.abs(brightness - 100) > 0.5 || Math.abs(contrast - 100) > 0.5 || Math.abs(saturate - 100) > 0.5 || Math.abs(hue) > 0.5 || blur > 0.05) {
        parts.push(`brightness(${brightness.toFixed(1)}%) contrast(${contrast.toFixed(1)}%) saturate(${saturate.toFixed(1)}%) hue-rotate(${hue.toFixed(1)}deg) blur(${blur.toFixed(1)}px)`);
      }
      if (effectiveRgbSplit > 0.4) {
        filterPadStage += effectiveRgbSplit + 2;
        const dx = effectiveRgbSplit.toFixed(1);
        parts.push(`drop-shadow(${dx}px 0 0 rgba(255,20,90,0.72)) drop-shadow(-${dx}px 0 0 rgba(0,235,255,0.72))`);
      }
      if (parts.length > 0) {
        baseFilterStr = parts.join(" ");
        ctx2.filter = baseFilterStr;
      }
    }
    const effectiveMask = !fastMode ? evaluateClipMask(clip, currentTime) : null;
    const hasMask = Boolean(effectiveMask && effectiveMask.shape !== "none");
    const maskSpace = hasMask ? effectiveMask.space || "self" : "self";
    const isJointSpaceMask = hasMask && (maskSpace === "parent" || maskSpace === "bisector");
    const parentChain = evaluateParentChain(clip, clipById, currentTime, audioLevel, fastMode);
    let combinedAlpha = Math.max(0, Math.min(1, alpha));
    let totalRotRad = rot;
    if (parentChain.length > 0) {
      ctx2.translate(stageW / 2, stageH / 2);
      for (const p of parentChain) {
        combinedAlpha *= p.opacity;
        ctx2.translate(p.x, p.y);
        ctx2.rotate(p.rotation);
        if (Math.abs(p.skewX) > 0.05 || Math.abs(p.skewY) > 0.05) {
          ctx2.transform(1, Math.tan(p.skewY * Math.PI / 180), Math.tan(p.skewX * Math.PI / 180), 1, 0, 0);
        }
        ctx2.scale(p.scale * p.scaleX * (p.flipX ? -1 : 1), p.scale * p.scaleY * (p.flipY ? -1 : 1));
      }
      const springOff = evaluateSpringOffset(clip, clipById, currentTime, audioLevel, fastMode);
      const eyeOff = evaluateEyeSaccadeOffset(clip, currentTime, fastMode);
      const pDepth = Math.max(-1, Math.min(1, Number(clip.parallaxDepth) || 0));
      let paraX = 0;
      let paraY = 0;
      if (Math.abs(pDepth) > 5e-3) {
        const rootP = parentChain[parentChain.length - 1];
        paraX = (rootP.x * 0.14 + rootP.rotation * 42) * pDepth;
        paraY = rootP.y * 0.12 * pDepth;
      }
      ctx2.globalAlpha = Math.max(0, Math.min(1, combinedAlpha));
      ctx2.translate(tx - stageW / 2 + eyeOff.dx + paraX, ty - stageH / 2 + springOff.dY + eyeOff.dy + paraY);
      totalRotRad = rot + springOff.dRotRad;
    } else {
      const eyeOff = evaluateEyeSaccadeOffset(clip, currentTime, fastMode);
      ctx2.globalAlpha = combinedAlpha;
      ctx2.translate(tx + eyeOff.dx, ty + eyeOff.dy);
      totalRotRad = rot;
    }
    const skewXDeg = Math.max(-75, Math.min(75, Number(transform.skewX) || 0));
    const skewYDeg = Math.max(-75, Math.min(75, Number(transform.skewY) || 0));
    const scX = Math.max(0.1, Math.min(4, Number(transform.scaleX ?? 1) || 1));
    const scY = Math.max(0.1, Math.min(4, Number(transform.scaleY ?? 1) || 1));
    const anchorX = Math.max(-50, Math.min(50, Number(clip.anchorX ?? 0) || 0));
    const anchorY = Math.max(-50, Math.min(50, Number(clip.anchorY ?? 0) || 0));
    const pivotOffX = anchorX / 100 * drawW;
    const pivotOffY = anchorY / 100 * drawH;
    const applyLocalTransform = (rotArg) => {
      if (rotArg) ctx2.rotate(rotArg);
      if (Math.abs(skewXDeg) > 0.05 || Math.abs(skewYDeg) > 0.05) {
        ctx2.transform(
          1,
          Math.tan(skewYDeg * Math.PI / 180),
          Math.tan(skewXDeg * Math.PI / 180),
          1,
          0,
          0
        );
      }
      ctx2.scale(sc * scX * (transform.flipX ? -1 : 1), sc * scY * (transform.flipY ? -1 : 1));
      if (Math.abs(pivotOffX) > 0.1 || Math.abs(pivotOffY) > 0.1) {
        ctx2.translate(-pivotOffX, -pivotOffY);
      }
    };
    const jointFades = [];
    if (!fastMode && clip.jointCut && clip.jointCut.enabled !== false && clip.jointCut.childId && clipById) {
      const jcChild = clipById.get(String(clip.jointCut.childId));
      if (jcChild && jcChild.parentId === clip.id) {
        const jt = evaluateClipTransform(jcChild, currentTime);
        let jcOverlap = Number.isFinite(Number(clip.jointCut.overlap)) ? Math.max(-20, Math.min(20, Number(clip.jointCut.overlap))) : 1.5;
        const jcFeather = Math.max(0, Math.min(24, Number(clip.jointCut.feather) || 0));
        if (jcFeather <= 0.05) {
          const childMask = evaluateClipMask(jcChild, currentTime);
          const cf = childMask && childMask.shape === "inset" && childMask.space === "bisector" ? Number(childMask.feather) || 0 : 0;
          if (cf > 0.05) jcOverlap = Math.max(jcOverlap, cf + 0.5);
        }
        const jx = Number(jt.x) || 0;
        const jy = Number(jt.y) || 0;
        let capR = 0;
        const capSpec = clip.jointCut.cap;
        if (capSpec !== void 0 && capSpec !== null && capSpec !== false && capSpec !== 0) {
          if (Number.isFinite(Number(capSpec)) && capSpec !== true) {
            capR = Math.max(0, Math.min(400, Number(capSpec)));
          } else if (!effectiveTextStyle && !effectiveShapeStyle && asset && !asset.isVideo) {
            capR = measureJointCapRadius(asset.canvas, drawW, drawH, jx + pivotOffX, jy + pivotOffY, pivotOffX, pivotOffY) * 0.9;
          }
          const capScale = Number(clip.jointCut.capScale);
          if (Number.isFinite(capScale) && capScale > 0) capR *= Math.min(3, capScale);
        }
        const savedT = ctx2.getTransform();
        ctx2.rotate(totalRotRad);
        if (Math.abs(skewXDeg) > 0.05 || Math.abs(skewYDeg) > 0.05) {
          ctx2.transform(1, Math.tan(skewYDeg * Math.PI / 180), Math.tan(skewXDeg * Math.PI / 180), 1, 0, 0);
        }
        ctx2.scale(sc * scX * (transform.flipX ? -1 : 1), sc * scY * (transform.flipY ? -1 : 1));
        ctx2.translate(jx, jy);
        ctx2.rotate((Number(jt.rotation) || 0) * Math.PI / 180 * 0.5);
        if (jcFeather > 0.05) {
          jointFades.push({
            dev: affPlain(ctx2.getTransform()),
            axis: "y",
            edge: jcOverlap,
            sign: 1,
            feather: jcFeather,
            cap: capR > 0 ? { x: 0, y: 0, r: capR } : null
          });
        } else {
          ctx2.beginPath();
          ctx2.rect(-8192, -8192, 16384, 8192 + jcOverlap);
          if (capR > 0) {
            ctx2.moveTo(capR, 0);
            ctx2.arc(0, 0, capR, 0, Math.PI * 2);
          }
          ctx2.clip();
        }
        ctx2.setTransform(savedT);
      }
    }
    if (isJointSpaceMask) {
      ctx2.save();
      if (maskSpace === "bisector") {
        ctx2.rotate(totalRotRad * 0.5);
      }
      if (effectiveMask.feather > 0.05 && effectiveMask.shape === "inset" && !effectiveMask.invert && typeof ctx2.getTransform === "function") {
        collectJointInsetFades(ctx2, drawW, drawH, effectiveMask, jointFades);
      } else {
        applyClipMaskPath(ctx2, drawW, drawH, effectiveMask);
      }
      applyLocalTransform(maskSpace === "bisector" ? totalRotRad * 0.5 : totalRotRad);
    } else {
      applyLocalTransform(totalRotRad);
    }
    let jointContentScale = 1;
    if (jointFades.length > 0) {
      const C = affPlain(ctx2.getTransform());
      const Cinv = affInv(C);
      for (const fd of jointFades) fd.local = Cinv ? affMul(Cinv, fd.dev) : null;
      jointContentScale = Math.max(Math.hypot(C.a, C.b), Math.hypot(C.c, C.d));
    }
    const drawClipContentRaw = (targetCtx, targetW, targetH) => {
      if (effectiveTextStyle) {
        const hasMarquee = Math.abs(Number(effectiveTextStyle.marqueeSpeed || 0)) >= 0.5;
        const canCacheText = !hasMarquee && (textAnim === "none" || textAnim === "typewriter" || textAnim === "karaoke" || textAnim === "trackingIn");
        if (canCacheText) {
          const stepBucket = textAnim === "none" ? 0 : Math.min(36, Math.floor(clipProgress * 36));
          const tSig = `${stepBucket}|${textAnim}|${animSpeed}|${JSON.stringify(effectiveTextStyle)}`;
          let tEntry = clipTextBitmapCache.get(clip);
          if (!tEntry || tEntry.sig !== tSig || tEntry.canvas.width !== targetW || tEntry.canvas.height !== targetH) {
            const tc = tEntry?.canvas || createScratchCanvas();
            if (tEntry) untrackTextBitmapCacheEntry(tEntry);
            tc.width = targetW;
            tc.height = targetH;
            const tCtx = tc.getContext("2d");
            tCtx.clearRect(0, 0, targetW, targetH);
            renderStyledTextToContext(tCtx, targetW, targetH, effectiveTextStyle, {
              progress: clipProgress,
              elapsed,
              textAnim,
              animSpeed
            });
            tEntry = { sig: tSig, canvas: tc };
            clipTextBitmapCache.set(clip, tEntry);
            trackTextBitmapCacheEntry(clip, tEntry);
          } else {
            touchTextBitmapCacheEntry(tEntry);
          }
          targetCtx.drawImage(tEntry.canvas, -targetW / 2, -targetH / 2, targetW, targetH);
        } else {
          targetCtx.save();
          targetCtx.translate(-targetW / 2, -targetH / 2);
          renderStyledTextToContext(targetCtx, targetW, targetH, effectiveTextStyle, {
            progress: clipProgress,
            elapsed,
            textAnim,
            animSpeed
          });
          targetCtx.restore();
        }
      } else if (effectiveShapeStyle) {
        renderProceduralShapeToContext(targetCtx, targetW, targetH, effectiveShapeStyle, {
          elapsed,
          clipProgress,
          audioLevel: fastMode ? 0 : audioLevel
        });
      } else if (asset?.mediaType === "midi") {
        const stageCanvas = renderMidiStageCanvas(
          asset,
          elapsed + (Number(clip.midiStageOffset) || 0)
        );
        if (stageCanvas) {
          targetCtx.drawImage(stageCanvas, -targetW / 2, -targetH / 2, targetW, targetH);
        }
      } else {
        const baseFrame = asset?.isVideo ? getVideoAssetFrameAt(asset, clip, elapsed, clipProgress) : asset.canvas;
        const activeKeys = evaluateClipColorKeys(clip, currentTime);
        const drawable = baseFrame ? getColorKeyedCanvas(baseFrame, activeKeys) : null;
        if (drawable) {
          if (asset?.isVideo) {
            targetCtx.drawImage(drawable, -targetW / 2, -targetH / 2, targetW, targetH);
          } else {
            drawDownscaledImageSmooth(targetCtx, drawable, targetW, targetH);
          }
        }
      }
    };
    const drawClipContentTo = jointFades.length === 0 ? drawClipContentRaw : (targetCtx, targetW, targetH) => {
      const k = Math.max(1, Math.min(3, (jointContentScale || 1) * 2)) * Math.max(1, targetW / Math.max(1, drawW));
      const sw = Math.max(1, Math.min(4096, Math.ceil(targetW * k)));
      const sh = Math.max(1, Math.min(4096, Math.ceil(targetH * (sw / targetW))));
      const fc = getJointFeatherScratch(sw, sh);
      const fctx = fc.getContext("2d");
      fctx.setTransform(1, 0, 0, 1, 0, 0);
      fctx.globalCompositeOperation = "source-over";
      fctx.globalAlpha = 1;
      fctx.filter = "none";
      fctx.clearRect(0, 0, sw, sh);
      fctx.setTransform(sw / targetW, 0, 0, sh / targetH, sw / 2, sh / 2);
      drawClipContentRaw(fctx, targetW, targetH);
      const base = { a: sw / drawW, b: 0, c: 0, d: sh / drawH, e: sw / 2, f: sh / 2 };
      eraseJointFades(fctx, base, jointFades);
      fctx.setTransform(1, 0, 0, 1, 0, 0);
      targetCtx.drawImage(fc, -targetW / 2, -targetH / 2, targetW, targetH);
    };
    {
      const textNeedsFull = effectiveTextStyle ? !(Math.abs(Number(effectiveTextStyle.marqueeSpeed || 0)) < 0.5 && (textAnim === "none" || textAnim === "typewriter" || textAnim === "karaoke" || textAnim === "trackingIn")) : false;
      const fxNeedsFull = !fastMode && (effectiveGlitch > 1 || effectiveWaveDistort > 0.5);
      if (!textNeedsFull && !fxNeedsFull && !effectiveShapeStyle && typeof ctx2.getTransform === "function") {
        const m = ctx2.getTransform();
        const hw = drawW / 2;
        const hh = drawH / 2;
        let x0 = Infinity;
        let y0 = Infinity;
        let x1 = -Infinity;
        let y1 = -Infinity;
        for (const [px, py] of [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]]) {
          const X = m.a * px + m.c * py + m.e;
          const Y = m.b * px + m.d * py + m.f;
          if (X < x0) x0 = X;
          if (X > x1) x1 = X;
          if (Y < y0) y0 = Y;
          if (Y > y1) y1 = Y;
        }
        const dev = Math.max(Math.hypot(shadowBaseT ? shadowBaseT.a : 1, shadowBaseT ? shadowBaseT.b : 0), 1e-6);
        const framePadStage = clipFrameStyle ? Math.ceil(Math.max(0, clipFrameStyle.shadowBlur) * 1.6) + Math.max(Math.abs(clipFrameStyle.shadowOffsetX), Math.abs(clipFrameStyle.shadowOffsetY)) + Math.max(0, clipFrameStyle.borderWidth) : 0;
        const pad = (4 + (!isExport ? 24 : 0)) * Math.max(dev, 0.25) + filterPadStage * Math.max(dev, 1) + framePadStage * Math.max(dev, 1) + 2;
        const cw = ctx2.canvas ? ctx2.canvas.width : 0;
        const ch = ctx2.canvas ? ctx2.canvas.height : 0;
        lastDrawBounds = srRect(x0 - pad, y0 - pad, x1 + pad, y1 + pad, cw, ch) || false;
      }
    }
    if (hasMask && !isJointSpaceMask) {
      ctx2.save();
      applyClipMaskPath(ctx2, drawW, drawH, effectiveMask);
    }
    const frameRadius = clipFrameStyle ? Math.max(0, Math.min(clipFrameStyle.borderRadius, drawW / 2, drawH / 2)) : 0;
    if (clipFrameStyle) {
      drawFrameStyleShadow(ctx2, drawW, drawH, clipFrameStyle);
      if (frameRadius > 0) {
        ctx2.save();
        traceRoundedRectPath(ctx2, -drawW / 2, -drawH / 2, drawW, drawH, frameRadius);
        ctx2.clip();
      }
    }
    const needsSilhouette = !fastMode && effectiveSilhouetteStrength > 0.5;
    const needsWave = !fastMode && effectiveWaveDistort > 0.5;
    if (!fastMode && (effectiveGlitch > 1 || needsSilhouette || needsWave)) {
      const scratch = needsSilhouette ? getSilhouetteScratchCanvas(drawW, drawH) : getGlitchScratchCanvas(drawW, drawH);
      const sCtx = scratch.getContext("2d");
      sCtx.globalCompositeOperation = "source-over";
      sCtx.globalAlpha = 1;
      sCtx.clearRect(0, 0, scratch.width, scratch.height);
      sCtx.save();
      sCtx.translate(scratch.width / 2, scratch.height / 2);
      drawClipContentTo(sCtx, scratch.width, scratch.height);
      sCtx.restore();
      if (needsSilhouette) {
        sCtx.save();
        sCtx.globalCompositeOperation = "source-atop";
        sCtx.globalAlpha = Math.max(0, Math.min(1, effectiveSilhouetteStrength / 100));
        sCtx.fillStyle = effectiveSilhouetteColor;
        sCtx.fillRect(0, 0, scratch.width, scratch.height);
        sCtx.restore();
      }
      if (needsWave && effectiveGlitch > 1) {
        const waveBuf = getSilhouetteScratchCanvas(drawW, drawH);
        if (waveBuf !== scratch) {
          const wCtx = waveBuf.getContext("2d");
          wCtx.clearRect(0, 0, waveBuf.width, waveBuf.height);
          wCtx.save();
          wCtx.translate(waveBuf.width / 2, waveBuf.height / 2);
          drawWaveDistort(wCtx, scratch, waveBuf.width, waveBuf.height, effectiveWaveDistort, effectiveWaveFreq, currentTime);
          wCtx.restore();
          drawSlicedGlitch(ctx2, waveBuf, drawW, drawH, effectiveGlitch, currentTime);
        } else {
          drawWaveDistort(ctx2, scratch, drawW, drawH, effectiveWaveDistort, effectiveWaveFreq, currentTime);
        }
      } else if (needsWave) {
        drawWaveDistort(ctx2, scratch, drawW, drawH, effectiveWaveDistort, effectiveWaveFreq, currentTime);
      } else if (effectiveGlitch > 1) {
        drawSlicedGlitch(ctx2, scratch, drawW, drawH, effectiveGlitch, currentTime);
      } else {
        ctx2.drawImage(scratch, -drawW / 2, -drawH / 2, drawW, drawH);
      }
    } else {
      drawClipContentTo(ctx2, drawW, drawH);
    }
    if (clipFrameStyle && frameRadius > 0) {
      ctx2.restore();
    }
    if (hasMask) {
      ctx2.restore();
      if (isJointSpaceMask) {
        if (!isExport && clip.id === selectedClipId) {
          ctx2.save();
          if (maskSpace === "bisector") ctx2.rotate(totalRotRad * 0.5);
          if (Math.abs(effectiveMask.angle || 0) > 0.05) ctx2.rotate((effectiveMask.angle || 0) * Math.PI / 180);
          ctx2.strokeStyle = "#34d399";
          ctx2.lineWidth = 2 / Math.max(0.2, sc);
          ctx2.setLineDash([6, 4]);
          if (effectiveMask.shape === "inset") {
            const halfW = drawW / 2;
            const halfH = drawH / 2;
            const span = Math.max(drawW, drawH) * 0.75;
            ctx2.beginPath();
            if (effectiveMask.top > 0.01) {
              const yLine = -halfH + drawH * effectiveMask.top / 100;
              ctx2.moveTo(-span, yLine);
              ctx2.lineTo(span, yLine);
            }
            if (effectiveMask.bottom > 0.01) {
              const yLine = halfH - drawH * effectiveMask.bottom / 100;
              ctx2.moveTo(-span, yLine);
              ctx2.lineTo(span, yLine);
            }
            if (effectiveMask.left > 0.01) {
              const xLine = -halfW + drawW * effectiveMask.left / 100;
              ctx2.moveTo(xLine, -span);
              ctx2.lineTo(xLine, span);
            }
            if (effectiveMask.right > 0.01) {
              const xLine = halfW - drawW * effectiveMask.right / 100;
              ctx2.moveTo(xLine, -span);
              ctx2.lineTo(xLine, span);
            }
            ctx2.stroke();
          }
          ctx2.restore();
        }
        applyLocalTransform(totalRotRad);
      }
    }
    ctx2.filter = "none";
    if (clip.transitionIn === "flash" && inRaw < 1) {
      ctx2.fillStyle = `rgba(255,255,255,${(1 - inEase) * 0.85})`;
      if (clipFrameStyle && frameRadius > 0) {
        traceRoundedRectPath(ctx2, -drawW / 2, -drawH / 2, drawW, drawH, frameRadius);
        ctx2.fill();
      } else {
        ctx2.fillRect(-drawW / 2, -drawH / 2, drawW, drawH);
      }
    }
    if (clipFrameStyle && clipFrameStyle.borderWidth > 0) {
      const bw = Math.min(clipFrameStyle.borderWidth, drawW, drawH);
      ctx2.save();
      ctx2.strokeStyle = clipFrameStyle.borderColor;
      ctx2.lineWidth = bw;
      traceRoundedRectPath(
        ctx2,
        -drawW / 2 + bw / 2,
        -drawH / 2 + bw / 2,
        drawW - bw,
        drawH - bw,
        Math.max(0, frameRadius - bw / 2)
      );
      ctx2.stroke();
      ctx2.restore();
    }
    if (!isExport && clip.id === selectedClipId) {
      ctx2.strokeStyle = "#38bdf8";
      ctx2.lineWidth = 3 / Math.max(0.2, sc);
      ctx2.setLineDash([10, 6]);
      if (effectiveTextStyle) {
        const repX = Math.max(1, Math.min(12, Math.round(Number(effectiveTextStyle.repeatX ?? 1) || 1)));
        const repY = Math.max(1, Math.min(12, Math.round(Number(effectiveTextStyle.repeatY ?? 1) || 1)));
        const hasMarq = Math.abs(Number(effectiveTextStyle.marqueeSpeed || 0)) >= 0.5;
        if (repX > 1 || repY > 1 || hasMarq) {
          const b = measureStyledTextBounds(ctx2, effectiveTextStyle);
          const boxW = repX > 1 || hasMarq ? stageW * 0.96 : Math.min(stageW * 0.96, b.width + 24);
          const boxH = Math.min(stageH * 0.94, Math.max(80, b.height * repY + 24));
          ctx2.strokeRect(-boxW / 2, -boxH / 2, boxW, boxH);
        } else {
          const b = measureStyledTextBounds(ctx2, effectiveTextStyle);
          const boxW = Math.min(stageW * 0.94, Math.max(120, b.width + 28));
          const boxH = Math.min(stageH * 0.9, Math.max(72, b.height + 24));
          ctx2.strokeRect(-boxW / 2, -boxH / 2, boxW, boxH);
        }
      } else {
        ctx2.strokeRect(-drawW / 2, -drawH / 2, drawW, drawH);
      }
      if (Math.abs(pivotOffX) > 0.1 || Math.abs(pivotOffY) > 0.1) {
        ctx2.setLineDash([]);
        ctx2.strokeStyle = "#facc15";
        ctx2.lineWidth = 2.5 / Math.max(0.2, sc);
        const r = 10 / Math.max(0.2, sc);
        ctx2.beginPath();
        ctx2.moveTo(pivotOffX - r, pivotOffY);
        ctx2.lineTo(pivotOffX + r, pivotOffY);
        ctx2.moveTo(pivotOffX, pivotOffY - r);
        ctx2.lineTo(pivotOffX, pivotOffY + r);
        ctx2.stroke();
      }
    }
    ctx2.restore();
  };
  const rigShadowMeta = /* @__PURE__ */ new Map();
  for (const clip of sortedClips) {
    if (clip.isRig || clip.hidden) continue;
    const sRig = findShadowRig(clip);
    if (!sRig) continue;
    let meta = rigShadowMeta.get(sRig.id);
    if (!meta) {
      const lt = normalizeRigLight(sRig.rigLight);
      meta = { light: lt, usesMask: lt.blendMode === "multiply", groups: /* @__PURE__ */ new Set() };
      rigShadowMeta.set(sRig.id, meta);
    }
    if (clip.receiveShadow === false) meta.usesMask = true;
    const sg = typeof clip.shadowGroup === "string" ? clip.shadowGroup.trim() : "";
    if (sg) {
      meta.usesMask = true;
      meta.groups.add(sg);
    }
  }
  let activeShadowMeta = null;
  const boundsOrFull = (cw, ch) => lastDrawBounds === null ? { x: 0, y: 0, w: cw, h: ch } : lastDrawBounds || null;
  const shadowK = shadowQuality === "lite" ? 0.5 : 1;
  let sset = null;
  const toS = (r) => !r ? null : shadowK === 1 ? r : srRect(r.x * shadowK, r.y * shadowK, (r.x + r.w) * shadowK, (r.y + r.h) * shadowK, sset.w, sset.h);
  const fromS = (r, cw, ch) => !r ? null : shadowK === 1 ? r : srRect(r.x / shadowK, r.y / shadowK, (r.x + r.w) / shadowK, (r.y + r.h) / shadowK, cw, ch);
  const drawToS = (c, src, r) => {
    if (!r) return;
    if (shadowK === 1) c.drawImage(src, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
    else c.drawImage(src, r.x, r.y, r.w, r.h, r.x * shadowK, r.y * shadowK, r.w * shadowK, r.h * shadowK);
  };
  const drawFromS = (c, src, rs) => {
    if (!rs) return;
    if (shadowK === 1) c.drawImage(src, rs.x, rs.y, rs.w, rs.h, rs.x, rs.y, rs.w, rs.h);
    else c.drawImage(src, rs.x, rs.y, rs.w, rs.h, rs.x / shadowK, rs.y / shadowK, rs.w / shadowK, rs.h / shadowK);
  };
  const needMaskAfter = new Array(sortedClips.length).fill(false);
  {
    let runRig;
    let later = false;
    for (let i = sortedClips.length - 1; i >= 0; i--) {
      const c = sortedClips[i];
      const r = findShadowRig(c);
      if (r !== runRig) {
        runRig = r;
        later = false;
      }
      needMaskAfter[i] = later;
      if (r && c.castShadow && !c.isRig && !c.hidden) later = true;
    }
  }
  let profT = renderProfile.on ? profNow() : 0;
  let profKind = null;
  const profClose = () => {
    if (!renderProfile.on || !profKind) return;
    const n = profNow();
    const dt = n - profT;
    const M = renderProfile.ms;
    if (profKind === "cast") {
      M.castBody += profBodyMs;
      M.castShadow += Math.max(0, dt - profBodyMs);
      renderProfile.casters += 1;
    } else M[profKind] += dt;
    profT = n;
    profKind = null;
    profBodyMs = 0;
  };
  for (let ci = 0; ci < sortedClips.length; ci++) {
    const clip = sortedClips[ci];
    const shadowRig = findShadowRig(clip);
    if (renderProfile.on) {
      profClose();
      profT = profNow();
      profKind = shadowRig ? clip.castShadow && !clip.isRig && !clip.hidden ? "cast" : "rigBody" : "plain";
    }
    if (shadowRig !== activeShadowRig) {
      flushShadowLayer();
      activeShadowMeta = null;
      if (shadowRig) {
        const cw = mainCtx.canvas.width;
        const ch = mainCtx.canvas.height;
        shadowLayer = getShadowLayerSet(cw, ch);
        sset = shadowK === 1 ? shadowLayer : getShadowLayerSet(Math.max(1, Math.ceil(cw * shadowK)), Math.max(1, Math.ceil(ch * shadowK)));
        srClear(shadowLayer, "layer", shadowLayer.layerCtx, shadowBaseT);
        activeShadowRig = shadowRig;
        activeShadowMeta = rigShadowMeta.get(shadowRig.id) || {
          light: normalizeRigLight(shadowRig.rigLight),
          usesMask: false,
          groups: /* @__PURE__ */ new Set()
        };
        if (activeShadowMeta.usesMask) {
          srClear(sset, "recvMask", sset.recvMaskCtx, null);
          for (const gName of activeShadowMeta.groups) {
            const gm = getShadowGroupMask(sset, gName);
            srResetCtx(gm.ctx);
            if (gm.dirty) gm.ctx.clearRect(gm.dirty.x, gm.dirty.y, gm.dirty.w, gm.dirty.h);
            gm.dirty = null;
          }
        }
        ctx2 = shadowLayer.layerCtx;
      }
    }
    if (shadowRig && activeShadowMeta?.usesMask && !clip.isRig && !clip.hidden) {
      const cw = mainCtx.canvas.width;
      const ch = mainCtx.canvas.height;
      const sx = shadowSX;
      const sy = shadowSY;
      const light = activeShadowMeta.light;
      const cg = typeof clip.shadowGroup === "string" ? clip.shadowGroup.trim() : "";
      const D = shadowLayer.dirty;
      const DS = sset.dirty;
      srClear(shadowLayer, "part", shadowLayer.partCtx, shadowBaseT);
      ctx2 = shadowLayer.partCtx;
      drawClipBody(clip);
      const pr = boundsOrFull(cw, ch);
      D.part = pr;
      if (!pr) {
        ctx2 = shadowLayer.layerCtx;
        continue;
      }
      const prS = toS(pr);
      const lctx = shadowLayer.layerCtx;
      lctx.save();
      lctx.setTransform(1, 0, 0, 1, 0, 0);
      if (clip.castShadow && prS) {
        const rad = light.angle * Math.PI / 180;
        const dx = -Math.sin(rad) * light.distance * sx;
        const dy = Math.cos(rad) * light.distance * sy;
        const blurPx = light.blur > 0.05 ? light.blur * Math.max(sx, sy) : 0;
        const blurPad = blurPx > 0 ? Math.ceil(blurPx * 3) + 2 : 1;
        const sr = srExpand(srRect(pr.x + dx, pr.y + dy, pr.x + pr.w + dx, pr.y + pr.h + dy, cw, ch), blurPad, blurPad, cw, ch);
        const srS = toS(sr);
        const tctx = sset.tintCtx;
        srClear(sset, "tint", tctx);
        drawToS(tctx, shadowLayer.part, pr);
        srClipped(tctx, prS, () => {
          tctx.globalCompositeOperation = "source-in";
          tctx.fillStyle = light.color;
          tctx.fillRect(prS.x, prS.y, prS.w, prS.h);
        });
        tctx.globalCompositeOperation = "source-over";
        DS.tint = prS;
        const bctx = sset.blurBufCtx;
        srClear(sset, "blurBuf", bctx);
        srClipped(bctx, srS, () => {
          bctx.globalAlpha = light.opacity;
          blurShadowDraw(bctx, sset.tint, prS, dx * shadowK, dy * shadowK, blurPx * shadowK);
        });
        bctx.filter = "none";
        bctx.globalAlpha = 1;
        DS.blurBuf = srS;
        const sctx = sset.shadowBufCtx;
        srClear(sset, "shadowBuf", sctx);
        srDraw(sctx, sset.blurBuf, srS);
        srClipped(sctx, srS, () => {
          sctx.globalCompositeOperation = "destination-in";
          srDraw(sctx, sset.recvMask, srS);
        });
        if (cg && activeShadowMeta.groups.has(cg)) {
          const gm = getShadowGroupMask(sset, cg);
          sctx.globalCompositeOperation = "destination-out";
          srDraw(sctx, gm.canvas, srS);
        }
        sctx.globalCompositeOperation = "source-over";
        DS.shadowBuf = srS;
        const outR = shadowK === 1 ? sr : fromS(srS, cw, ch);
        lctx.globalAlpha = 1;
        lctx.filter = "none";
        if (light.blendMode === "multiply") {
          const mctx = shadowLayer.blendBufCtx;
          srClear(shadowLayer, "blendBuf", mctx);
          srDraw(mctx, shadowLayer.layer, outR);
          mctx.globalCompositeOperation = "multiply";
          drawFromS(mctx, sset.shadowBuf, srS);
          mctx.globalCompositeOperation = "source-over";
          D.blendBuf = outR;
          lctx.globalCompositeOperation = "source-atop";
          srDraw(lctx, shadowLayer.blendBuf, outR);
        } else {
          lctx.globalCompositeOperation = "source-atop";
          drawFromS(lctx, sset.shadowBuf, srS);
        }
      }
      lctx.filter = "none";
      lctx.globalAlpha = 1;
      lctx.globalCompositeOperation = fastMode ? "source-over" : clip.blendMode || "source-over";
      srDraw(lctx, shadowLayer.part, pr);
      lctx.restore();
      D.layer = srUnion(D.layer, pr);
      if (needMaskAfter[ci] && prS) {
        const rctx = sset.recvMaskCtx;
        srResetCtx(rctx);
        rctx.globalCompositeOperation = clip.receiveShadow === false ? "destination-out" : "source-over";
        drawToS(rctx, shadowLayer.part, pr);
        if (clip.receiveShadow !== false) DS.recvMask = srUnion(DS.recvMask, prS);
        for (const gName of activeShadowMeta.groups) {
          const gm = getShadowGroupMask(sset, gName);
          srResetCtx(gm.ctx);
          gm.ctx.globalCompositeOperation = cg === gName ? "source-over" : "destination-out";
          drawToS(gm.ctx, shadowLayer.part, pr);
          if (cg === gName) gm.dirty = srUnion(gm.dirty, prS);
        }
      }
      ctx2 = lctx;
      continue;
    }
    if (shadowRig && clip.castShadow && !clip.isRig && !clip.hidden) {
      const cw = mainCtx.canvas.width;
      const ch = mainCtx.canvas.height;
      const sx = shadowSX;
      const sy = shadowSY;
      const D = shadowLayer.dirty;
      srClear(shadowLayer, "part", shadowLayer.partCtx, shadowBaseT);
      ctx2 = shadowLayer.partCtx;
      drawClipBody(clip);
      const pr = boundsOrFull(cw, ch);
      D.part = pr;
      if (!pr) {
        ctx2 = shadowLayer.layerCtx;
        continue;
      }
      const light = normalizeRigLight(shadowRig.rigLight);
      const rad = light.angle * Math.PI / 180;
      const dx = -Math.sin(rad) * light.distance * sx;
      const dy = Math.cos(rad) * light.distance * sy;
      const blurPx = light.blur > 0.05 ? light.blur * Math.max(sx, sy) : 0;
      const blurPad = blurPx > 0 ? Math.ceil(blurPx * 3) + 2 : 1;
      const sr = srExpand(srRect(pr.x + dx, pr.y + dy, pr.x + pr.w + dx, pr.y + pr.h + dy, cw, ch), blurPad, blurPad, cw, ch);
      const prS = toS(pr);
      const tctx = sset.tintCtx;
      srClear(sset, "tint", tctx);
      drawToS(tctx, shadowLayer.part, pr);
      srClipped(tctx, prS, () => {
        tctx.globalCompositeOperation = "source-in";
        tctx.fillStyle = light.color;
        tctx.fillRect(prS.x, prS.y, prS.w, prS.h);
      });
      tctx.globalCompositeOperation = "source-over";
      sset.dirty.tint = prS;
      const lctx = shadowLayer.layerCtx;
      lctx.save();
      lctx.setTransform(1, 0, 0, 1, 0, 0);
      if (shadowK === 1) {
        srClipped(lctx, sr, () => {
          lctx.globalCompositeOperation = "source-atop";
          lctx.globalAlpha = light.opacity;
          blurShadowDraw(lctx, shadowLayer.tint, pr, dx, dy, blurPx);
        });
      } else if (prS) {
        const srS = toS(sr);
        const bctx = sset.blurBufCtx;
        srClear(sset, "blurBuf", bctx);
        srClipped(bctx, srS, () => {
          blurShadowDraw(bctx, sset.tint, prS, dx * shadowK, dy * shadowK, blurPx * shadowK);
        });
        bctx.filter = "none";
        sset.dirty.blurBuf = srS;
        lctx.globalCompositeOperation = "source-atop";
        lctx.globalAlpha = light.opacity;
        drawFromS(lctx, sset.blurBuf, srS);
      }
      lctx.filter = "none";
      lctx.globalAlpha = 1;
      lctx.globalCompositeOperation = "source-over";
      srDraw(lctx, shadowLayer.part, pr);
      lctx.restore();
      D.layer = srUnion(D.layer, pr);
      ctx2 = lctx;
      continue;
    }
    drawClipBody(clip);
    if (shadowRig && shadowLayer && ctx2 === shadowLayer.layerCtx) {
      const cw = mainCtx.canvas.width;
      const ch = mainCtx.canvas.height;
      shadowLayer.dirty.layer = srUnion(shadowLayer.dirty.layer, boundsOrFull(cw, ch));
    }
  }
  profClose();
  flushShadowLayer();
  if (!isExport) {
    const sel = clips.find((c) => c.id === selectedClipId);
    if (sel && sel.keyframes && sel.keyframes.length >= 2) {
      const kfs = [...sel.keyframes].sort((a, b) => a.time - b.time);
      ctx2.save();
      ctx2.strokeStyle = "rgba(56, 189, 248, 0.85)";
      ctx2.lineWidth = 3;
      ctx2.setLineDash([8, 6]);
      ctx2.beginPath();
      kfs.forEach((kf, idx) => {
        const px = stageW / 2 + kf.x;
        const py = stageH / 2 + kf.y;
        if (idx === 0) ctx2.moveTo(px, py);
        else ctx2.lineTo(px, py);
      });
      ctx2.stroke();
      ctx2.setLineDash([]);
      kfs.forEach((kf) => {
        const px = stageW / 2 + kf.x;
        const py = stageH / 2 + kf.y;
        ctx2.save();
        ctx2.translate(px, py);
        ctx2.rotate(Math.PI / 4);
        ctx2.fillStyle = "#0ea5e9";
        ctx2.strokeStyle = "#ffffff";
        ctx2.lineWidth = 2;
        ctx2.fillRect(-7, -7, 14, 14);
        ctx2.strokeRect(-7, -7, 14, 14);
        ctx2.restore();
      });
      ctx2.restore();
    }
    if (snapGuides?.x) {
      ctx2.save();
      ctx2.strokeStyle = "#22d3ee";
      ctx2.lineWidth = 2;
      ctx2.beginPath();
      ctx2.moveTo(stageW / 2, 0);
      ctx2.lineTo(stageW / 2, stageH);
      ctx2.stroke();
      ctx2.restore();
    }
    if (snapGuides?.y) {
      ctx2.save();
      ctx2.strokeStyle = "#22d3ee";
      ctx2.lineWidth = 2;
      ctx2.beginPath();
      ctx2.moveTo(0, stageH / 2);
      ctx2.lineTo(stageW, stageH / 2);
      ctx2.stroke();
      ctx2.restore();
    }
  }
  if (showSafeZone) {
    ctx2.save();
    ctx2.strokeStyle = "rgba(251, 191, 36, 0.55)";
    ctx2.lineWidth = 2;
    ctx2.setLineDash([8, 6]);
    ctx2.strokeRect(36, 140, stageW - 140, stageH - 390);
    ctx2.fillStyle = "rgba(251, 191, 36, 0.75)";
    ctx2.font = "bold 18px sans-serif";
    ctx2.fillText("SNS SAFE ZONE", 48, 168);
    ctx2.restore();
  }
  ctx2.restore();
}

// src/exportRenderWorker.js
var st = null;
var canvas = null;
var ctx = null;
function rehydrateDeck(deck, keyedAssetIds) {
  const out = {};
  for (const [id, a] of Object.entries(deck || {})) {
    const asset = { ...a };
    if (keyedAssetIds.has(id)) {
      const toCanvas = (bmp) => {
        if (!bmp || typeof bmp.width !== "number") return bmp;
        const c = new OffscreenCanvas(bmp.width, bmp.height);
        c.getContext("2d").drawImage(bmp, 0, 0);
        return c;
      };
      if (asset.canvas) asset.canvas = toCanvas(asset.canvas);
      if (Array.isArray(asset.frames)) asset.frames = asset.frames.map(toCanvas);
    }
    out[id] = asset;
  }
  return out;
}
self.onmessage = (e) => {
  const m = e.data || {};
  if (m.type === "init") {
    try {
      if (m.stageWidth && m.stageHeight) {
        setStageSize({ width: m.stageWidth, height: m.stageHeight });
      }
      st = {
        clips: m.clips,
        deckMap: rehydrateDeck(m.deck, new Set(m.keyedAssetIds || [])),
        width: m.width,
        height: m.height,
        mutedLanes: m.mutedLanes,
        soloLanes: m.soloLanes,
        soloGroupIds: m.soloGroupIds,
        bgConfig: m.bgConfig
      };
      canvas = new OffscreenCanvas(m.width, m.height);
      ctx = canvas.getContext("2d", { alpha: false });
      self.postMessage({ type: "ready" });
    } catch (err) {
      self.postMessage({ type: "initError", message: String(err?.message || err) });
    }
    return;
  }
  if (m.type === "render") {
    try {
      renderStageFrame({
        ctx,
        width: st.width,
        height: st.height,
        currentTime: m.t,
        clips: st.clips,
        deckMap: st.deckMap,
        mutedLanes: st.mutedLanes,
        soloLanes: st.soloLanes,
        soloGroupIds: st.soloGroupIds,
        selectedClipId: null,
        snapGuides: null,
        showSafeZone: false,
        bgConfig: st.bgConfig,
        audioLevel: m.energy,
        vocalAudioLevel: m.vocal,
        isExport: true
      });
      const bmp = canvas.transferToImageBitmap();
      self.postMessage({ type: "frame", i: m.i, bmp }, [bmp]);
    } catch (err) {
      self.postMessage({ type: "error", i: m.i, message: String(err?.message || err) });
    }
  }
};
