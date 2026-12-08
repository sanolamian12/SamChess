/**
 * 병원 — 치료실 현황 · 입원 (트랙 11h, 2026-09-18).
 *
 * 위는 **운영 현황판**(병원 레벨 · 치료실 수 · 부상 장수 수, 그리고 치료실마다 한 줄),
 * 아래는 **명령 판**([입원시키기])이다 — 대장간 홈(`ForgeScreen`)과 같은 틀. 나가는 문은 제목 바의
 * 뒤로 화살표 하나다(판 아래 [뒤로 가기]는 기획자 지정으로 뺐다).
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
  HEAL_MS, INJURY_PENALTY, ROOM_CYCLE_MS, freeRooms, healMsFor, hospitalRooms, hospitalWards,
  injuryHealsAt, isHealing, isInjured, nextRoomFreeAt, buildingLevel,
} from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import type { OfficerId } from '@samchess/rules';
import { CityActionRejected, healOnServer } from '../meta/city.ts';
import { currentSession } from '../meta/auth.ts';
import { pickOfficerNameById } from '../i18n/story.ts';
import { Say } from './Steward.tsx';
import { CmdPanel } from './CmdPanel.tsx';
import { buildingBackdrop } from './backdrop.ts';
import { BusyVeil } from './BusyVeil.tsx';
import { ScreenChrome } from './ScreenChrome.tsx';
import { CityBonusMark, Sentence, Span, formatSpan } from './CityBonus.tsx';
import { formatHealLeft, formatHealLeftShort } from './healTime.ts';
import { t } from '../i18n/index.ts';
import { useLang } from '../i18n/useLang.ts';
import { GameIcon, IconCount } from './GameIcon.tsx';
import { LevelBadge } from './LevelBadge.tsx';
import { buildingNameText } from './buildingText.ts';
import { BuildingLevel } from './LevelBadge.tsx';

/** 다시 그리는 주기 — 표기가 분 단위라 초마다 그릴 까닭이 없다. 판정엔 안 쓴다 */
const REDRAW_MS = 5_000;

/** 남은 시간 — 장수 카드의 [부상] 라벨과 같은 표기 (`healTime.ts`) */
const formatLeft = formatHealLeft;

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

  const rooms = hospitalRooms(profile);
  const wards = hospitalWards(profile, now);
  const free = freeRooms(profile, now);

  /** 부상 장수 — 기다리는 사람이 먼저, 그 안에서 자연 회복이 먼 사람이 위(병원이 가장 아끼는 사람) */
  const injured = useMemo(() => Object.entries(profile.roster)
    .filter(([, inst]) => isInjured(inst, now))
    .map(([id, inst]) => ({
      id: id as OfficerId,
      level: inst.level,
      healing: isHealing(inst, now),
      left: (injuryHealsAt(inst) ?? now) - now,
    }))
    .sort((a, b) => Number(a.healing) - Number(b.healing) || b.left - a.left),
  [profile.roster, now]);
  const waiting = injured.filter((o) => !o.healing).length;

  /** [입원시키기]가 안 되는 이유 — 되면 `null` */
  const admitBlocked = rooms <= 0 ? t('hospital.notBuilt')
    : waiting === 0 ? t('hospital.admit.none')
    : free <= 0 ? t('hospital.admit.full', { time: formatLeft((nextRoomFreeAt(profile, now) ?? now) - now) })
    : null;

  /** 서버에 시키고 받은 프로필로 갈아 끼운다 — 못 닿았으면 아무것도 안 바뀌었다고 말한다 */
  const run = (call: () => Promise<PlayerProfile | null>, after?: (next: PlayerProfile) => void): void => {
    setError(null);
    setBusy(true);
    void (async () => {
      try {
        const next = await call();
        if (next) { onChange(next); after?.(next); } else setError(t('server.offline'));
      } catch (e) {
        setError(e instanceof CityActionRejected ? e.message : String(e));
      } finally {
        setBusy(false);
        setNow(Date.now());
      }
    })();
  };

  // 빈 방이나 기다리는 사람이 다 떨어지면 고르기 팝업을 닫는다 — 더 누를 것이 없다
  const admit = (id: OfficerId): void => run(() => healOnServer(id), (next) => {
    const t2 = Date.now();
    const more = freeRooms(next, t2) > 0
      && Object.values(next.roster).some((inst) => isInjured(inst, t2) && !isHealing(inst, t2));
    if (!more) setPicking(false);
  });

  return (
    <ScreenChrome
      backdrop={buildingBackdrop('hospital')}
      className="scr-place scr-building-hospital"
      account={currentSession()?.email ?? null}
    >
      <PlaceBar title={t('place.hospital')} onHome={onBack} />

      {/* 운영 현황판 — 농지와 같은 틀(2026-12-07 기획자): 윗줄 두 칸(건물 아이콘 + 레벨 | 치료실 ×n · 부상 장수 ×n),
          아랫줄 한 줄 요약(치료실마다 상태 그림 + 남은 시간) */}
      <div className="place-panel hsp-status" data-field="status">
        <div className="bst-top">
          <span data-field="level"><BuildingLevel id="hospital" name={buildingNameText('hospital')} level={buildingLevel(profile, 'hospital')} /></span>
          {/* 「치료실 3개 · 부상 장수 2명」을 그림 + 수로(기획자 2026-10-26) — 이름은 올리면 */}
          <span className="bst-side bst-row">
            <span data-field="rooms"><IconCount name="hosp-ward" label={t('hospital.summary.rooms', { n: rooms })} n={rooms} /></span>
            <span data-field="injured"><IconCount name="st-injured" label={t('hospital.summary.injured', { n: injured.length })} n={injured.length} /></span>
          </span>
        </div>
        {rooms <= 0 ? (
          <p className="hint" data-field="notBuilt">{t('hospital.notBuilt')}</p>
        ) : (
          /* 한 줄 — 치료실(최대 다섯)마다 상태 그림 하나와 남은 시간. 누가 누웠는지 · 상태 글은 올리면(`title`) —
             옛 「치료 중 · 조운 (37분)」 줄은 방이 늘면 판이 길어졌다 */
          <ol className="bst-line hsp-wards">
            {wards.map((w, i) => {
              const text = w.state === 'healing'
                ? `${t('hospital.ward.healing', { name: nameOf(w.officer) })} ${t('hospital.ward.healing.time', { time: formatLeft(w.healedAt - now) })}`
                : w.state === 'cooldown' ? t('hospital.ward.cooldown', { time: formatLeft(w.freeAt - now) })
                  : t('hospital.ward.empty');
              return (
                <li key={i} className="hsp-ward" data-ward={i + 1} data-state={w.state} title={text}
                  data-officer={w.state === 'healing' ? w.officer : undefined}>
                  {/* 상태 그림 — 치료 중(탕약) · 쿨타임(모래시계 놓인 침상) · 빈 방(침상) */}
                  <GameIcon name={w.state === 'healing' ? 'st-healing' : w.state === 'cooldown' ? 'hosp-cooldown' : 'hosp-ward'}
                    label={text} className="hsp-ward-ic" />
                  {w.state !== 'empty' && (
                    <span className="hsp-ward-time">{formatHealLeftShort((w.state === 'healing' ? w.healedAt : w.freeAt) - now)}</span>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </div>

      {/* 명령 판 — 화면 바닥(`.place-body`의 `margin-top: auto`) */}
      <div className="place-body">
        {/* 공용 바닥 명령 판(2026-12-03) — 말풍선은 단추 수에 안 세게 `extra`로. 안 되는 이유는 의원이 말한다(2026-11-19 기획자) */}
        <CmdPanel className="hsp-home" extra={<>
          <Say text={admitBlocked && rooms > 0 ? admitBlocked : null} who="doctor" level={profile.cityLevel} name="admitBlocked" />
          <Say text={error} who="doctor" level={profile.cityLevel} name="error" repeat />
        </>}>
            {/* 입원할 수 있을 때만 옥색 목판(`assets/icons/ui/button_primary.png` → `ui/btn-primary.png`) */}
            <button
              className={`btn wide${admitBlocked === null ? ' primary' : ''}`}
              data-action="admit"
              disabled={admitBlocked !== null || busy}
              onClick={() => { setError(null); setPicking(true); }}
            >
              <span className="lbl"><GameIcon name="hosp-admit" label={t('hospital.admit')} text /></span>
            </button>
        </CmdPanel>

      </div>

      {picking && (
        <div className="modal-back" data-modal="hospitalPick" onClick={() => setPicking(false)}>
          <div className="modal frg-confirm hsp-pick" onClick={(e) => e.stopPropagation()}>
            <p className="modal-ttl">{t('hospital.pick.title')}</p>
            <p className="frg-confirm-body" data-field="free">
              {/* 치료 시간은 컬렉션(오두미도)이 줄이면 「~~1분~~ 30초」 — 쿨타임은 안 줄인다(`healMsFor`) */}
              <Sentence k="hospital.pick.free" vars={{
                n: free, cool: formatSpan(ROOM_CYCLE_MS - HEAL_MS),
                heal: <Span base={HEAL_MS} now={healMsFor(profile, now)}
                  mark={<CityBonusMark profile={profile} keys={['heal']} atMs={now} />} />,
              }} />
            </p>
            <ul className="hsp-list">
              {injured.map((o) => (
                <li key={o.id} className="hsp-row" data-officer={o.id} data-healing={o.healing ? 'true' : 'false'}>
                  {/* 이름 · 부상 · 남은 시간을 **한 칸에 세 줄**로 — 옆 칸에 두었더니 긴 번역(몽골어)의
                      「자연 회복까지」가 폭을 다 가져가 이름이 0폭으로 사라졌다 */}
                  <span className="hsp-row-nm">
                    <b>{nameOf(o.id)} <LevelBadge level={o.level} /></b>
                    <span className="hsp-row-sub">{t('hospital.penalty', { n: INJURY_PENALTY })}</span>
                    <span className="hsp-row-left" data-field="left">
                      {o.healing
                        ? <GameIcon name="st-healing" label={t('hospital.ward.healing.short', { time: formatLeft(o.left) })} text />
                        : <GameIcon name="st-recover" label={t('hospital.pick.natural', { time: formatLeft(o.left) })} text />}
                    </span>
                  </span>
                  {!o.healing && (
                    <button
                      className="btn primary sm"
                      data-action="admitOfficer"
                      disabled={busy || free <= 0}
                      onClick={() => admit(o.id)}
                    >
                      {t('hospital.pick.ok')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <div className="frg-confirm-acts">
              <button className="btn wide" data-action="closePick" onClick={() => setPicking(false)}>
                {t('hospital.pick.close')}
              </button>
            </div>
          </div>
        </div>
      )}

      <BusyVeil busy={busy} scene="hospital" />
    </ScreenChrome>
  );
}
