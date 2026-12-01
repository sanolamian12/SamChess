/**
 * 궁궐 · 병영 · 장터 — 도시 안의 자리 (pptx 35·36쪽)
 *
 * 배경은 도시 레벨에 따라 갈린다 — `1~4`는 `eachBackground.png`, `5` 이상은
 * `eachBackground2.png`(기획자 지정). 나중에 레벨마다 더 잘게 나눌 예정이라
 * 그 경계는 `backdrop.ts`의 `placeTier()` 하나가 정한다.
 *
 * ────────────────────────────────────────────────────────────────
 * 세 자리가 지금 어디까지 이어지는가
 * ────────────────────────────────────────────────────────────────
 *
 * | 자리 | 지금 |
 * |---|---|
 * | **병영** | 머리 판(병영 Lv · 군량) · 중단 판(튜토리얼 진행 · 부대) · `[튜토리얼]` · `[출진 준비]` (2026-12-01, 부대 통합 5단계) |
 * | **궁궐** | 장수 일람(37~40쪽)과 도시 관리(41쪽) 두 갈래 |
 * | **장터** | 아직 없다. 상점·가챠가 붙을 자리다 |
 *
 * ────────────────────────────────────────────────────────────────
 * 문이 하나로 합쳐졌다 ★ (F · 45쪽 · §5-32)
 * ────────────────────────────────────────────────────────────────
 *
 * 예전에는 병영에 `3:3` · `5:5` 두 단추가 있었고 그것이 곧 「AI 대전」이었다.
 * 45쪽의 출전지 셋(`AI 연습 대전` · `온라인 실전` · `튜토리얼 시나리오`) 중
 * **앞의 둘이 [출정하기] 하나로 합쳐졌으므로**(상대가 사람인지 AI인지는 고르는 것이
 * 아니라 그때의 운이다) 출전지 화면은 **살아 있는 단추가 하나뿐**이 된다 —
 * 그런 화면은 §5-20의 「자리만 만든 것」이라 두지 않고, 셋을 병영에 그대로 편다.
 *
 * 참여 인원(3v3·5v5)은 [출정하기] 안의 첫 걸음으로 내려갔다 (45쪽 「구성을 선택해주세요.」).
 *
 * ────────────────────────────────────────────────────────────────
 * 궁궐은 랭킹과 같은 화풍이다 — **화면 하나씩** 옮긴다 (2026-09-02)
 * ────────────────────────────────────────────────────────────────
 *
 * 랭킹 화면(`RankingScreen.tsx`)이 먼저 간판·환경설정의 목판·두루마리 화풍을
 * 입었다(2026-08-27). 궁궐이 그다음이고(2026-09-02), **병영이 2026-09-16에
 * 뒤따랐다**(트랙 10d) — 셀렉터를 `.scr-place-palace`·`.scr-place-barracks`로
 * 좁혀서(`style.css`) 장터(`.scr-place-market`)는 아직 건드리지 않는다.
 * 뒤로 단추의 글자 화살표(`place.back`이 이미 「← 」를 물고 있다)는 랭킹처럼
 * 그림 화살표(`::before`)로 대신하므로, **리스킨한 자리에서만**
 * `stripBackArrow()`로 뗀다 — 장터는 아직 그림 화살표가 없어 글자 화살표가
 * 유일한 신호다(`RankingCommon.tsx`의 같은 함수 머리말 참조).
 */

import {
  SQUAD_MIN, buildingLevel, defenseRate, grainCap, grainCost, hasEmperor,
  growthCue, guideSeen, poolCap, poolUsed, sortieTutorialsDone, squadAt, squadPower, squadStateAt, sumTally,
  tutorialList, tutorialReady,
} from '@samchess/meta';
import type { DefenseSummary, PlayerProfile, SquadRole, TutorialId } from '@samchess/meta';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { fetchDefense } from '../meta/defense.ts';
import { reasonText } from '../i18n/reason.ts';
import { currentSession } from '../meta/auth.ts';
import { Say } from './Steward.tsx';
import { CityBonusMark } from './CityBonus.tsx';
import { placeBackdrop } from './backdrop.ts';
import type { PlaceId } from './backdrop.ts';
import { stripBackArrow } from './RankingCommon.tsx';
import { ScreenChrome } from './ScreenChrome.tsx';
import { GameIcon } from './GameIcon.tsx';
import { t } from '../i18n/index.ts';
import type { StringKey } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';
import { guidesEnabled } from './guideScript.ts';
import { buildingNameText } from './buildingText.ts';
import { BuildingLevel, CityLevelBadge } from './LevelBadge.tsx';
import { BlinkGlow } from './BlinkGlow.tsx';
import { BASIC_ICON, IntroPanel } from './TutorialListScreen.tsx';
import { pickOfficerNameById } from '../i18n/story.ts';
import { portraitUrl } from '../ui/art.ts';
import { OfficerArt } from './OfficerArt.tsx';


/** 그림 화살표(`::before`)를 입힌 자리 — 거기서만 문구의 「← 」를 뗀다.
    장터는 아직 리스킨 전이라 글자 화살표가 유일한 신호다(머리말 참조). */
const RESKINNED: readonly PlaceId[] = ['palace', 'barracks'];

export function PlaceScreen({ profile, place, onBack, onChange, onPrepare, onTutorial, onPlayTutorial, onEditSquad, onOfficers, onCity }: {
  profile: PlayerProfile;
  place: PlaceId;
  onBack: () => void;
  /** 궁궐 현황 판의 [이름 변경]이 서버에서 받은 계정을 갈아 끼우는 자리 (2026-09-18) */
  onChange: (next: PlayerProfile) => void;
  /** 병영의 [출진 준비] (2026-12-01 부대 통합 5단계) — [출정하기]는 그 뒤 화면으로 옮긴다 */
  onPrepare: () => void;
  /** 튜토리얼 목록 (G3, 2026-10-22) */
  onTutorial: () => void;
  /** 병영 중단 판의 「다음 튜토리얼」 종이 → 소개 패널 → [입장하기] — 튜토리얼 목록에서 판을 누른 것과 같은 길 (2026-12-01) */
  onPlayTutorial: (id: TutorialId) => void;
  /** 병영 중단 판의 부대 줄 → 그 칸의 부대 편집(빈 칸이면 새 부대) (2026-12-01 기획자) */
  onEditSquad: (role: SquadRole) => void;
  onOfficers: () => void;
  onCity: () => void;
}): React.JSX.Element {
  useLang();
  const [growthOn] = useState(guidesEnabled);
  // 자리 그림은 **시간대를 타지 않는다** — 원본이 자리별로만 그려져 있다.
  return (
    <ScreenChrome
      backdrop={placeBackdrop(place, profile.cityLevel)}
      className={`scr-place scr-place-${place}`}
      account={currentSession()?.email ?? null}
    >
      <div className="place-bar">
        <button className="btn ghost sm" data-action="back" onClick={onBack}>
          {RESKINNED.includes(place) ? stripBackArrow(t('place.back')) : t('place.back')}
        </button>
        <span className="place-nm">{t(`place.${place}`)}</span>
      </div>

      {/* 병영의 현황 판은 **`.place-body` 밖**, 제목 바 바로 밑이다 — 대장간의
          `.frg-status`와 같은 자리다. `.place-body`가 `margin-top: auto`로 문
          판을 바닥에 붙이므로(궁궐과 같은 결) 그 안에 넣으면 현황도 함께 내려와
          그림이 통째로 가려진다. */}
      {place === 'barracks' && <BarracksHead profile={profile} />}
      {place === 'barracks' && <BarracksBoard profile={profile} onPlayTutorial={onPlayTutorial} onEditSquad={onEditSquad} />}
      {place === 'palace' && <PalaceStatus profile={profile} />}

      <div className="place-body">
        {place === 'barracks' && (
          <BarracksDoors profile={profile} onPrepare={onPrepare} onTutorial={onTutorial} />
        )}
        {place === 'palace' && (
          /* 37쪽의 두 갈래. **[도시 관리]는 C2(41쪽)가 열었다** — 잠겨 있던 동안
             「아직 열리지 않았다」를 달아 둔 것이 「눌리는데 아무 일도 없으면
             「고장인가」가 남는다」에 대한 처리였다. */
          /* 단추는 이름만, 가운데 (2026-11-19 기획자 — 소개 글을 걷었다) */
          <section className="place-panel cmd-panel plc-cmds">
            {/* 장수 일람으로 이끈다 — 상세를 한 번 열어 볼 때까지(`officer.card`), 증축 표지가 없을 때만 (2026-11-14 기획자) */}
            <button className="btn wide" data-action="officers" onClick={onOfficers}
              data-guide-cue={growthOn && !growthCue(profile) && !guideSeen(profile, 'officer.card') ? '' : undefined}>
              <span className="lbl">{t('palace.officers')}</span>
            </button>
            {/* 첫 증축의 길(2026-11-13) — 증축할 채비가 됐거나 첫 증축 뒤 아직 안 지었으면 [도시 관리]가 빛난다 */}
            <button className="btn wide" data-action="city" data-guide-cue={growthOn && growthCue(profile) ? '' : undefined} onClick={onCity}>
              <span className="lbl">{t('palace.city')}</span>
            </button>
          </section>
        )}
        {/* 장터는 이 자리 화면을 거치지 않는다 (2026-09-24, pptx 76쪽) — 도시의 장터 자리가
            곧장 장터 홈(`MarketScreen`)을 연다. 홈이 곧 현황판·명령판이라 자리 화면이 한 겹 더
            있으면 [가챠] 하나만 든 빈 걸음이 된다 */}
      </div>
    </ScreenChrome>
  );
}

/**
 * 궁궐의 현황 판 — 도시의 얼굴 (2026-09-18, 기획자 지정).
 *
 * ```
 *              테스트도시              [이름 변경]
 *   도시 Lv4      황제 : 옹립
 *   궁궐 Lv1      등용 장수 : 13 / 60 명
 * ```
 *
 * 두 단 · 왼쪽 정렬이고 줄이 곧 주제다 — 윗줄은 도시(레벨 · 황제), 아랫줄은 궁궐(레벨 ·
 * 궁궐이 정하는 등용 한도). [이름 변경]은 판 오른쪽 벽에 붙는다(2026-09-18 두 번째 지정).
 *
 * 이 넷만 적는다 — 증축에 드는 자재는 증축을 고르는 자리(도시 관리)에 남았다.
 * 글꼴은 병영 현황 판의 「병영 Lv1」(`.bar-level`)과 같다.
 *
 * **값은 규칙이 낸다** — `hasEmperor()`(보관함에 있어도 옹립이다 · 증축 조건과 같은 셈) ·
 * `poolCap()`/`poolUsed()`(궁궐이 정하는 등용 한도). 화면이 따로 셈하면 하나가 낡는다.
 *
 * **도시 이름 · [이름 변경]은 메인으로 옮겼다** (2026-11-19 기획자) — 이름은 메인 머리에 이미 있다(`CityRename.tsx`).
 */
function PalaceStatus({ profile }: {
  profile: PlayerProfile;
}): React.JSX.Element {
  const emperor = hasEmperor(profile);
  return (
    <>
    <section className="place-panel plc-status" data-field="palaceStatus">
      <div className="plc-grid">
        {/* 도시 레벨 — [도시 아이콘(메인 머리의 도시 Lv와 같은 `tab-city`)][장수 레벨과 같은 배지] (2026-11-19 기획자). 아랫줄 궁궐과 칸 · 간격이 같아 세로로 줄이 맞는다.
            오른쪽 칸은 위 줄 장수 · 아래 줄 황제 — 메인 머리(위 도시 Lv, 그 밑 장수)와 같은 결로 */}
        <span className="plc-cell" data-field="cityLevel" data-level={profile.cityLevel}>
          <span className="bld-lv plc-city-lv" title={t('city.summary.level', { level: profile.cityLevel })}>
            <GameIcon name="tab-city" label={t('city.summary.level', { level: profile.cityLevel })} />
            <CityLevelBadge level={profile.cityLevel} />
          </span>
          <span className="plc-lv-name">{t('main.cityLevel')}</span>
        </span>
        <span className="plc-cell" data-field="pool"><GameIcon name="tab-officer" label={t('palace.pool', { have: poolUsed(profile), max: poolCap(profile) })} text /></span>
        <span className="plc-cell" data-field="palaceLevel">
          <BuildingLevel id="palace" name={buildingNameText('palace')} level={buildingLevel(profile, 'palace')} />
          {/* 배지 오른쪽에 이름 — 「도시」 · 「궁궐」 (2026-11-27 기획자) */}
          <span className="plc-lv-name">{buildingNameText('palace')}</span>
        </span>
        <span className="plc-cell" data-field="emperor" data-emperor={emperor ? '1' : '0'}>
          {/* 황제 — E급 표지 + 「황제」(2026-11-19 기획자): 없으면 회색조 · 회색 글자, 있으면 제 색 + 금빛 후광 · 검은 글자. 옹립 여부는 올리면 */}
          <span className="plc-emperor" title={t('palace.emperor', { state: emperor ? t('city.emperor.yes') : t('city.emperor.no') })}>
            <span className="plc-emperor-mark">
              {emperor && <BlinkGlow tone="gold" className="bld-glow" />}
              <img src="icons/grade-e.png" alt="" draggable={false} />
            </span>
            <span className="plc-emperor-name">{t('city.emperor')}</span>
          </span>
        </span>
      </div>
    </section>
    </>
  );
}

/**
 * 병영의 머리 판 — 장터 홈의 머리 판(`MarketScreen`의 `.mkt-status`)과 같은 꼴 (2026-12-01 기획자, 부대 통합 5단계).
 * 왼쪽에 병영 메달 + 레벨 배지, 오른쪽에 군량 `n / 상한`. 상자 · 칸은 장터의 것을 그대로 쓴다(`mkt-status` · `mkt-lv` · `mkt-cur`) —
 * 「상단 판의 레벨 배지는 하나의 크기」(`--top-lv-h`)도 그 목록에 이미 들어 있다.
 */
function BarracksHead({ profile }: { profile: PlayerProfile }): React.JSX.Element {
  const atk = squadAt(profile, 'attack');
  // 공격군의 참가비(인원수)도 못 내면 못 나간다 — 그때만 숫자를 붉게 · 무관이 말한다
  const low = profile.grain < grainCost(atk?.picks.length ?? SQUAD_MIN);
  return (
    <section className="place-panel mkt-status bar-head" data-field="status">
      <span className="mkt-lv" data-field="level">
        <BuildingLevel id="barracks" name={buildingNameText('barracks')} level={buildingLevel(profile, 'barracks')} />
      </span>
      <span className="mkt-cur bar-grain" data-field="grain" data-low={low ? '1' : '0'} data-grain={profile.grain}>
        <img src="market/grain.png" alt={t('main.grain')} title={t('main.grain')} />
        <b className="v">{profile.grain}</b>
        <span className="cap">/ {grainCap(profile)}</span>
        {/* 최대 군량을 늘린 컬렉션이 있으면 인장 — 도시 관리 · 농지와 같은 표지 (2026-10-15) */}
        <CityBonusMark profile={profile} keys={['grainCap']} />
      </span>
      <Say text={low ? t('barracks.lowGrain') : null} who="army" level={profile.cityLevel} name="lowGrain" />
    </section>
  );
}

/**
 * 병영의 중단 판 — 튜토리얼 진행 · 부대 (2026-12-01 기획자, 부대 통합 5단계)
 *
 * ```
 * 튜토리얼 진행                    📜 2 / 5   🏅 1   ← 기본은 마친 수 / 모든 수, S급은 마친 수만
 * ┌ 대자보 종이 ─────────────┐
 * │ 🎖 책략과 아이템            │                    ← 지금 차례의 판(아이콘 + 이름). 다 끝냈으면 「모든 튜토리얼을 마쳤습니다」
 * └─────────────────────────┘
 * ─────────────────────────────
 * 부대
 * ⚔ (King) ♜♚♝ 3 💪 1,234 ✔   🏅   12 (57%)   ← 공격군 — 부대정보 여섯 칸(`ForceLine`) · 승리 수 (승률)
 * 🪖 (?) ━━━━ 미편성 ━━━━━━━━   🏅    3 (75%)   ← 수성군 — 비었으면 검은 장수 + 붓 획 · 수성 성공 (방어율)
 * ```
 *
 * 부대 두 줄은 한 그리드라 칸이 세로로 맞는다. 이름 글자 대신 메달이라(2026-12-01 기획자 셋째 — 몽골어에서 이름이 접혔다) 언어마다 폭이 같다.
 *
 * 튜토리얼 수는 보이는 판(`tutorialList`, 안 보이는 S급은 빠진다) 중 준비된 것.
 * 공격군의 승률은 그 칸의 부대 전적(`Squad.record`)에서 승 ÷ 판(무승부 포함), 수성군의 수성 성공 · 방어율은 방어 기록(서버, `GET /defense`) —
 * 못 닿으면 「—」.
 */
function BarracksBoard({ profile, onPlayTutorial, onEditSquad }: {
  profile: PlayerProfile; onPlayTutorial: (id: TutorialId) => void; onEditSquad: (role: SquadRole) => void;
}): React.JSX.Element {
  const [defense, setDefense] = useState<DefenseSummary | null>(null);
  useEffect(() => {
    let alive = true;
    void fetchDefense().then((d) => { if (alive && d) setDefense(d.summary); });
    return () => { alive = false; };
  }, []);
  const atk = sumTally(squadAt(profile, 'attack')?.record ?? {});
  const open = sortieTutorialsDone(profile);
  return (
    <section className="place-panel bar-status bar-board" data-field="board">
      <TutorialProgress profile={profile} onPlay={onPlayTutorial} />
      <div className="bar-sect" data-field="squads">
        <div className="bar-row"><span className="bar-ttl">{t('barracks.col.squads')}</span></div>
        <div className="bar-forces">
          <ForceLine profile={profile} role="attack" iconLabel={t('records.result.win')} open={open} onEdit={onEditSquad}
            n={atk.wins} rate={atk.plays === 0 ? null : atk.wins / atk.plays} />
          <ForceLine profile={profile} role="defense" iconLabel={t('barracks.held')} open={open} onEdit={onEditSquad}
            n={defense?.held ?? null} rate={defense ? defenseRate(defense) : null} />
        </div>
      </div>
    </section>
  );
}

/** 진행 — 기본(마친 수 / 모든 수) · S급(마친 수)과 다음 판(끝내지 않은 열린 판 가운데 맨 앞, 전투 기초 → S급 역사 순서 — 튜토리얼 목록의 「다음」 표와 같은 셈) */
function tutorialProgress(profile: PlayerProfile): { basicDone: number; basicAll: number; sDone: number; next: TutorialId | null } {
  const rows = tutorialList(profile).filter((r) => !r.id.startsWith('s-') || tutorialReady(r.id));
  const basic = rows.filter((r) => !r.id.startsWith('s-'));
  return {
    basicDone: basic.filter((r) => r.status === 'done').length,
    basicAll: basic.length,
    sDone: rows.filter((r) => r.id.startsWith('s-') && r.status === 'done').length,
    next: rows.find((r) => r.status === 'open')?.id ?? null,
  };
}

function TutorialProgress({ profile, onPlay }: { profile: PlayerProfile; onPlay: (id: TutorialId) => void }): React.JSX.Element {
  const { basicDone, basicAll, sDone, next } = tutorialProgress(profile);
  /** 소개 패널을 띄울 자리(`.scr`) — 판(`.place-panel`)이 넘친 것을 잘라 내므로 화면에 포털로 띄운다(컬렉션 인장 팝업과 같은 결) */
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  const officer = next?.startsWith('s-') ? next.slice(2) : null;
  const name = next === null ? t('barracks.tutorial.allDone')
    : officer ? t('tut.s.row', { name: pickOfficerNameById(officer, officer) })
    : t(`tut.${next}` as StringKey);
  return (
    <div className="bar-sect" data-field="tutorial" data-basic-done={basicDone} data-basic-all={basicAll} data-s-done={sDone} data-next={next ?? ''}>
      <div className="bar-row">
        <span className="bar-ttl">{t('barracks.tutorial.progress')}</span>
        <span className="bar-tut-cnt">
          <span className="bar-tut-n" data-k="basic"><GameIcon name="cel-scroll" label={t('tut.tab.basic')} /><b>{basicDone} / {basicAll}</b></span>
          <span className="bar-tut-n" data-k="s"><GameIcon name="rec-collection" label={t('tut.tab.s')} /><b>{sDone}</b></span>
        </span>
      </div>
      {/* 지금 차례의 판은 대자보 종이 한 장 위에 (2026-12-01 기획자 셋째). 누르면 튜토리얼 목록에서 판을 누른 것과 같이
          소개 패널 → [입장하기] (기획자 넷째). 다 끝냈으면 누를 것이 없다 */}
      <button type="button" className="bar-tut-next" data-action="tutorialNext" disabled={next === null}
        onClick={(e) => { if (next !== null) setLayer(((e.currentTarget as HTMLElement).closest('.scr') as HTMLElement | null) ?? document.body); }}>
        {next !== null && !officer && <GameIcon name={BASIC_ICON[next] ?? 'tut-unique'} label={name} />}
        {officer && <img className="bar-tut-face" src={portraitUrl(officer)} alt="" draggable={false} />}
        <span className="bar-tut-name">{name}</span>
        {next !== null && <GameIcon name="skill-preview-badge" label={t('barracks.tutorial.progress')} className="bar-tut-go" />}
      </button>
      {layer && next !== null && createPortal(
        <IntroPanel
          id={next} done={false}
          title={officer ? t('tut.s', { name: pickOfficerNameById(officer, officer) }) : name}
          onEnter={() => { setLayer(null); onPlay(next); }}
          onClose={() => setLayer(null)}
        />,
        layer,
      )}
    </div>
  );
}

/**
 * 부대 한 줄 (2026-12-01 기획자 넷째) — 상대 도시의 군사 목록 한 줄과 같은 결.
 *
 * ```
 * [메달] │ 부대정보 ────────────────────────────────────────── │ [승리 수 (비율)]
 *  ⚔    │ (King 얼굴) ♜♚♝ 3  💪 1,234  ✔(옥색 체크 · 덜 차면 ⚠)    │ 🏅    12 (57%)
 *  🪖   │ (검은 장수 ?) ━━━━━━━━━━ 미편성 ━━━━━━━━━━━━━━━━━━━━━━━━ │ 🏅     0 (—)
 * ```
 *
 * 메달은 공격군 교차한 칼 · 수성군 투구, 기물 수 아이콘은 공격군 청색 · 수성군 적색. 전투력은 성립한 부대만(`squadPower`) — 덜 찬 부대는 「—」.
 * 승리 수는 네 자리를 미리 잡고 오른쪽 정렬, 비율은 소수 첫째 자리에서 반올림한 퍼센트. 수성군의 수는 수성 성공 · 방어율(서버 `GET /defense`).
 *
 * 줄은 부모 그리드(`.bar-forces`)의 열을 그대로 받는 단추(`subgrid`)라 두 줄의 칸이 세로로 맞는다. **전투 기초 다섯을 끝내야 눌린다**
 * (`sortieTutorialsDone` — [출진 준비]와 같은 문) — 누르면 그 칸의 부대 편집으로 곧장(빈 칸이면 새 부대).
 */
function ForceLine({ profile, role, iconLabel, n, rate, open, onEdit }: {
  profile: PlayerProfile; role: SquadRole; iconLabel: string; n: number | null; rate: number | null;
  open: boolean; onEdit: (role: SquadRole) => void;
}): React.JSX.Element {
  const pct = rate === null ? '—%' : `${Math.round(rate * 100)}%`;
  const state = squadStateAt(profile, role);
  const squad = squadAt(profile, role);
  const attack = role === 'attack';
  const king = squad?.picks.find((p) => p.piece === 'King' && p.officer)?.officer ?? null;
  const power = squad && state === 'done' ? squadPower(profile, squad) : null;
  return (
    <button type="button" className="bar-force" data-action="editSquad" data-role={role} data-state={state}
      data-n={n ?? ''} data-rate={rate ?? ''} data-power={power ?? ''} disabled={!open} onClick={() => onEdit(role)}>
      <GameIcon name={attack ? 'mode-attack-badge' : 'tut-next'}
        label={t(attack ? 'barracks.force.attack' : 'barracks.squad.defense')} className="bar-force-badge" />
      {state === 'empty' || !king ? (
        <span className="bar-king bar-king-unknown" data-field="king">
          <OfficerArt officer={UNKNOWN_STAND} primary="portrait" className="bar-king-img bar-king-shadow" />
          <b className="bar-king-q">?</b>
        </span>
      ) : (
        <span className="bar-king" data-field="king" title={pickOfficerNameById(king, king)}>
          <OfficerArt officer={king} primary="portrait" className="bar-king-img" />
        </span>
      )}
      {state === 'empty' ? (
        <span className="frm-stroke frm-stroke-locked bar-force-mark" data-field="unformed">
          <span className="bar-mark-t">{t('barracks.squad.unformed')}</span>
        </span>
      ) : (
        <>
          <GameIcon name={attack ? 'mode-3v3' : 'mode-3v3-foe'} label={t('barracks.force.count')} className="bar-force-ic" />
          <b className="bar-force-num" data-field="count">{squad?.picks.filter((p) => p.officer).length ?? 0}</b>
          <GameIcon name="stat-power-badge" label={t('barracks.force.power')} className="bar-force-badge bar-force-pwic" />
          <b className="bar-force-num bar-force-pw" data-field="power">{power === null ? '—' : power.toLocaleString()}</b>
          <GameIcon name={state === 'done' ? 'mk-done-blue' : 'mk-warn'}
            label={t(state === 'done' ? 'barracks.squad.formed' : 'barracks.squad.partial')} className="bar-force-badge bar-force-ok" />
        </>
      )}
      <span className="bar-force-v">
        <GameIcon name="rec-win" label={iconLabel} />
        {/* 수와 괄호를 붙이고 괄호 안은 「100%」 폭을 미리 잡아 오른쪽 정렬 — 「0(  0%)」 (2026-12-01 기획자) */}
        <span className="bar-force-vr"><b className="v">{n ?? '—'}</b><span className="rate">(<span className="pct">{pct}</span>)</span></span>
      </span>
    </button>
  );
}

/** 미편성 자리의 검은 장수 — 장수 모집 카드의 실루엣과 같은 그림(`brightness(0)`)이고 누구인지는 뜻이 없다 */
const UNKNOWN_STAND = 'gwan-u';   // 장수로 바로 읽히는 실루엣(2026-12-01 기획자 — 관우)

/**
 * 병영의 명령 판 — [튜토리얼] · [출진 준비] 둘 (2026-12-01 기획자, 부대 통합 5단계).
 * [부대 관리] · [출정하기]는 [출진 준비] 뒤 화면으로 들어간다. [출진 준비]는 전투 기초 다섯을 끝내야 열린다(`sortieTutorialsDone`) —
 * 막혀 있으면 무관이 그 까닭을 말한다(판 안에 숨었다 나타나는 줄을 두지 않는다).
 *
 * **단추는 판때기의 직계 자식이다** — 스모크가 `.scr-place-barracks .place-panel > .btn`으로 문을 센다.
 */
function BarracksDoors({ profile, onPrepare, onTutorial }: {
  profile: PlayerProfile;
  onPrepare: () => void;
  onTutorial: () => void;
}): React.JSX.Element {
  const open = sortieTutorialsDone(profile);
  const why = open ? null : reasonText({ reason: '', code: 'tutorial.required' });
  return (
    <section className="place-panel cmd-panel bar-doors">
      <button className="btn wide" data-action="tutorial" onClick={onTutorial}>
        <span className="lbl">{t('barracks.tutorial')}</span>
      </button>
      <button className="btn wide" data-action="prepare" disabled={!open} data-blocked={open ? undefined : 'tutorial.required'} onClick={onPrepare}>
        <span className="lbl">{t('barracks.prepare')}</span>
      </button>
      <Say text={why} who="army" level={profile.cityLevel} name="sortieBlocked" code={open ? '' : 'tutorial.required'} />
    </section>
  );
}
