/**
 * 이벤트 창의 양옆 쪽 (2026-12-31 기획자, 수익 모델 ⑥-5) — 왼쪽 = 그 시즌의 **시대 소개**, 오른쪽 = **의상 갈래 소개**.
 *
 * 시대 쪽의 장수 셋은 그 시즌의 S급 보상 셋(유료 12 · 끝 칸 · 유료 17)이라 시즌마다 바뀐다 — 글은 장수마다 한 줄(`intro.hero.{id}`)이다.
 * 갈래 쪽은 수묵 지도 위에 글을 얹는다. 글이 없는 쪽은 `introReady()`가 거짓이라 운영에서는 단추가 안 서고 개발에서는 「준비 중」이 선다.
 */
import { COLLECTIONS, SKIN_IDS } from '@samchess/data';
import type { SkinId } from '@samchess/data';
import { seasonsOfYear } from '@samchess/meta';
import type { EraNo, Season } from '@samchess/meta';
import { t } from '../i18n/index.ts';
import type { StringKey } from '../i18n/index.ts';
import { pickOfficerNameById } from '../i18n/story.ts';
import { OfficerStand } from './OfficerArt.tsx';
import { eraArt, seasonHeroes } from './SeasonArt.tsx';

export const ERAS: readonly EraNo[] = [1, 2, 3, 4, 5, 6, 7];
/** 소개가 있는 갈래 — 그리스 · 페르시아(`hellas`)는 아직 시즌 표에 없다(⑥-6이 `SKIN_IDS`에 넣으면 이 유니언과 아래 덧붙임을 걷는다) */
export type IntroSkin = SkinId | 'hellas' | 'sports2';
export const SKINS: readonly IntroSkin[] = [...new Set<IntroSkin>([...SKIN_IDS, 'sports2', 'hellas'])];
/** 스포츠 대회는 한 갈래를 두 대회 해가 함께 쓴다(2026-12-31 기획자) — 올림픽 해는 `sports`, 월드컵 해(2030 · 2034 …)는 축구 그림 · 글 `sports2` */
export const introSkinOf = (s: Pick<Season, 'skin' | 'year'>): IntroSkin => (s.skin === 'sports' && s.year % 4 === 2 ? 'sports2' : s.skin);
/** 그림이 아직 안 온 갈래 — 깨진 그림 표시 대신 빈 자리로 둔다 */
const blank = (e: React.SyntheticEvent<HTMLImageElement>): void => { e.currentTarget.style.visibility = 'hidden'; };

/** 소개글 밑의 수묵 둘 — **역사 순서대로**, 그 위에 장수 셋이 덮여 선다 (2026-12-31 기획자). 컬렉션에서 고른다(추천 표는 `Design/이벤트창_꾸미기_프롬프트.html` 끝) */
const ERA_SCENES: Record<EraNo, readonly [string, string]> = {
  1: ['do-won-gyeol-ui', 'ho-roe-gwan-sam-yeong-jeon-yeo-po'],
  2: ['sin-jeong-san-ui-il-gi-to', 'ha-bi-seong-baek-mun-ru'],
  3: ['o-gwan-cham-yuk-jang', 'o-so-gi-seup'],
  4: ['sam-go-cho-ryeo', 'jang-pan-pa-dan-gi-gu-ju'],
  5: ['hap-bi-so-yo-jin', 'su-eom-chil-gun'],
  6: ['su-seon-dae', 'baek-je-seong-tak-go'],
  7: ['ga-jeong', 'gong-seong-gye'],
};

export type Intro = { page: 'era'; era: EraNo } | { page: 'skin'; skin: IntroSkin };
/** 없는 문구는 키가 그대로 온다 */
const hasText = (key: string): boolean => t(key as StringKey) !== key;
export const introReady = (i: Intro): boolean => hasText(i.page === 'era' ? `intro.era.${i.era}` : `intro.skin.${i.skin}`);

/** 그 시대가 서는 시즌 — 이 시즌이 아니면(개발에서 넘겨 볼 때) 이 해부터 처음 서는 것 */
function seasonOfEra(from: Season, era: EraNo): Season {
  if (from.era === era) return from;
  for (let y = from.year; ; y++) { const s = seasonsOfYear(y).find((x) => x.era === era); if (s) return s; }
}

/** 그 갈래의 때 — 평행 삼국의 넷만. 시대 쪽의 연도와 같은 자리(간판 밑, 삽화 위)에 선다 (2026-12-31 기획자) */
const SKIN_YEARS: Partial<Record<IntroSkin, string>> = {
  hellas: 'BC 499 ~ 386', samguk: 'BC 57 ~ AD 676', britain: 'AD 1639 ~ 1651', sengoku: 'AD 1467 ~ 1603',
};

const Pending = (): React.JSX.Element => <p className="evt-pending" data-field="pending">{t('intro.pending')}</p>;

export function EraIntro({ season, era }: { season: Season; era: EraNo }): React.JSX.Element {
  if (!introReady({ page: 'era', era })) return <Pending />;
  const years = COLLECTIONS.find((c) => c.era === era)?.eraYears;
  return (
    <div className="evi evi-era" data-era={era}>
      <p className="evi-years">AD {years?.replace('~', ' ~ ')}</p>
      <img className="evi-strip" src={eraArt({ era })} alt="" />
      <p className="evi-body">{t(`intro.era.${era}` as StringKey)}</p>
      <div className="evi-scene">
        <span className="evi-scene-art" aria-hidden="true">
          {ERA_SCENES[era].map((id) => <img key={id} src={`collections/${id}.jpg`} alt="" />)}
        </span>
        {/* 왼쪽 · 오른쪽 · 왼쪽 — S급이 더 있는 시대도 한 쪽에 셋만 */}
        <ul className="evi-heroes">
          {seasonHeroes(seasonOfEra(season, era)).map((o) => (
            <li key={o} data-officer={o}>
              <OfficerStand officer={o} />
              <span><b>{pickOfficerNameById(o, o)}</b>{t(`intro.hero.${o}` as StringKey)}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function SkinIntro({ skin }: { skin: IntroSkin }): React.JSX.Element {
  if (!introReady({ page: 'skin', skin })) return <Pending />;
  // 스포츠 대회는 그해의 대회가 정해지면 적는다 (2026-12-31 기획자) — 그때까지 운영에서는 소개글만 선다
  const points = (['a', 'b', 'c'] as const).filter((k) => hasText(`intro.skin.${skin}.${k}`));
  return (
    <div className="evi evi-skin" data-skin={skin}>
      {SKIN_YEARS[skin] && <p className="evi-years">{SKIN_YEARS[skin]}</p>}
      <img className="evi-strip" key={skin} src={`season/intro/${skin}-scene.jpg`} alt="" onError={blank} />
      {/* 지도는 삽화 밑에서 종이 끝까지 — 삽화가 지도를 가리지 않는다 */}
      <div className="evi-land">
      <span className="evi-map" aria-hidden="true" style={{ backgroundImage: `url(season/intro/${skin}-map.jpg)` }} />
      <p className="evi-body">{t(`intro.skin.${skin}` as StringKey)}</p>
      {points.length > 0 ? (
        <dl className="evi-points">
          {points.map((k) => (
            <div key={k}><dt>{t(`intro.skin.${skin}.${k}.h` as StringKey)}</dt><dd>{t(`intro.skin.${skin}.${k}` as StringKey)}</dd></div>
          ))}
        </dl>
      ) : import.meta.env.DEV && <Pending />}
      </div>
    </div>
  );
}
