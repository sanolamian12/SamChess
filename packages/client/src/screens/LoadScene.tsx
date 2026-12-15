/**
 * 서버를 기다리는 동안의 장면 — 자리마다 다른 꼬마 장수 그림 + 금빛 붓선 위 한 줄 글 (2026-12-08 기획자)
 *
 * ```
 *        (장면 — 자리마다 다르다)
 *    ━━━━━ 물품 가져오는 중... ━━━━━    ← 금빛 붓선(`ui/era-stroke-b-8.png`) 위에 글
 * ```
 *
 * 황금용 원반(`busy-spin`)과 붉은 옻칠 판을 걷고, 어두운 화면 위에 바로 그린다. 그림은 `tools/build_loaders.py`가
 * `assets/icons/new/로딩_{n}/`에서 굽는 스프라이트 띠(`public/loading/*.webp`)이고 CSS `steps()`가 칸을 넘긴다.
 *
 * | 장면 | 자리 | 그림 |
 * |---|---|---|
 * | `hawk` | ② 도시 이름 바꾸기 | 매가 날아든다 → 떠서 날갯짓 → 붓선이 먼저 사라지고 오른쪽 위로 날아간다 |
 * | `rejoin` | ③ 끊긴 대전에 다시 붙기 | 장비 · 관우 · 유비 · 진행 스태프가 오른쪽으로 걷는다 |
 * | `sortie` | ④ 출정하기 상대 찾기 | 산꼭대기 바위 위 방통 · 유비 · 제갈량 |
 * | `market` | ⑤ 장터 | 장무의 짐수레 |
 * | `upgrade` | ⑥ 도시 증축 | 하후돈 · 하후연 · 허저가 연장을 들고 걷는다 |
 * | `collection` | ⑦ 컬렉션 등록 | 액자 거는 사마 삼부자(사마의는 도구가 한 사람만큼 오른쪽으로 떼어 굽는다 — `PART_RIGHT`) |
 * | `levelup` | ⑧ 레벨업 · 둔갑천서 | 양앙 바벨 · 채훈 덤벨 · 장위 줄넘기 |
 * | `academy` | ⑨ 태학 | 책 읽는 순욱 · 화이트보드 앞 곽가와 가후 |
 * | `forge` | ⑩ 대장간 | 보안경 쓴 조창 · 조조 · 조비와 용접하는 조하 |
 * | `hospital` | ⑪ 병원 | 약 찧는 노숙 · 주사기 육손 · 엑스레이 주유 |
 * | `ranking` | ⑫ 대자보 · 랭킹 | 시상대 실루엣 위로 무대 조명 |
 *
 * 칸 폭(`w`)은 굽는 도구가 찍어 준 값이다 — 띠의 칸 높이는 언제나 300px이고 폭은 그림마다 다르다. 그림을 다시 받아
 * 폭이 바뀌면 여기도 고친다(틀리면 칸이 옆 칸에 걸쳐 보인다).
 */

import type { CSSProperties } from 'react';
import { t } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';

export type LoadSceneKind =
  | 'hawk' | 'rejoin' | 'tutorial' | 'sortie' | 'market' | 'upgrade' | 'collection'
  | 'levelup' | 'academy' | 'forge' | 'hospital' | 'ranking';

/** 띠 하나 — 이름(`loading/{src}.webp`) · 칸 수 · 칸 폭(px, 높이 300 기준) · 한 바퀴(초) */
interface Sprite { src: string; n: number; w: number; sec: number }
/** 장면 속 한 사람(또는 한 덩어리) — 높이는 장면 높이(`--ld-h`)에 대한 비율 */
interface Actor { sprite: Sprite; h: number; delay?: number; key?: string; /** 왼쪽 사람과 더 띄우는 틈(rem) */ ml?: number }

const S = (src: string, n: number, w: number, sec: number): Sprite => ({ src, n, w, sec });

/** 나란히 걷는 장비 · 관우 · 유비와 스태프 — 끊긴 전투로 돌아가는 길과 튜토리얼 판에 들어가는 길(2026-12-15 기획자)이 함께 쓴다 */
const MARCH: readonly Actor[] = [
  { sprite: S('jang-bi-walk', 4, 276, .72), h: 1 },
  { sprite: S('gwan-u-walk', 4, 279, .72), h: 1, delay: -.18 },
  { sprite: S('yu-bi-walk', 4, 157, .72), h: .92, delay: -.36 },
  { sprite: S('staff-walk', 4, 232, .72), h: .98, delay: -.54, ml: .35 }, // 유비와의 틈을 두 배로 (12-09 기획자)
];

/** 장면마다 왼쪽부터 선다. `hawk` · `sortie`는 짜임이 달라 따로 그린다 */
const ROWS: Record<Exclude<LoadSceneKind, 'hawk' | 'sortie'>, readonly Actor[]> = {
  rejoin: MARCH,
  tutorial: MARCH,
  market: [{ sprite: S('cart-run', 4, 607, .5), h: 1.3 }],
  upgrade: [
    { sprite: S('ha-hu-don-walk', 4, 193, .8), h: 1 },
    { sprite: S('ha-hu-yeon-walk', 4, 183, .8), h: 1, delay: -.2 },
    { sprite: S('heo-jeo-walk', 4, 193, .8), h: 1.04, delay: -.4 },
  ],
  collection: [{ sprite: S('frame-hang', 4, 561, 2.4), h: 1.25 }],
  levelup: [
    { sprite: S('yang-ang-barbell', 4, 249, 1.4), h: 1 },
    { sprite: S('chae-hun-dumbbell', 4, 216, 1.4), h: .95, delay: -.5 },
    { sprite: S('jang-wi-rope', 4, 195, .6), h: 1.05 },
  ],
  academy: [
    { sprite: S('sun-uk-read', 4, 279, 2.4), h: 1.14 },
    { sprite: S('board-write', 4, 374, 2.4), h: 1.2, delay: -1.1 },
  ],
  // 번쩍이는 칸(2칸째)을 두 묶음이 함께 맞는다 — 같은 길이 · 같은 출발
  forge: [
    { sprite: S('forge-watch', 4, 498, 1.6), h: 1 },
    { sprite: S('forge-weld', 4, 231, 1.6), h: .95 },
  ],
  hospital: [
    { sprite: S('no-suk-mortar', 4, 161, 1), h: 1 },
    { sprite: S('yuk-son-syringe', 4, 215, 2), h: 1 },
    { sprite: S('ju-yu-xray', 4, 213, 2), h: 1, delay: -.4 },
  ],
  ranking: [{ sprite: S('podium-lights', 4, 600, 2), h: 1.35 }],
};

const LABEL: Record<LoadSceneKind, Parameters<typeof t>[0]> = {
  hawk: 'load.hawk', rejoin: 'load.rejoin', tutorial: 'load.tutorial', sortie: 'load.sortie', market: 'load.market', upgrade: 'load.upgrade',
  collection: 'load.collection', levelup: 'load.levelup', academy: 'load.academy', forge: 'load.forge',
  hospital: 'load.hospital', ranking: 'load.ranking',
};

function SpriteBox({ sprite, h, delay, ml, className }: {
  sprite: Sprite; h: number; delay?: number | undefined; ml?: number | undefined; className?: string;
}): React.JSX.Element {
  const style = {
    '--ld-img': `url(loading/${sprite.src}.webp)`,
    '--ld-n': sprite.n,
    '--ld-ar': `${sprite.w} / 300`,
    '--ld-sec': `${sprite.sec}s`,
    '--ld-steps': sprite.n,
    height: `calc(var(--ld-h) * ${h})`,
    animationDelay: delay ? `${delay}s` : undefined,
    marginLeft: ml ? `${ml}rem` : undefined,
  } as CSSProperties;
  return <span className={`ld-sprite${className ? ` ${className}` : ''}`} data-sprite={sprite.src} style={style} aria-hidden="true" />;
}

const PEAK = S('peak', 1, 794, 1);
const SORTIE: readonly { sprite: Sprite; left: number; h: number; delay: number }[] = [
  { sprite: S('bang-tong-scope', 4, 205, 2.4), left: 22, h: 1, delay: 0 },
  { sprite: S('yu-bi-shades', 4, 181, 2.4), left: 50, h: 1, delay: -.8 },
  { sprite: S('je-gal-ryang-map', 4, 192, 2.4), left: 78, h: 1, delay: -1.6 },
];

export function LoadScene({ kind, leaving = false }: {
  kind: LoadSceneKind;
  /** 끝나는 중 — 붓선이 먼저 사라진다(매는 그 뒤에 날아간다) */
  leaving?: boolean;
}): React.JSX.Element {
  useLang();
  return (
    <div className="ld-scene" data-scene={kind} data-leaving={leaving ? '' : undefined}>
      <div className="ld-stage">
        {kind === 'hawk' ? (
          <span className="ld-hawk" aria-hidden="true">
            <span className="ld-hawk-glide" />
            <span className="ld-hawk-flap" />
            <span className="ld-hawk-rise" />
          </span>
        ) : kind === 'sortie' ? (
          <span className="ld-peak">
            <SpriteBox sprite={PEAK} h={.605} className="ld-peak-rock" />
            {SORTIE.map((a) => (
              <span key={a.sprite.src} className="ld-peak-spot" style={{ left: `${a.left}%` }}>
                <SpriteBox sprite={a.sprite} h={a.h} delay={a.delay} />
              </span>
            ))}
          </span>
        ) : (
          ROWS[kind].map((a) => <SpriteBox key={a.sprite.src} sprite={a.sprite} h={a.h} delay={a.delay} ml={a.ml} />)
        )}
      </div>
      <p className="ld-stroke" data-field="loadLabel">{t(LABEL[kind])}</p>
    </div>
  );
}
