/**
 * 옛 전장 (2026-12-28, `Design/중원_기획.md` §4-4) — 역사의 반대편에 내 장수 한 명을 세운다. 규칙은 meta `ruins.ts` · `ruinsRun.ts`.
 * ```
 * 메인   [클리어한 전장 n] [점수 합] · 전장 하나(이름 · 상대 편 · 우리 편 · 승패 조건 / 내 장수) · 꺾쇠로 전장을 넘긴다   [출전하기]
 *   → 내 장수를 누르면 장수 상세 [장수 교체] → 내 장수 목록 → 고른 장수의 상세 [선택하기] → 메인
 * ```
 * 처음에는 군막의 1인 출전 장수가 선다. 여기서 바꾼 것은 **그 전장에만** 쓰고 군막의 것은 안 바뀐다. 그 전장에 이미 선 장수면 빈칸이다.
 */
import { useEffect, useState } from 'react';
import { officerById } from '@samchess/data';
import type { OfficerId } from '@samchess/rules';
import { RUINS_GRAIN, RUINS_ORDER, RUINS_STARS, campSolo, canStartRuins, officerRankRows, ruinsBarred, ruinsPiece, ruinsTotals } from '@samchess/meta';
import type { AiBattleState, PlayerProfile } from '@samchess/meta';
import { ruinsRanks, startRuinsOnServer } from '../meta/ruins.ts';
import { t } from '../i18n/index.ts';
import { reasonText } from '../i18n/reason.ts';
import { useLang } from '../i18n/useLang.ts';
import { portraitUrl, tutorialMapUrl } from '../ui/art.ts';
import { BusyVeil } from './BusyVeil.tsx';
import { FieldScreen } from './FieldScreen.tsx';
import { OfficerPickModal } from './OfficerListScreen.tsx';
import { PageArrow } from './PageArrow.tsx';
import { OfficerCardModal } from './RankingCommon.tsx';
import { ruinsName, ruinsStage, ruinsText, ruinsTitle } from './ruinsText.ts';
import { Say } from './Steward.tsx';
import { TeamStrip } from './TeamStrip.tsx';
import { useServerCall } from './market/parts.tsx';

/** 마지막에 보던 전장과 전장마다 바꿔 둔 장수 — 판에서 돌아와도 그 자리다. 계정이 바뀌어 없는 장수가 되면 버린다 */
const kept: { id: string; picks: Partial<Record<string, OfficerId>> } = { id: RUINS_ORDER[0]!, picks: {} };
/** 끊긴 판을 이어 두고 돌아와도 그 전장이다 — 새로 고치면 위의 기억이 비어 있다 */
export const keepRuins = (id: string): void => { kept.id = id; };

const Faces = ({ id, who, field }: { id: string; who: readonly OfficerId[]; field: string }): React.JSX.Element => (
  <span className="ruins-faces" data-field={field}>
    {who.map((o) => <img key={o} src={portraitUrl(o)} alt={ruinsName(id, o)} title={ruinsName(id, o)} data-tip={ruinsName(id, o)} />)}
  </span>
);

export function RuinsScreen({ profile, onChange, onHome, onStart }: {
  profile: PlayerProfile; onChange: (p: PlayerProfile) => void; onHome: () => void;
  /** 서버가 판을 굳혔다 — 받은 계정이 정본이다 */
  onStart: (p: PlayerProfile, ai: AiBattleState) => void;
}): React.JSX.Element {
  useLang();
  const [id, setId] = useState(kept.id);
  const [picks, setPicks] = useState(kept.picks);
  const [ranks, setRanks] = useState<Partial<Record<string, number>>>({});
  /** `card` 지금 장수의 상세 · `list` 목록 · 그 밖은 목록에서 누른 장수의 상세 */
  const [open, setOpen] = useState<'card' | 'list' | { officer: OfficerId } | null>(null);
  const { busy, note, run } = useServerCall(() => {});
  useEffect(() => { let on = true; void ruinsRanks().then((r) => { if (on) setRanks(r); }); return () => { on = false; }; }, []);

  const at = RUINS_ORDER.indexOf(id);
  const go = (n: number): void => { kept.id = RUINS_ORDER[n]!; setId(kept.id); };
  const barred = ruinsBarred(id);
  const usable = (o: OfficerId | null | undefined): o is OfficerId => !!o && !!profile.roster[o] && !barred.has(o);
  const hero = [picks[id], campSolo(profile)].find(usable) ?? null;
  const choose = (officer: OfficerId): void => { kept.picks = { ...picks, [id]: officer }; setPicks(kept.picks); setOpen(null); };

  const { cleared, score } = ruinsTotals(profile);
  const { year, place } = ruinsTitle(id);
  const text = ruinsText(id);
  const map = ruinsStage(id).map;
  const best = profile.jungwon?.ruins?.[id];
  const can = canStartRuins(profile, id, hero);
  const rowOf = (o: OfficerId) => officerRankRows(profile).find((r) => r.officer === o);
  const shown = open === 'card' ? hero : typeof open === 'object' && open ? open.officer : null;
  const row = shown ? rowOf(shown) : undefined;

  return (
    <FieldScreen
      place="ruins"
      guide="ruins"
      onHome={onHome}
      top={(
        <div className="camp-top ruins-top">
          <span className="mkt-cur" data-field="ruinsCleared" data-n={cleared}><img src="ui/cel-scroll.png" alt="" /><b className="v">{t('ruins.cleared', { n: cleared })}</b></span>
          <span className="mkt-cur" data-field="ruinsScore" data-n={score}>
            <img src="icons/record/rec-points.png" alt={t('ruins.score')} title={t('ruins.score')} data-tip={t('ruins.score')} /><b className="v">{score.toLocaleString('en-US')}</b>
          </span>
        </div>
      )}
      actions={(
        <button className="btn wide primary" data-action="ruinsGo" disabled={!can.ok || busy}
          onClick={() => run(async () => {
            const r = await startRuinsOnServer(id, hero!);
            if (r.ai) onStart(r.profile, r.ai);
            return r.profile;
          })}>
          <span className="lbl ruins-go">{t('ruins.go')}<span className="ruins-cost"><img src="market/grain.png" alt={t('main.grain')} />{RUINS_GRAIN}</span></span>
        </button>
      )}
      layer={<>
        {(open === 'list' || (typeof open === 'object' && open)) && (
          <OfficerPickModal profile={profile} onChange={onChange} title={t('ruins.swap')} pageSize={6} arrows direct health healthStats
            blocked={(o) => (barred.has(o) ? t('reason.ruins.barred') : null)}
            onPick={(officer) => setOpen({ officer })} onClose={() => setOpen(null)} />
        )}
        {row && (
          <OfficerCardModal row={row} onClose={() => setOpen(open === 'card' ? null : 'list')}
            action={open === 'card'
              ? { kind: 'select', label: t('ruins.swap'), onPress: () => setOpen('list') }
              : { kind: 'select', label: t('officers.equip.confirm'), onPress: () => choose(row.officer) }} />
        )}
        <Say text={note} who="army" level={profile.cityLevel} name="ruinsNote" repeat />
        <BusyVeil busy={busy} scene="sortie" />
      </>}
    >
      <section className="place-panel ruins-panel" data-field="ruins" data-ruins={id} data-hero={hero ?? ''}>
        <PageArrow dir="prev" show disabled={at === 0} onClick={() => go(at - 1)} />
        <p className="ruins-nm">
          <b>{place}</b>
          <small>{[year, ...(best ? [t('ruins.points', { n: best.score })] : []), ...(ranks[id] ? [t('ranking.sum.rank', { n: ranks[id]! })] : [])].join(' · ')}</small>
        </p>
        <div className="ruins-field" style={map ? { '--ruins-map': `url(${tutorialMapUrl(map)})` } as React.CSSProperties : undefined}>
          {/* 난이도 — 별 하나에서 다섯까지. 전장도 별이 적은 것부터 선다 (2026-12-31 기획자) */}
          <span className="ruins-stars" data-field="stars" data-n={RUINS_STARS[id]} role="img" aria-label={t('ruins.stars', { n: RUINS_STARS[id]! })} title={t('ruins.stars', { n: RUINS_STARS[id]! })}>
            {Array.from({ length: RUINS_STARS[id]! }, (_, i) => <i key={i} />)}
          </span>
          <b>{t('ruins.foes')}</b><Faces id={id} who={text.foes} field="foes" />
          <b>{t('ruins.allies')}</b><Faces id={id} who={text.allies} field="allies" />
          <b>{t('tut.intro.goals')}</b><span className="ruins-goal" data-field="win">{text.win.map((x) => <span key={x}>{x}</span>)}</span>
          <b>{t('tut.intro.lose')}</b><span className="ruins-goal" data-field="lose">{text.lose.map((x) => <span key={x}>{x}</span>)}</span>
        </div>
        <button type="button" className="ruins-hero" data-action="ruinsHero" data-officer={hero ?? ''} onClick={() => setOpen(hero ? 'card' : 'list')}>
          <b className="ruins-mine">{t('ruins.mine')}</b>
          <TeamStrip bg="field" mine members={hero ? [{
            piece: ruinsPiece(id), officer: hero, name: officerById.get(hero)!.name, grade: officerById.get(hero)!.grade, level: profile.roster[hero]!.level,
          }] : []}>
            <span className="ruins-empty">{t('camp.pick')}</span>
          </TeamStrip>
        </button>
        <PageArrow dir="next" show disabled={at === RUINS_ORDER.length - 1} onClick={() => go(at + 1)} />
      </section>
      <Say text={can.ok || !hero ? null : reasonText(can)} who="army" level={profile.cityLevel} name="ruinsWhy" />
    </FieldScreen>
  );
}
