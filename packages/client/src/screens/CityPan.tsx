/**
 * 성 안 ↔ 마을 장면 전환 (2026-12-14 기획자) — 메인의 [마을로] · [궁성으로]가 한 번에 바뀌지 않고, 카메라가 옆으로 걷듯
 * **[마을 | 고갯길 | 성 안]**을 흘러간다. 마을은 성 안의 **왼쪽**이다(단추 그림의 교군꾼이 왼쪽으로 걷는다).
 *
 * - **그림 층(`.scr-art`) 안에 선다** — `ScreenChrome`의 `artOverlay`로 들어가 배경과 같은 상자 · 같은 드리프트 자세를 탄다.
 *   그래서 첫 장(지금 화면)과 끝 장(닿을 화면)이 진짜 배경과 한 치도 안 어긋나 서고 걷힐 때 아무것도 안 튄다.
 *   도시 이름 · 통계 · 알림(그림 층 위)은 제자리이고, 땅만 흐른다. 건물 이름표(핫스팟)는 흐르는 동안 흐려진다(`MainScreen`).
 * - 이음매 둘은 **운무**가 덮는다(띠와 함께 흐른다). 그 앞을 **안개 자락**이 더 빨리 지나가고(앞뒤 깊이), **가마 행렬**이
 *   길을 따라 걸어 지나간다 — 마을로는 왼쪽, 성 안으로는 뒤집어 오른쪽.
 * - **고갯길에서 한 번 멈춘다** (2026-12-14 기획자 — 한 번에 흐르면 고갯길이 거의 안 보였다): 떠나서 감속하며 고갯길에 서고(`leg1`),
 *   잠깐 머물렀다가(`hold`) 다시 가속해 닿는다(`leg2`). 가마는 그동안 쉬지 않고 걸어 카메라가 멈춘 사이 고갯길 위를 지나간다.
 *   구간이 시작할 때마다 「훅」 한 번 — 입장 하늘이 치솟고 내려앉을 때의 그 소리(`intro_city`)다(같은 날 기획자). 건너뛰면 남은 「훅」은 안 난다.
 * - 화면을 바꾸는 것(`onDone` → `setView`)은 다 흐른 뒤 **이 층을 걷는 같은 렌더**에서 한다 — 끝 장이 곧 새 배경이다.
 * - 층을 누르면 곧장 끝난다(건물 진입 인트로와 같다). **그림을 못 받으면 예전처럼 곧장 바뀐다** — 그림은 git 밖이다
 *   (`npm run citypan` ← `assets/icons/new/장면전환/`). 움직임 줄이기는 부르는 쪽(`MainScreen`)이 거른다.
 * **성 안 ↔ 중원도 같은 층이다** (2026-12-26 기획자) — 중원은 성 안의 **오른쪽**이라 띠가 [성 안 | 사잇길 | 중원]이고,
 * 가마 대신 **기마 부대**가 달린다(그림이 오른쪽을 본다 — 돌아올 때 뒤집는다). 그림은 `npm run jungwon`.
 * 운무 · 안개 자락 · 가마는 없어도 된다(빠지면 그것만 안 그린다). 시간대 빛깔은 CSS가 입힌다(`.city-pan[data-band]`).
 */
import { useEffect, useRef, useState } from 'react';
import type { TimeBand } from './backdrop.ts';
import { extBackdrop, fieldBackdrop, mainBackdrop } from './backdrop.ts';
import { playSfx } from '../audio/sfx.ts';

export type CityPanView = 'core' | 'ext' | 'field';

/**
 * 길이(ms) — 받기를 기다리는 최대 · 떠난 쪽에 서 있는 틈 · 한 구간(떠나서 고갯길까지, 고갯길에서 닿을 쪽까지) · 고갯길에 머묾.
 * CSS는 이 값을 인라인 변수(`--cp-leg` · `--cp-all`)로 받는다 — 두 벌로 적지 않는다. 이름표가 흐려지는 길이만 CSS(.35초)
 */
export const CITY_PAN_MS = { loadMax: 1200, lead: 120, leg: 1300, hold: 600 } as const;
/** 흐름 전체 — 가마 · 안개 자락은 멈추지 않고 이 길이 동안 지나간다 */
const PAN_ALL = CITY_PAN_MS.leg * 2 + CITY_PAN_MS.hold;

/** 띠 하나 — 왼쪽 끝 · 사이의 땅 · 오른쪽 끝, 그 위를 지나가는 행렬 */
interface Strip { left: CityPanView; right: CityPanView; panels: [string, string, string]; walker: 'palanquin' | 'cavalry' }
const stripOf = (field: boolean, band: TimeBand, emperor: boolean): Strip => {
  const core = mainBackdrop(band, emperor);
  return field
    ? { left: 'core', right: 'field', panels: [core, `jungwon/road-${band}.jpg`, fieldBackdrop(band)], walker: 'cavalry' }
    : { left: 'ext', right: 'core', panels: [extBackdrop(band), `citypan/pass-${band}.jpg`, core], walker: 'palanquin' };
};
const MIST = 'citypan/mist.png';
const WISP = 'citypan/wisp.png';
const WALKER = { palanquin: 'citypan/palanquin.png', cavalry: 'jungwon/cavalry.png' } as const;

/** 띠 위의 자리(화면 폭 단위) — [왼쪽 끝 0 | 사이의 땅 1 | 오른쪽 끝 2]. 띠를 `-자리 × 100%`로 밀면 그 칸이 화면에 선다 */
const PASS_SLOT = 1;

type Phase = 'load' | 'stand' | 'leg1' | 'hold' | 'leg2';

function decode(src: string): Promise<boolean> {
  const img = new Image();
  img.src = src;
  return img.decode().then(() => true, () => false);
}

export function CityPan({ from, to, band, emperor, onDone }: {
  /** 떠나는 쪽 · 닿을 쪽 — 둘 중 하나는 언제나 성 안이다(마을과 중원은 맞닿지 않는다) */
  from: CityPanView;
  to: CityPanView;
  band: TimeBand;
  /** 황궁판 성 안 그림(`main-em-*`) — 진짜 배경과 같은 것을 깔아야 첫 장 · 끝 장이 안 튄다 */
  emperor: boolean;
  /** 다 흘렀다(또는 건너뛰었다 · 그림이 없다) — 부르는 쪽이 이때 화면을 바꾸고 이 층을 걷는다 */
  onDone: () => void;
}): React.JSX.Element | null {
  const strip = stripOf(from === 'field' || to === 'field', band, emperor);
  const { panels } = strip;
  const walkerSrc = WALKER[strip.walker];
  const slot = (v: CityPanView): number => (v === strip.left ? 0 : 2);
  /** 받는 중 → 떠난 쪽에 서 있다 → 고갯길로 → 고갯길에 머묾 → 닿을 쪽으로 */
  const [phase, setPhase] = useState<Phase>('load');
  /** 받아진 덤 그림 — 없는 것은 안 그린다 */
  const [extras, setExtras] = useState({ mist: false, wisp: false, walker: false });
  const done = useRef(false);
  const cb = useRef(onDone);
  cb.current = onDone;
  const finish = (): void => {
    if (done.current) return;
    done.current = true;
    cb.current();
  };

  useEffect(() => {
    let alive = true;
    /** 받아진 그림 — 다 받거나 `loadMax`가 지나면 그때까지 받아진 것으로 흐른다(덤 그림은 빠져도 된다) */
    const got = new Set<string>();
    const all = [...panels, MIST, WISP, walkerSrc];
    const loads = Promise.all(all.map((src) => decode(src).then((ok) => { if (ok) got.add(src); })));
    const late = new Promise<void>((r) => window.setTimeout(r, CITY_PAN_MS.loadMax));
    void Promise.race([loads, late]).then(() => {
      if (!alive) return;
      if (!panels.every((src) => got.has(src))) { finish(); return; }
      setExtras({ mist: got.has(MIST), wisp: got.has(WISP), walker: got.has(walkerSrc) });
      setPhase('stand');
    });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    // 떠난 쪽 자리에 한 프레임 세운 뒤 민다 — 같은 프레임이면 전환 없이 끝 자리로 뛴다
    const next: Partial<Record<Phase, [number, () => void]>> = {
      stand: [CITY_PAN_MS.lead, () => setPhase('leg1')],
      leg1: [CITY_PAN_MS.leg, () => setPhase('hold')],
      hold: [CITY_PAN_MS.hold, () => setPhase('leg2')],
      leg2: [CITY_PAN_MS.leg, finish],
    };
    if (phase === 'leg1' || phase === 'leg2') playSfx('intro_city');
    const step = next[phase];
    if (!step) return undefined;
    const id = window.setTimeout(step[1], step[0]);
    return () => window.clearTimeout(id);
  }, [phase]);

  if (phase === 'load') return null;
  const at = phase === 'stand' ? slot(from) : phase === 'leg2' ? slot(to) : PASS_SLOT;
  return (
    <div
      className="city-pan"
      data-band={band}
      data-to={to}
      data-dir={to === strip.right ? 'right' : 'left'}
      data-phase={phase}
      style={{ '--cp-leg': `${CITY_PAN_MS.leg}ms`, '--cp-all': `${PAN_ALL}ms` } as React.CSSProperties}
      onClick={(e) => { e.stopPropagation(); finish(); }}
    >
      <div className="city-pan-track" style={{ transform: `translateX(${-at * 100}%)` }}>
        <div className="city-pan-panel" style={{ left: '0%', backgroundImage: `url(${panels[0]})` }} />
        <div className="city-pan-panel" style={{ left: '100%', backgroundImage: `url(${panels[1]})` }} />
        <div className="city-pan-panel" style={{ left: '200%', backgroundImage: `url(${panels[2]})` }} />
        {extras.mist && <>
          <div className="city-pan-mist" style={{ left: '100%', backgroundImage: `url(${MIST})` }} />
          <div className="city-pan-mist" style={{ left: '200%', backgroundImage: `url(${MIST})` }} />
        </>}
      </div>
      {extras.walker && (
        <div className="city-pan-walker" data-walker={strip.walker}>
          <div className="city-pan-steps" style={{ backgroundImage: `url(${walkerSrc})` }} />
        </div>
      )}
      {extras.wisp && <div className="city-pan-wisp" style={{ backgroundImage: `url(${WISP})` }} />}
    </div>
  );
}
