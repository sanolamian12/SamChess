/**
 * 병원 — 치료실 현황 · 입원 (트랙 11h, 2026-09-18).
 *
 * 농지(`FarmScreen`)와 같은 두 걸음이다 (2026-12-13 기획자):
 *
 * ```
 * [←] 병원
 * ┌ (병원 Lv3)        │ 🛏×3  🤕×2 ┐   ← 현황판 한 줄 — 치료실(병원이 가진 총수) · 부상 장수
 * ┌ 명령 ─ [ (탕약)   입원시키기   ] ┐   ← 탕약은 왼쪽 벽, 글자는 가운데
 *
 * [입원시키기] → 입원실 화면
 * [←] 입원시키기
 * ┌ 🤕   ×2 │ ⏳🛏   ×1 │ 🛏   ×1 ┐     ← 공용 머리 판(`HeadPanel`) 세 칸 — 환자 · 준비중 · 가용, 글 없이 아이콘 … 수
 * ┌ 입원실 ──────────────────────────┐   ← 열린 줄은 1 : 2 : 1 — 그림(왼쪽) · 글(가운데) · ⏳ 시간(오른쪽)
 * │ (쓰러진 꼬마)      조운      ⏳ 1분 │   ← 피격 → 퇴각 마지막 칸(`OfficerFallen`), 줄을 누르면 장수 상세
 * │ (모래시계 침상)    준비중    ⏳ 4분 │   ← 눌러도 아무 일 없다
 * │ (침상 · 초록 네온)  비었음     ⏳ - │   ← 침상을 누르면 입원시킬 장수 고르기
 * │ ~~ 🔒 레벨 4 해금 ~~(주홍 붓 획, 줄 통째) │   ← 자리는 늘 다섯, 줄 i는 병원 Lv i+1에 열린다
 * └──────────────────────────────────┘
 * ┌ 명령 ─ [ 뒤로 가기 ] ┐
 * ```
 *
 * ⚠ [입원시키기]는 지금 늘 켜져 있다(기획자 임시 지정) — 입원실 화면을 다 짠 뒤 「입원시킬 환자가 있을 때만」으로 되돌린다.
 *
 * ────────────────────────────────────────────────────────────────
 * 치료실 한 줄은 「치료 중 → 쿨타임 → 비었음」이다
 * ────────────────────────────────────────────────────────────────
 *
 * 치료는 **즉시가 아니라 1분**이고 방은 그 뒤 **5분 더 쉰다**(GDD §5.7). 그래서 환자
 * 이름이 보이는 것은 첫 1분뿐이고, 나머지 5분은 누가 쓰고 나갔는지 모르는 쿨타임이다 —
 * 나은 장수의 치료 기록은 `syncCity()`가 지운다. 줄은 `hospitalWards()`(meta)가 내고
 * **번호는 그릴 때 매긴다**(방에 정체성이 없다 — 그 함수의 주석 참조).
 *
 * ────────────────────────────────────────────────────────────────
 * 입원은 서버가 한다 — 못 닿으면 물러나지 않는다
 * ────────────────────────────────────────────────────────────────
 *
 * `roster`·`hospitalBusy`가 서버 소유라(A2) 로컬로 `applyHeal`을 부르고 `PUT`하면 되쓰인다 —
 * 화면에서만 입원한 유령이 된다. 그래서 `null`은 「아무것도 안 바뀌었다」(`server.offline`)다.
 * 시간 표기는 **분 단위**(올림)이고 1분이 안 남으면 「1분 이내」다(기획자 지정).
 */

import { PlaceBar } from './PlaceBar.tsx';
import { useEffect, useMemo, useState } from 'react';
import { officerById } from '@samchess/data';
import {
  freeRooms, hospitalRooms, hospitalWards,
  isHealing, isInjured, buildingLevel, cityWorks, guideCue, pendingGuide,
} from '@samchess/meta';
import { useCue, useGuide } from './useGuide.tsx';
import { cueSelect } from './guideScript.ts';
import type { PlayerProfile } from '@samchess/meta';
import type { OfficerId } from '@samchess/rules';
import { CityActionRejected, healOnServer } from '../meta/city.ts';
import { currentSession } from '../meta/auth.ts';
import { pickOfficerNameById } from '../i18n/story.ts';
import { Say } from './Steward.tsx';
import { CmdPanel } from './CmdPanel.tsx';
import { WorkLine } from './WorkSeal.tsx';
import { buildingBackdrop } from './backdrop.ts';
import { BusyVeil } from './BusyVeil.tsx';
import { ScreenChrome } from './ScreenChrome.tsx';
import { formatHealLeftShort } from './healTime.ts';
import { t } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';
import { GameIcon, IconCount } from './GameIcon.tsx';
import { buildingNameText } from './buildingText.ts';
import { BuildingLevel } from './LevelBadge.tsx';
import { OfficerFallen } from './OfficerArt.tsx';
import { OfficerDetailModal } from './OfficerDetail.tsx';
import { OfficerPickModal } from './OfficerListScreen.tsx';
import { HeadPanel } from './HeadPanel.tsx';
import { stripBackArrow } from './RankingCommon.tsx';
import { offlineSay } from '../meta/storage.ts';

/** 입원실 줄은 늘 다섯 — 병원 최고 Lv5 = 치료실 다섯. 못 연 줄은 「레벨 N 해금」으로 가린다(농지 보초병 배치와 같은 결) */
const ROWS = 5;

/** 다시 그리는 주기 — 표기가 분 단위라 초마다 그릴 까닭이 없다. 판정엔 안 쓴다 */
const REDRAW_MS = 5_000;

const nameOf = (id: OfficerId): string => pickOfficerNameById(id, officerById.get(id)?.name ?? id);

export function HospitalScreen({ profile, onBack, onChange }: {
  profile: PlayerProfile;
  onBack: () => void;
  onChange: (next: PlayerProfile) => void;
}): React.JSX.Element {
  useLang(); // 언어가 바뀌면 다시 그린다
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), REDRAW_MS);
    return () => window.clearInterval(id);
  }, []);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 병원(현황 · 명령) · 입원실 화면 (2026-12-13 기획자) — 화면을 나갔다 오면 병원부터 */
  const [view, setView] = useState<'home' | 'admit'>('home');
  /** 진료중 줄을 눌러 연 장수 — 장수 상세가 떠 있는 동안만 */
  const [cardOf, setCardOf] = useState<OfficerId | null>(null);

  const rooms = hospitalRooms(profile);
  const free = freeRooms(profile, now);
  const wards = hospitalWards(profile, now);
  const cooling = wards.filter((w) => w.state === 'cooldown').length;
  const admitView = view === 'admit';

  /** 부상 장수 — 치료 중인지만 가른다(부상은 저절로 안 낫는다, 2026-12-14) */
  const injured = useMemo(() => Object.entries(profile.roster)
    .filter(([, inst]) => isInjured(inst, now))
    .map(([id, inst]) => ({ id: id as OfficerId, healing: isHealing(inst, now) })),
  [profile.roster, now]);
  const waiting = injured.filter((o) => !o.healing).length;

  /**
   * [입원실 가기]가 안 되는 이유 — 병원이 없을 때뿐(2026-12-14 기획자). 그전에는 환자 · 빈 방이 없으면 막았는데, 그러면 침상이 하나인 병원은
   * 한 명을 넣고 나면 입원실에 못 들어가 누가 누웠는지 볼 수 없었다. 이제는 늘 들어가 진료중 · 준비중의 남은 시간을 보며 기다리다
   * 공실이 되면 곧장 넣는다(환자가 없으면 침상을 누를 때 의원이 말한다)
   */
  const admitBlocked = rooms <= 0 ? t('hospital.notBuilt') : null;
  /** 휴면 도시(2026-12-28) — 입원실은 그대로 열리고(누운 장수는 끝까지 낫는다) **새 입원만** 막는다. 까닭은 의원이 말한다 */
  const asleep = !cityWorks(profile, now);

  /** 서버에 시키고 받은 프로필로 갈아 끼운다 — 못 닿았으면 아무것도 안 바뀌었다고 말한다 */
  const run = (call: () => Promise<PlayerProfile | null>, after?: (next: PlayerProfile) => void): void => {
    setError(null);
    setBusy(true);
    void (async () => {
      try {
        const next = await call();
        if (next) { onChange(next); after?.(next); } else setError(offlineSay());
      } catch (e) {
        setError(e instanceof CityActionRejected ? e.message : String(e));
      } finally {
        setBusy(false);
        setNow(Date.now());
      }
    })();
  };

  // 의원의 말 — 병원 · 입원실 두 걸음마다 다르다 (2026-12-18 기획자, 첫 병원). 고르기 · 장수 상세가 떠 있으면 기다린다
  const guideAt = admitView ? 'hospitalWard' as const : 'building' as const;
  const guideCtx = { building: 'hospital' };
  const guide = useGuide(profile, onChange, pendingGuide(profile, guideAt, guideCtx), `hospital-${guideAt}`, {}, picking || cardOf !== null || busy);
  const cue = picking || cardOf ? null : guideCue(profile, guideAt, guideCtx);
  useCue(cue, cueSelect(profile, cue));

  /** 입원 — 서버가 방을 잡는다(고르기 판은 고르는 순간 닫혔다) */
  const admit = (id: OfficerId): void => run(() => healOnServer(id));

  return (
    <ScreenChrome
      backdrop={buildingBackdrop('hospital')}
      className="scr-place scr-building-hospital"
      account={currentSession()?.email ?? null}
    >
      <PlaceBar title={admitView ? t('hospital.wards.title') : t('place.hospital')} onHome={onBack} />

      {!admitView && (<>

      {/* 운영 현황판 — 농지와 같은 틀(2026-12-07 기획자): 한 줄 두 칸(건물 아이콘 + 레벨 | 치료실 ×n · 부상 장수 ×n) */}
      <div className="place-panel hsp-status" data-field="status">
        <div className="bst-top">
          <span data-field="level"><BuildingLevel id="hospital" name={buildingNameText('hospital')} level={buildingLevel(profile, 'hospital')} /></span>
          {/* 「치료실 3개 · 부상 장수 2명」을 그림 + 수로(기획자 2026-10-26) — 이름은 올리면 */}
          <span className="bst-side bst-row">
            <span data-field="rooms"><IconCount name="hosp-ward" label={t('hospital.summary.rooms', { n: rooms })} n={rooms} /></span>
            <span data-field="injured"><IconCount name="st-injured" label={t('hospital.summary.injured', { n: injured.length })} n={injured.length} /></span>
          </span>
        </div>
        {rooms > 0 && <WorkLine profile={profile} now={now} />}
        {/* 아랫줄(치료실마다 상태 그림 + 남은 시간)은 2026-12-13 기획자 지정으로 걷었다 — 윗줄 한 줄만 */}
      </div>

      {/* 명령 판 — 화면 바닥(`.place-body`의 `margin-top: auto`) */}
      <div className="place-body">
        {/* 공용 바닥 명령 판(2026-12-03) — 말풍선은 단추 수에 안 세게 `extra`로. 안 되는 이유는 의원이 말한다(2026-11-19 기획자) */}
        <CmdPanel className="hsp-home" extra={<>
          <Say text={asleep && rooms > 0 && !guide.node ? t('reason.heal.asleep') : null} who="doctor" level={profile.cityLevel} name="asleep" />
          <Say text={error} who="doctor" level={profile.cityLevel} name="error" repeat />
        </>}>
            {/* [입원실 가기] — 병원이 있으면 늘 켠다 (2026-12-14 기획자, 옛 [입원시키기]는 환자 · 빈 방이 있을 때만 켜졌다) */}
            <button
              className="btn wide primary hsp-admit-btn"
              data-action="admit"
              disabled={busy || admitBlocked !== null}
              onClick={() => { setError(null); setView('admit'); }}
            >
              {/* 탕약은 단추 왼쪽 벽, 글자는 단추 가운데 (2026-12-13 기획자) */}
              <GameIcon name="hosp-admit" label={t('hospital.admit')} className="hsp-admit-ic" />
              <span className="lbl">{t('hospital.admit')}</span>
            </button>
        </CmdPanel>

      </div>
      </>)}

      {admitView && (
      <>
        {/* 머리 판 — 공용 머리 판(`HeadPanel`, 병영 · 장터 홈과 같은 상자 · 폭) 세 칸, 글 없이 아이콘 … 수 (2026-12-13 기획자):
            환자(부상 장수 전부) · 준비중(쿨타임 방) · 가용(빈 방). 아이콘은 칸 왼쪽 벽, ×n은 오른쪽 벽 */}
        <HeadPanel field="counts" className="hsp-head" cells={[
          { key: 'patients', icon: 'st-injured', label: t('hospital.count.patients'), value: `×${injured.length}`, valueField: 'n' },
          { key: 'cooldown', icon: 'hosp-cooldown', label: t('hospital.slot.cooldown'), value: `×${cooling}`, valueField: 'n' },
          { key: 'free', icon: 'hosp-ward', label: t('hospital.count.free'), value: `×${free}`, valueField: 'n' },
        ]} />

        {/* 가운데 판 — 「입원실」 + 줄 다섯. 열린 줄은 세 칸 1 : 2 : 1 (2026-12-13 기획자):
            [그림(왼쪽)] [비었음 · 장수 이름 · 준비중(가운데)] [⏳ 남은 시간 · ⏳ -(오른쪽)].
            비었음 = 침상이 크게 · 초록 네온, 누르면 환자 고르기 / 진료중 = 쓰러진 꼬마, 줄을 누르면 장수 상세 / 준비중 = 눌러도 아무 일 없다 */}
        <section className="place-panel hsp-wardlist" data-field="wardList">
          <p className="hsp-wardlist-ttl">{t('hospital.wards.title')}</p>
          <div className="hsp-rows">
            {Array.from({ length: ROWS }, (_, i) => {
              if (i >= rooms) {
                // 잠긴 줄 — 줄 통째로 주홍 붓 획(줄 i는 병원 Lv i+1에 열린다)
                return (
                  <div key={i} className="hsp-wrow" data-row={i} data-locked="1">
                    <span className="frm-stroke frm-stroke-locked hsp-lock">
                      <GameIcon name="mk-lock" label={t('farm.slot.locked', { n: i + 1 })} className="hsp-lock-ic" />
                      {t('farm.slot.locked', { n: i + 1 })}
                    </span>
                  </div>
                );
              }
              const w = wards[i] ?? { state: 'empty' as const };
              const left = w.state === 'empty' ? null : (w.state === 'healing' ? w.healedAt : w.freeAt) - now;
              const time = (
                <span className="left" data-field="left">
                  <GameIcon name="mk-inprogress" label={t('hospital.wards.title')} className="hsp-hourglass" />
                  <span>{left === null ? '-' : formatHealLeftShort(left)}</span>
                </span>
              );
              if (w.state === 'empty') {
                return (
                  <div key={i} className="hsp-wrow" data-row={i} data-state="empty">
                    <span className="art">
                      <button className="hsp-bench-btn" data-action="pickPatient" title={t('hospital.pick.title')}
                        onClick={() => { if (asleep) { setError(t('reason.heal.asleep')); return; } if (waiting === 0) { setError(t('hospital.admit.none')); return; } setError(null); setPicking(true); }}>
                        <GameIcon name="hosp-ward" label={t('hospital.pick.title')} />
                      </button>
                    </span>
                    <span className="mid">{t('hospital.ward.empty')}</span>
                    {time}
                  </div>
                );
              }
              if (w.state === 'healing') {
                return (
                  <div key={i} className="hsp-wrow" data-row={i} data-state="healing" data-officer={w.officer}
                    role="button" tabIndex={0} onClick={() => { setError(null); setCardOf(w.officer); }}>
                    <span className="art"><OfficerFallen officer={w.officer} className="hsp-fallen" /></span>
                    <span className="mid">{nameOf(w.officer)}</span>
                    {time}
                  </div>
                );
              }
              return (
                <div key={i} className="hsp-wrow" data-row={i} data-state="cooldown">
                  <span className="art"><GameIcon name="hosp-cooldown" label={t('hospital.slot.cooldown')} className="hsp-cool-ic" /></span>
                  <span className="mid">{t('hospital.slot.cooldown')}</span>
                  {time}
                </div>
              );
            })}
          </div>
          <Say text={error} who="doctor" level={profile.cityLevel} name="error" repeat />
        </section>

        <div className="place-body hsp-body-admit" data-view="admit">
        <CmdPanel className="hsp-cmd">
          <button className="btn wide" data-action="admitBack" onClick={() => { setError(null); setView('home'); }}>
            <span className="lbl">{stripBackArrow(t('match.back'))}</span>
          </button>
        </CmdPanel>
        </div>
      </>
      )}

      {/* 환자 고르기 — 농지 보초병 배치와 같은 장수 고르기 판 (2026-12-14 기획자). 목록은 입원시킬 수 있는 장수
          (다쳤고 치료 중이 아닌 장수)만. 카드의 [선택하기]가 곧 입원이다 */}
      {picking && (
        <OfficerPickModal
          profile={profile}
          onChange={onChange}
          title={
            <span className="sqe-pick-ttl">
              <GameIcon name="bld-hospital" label={t('place.hospital')} />
              <span>{t('squad.pickPrompt')}</span>
            </span>
          }
          only={(officer) => {
            const inst = profile.roster[officer];
            return !!inst && isInjured(inst, now) && !isHealing(inst, now);
          }}
          pageSize={6}
          arrows
          selectGlow
          duty
          cardPick
          cardPickInLevels
          onPick={(officer) => { setPicking(false); admit(officer); }}
          onClose={() => { setPicking(false); setError(null); }}
        />
      )}

      {/* 입원한 장수 — 궁궐 · 병영 · 농지와 같은 장수 상세 */}
      {cardOf && (
        <OfficerDetailModal profile={profile} officer={cardOf} onChange={onChange} onClose={() => setCardOf(null)} />
      )}

      {guide.node}
      <BusyVeil busy={busy} scene="hospital" />
    </ScreenChrome>
  );
}
