/**
 * 소리 은행 — 효과음 · 목소리를 **틀기 전에** 받아 두고, 틀 때 곧장 낸다 (2026-12-15 기획자 — 「처음 들어간 건물 · 전투에서 소리가 빠진다」).
 *
 * 예전에는 트는 순간 `new Audio(url)`로 그때야 내려받았다 — 처음 트는 소리는 받는 만큼 늦고(망 흉내에서 0.2~1.9초),
 * 짧은 단추 소리는 화면이 넘어간 뒤에 나거나 묻혔다. 지금은 바이트를 먼저 받아 풀어 두고(Web Audio) 재생은 기억에서 한다.
 *
 * - **효과음**은 풀어서(`decode`) 들고 있는다. **목소리**는 압축된 바이트만 들고 틀 때 푼다 — 장수 · 더빙이 많아 다 풀면 기억이 크다.
 * - **첫 조작 전에는 소리를 못 낸다** — 브라우저 규칙이다. 조작마다 문맥을 깨우고(`wake`), 깨어나기를 잠깐만 기다렸다가 넘으면 그 한 번은
 *   버린다 — 쌓아 두면 첫 누름에 한꺼번에 터진다.
 * - **파일이 없으면 조용히 넘어간다** — 개발 서버는 없는 파일에 404 대신 `index.html`을 주므로 내용의 종류도 본다.
 *
 * 배경음악은 여기 없다 — 길어서 흘려 들으며 튼다(`bgm.ts`).
 */

/** 튼 소리 하나 — 도중에 줄이거나 끊는 자리(장수 모집의 건너뛰기 · 차례 목소리)가 쥔다 */
export interface Sound {
  volume: number;
  pause(): void;
}

export interface PlayOptions {
  /** 0~1 — 이미 환경설정의 칸까지 곱한 값 */
  volume: number;
  /** 재생 빠르기 — 높낮이도 함께 바뀐다 */
  rate?: number | undefined;
  /** 소리의 중간(초)부터 */
  from?: number | undefined;
  /** 파일이 없다 — 다른 소리로 물러날 자리 */
  onMissing?: (() => void) | undefined;
}

/** 문맥이 깨어나기를 기다리는 시간 — 첫 누름의 소리를 살리되, 못 깨면 버린다 */
const WAKE_WAIT_MS = 600;
/** 받느라 이만큼 늦은 소리는 버린다 — 장면이 이미 지나갔다 */
const LATE_MS = 3000;
/** 한꺼번에 받는 수 — 그림 · 배경음악의 길을 다 막지 않게 */
const PARALLEL = 4;
/** 중간부터 트는 소리의 첫 「틱」을 막는 짧은 올림(초) */
const SOFT_START_S = 0.02;

let ctx: AudioContext | null = null;

function context(): AudioContext | null {
  if (ctx) return ctx;
  if (typeof AudioContext === 'undefined') return null;
  // 아이폰의 무음 스위치가 Web Audio만 끈다(배경음악은 난다) — 같은 갈래로 놓는다
  const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
  if (session) try { session.type = 'playback'; } catch { /* 못 바꾸면 그대로 */ }
  ctx = new AudioContext();
  return ctx;
}

/** 조작의 순간 문맥을 깨운다 — 화면을 떠났다 돌아와 잠든 것도 다음 누름에 깬다 */
function wake(): void {
  const c = context();
  if (c && c.state !== 'running') void c.resume().catch(() => { /* 다음 조작에 다시 */ });
}

async function running(): Promise<AudioContext | null> {
  // 아직 아무도 안 건드렸다 — 만들어 봐야 못 깨고 경고만 남는다
  if (!ctx && navigator.userActivation?.hasBeenActive === false) return null;
  const c = context();
  if (!c || c.state === 'running') return c;
  await Promise.race([c.resume().catch(() => {}), new Promise((r) => setTimeout(r, WAKE_WAIT_MS))]);
  return (c.state as string) === 'running' ? c : null;
}

/* ── 받기 ── */

type Bytes = ArrayBuffer | null;   // `null` = 그런 파일이 없다
const bytes = new Map<string, Promise<Bytes>>();
const decoded = new Map<string, AudioBuffer>();
const decoding = new Map<string, Promise<AudioBuffer | null>>();

async function fetchBytes(url: string): Promise<Bytes> {
  for (let left = 1; ; left--) {
    try {
      const res = await fetch(url);
      if (!res.ok || (res.headers.get('content-type') ?? '').includes('text/html')) return null;
      return await res.arrayBuffer();
    } catch (e) {
      if (left <= 0) throw e;   // 망이 끊겼다 — 「없다」로 굳히지 않는다
      await new Promise((r) => setTimeout(r, 400));
    }
  }
}

function bytesOf(url: string): Promise<Bytes> {
  let p = bytes.get(url);
  if (!p) {
    p = fetchBytes(url);
    bytes.set(url, p);
    p.catch(() => bytes.delete(url));   // 다음에 다시 받는다
  }
  return p;
}

async function decode(data: ArrayBuffer): Promise<AudioBuffer | null> {
  // 첫 조작 전에도 풀 수 있게 재생용 문맥이 아닌 것으로 푼다. 푸는 일이 원본을 비우므로 사본을 준다
  try { return await new OfflineAudioContext(1, 1, 44_100).decodeAudioData(data.slice(0)); } catch { return null; }
}

/** 푼 소리 — `keep`이면 들고 있고 바이트는 버린다 */
async function bufferOf(url: string, keep: boolean): Promise<AudioBuffer | null> {
  const have = decoded.get(url);
  if (have) return have;
  if (!keep) {
    const data = await bytesOf(url);
    return data && decode(data);
  }
  let p = decoding.get(url);
  if (!p) {
    p = bytesOf(url).then((d) => d && decode(d)).then((b) => {
      if (b) { decoded.set(url, b); bytes.delete(url); }
      return b;
    });
    decoding.set(url, p);
    void p.catch(() => {}).then(() => decoding.delete(url));
  }
  return p;
}

/* ── 미리 받기 ── */

const waiting: (() => Promise<void>)[] = [];
let busy = 0;

function pump(): void {
  while (busy < PARALLEL && waiting.length > 0) {
    busy++;
    void waiting.shift()!().then(() => { busy--; pump(); });
  }
}

/**
 * 미리 받아 둔다 — 다 되면(없는 파일 · 실패도 「됐다」) 풀린다.
 * @param opts.keep 풀어서 들고 있는다(효과음) — 아니면 바이트만(목소리)
 * @param opts.first 줄의 앞으로 — 지금 들어가는 판의 것
 */
export function preloadSounds(urls: readonly string[], opts: { keep?: boolean; first?: boolean } = {}): Promise<void> {
  const jobs = [...new Set(urls)].map((url) => new Promise<void>((done) => {
    const job = (): Promise<void> => (opts.keep ? bufferOf(url, true) : bytesOf(url)).then(() => done(), () => done());
    waiting.push(job);
    if (opts.first) waiting.unshift(waiting.pop()!);
  }));
  pump();
  return Promise.all(jobs).then(() => {});
}

/** 기다리되 `ms`까지만 — 소리 때문에 게임이 멈추면 안 된다 */
export const upTo = (p: Promise<unknown>, ms: number): Promise<void> =>
  Promise.race([p.then(() => {}, () => {}), new Promise<void>((r) => setTimeout(r, ms))]);

/** 그 파일이 있는가 — 확장자가 둘인 목소리(`skillVoice.ts`)가 묻는다 */
export const soundExists = (url: string): Promise<boolean> => bytesOf(url).then((b) => b !== null, () => false);

/* ── 틀기 ── */

/** 튼 소리의 기록 — 도구가 「정말 났는가」를 읽는다(`window.__sounds`). 소리는 화면에 안 남는다 */
interface Played { url: string; at: number; /** 부른 때부터 난 때까지(ms) */ late: number }
const played: Played[] = [];
const dropped: string[] = [];

/** 소리 하나를 튼다. 받아 둔 것이면 곧장, 아니면 받는 대로 */
export function playSound(url: string, opts: PlayOptions, keep = false): Sound {
  const asked = performance.now();
  let volume = opts.volume;
  let stopped = false;
  let gain: GainNode | null = null;
  let source: AudioBufferSourceNode | null = null;

  const begin = (c: AudioContext, buf: AudioBuffer): void => {
    gain = c.createGain();
    if (opts.from) {
      gain.gain.setValueAtTime(0, c.currentTime);
      gain.gain.linearRampToValueAtTime(volume, c.currentTime + SOFT_START_S);
    } else gain.gain.value = volume;
    source = c.createBufferSource();
    source.buffer = buf;
    if (opts.rate) source.playbackRate.value = opts.rate;
    source.connect(gain).connect(c.destination);
    source.start(0, opts.from ?? 0);
    played.push({ url, at: performance.now(), late: performance.now() - asked });
    if (played.length > 300) played.shift();
  };
  const drop = (): void => { dropped.push(url); if (dropped.length > 100) dropped.shift(); };

  const ready = decoded.get(url);
  if (ready && ctx?.state === 'running') begin(ctx, ready);
  else {
    void (async () => {
      // 누름의 손길이 살아 있을 때 깨우기부터 — 받은 뒤에 깨우면 늦다
      const [c, buf] = await Promise.all([running(), bufferOf(url, keep)]);
      if (!buf) { if (!stopped) opts.onMissing?.(); return; }
      if (stopped) return;
      if (!c || performance.now() - asked > LATE_MS) { drop(); return; }
      begin(c, buf);
    })().catch(drop);
  }
  return {
    get volume() { return volume; },
    set volume(v: number) {
      volume = v;
      if (gain && ctx) { gain.gain.cancelScheduledValues(ctx.currentTime); gain.gain.value = v; }
    },
    pause() {
      stopped = true;
      try { source?.stop(); } catch { /* 이미 끝났다 */ }
    },
  };
}

if (typeof window !== 'undefined') {
  for (const ev of ['pointerdown', 'pointerup', 'touchend', 'keydown']) window.addEventListener(ev, wake, { capture: true, passive: true });
  (window as unknown as Record<string, unknown>).__sounds = {
    played, dropped,
    /** 풀어 들고 있는 수 · 아직 받을 줄 */
    get kept() { return decoded.size; },
    get waiting() { return waiting.length + busy; },
    get state() { return ctx?.state ?? null; },
  };
}
