/**
 * 건물 진입 인트로 — 메인에서 건물을 누르면 그 건물 입구까지 다가가며 들어간다 (2026-12-11 기획자)
 * ```
 *   load   세 장을 받는다 — 이 층은 아직 투명하다(밑의 메인이 그대로 보인다)
 *   1      인트로 1이 메인 위로 떠오른다(크로스페이드)
 *   2      인트로 2가 1 위로
 *   3      인트로 3(문턱 안쪽)이 2 위로 — 다 선 뒤 밑의 진짜 화면을 건물 화면으로 바꾼다(`onCovered`)
 *   out    이 층이 흐려지며 건물 화면이 드러난다
 * ```
 * **어둡게 끝나는 자리**(`dark` — 대자보, 2026-12-11 기획자): 3 뒤에 화면이 검게 가라앉은 다음(`dark`) 밑의 화면을 바꾸고
 * 검은빛이 걷히며 그 화면의 로딩 판(`RankingLoading`)이 떠오른다. 순위를 다 받으면 로딩 판이 흐려지며 대자보가 밝게 드러난다.
 * 3에서 곧장 로딩 판으로 섞이면 밝은 그림이 검은 판으로 녹아 탁하게 보였다.
 * 그림은 `backdrop.ts`의 `introFrames()`가 고르고(시간대 · 황궁판), 굽는 것은 `tools/build_backgrounds.py`의 `INTRO_DIR`.
 * 장마다 아주 천천히 다가가서(`scale`) 멈춘 그림으로 안 보이게 한다.
 *
 * **그림이 없으면 그냥 넘어간다** — 에셋은 저장소에 없고(기획자 방침), 못 받은 사람은 예전처럼 곧장 바뀐다.
 * 받는 데 `INTRO_MS.loadMax`보다 오래 걸려도 같다(누른 뒤 한참 아무 일이 없는 것보다 낫다).
 * **도시로 나올 때**(`back`, 2026-12-14 기획자)는 둘째 장 **하나**만 받는다 — 건물 화면 위로 떠오르며 물러나고(줌 아웃),
 * 다 덮으면 밑의 화면을 메인으로 바꾼 뒤 흐려진다. 고르는 것은 `App`의 `goMain` · `exitIntroOf`.
 * 층을 누르면 건너뛴다 — 자주 드나드는 사람을 매번 붙잡지 않는다.
 *
 * 이 층이 서 있는 동안 진짜 화면의 배경 드리프트는 첫 자세(`scale(1.06)`)에 묶인다(`#frame[data-intro]`) —
 * 인트로 그림도 그 자세에서 출발해 메인과 겹친다. 입장 하늘(`EnterSky`)과 같은 규약이다.
 */

import { useEffect, useRef, useState } from 'react';
import { playSfx } from '../audio/sfx.ts';
import type { SfxId } from '../audio/sfx.ts';
import { FIELD_PLACES } from './backdrop.ts';
import type { IntroId } from './backdrop.ts';

/** 진입 인트로 효과음이 아직 없을 때 물러나는 옛 진입음 — 그때까지 누르는 순간 나던 소리 */
const OLD_ENTER_SFX: Partial<Record<IntroId, SfxId>> = { palace: 'enter_palace', barracks: 'enter_barraks', market: 'enter_market' };

/**
 * 건물 진입 효과음(`intro_{건물}`)을 튼다 — 인트로의 첫 장이 떠오르는 순간(그림이 없어 곧장 넘어가면 누른 순간).
 * 파일이 없으면(404) 옛 진입음으로 물러나고, 그것도 없는 자리는 조용하다.
 */
export function playIntroSfx(id: IntroId): void {
  // 중원의 다섯 곳은 제 소리가 아직 없다 — 병영의 진입음을 함께 쓴다 (2026-12-27)
  if ((FIELD_PLACES as readonly string[]).includes(id)) { playSfx('intro_barracks'); return; }
  const old = OLD_ENTER_SFX[id];
  playSfx(`intro_${id}` as SfxId, old ? { onMissing: () => playSfx(old) } : {});
}

/** 길이(ms) — `.intro-enter`의 전환 길이와 같은 값이어야 한다 */
export const INTRO_MS = { fade: 520, hold: 240, dark: 650, out: 560, loadMax: 1500 } as const;

export function EnterIntro({ frames, dark = false, back = false, onStart, onCovered, onDone }: {
  /** 1 → 2 → 3. 한 장이 배열이면 앞에서부터 받아지는 첫 그림을 쓴다(아직 안 온 시간대판 → 한 벌판) */
  frames: (string | string[])[];
  /** 3 뒤에 검게 가라앉았다가 넘어간다 — 들어가자마자 로딩 판이 서는 화면(대자보) */
  dark?: boolean;
  /** 도시로 나오는 길(2026-12-14 기획자) — 둘째 장 하나가 다가가는 대신 **물러나며** 떠오르고, 밑의 화면을 메인으로 바꾼다 */
  back?: boolean | undefined;
  /** 첫 장이 떠오르기 시작한다(그림이 없으면 곧장 넘어가기 직전) — 진입 효과음 자리 */
  onStart: () => void;
  /** 마지막 장이 화면을 다 덮었다 — 이제 밑의 화면을 바꿔도 안 비친다 */
  onCovered: () => void;
  onDone: () => void;
}): React.JSX.Element {
  /** 0 = 받는 중, 1 ~ n = 그만큼 떠 있다 */
  const [step, setStep] = useState(0);
  /** 실제로 받아진 그림 — 받기 전에는 첫 후보 */
  const [srcs, setSrcs] = useState(() => frames.map((f) => (Array.isArray(f) ? f[0]! : f)));
  /** 끝자락 — 검게 가라앉는 중(`dark`), 흐려지는 중(`out`) */
  const [end, setEnd] = useState<'dark' | 'out' | null>(null);
  const n = frames.length;
  const cbs = useRef({ onStart, onCovered, onDone });
  cbs.current = { onStart, onCovered, onDone };
  const covered = useRef(false);

  const cover = (): void => {
    if (covered.current) return;
    covered.current = true;
    cbs.current.onCovered();
    // 화면을 바꾼 다음 프레임에 흐려지기 시작한다 — 같은 프레임이면 옛 화면이 한 번 비친다
    requestAnimationFrame(() => requestAnimationFrame(() => setEnd('out')));
  };
  /** 마지막 장이 다 섰다(또는 건너뛰었다) — 어둡게 끝나는 자리면 먼저 가라앉는다 */
  const finish = (): void => {
    if (covered.current || end) return;
    if (dark) setEnd('dark'); else cover();
  };

  useEffect(() => {
    let alive = true;
    const decode = (src: string): Promise<boolean> => {
      const img = new Image();
      img.src = src;
      return img.decode().then(() => true, () => false);
    };
    /** 후보를 앞에서부터 — 받아진 첫 그림, 다 안 되면 `null` */
    const pick = async (f: string | string[]): Promise<string | null> => {
      for (const src of Array.isArray(f) ? f : [f]) if (await decode(src)) return src;
      return null;
    };
    const loads = Promise.all(frames.map(pick)).then((got) => {
      if (got.some((s) => s === null)) return false;
      if (alive) setSrcs(got as string[]);
      return true;
    });
    const late = new Promise<boolean>((r) => window.setTimeout(() => r(false), INTRO_MS.loadMax));
    void Promise.race([loads, late]).then((ok) => {
      if (!alive) return;
      cbs.current.onStart();
      if (!ok) { covered.current = true; cbs.current.onCovered(); cbs.current.onDone(); return; }
      setStep(1);
    });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (step === 0 || end) return undefined;
    const id = window.setTimeout(() => (step === n ? finish() : setStep(step + 1)), INTRO_MS.fade + INTRO_MS.hold);
    return () => window.clearTimeout(id);
  }, [step, end]);

  useEffect(() => {
    if (end === 'dark') {
      const id = window.setTimeout(cover, INTRO_MS.dark);
      return () => window.clearTimeout(id);
    }
    if (end === 'out') {
      const id = window.setTimeout(() => cbs.current.onDone(), INTRO_MS.out);
      return () => window.clearTimeout(id);
    }
    return undefined;
  }, [end]);

  return (
    <div
      className="intro-enter"
      data-modal="enterIntro"
      data-back={back ? '' : undefined}
      data-step={end ?? step}
      onClick={(e) => { e.stopPropagation(); if (step >= 1) finish(); }}
    >
      {srcs.map((src, i) => (
        <div key={i} className="intro-frame" data-on={i < step ? '' : undefined} style={{ backgroundImage: `url(${src})` }} />
      ))}
      {dark && <div className="intro-dark" />}
    </div>
  );
}
