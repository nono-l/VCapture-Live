/**
 * midiMain.js — v8.0.0: Nocturne MIDI Player 同梱の中核モジュール。
 *
 * 役割:
 *  - SMF (.mid) のパース (nocturneCore の readMidi) と曲モデルの保持
 *  - SF2 バンク (TimGM6mb.sf2 等、GPL v2) の解決と PCM ベイク
 *    (v8.1.1〜: バンクは端末内登録が最優先。midiBankStore.js を参照)
 *    (OfflineAudioContext へ本家 Engine.play を時刻指定スケジューラとして移植。
 *     ベイク結果は通常の AudioBuffer として既存の全体バッファ経路へ渡る)
 *  - MIDI ステージ素材 (デッキ素材) の生成と、ステージ描画キャンバスの管理
 *    (描画は本家 stage() の draw(t) — 時刻の純粋関数)
 *
 * パート設定 (audio.midi / asset.midiSettings) は
 *   { groups: [{ volume: 0..1.5, muted: bool } × 8], ahead: 秒 }
 * の形で正規化され、メイン音源とそのミラー素材では「同じオブジェクト」を
 * 共有する (映像側のミュート表示とベイク音量が常時連動する)。
 */
import { createNocturneCore } from './nocturneCore.js?ver=8.1.1';
import {
  DEVICE_FILE_KEYS,
  deleteDeviceFile,
  getDeviceFile,
  getDeviceFileMeta,
  putDeviceFile,
} from './midiBankStore.js?ver=8.1.1';

let coreSingleton = null;
export function getNocturneCore() {
  if (!coreSingleton) coreSingleton = createNocturneCore();
  return coreSingleton;
}

export const MIDI_GROUP_COUNT = 8;

/** パート (グループ) の表示名 — 本家プレイヤーの labels そのまま。 */
export function midiGroupLabels() {
  return getNocturneCore().labels;
}
export const MIDI_STAGE_WIDTH = 1920;
export const MIDI_STAGE_HEIGHT = 1080;

// ---------------------------------------------------------------------------
// CRC-32 (ZIP / 既存 determineByteIdentity と同じ物差し)
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32Bytes(u8) {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ---------------------------------------------------------------------------
// パート設定の正規化とベイク失効キー
// ---------------------------------------------------------------------------
const clampNum = (v, lo, hi, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback;
};

export function normalizeMidiSettings(raw) {
  const groups = [];
  for (let i = 0; i < MIDI_GROUP_COUNT; i++) {
    const g = raw?.groups?.[i];
    groups.push({
      volume: clampNum(g?.volume, 0, 1.5, 1),
      muted: Boolean(g?.muted),
    });
  }
  return {
    groups,
    ahead: clampNum(raw?.ahead, 0.5, 6, 2.04),
  };
}

export function isDefaultMidiSettings(settings) {
  const s = normalizeMidiSettings(settings);
  return s.ahead === 2.04 && s.groups.every((g) => g.volume === 1 && !g.muted);
}

/** ベイク結果の失効キー要素 (ahead は音に影響しないので含めない)。 */
export function midiSettingsSignature(settings) {
  const s = normalizeMidiSettings(settings);
  return s.groups.map((g) => `${g.muted ? 0 : 1}:${Math.round(g.volume * 200)}`).join('|');
}

export function midiBakeKey(bytesCrc, settings) {
  return `midi-bake:${(bytesCrc >>> 0).toString(16)}:${midiSettingsSignature(settings)}`;
}

/** ステージ描画側のミュート配列 (本家 draw の mutedGroups 形式)。 */
export function midiMutedGroups(settings) {
  const s = normalizeMidiSettings(settings);
  return s.groups.map((g) => g.muted || g.volume <= 0);
}

// ---------------------------------------------------------------------------
// SMF パース
// ---------------------------------------------------------------------------
export function parseMidiSong(arrayBuffer, filename = 'song.mid') {
  return getNocturneCore().readMidi(arrayBuffer, filename);
}

export function isMidiFileName(name) {
  return /\.(mid|midi)$/i.test(String(name || ''));
}

// ---------------------------------------------------------------------------
// SF2 バンクと背景画の解決 (v8.1.1: 端末内登録方式)
// ---------------------------------------------------------------------------
// v8.1.0 まではプラグイン同梱の assets/nocturne/ を fetch していたが、
// 実サーバーへ同梱フォルダが展開されず 404 になり MIDI が鳴らなかった。
// v8.1.1 からは「ユーザーが一度 .sf2 を選んだら端末内 (IndexedDB) に
// 保持し、それを使う」方式に移行する (midiBankStore.js)。
// 解決の優先順位は「端末内コピー → サーバー fetch (従来経路の
// フォールバック)」。バンク登録は端末ローカルの状態であり、
// プロジェクトには含まれない。
let bankPromise = null;
let bankOverride = null; // テスト用: readBank 済みバンクを直接差す
let parsedBank = null; // 解決済みのパース結果 (端末・サーバーのどちらか)
let parsedBankSource = null; // 'device' | 'server'

export function setMidiBankForTest(bank) {
  bankOverride = bank || null;
}

/** SF2 の署名 (RIFF + sfbk) を持つか。 */
export function isSf2ArrayBuffer(buf) {
  if (!buf || typeof buf.byteLength !== 'number' || buf.byteLength < 12) return false;
  const u8 = new Uint8Array(buf, 0, 12);
  const tag = (off) => String.fromCharCode(u8[off], u8[off + 1], u8[off + 2], u8[off + 3]);
  return tag(0) === 'RIFF' && tag(8) === 'sfbk';
}

/**
 * SF2 バイト列を検証してパースする。本物でなければ理由つきの例外。
 * 登録時の検証と、端末内コピーの読み出し時の検証を兼ねる。
 */
export function parseSf2Bank(arrayBuffer) {
  if (!isSf2ArrayBuffer(arrayBuffer)) {
    throw new Error(
      'SF2ファイルではありません（RIFF/sfbk の署名がありません）。MIDI音源バンクには .sf2 ファイル（例: TimGM6mb.sf2）を選んでください'
    );
  }
  let bank;
  try {
    bank = getNocturneCore().readBank(arrayBuffer);
  } catch (e) {
    throw new Error(`SF2ファイルを解析できませんでした: ${e?.message || e}`);
  }
  if (!bank || !bank.presets || bank.presets.size === 0) {
    throw new Error('SF2ファイルに音色（プリセット）が含まれていません');
  }
  return bank;
}

export async function loadMidiBank() {
  if (bankOverride) return bankOverride;
  if (parsedBank) return parsedBank;
  if (!bankPromise) {
    const p = (async () => {
      // 1) 端末内コピー (最優先)。
      const stored = await getDeviceFile(DEVICE_FILE_KEYS.MIDI_BANK);
      if (stored?.blob) {
        try {
          const data = await stored.blob.arrayBuffer();
          const bank = parseSf2Bank(data);
          parsedBank = bank;
          parsedBankSource = 'device';
          return bank;
        } catch (_) {
          // 端末内コピーが壊れている場合はサーバー取得へ落とす。
        }
      }
      // 2) サーバー fetch (従来経路のフォールバック)。
      let fetchError = null;
      try {
        const url = new URL('../nocturne/TimGM6mb.sf2', import.meta.url);
        const res = await fetch(url);
        if (!res.ok) throw new Error(`サウンドフォントの読み込みに失敗しました (${res.status})`);
        const data = await res.arrayBuffer();
        const bank = parseSf2Bank(data);
        parsedBank = bank;
        parsedBankSource = 'server';
        return bank;
      } catch (e) {
        fetchError = e;
      }
      const err = new Error(
        `MIDI音源バンクが未登録で、サーバーからも取得できませんでした${fetchError ? `（${fetchError.message}）` : ''}。設定の「MIDI音源バンク」から .sf2 ファイルを登録してください`
      );
      err.code = 'MIDI_BANK_MISSING';
      throw err;
    })();
    bankPromise = p;
    // v8.1.0 (v8.0.2 と同じ堅牢化): 取得失敗を恒久キャッシュしない。
    // 失敗した promise は破棄し、次回の呼び出しで再取得する。実サーバーで
    // assets/nocturne/ が 404 だった際、失敗が固定されてページ再読み込み
    // までベイク不能になった実測を受けたもの。
    p.catch(() => {
      if (bankPromise === p) bankPromise = null;
    });
  }
  return bankPromise;
}

// ---------------------------------------------------------------------------
// バンク登録の管理 (設定画面から使う)
// ---------------------------------------------------------------------------
export async function getMidiBankStatus() {
  const meta = await getDeviceFileMeta(DEVICE_FILE_KEYS.MIDI_BANK);
  return {
    registered: Boolean(meta),
    name: meta?.name || null,
    size: meta?.size || 0,
    registeredAt: meta?.registeredAt || 0,
    source: parsedBankSource,
  };
}

/** .sf2 ファイルを検証して端末内に登録する。検証 NG は理由つき例外。 */
export async function registerMidiBank(blob, name) {
  const data = await blob.arrayBuffer();
  const bank = parseSf2Bank(data);
  await putDeviceFile(DEVICE_FILE_KEYS.MIDI_BANK, blob, name || 'soundfont.sf2');
  parsedBank = bank;
  parsedBankSource = 'device';
  bankPromise = null;
  return getMidiBankStatus();
}

export async function removeMidiBank() {
  await deleteDeviceFile(DEVICE_FILE_KEYS.MIDI_BANK);
  parsedBank = null;
  parsedBankSource = null;
  bankPromise = null;
}

// ---------------------------------------------------------------------------
// MIDI ステージ背景画 (端末内登録。無ければ背景なしで成立する)
// ---------------------------------------------------------------------------
// 背景画は装飾であり、ベイク (音) には関与しない。同梱を外した v8.1.1
// では、バンクと同じ端末内登録に乗せる。未登録・読み込み前・消失時は
// 背景なし (stage 側は img.width=0 で背景描画を省き、暗色の地と手続き的
// な星空で成立する) に倒す。登録・削除・読み込み完了のたびに
// nightBgRevision を進め、ステージ描画キャッシュ (renderMidiStageCanvas
// の bgKey) を失効させて次フレームから差し替える。
const EMPTY_BG = { width: 0, height: 0 };
let nightImage = null;
let nightBgRevision = 0;
let nightBgLoadState = 'idle'; // idle | loading | ready | absent | error
let nightBgLoadPromise = null;
let imageDecoderOverride = null; // テスト用

export function setMidiImageDecoderForTest(fn) {
  imageDecoderOverride = typeof fn === 'function' ? fn : null;
}

export function getNightBgRevision() {
  return nightBgRevision;
}

async function decodeImageBlob(blob) {
  if (imageDecoderOverride) return imageDecoderOverride(blob);
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob);
    } catch (_) {}
  }
  if (typeof Image !== 'undefined' && typeof URL !== 'undefined' && URL.createObjectURL) {
    const url = URL.createObjectURL(blob);
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('画像を読み込めませんでした'));
      img.src = url;
    });
  }
  throw new Error('画像を読み込めない環境です');
}

/** 背景画の読み込みを開始し、読み込めたら返す (無ければ null)。 */
export async function ensureNightBackground() {
  if (nightBgLoadState === 'ready') return nightImage;
  if (nightBgLoadState === 'absent') return null;
  if (nightBgLoadPromise) return nightBgLoadPromise;
  nightBgLoadState = 'loading';
  nightBgLoadPromise = (async () => {
    try {
      const stored = await getDeviceFile(DEVICE_FILE_KEYS.MIDI_STAGE_BG);
      if (!stored?.blob) {
        nightBgLoadState = 'absent';
        return null;
      }
      nightImage = await decodeImageBlob(stored.blob);
      nightBgLoadState = 'ready';
      nightBgRevision++;
      return nightImage;
    } catch (_) {
      // 壊れている・消えた場合は背景なしに倒す (次回は再試行する)。
      nightBgLoadState = 'idle';
      return null;
    } finally {
      nightBgLoadPromise = null;
    }
  })();
  return nightBgLoadPromise;
}

export function getNightImage() {
  if (nightBgLoadState === 'idle') void ensureNightBackground();
  return nightImage && nightImage.width ? nightImage : EMPTY_BG;
}

export async function getMidiStageBgStatus() {
  const meta = await getDeviceFileMeta(DEVICE_FILE_KEYS.MIDI_STAGE_BG);
  return {
    registered: Boolean(meta),
    name: meta?.name || null,
    size: meta?.size || 0,
    registeredAt: meta?.registeredAt || 0,
  };
}

/** 背景画を検証 (デコード可否) して端末内に登録する。 */
export async function registerMidiStageBackground(blob, name) {
  let img = null;
  try {
    img = await decodeImageBlob(blob);
  } catch (_) {
    img = null;
  }
  if (!img || !img.width || !img.height) {
    throw new Error('画像ファイルとして読み込めませんでした');
  }
  await putDeviceFile(DEVICE_FILE_KEYS.MIDI_STAGE_BG, blob, name || 'background.png');
  nightImage = img;
  nightBgLoadState = 'ready';
  nightBgRevision++;
  return getMidiStageBgStatus();
}

export async function removeMidiStageBackground() {
  await deleteDeviceFile(DEVICE_FILE_KEYS.MIDI_STAGE_BG);
  nightImage = null;
  nightBgLoadState = 'absent';
  nightBgRevision++;
}

// ---------------------------------------------------------------------------
// PCM ベイク: 本家 Engine.play (sound.js) の時刻指定スケジューラ移植。
// 本家は realtime の AudioContext + 28ms ポンプだが、play(n, when) 自体は
// 「when へ向けて全パラメータを時刻指定で並べる」形なので、speed=1 /
// head=0 / zero=0 と置けば OfflineAudioContext へそのまま写せる。
// 声数上限 (192) の数え方だけ、リアルタイムの「鳴っている声」から
// 「予約済みでまだ終わっていない声」へ読み替えている (設計書 §A.3)。
// ---------------------------------------------------------------------------
export async function bakeMidiSong(song, settings, opts = {}) {
  const core = getNocturneCore();
  const { upper, lastAt, clamp } = core;
  const bank = opts.bank || (await loadMidiBank());
  const sampleRate = opts.sampleRate || 48000;
  const OAC =
    opts.OfflineAudioContextImpl ||
    (typeof window !== 'undefined' ? window.OfflineAudioContext || window.webkitOfflineAudioContext : null);
  if (!OAC) throw new Error('OfflineAudioContext が使えない環境です');
  const norm = normalizeMidiSettings(settings);
  // 末尾のリリースが切れないよう少しだけ余分に描く (プロジェクト尺は song.duration のまま)。
  const renderSec = Math.max(0.6, Number(song.duration) || 0) + 1.0;
  const ctx = new OAC(2, Math.ceil(renderSec * sampleRate), sampleRate);
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -15;
  comp.ratio.value = 5;
  comp.knee.value = 12;
  const master = ctx.createGain();
  comp.connect(master);
  master.connect(ctx.destination);
  const bus = ctx.createGain();
  bus.connect(comp);
  const mix = norm.groups.map((g) => {
    const node = ctx.createGain();
    node.gain.value = g.muted ? 0 : g.volume;
    node.connect(bus);
    return node;
  });

  const voices = []; // { src, startAt, stopAt }
  const playNote = (n) => {
    const when = n.t;
    const a = ctx;
    const c = song.channels[n.ch];
    const perc = n.ch === 9;
    const list = perc ? bank.presets.get(16384 + n.p) || bank.presets.get(16384) : bank.presets.get(n.p);
    if (!list) return;
    const st = Math.max(0, when);
    let len = Math.max(0.03, n.end - when);
    function auto(param, seq, func) {
      param.setValueAtTime(func(lastAt(seq, when).v), st);
      for (let i = upper(seq, when); i < seq.length && seq[i].t < n.end; i++)
        param.setValueAtTime(func(seq[i].v), seq[i].t);
    }
    for (const z of list) {
      if (n.k < z.lo || n.k > z.hi) continue;
      // 声数上限: 予約済みで未終了の声が 192 に達したら最古を st で打ち切る。
      let live = 0;
      let oldest = null;
      for (const v of voices) {
        if (v.stopAt > st) {
          live++;
          if (!oldest || v.startAt < oldest.startAt) oldest = v;
        }
      }
      if (live >= 192 && oldest) {
        try { oldest.src.stop(st); } catch (_) {}
        oldest.stopAt = st;
      }
      const src = a.createBufferSource();
      const g = z.g;
      src.buffer = bank.buffer(a, z);
      const cents = (n.k - z.root) * (g[56] ?? 100) + z.fine;
      src.playbackRate.value = 2 ** (cents / 1200);
      auto(src.detune, c.bend, (v) => v);
      if ((g[54] & 1) && z.le > z.ls) {
        src.loop = true;
        src.loopStart = z.ls / z.rate;
        src.loopEnd = z.le / z.rate;
      }
      const env = a.createGain();
      const pan = a.createStereoPanner();
      const vol = a.createGain();
      const expr = a.createGain();
      auto(pan.pan, c.pan, (v) => clamp((v - 64) / 64 + (g[17] || 0) / 500, -1, 1));
      auto(vol.gain, c.gain, (v) => (v / 127) ** 1.65);
      auto(expr.gain, c.expr, (v) => v / 127);
      src.connect(env);
      env.connect(vol);
      vol.connect(expr);
      expr.connect(pan);
      pan.connect(mix[n.group]);
      const tc = (i, f) => (g[i] != null ? 2 ** (g[i] / 1200) : f);
      const level = 0.55 * (n.v / 127) ** 1.65 * 10 ** (-(g[48] || 0) / 350);
      const att = Math.min(len * 0.75, clamp(tc(34, 0.002), 0.002, 0.32));
      const hold = Math.min(len, att + tc(35, 0));
      const dec = tc(36, 1);
      const rel = clamp(tc(38, 0.14), 0.035, 1.6);
      if (perc) len = Math.max(len, src.loop ? 0.22 : Math.min(3, src.buffer.duration / src.playbackRate.value));
      const drop = Math.min((g[37] || 0) / 200, (4.8 * (len - hold)) / Math.max(0.01, dec));
      const tail = level * 10 ** -drop;
      const dt = Math.min(len - hold, ((g[37] || 0) * dec) / 960);
      const v = env.gain;
      v.setValueAtTime(0, st);
      v.linearRampToValueAtTime(level, st + att);
      v.setValueAtTime(level, st + hold);
      if (dt > 0) v.exponentialRampToValueAtTime(tail, st + hold + dt);
      v.setValueAtTime(tail, st + len);
      v.exponentialRampToValueAtTime(Math.max(0.00000001, tail * 0.001), st + len + rel);
      src.start(st);
      src.stop(st + len + rel + 0.02);
      voices.push({ src, startAt: st, stopAt: st + len + rel + 0.02 });
    }
  };
  for (const n of song.notes) playNote(n);
  return ctx.startRendering();
}

// ---------------------------------------------------------------------------
// メイン音源 (MIDI) の audioData ファクトリ
// ---------------------------------------------------------------------------
export function createMidiMainAudioData({ file = null, name = 'song.mid', bytes, song, settings } = {}) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || 0);
  const norm = normalizeMidiSettings(settings);
  return {
    name,
    file,
    kind: 'midi',
    isMidi: true,
    duration: Math.max(0.05, Number(song?.duration) || 0),
    audioBuffer: null,
    sourceAudioBuffer: null,
    // 波形はベイク後に実測へ差し替わる (audio.js の ensureMainAudioBuffer)。
    // それまでは遅延登録音源と同じ平坦な仮波形を置く。
    peaks: Array.from(
      { length: Math.max(720, Math.min(28800, Math.ceil((Number(song?.duration) || 0) * 4))) },
      () => 0.05
    ),
    midiBytes: u8,
    midiSong: song || null,
    midiSettings: norm,
    midiBytesCrc: crc32Bytes(u8),
    _midiBakeKey: '',
    initialTempo: song?.tempo?.length > 1 ? song.tempo[1].v : song?.tempo?.[0]?.v || 120,
  };
}

// ---------------------------------------------------------------------------
// MIDI ステージ素材 (デッキ素材) とステージ描画
// ---------------------------------------------------------------------------
function makeStageThumbnail(asset) {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 270;
    const draw = getNocturneCore().stage(canvas, EMPTY_BG, asset.midiSong);
    draw(Math.min(6, (asset.duration || 10) / 4), 1, midiMutedGroups(asset.midiSettings), asset.midiSettings.ahead);
    return canvas;
  } catch (_) {
    return null;
  }
}

export function createMidiStageAsset({ id, name, bytes, song, settings, isMainMirror = false } = {}) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || 0);
  const asset = {
    id,
    name: name || song?.title || 'MIDIステージ',
    mediaType: 'midi',
    isMidi: true,
    isAudio: false,
    isVideo: false,
    midiBytes: u8,
    midiSong: song || null,
    midiSettings: normalizeMidiSettings(settings),
    midiBg: 'night',
    isMainMidiMirror: Boolean(isMainMirror),
    duration: Math.max(0.05, Number(song?.duration) || 0),
    logicalWidth: MIDI_STAGE_WIDTH,
    logicalHeight: MIDI_STAGE_HEIGHT,
    canvas: null,
    thumbUrl: null,
    _stageCanvas: null,
    _stageDraw: null,
    _stageBgKey: '',
  };
  asset.canvas = makeStageThumbnail(asset);
  if (asset.canvas) {
    try { asset.thumbUrl = asset.canvas.toDataURL('image/png'); } catch (_) {}
  }
  return asset;
}

/**
 * ステージをオフスクリーン (1920×1080) に描いて返す。
 * 描画は本家 draw(t) の純粋関数呼び出しのみで、蓄積状態は持たない。
 */
export function renderMidiStageCanvas(asset, timeSec) {
  if (!asset?.midiSong) return null;
  // v8.1.1: 背景は端末内登録。登録・読み込み完了で revision が進み、
  // キーが変わることで描画関数が作り直され背景が差し替わる。
  const bgKey = asset.midiBg === 'none' ? 'none' : `night:${nightBgRevision}`;
  if (!asset._stageCanvas || asset._stageBgKey !== bgKey) {
    const canvas = document.createElement('canvas');
    canvas.width = MIDI_STAGE_WIDTH;
    canvas.height = MIDI_STAGE_HEIGHT;
    const img = bgKey === 'night' ? getNightImage() : EMPTY_BG;
    asset._stageDraw = getNocturneCore().stage(canvas, img, asset.midiSong);
    asset._stageCanvas = canvas;
    asset._stageBgKey = bgKey;
  }
  const settings = normalizeMidiSettings(asset.midiSettings);
  asset._stageDraw(Math.max(0, Number(timeSec) || 0), 1, midiMutedGroups(settings), settings.ahead);
  return asset._stageCanvas;
}
