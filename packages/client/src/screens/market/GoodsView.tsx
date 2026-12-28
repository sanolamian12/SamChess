/**
 * 도시 물자 — 건축 자재 · 군량 · 연구 초기화 · 초심의 서(옛 장수 재설계) (2026-09-24, pptx 86~88쪽).
 *
 * ```
 * 머리 판   [금화] n   [자재] n   [군량] n/최대      ← `GoodsStatus` — 줄마다 붙던 「(현재 : n)」을 걷었다
 *          [건축 자재 🪙] [군량 🪙]                  ← 두 칸
 *          [연구 초기화 ............ 🪙]             ← 한 줄
 *          [초심의 서 .............. 🪙]             ← 한 줄
 * 바닥     [뒤로 가기]
 *
 * 둘째 쪽 (2026-12-14 기획자 — 판 가운데 위아래 꺾쇠 `PageArrow`)
 *          [요양 🪙] [철조망 🪙]                     ← 두 칸
 *          [대장간 연구 초기화 ...... 🪙]            ← 한 줄
 * ```
 * 두 쪽은 같은 자리에 겹쳐 그리고 안 보이는 쪽만 숨긴다 — 판 높이가 늘 큰 쪽이라 넘길 때 안 흔들린다.
 * **요양**은 사는 순간 쓴다 — 다친 장수를 고르면 그 자리에서 낫는다(`canCure`/`POST /market/cure`).
 * **철조망**은 재고로 쌓이고 도적단 퇴치 [지금 전투]에서 하나 쓴다(`canBuyRaidWire`/`POST /market/wire`).
 * **대장간 연구 초기화**는 태학 것과 같은 걸음이다(`canResetForge`/`POST /forge/reset`).
 * 꼴은 용병 시장 그대로다(대자보 종이 카드 + 붓 획 가격 띠, 2026-11-25 기획자). 못 사는 칸 — 군량 창고가 참 · 태학이 없거나
 * 되돌릴 연구가 없음 · Lv2 이상 장수가 없음 · 금화 모자람 — 은 잿빛이고, **눌러도 판이 안 뜨고 내관이 까닭을 말한다**.
 *
 * ────────────────────────────────────────────────────────────────
 * 초기화 둘은 **여기서 사고 여기서 쓴다** ★ (2026-09-24 기획자 확정 — 옛 기획을 엎었다)
 * ────────────────────────────────────────────────────────────────
 *
 * 전에는 「사는 곳은 장터, 쓰는 곳은 원래 자리(궁궐·태학)」였고, 실제로는 궁궐·태학에서
 * 금화를 바로 냈다. 이제 **장터에서 고르고 확정하면 그 자리에서 끝나고**, 완료 판에
 * [태학으로 이동]·[궁궐로 이동]이 있어 다시 올리러 곧장 간다. 궁궐의 [재설계] 단추는
 * 지웠다 — 두 곳에 두면 값과 설명이 한쪽만 낡는다.
 *
 * 판정·계산은 전부 규칙과 서버다 — `canResetAcademy`/`POST /academy/reset`,
 * `canRespec`/`POST /officer/respec`. 금화가 서버 소유라 못 닿으면 물러나지 않는다.
 */

import { useEffect, useRef, useState } from 'react';
import { officerById } from '@samchess/data';
import type { Grade, OfficerId } from '@samchess/rules';
import {
  ACADEMY_RESET_GOLD, CURE_GOLD, freeResetsOf, FORGE_RESET_GOLD, GRAIN_PACK, MATERIAL_PACK, RAID_WIRE_GOLD, RESPEC_GOLD, academyOf,
  canBuyGrain, canBuyMaterials, canBuyRaidWire, canCure, canResetAcademy, canResetForge, canRespec, cardsSpentOn,
  curableOfficers, forgeOf, grainCap, grainPackCost, materialPackCost,
} from '@samchess/meta';
import type { MetaResult, PlayerProfile } from '@samchess/meta';
import {
  buyGrainOnServer, buyMaterialsOnServer, buyWireOnServer, cureOnServer, resetAcademyOnServer, resetForgeOnServer, respecOnServer,
} from '../../meta/city.ts';
import { PageArrow } from '../PageArrow.tsx';
import { Say } from '../Steward.tsx';
import { t } from '../../i18n/index.ts';
import { reasonText } from '../../i18n/reason.ts';
import { pickOfficerName } from '../../i18n/story.ts';
import { CityBonusMark } from '../CityBonus.tsx';
import { OfficerPickModal } from '../OfficerListScreen.tsx';
import { ConfirmModal, GoldCost, Layer } from './parts.tsx';
import { BlinkGlow, STAND_GLOW } from '../BlinkGlow.tsx';
import { GlowGrade } from '../GlowGrade.tsx';
import { LevelBadge } from '../LevelBadge.tsx';
import { OfficerActionArt } from '../OfficerArt.tsx';
import { RespecDone } from './RespecDone.tsx';
import { Celebrate } from '../Celebrate.tsx';
import type { ServerCall } from './parts.tsx';
import { GameIcon } from '../GameIcon.tsx';
import { useAllLangLayout } from '../useAllLangLayout.ts';

type Good = 'materials' | 'grain' | 'academyReset' | 'respec' | 'cure' | 'wire' | 'forgeReset';
/** 「구매할까요?」 → 「+n」으로 끝나는 칸 */
type Pack = 'materials' | 'grain' | 'wire';

/** 쪽마다 칸 — 첫 줄 두 칸, 그 밑 한 줄씩 */
const PAGES: readonly { pair?: readonly [Good, Good]; wides: readonly Good[] }[] = [
  { pair: ['materials', 'grain'], wides: ['academyReset', 'respec'] },
  // 둘째 쪽은 한 줄씩 셋 — 대장간 연구 초기화 · 요양 · 철조망 (2026-12-14 기획자)
  { wides: ['forgeReset', 'cure', 'wire'] },
];

/** 사고 난 뒤의 판 */
type Step =
  | null
  | { at: 'goodAsk'; good: Pack }
  | { at: 'academyAsk' }
  | { at: 'forgeAsk' }
  | { at: 'respecPick' }
  | { at: 'respecAsk'; officer: OfficerId }
  | { at: 'curePick' }
  | { at: 'cureAsk'; officer: OfficerId }
  | { at: 'cureDone'; officer: OfficerId }
  | { at: 'done'; good: Pack; n: number }
  | { at: 'academyDone' }
  | { at: 'forgeDone' }
  | { at: 'respecDone'; officer: OfficerId; refund: number; fromLevel: number };

/**
 * 확인 창의 [확정 (🪙 × 10)] — 값은 본문이 아니라 **누르는 단추 안에** 둔다(2026-09-25 지정).
 * [다시 뽑기 (🪙 × n)]와 같은 짜임이다.
 */
function OkFor({ gold }: { gold: number }): React.JSX.Element {
  if (gold === 0) return <span className="mkt-buy-lbl">{t('market.confirm.okFree')}</span>;
  return <span className="mkt-buy-lbl">{t('market.confirm.ok')} (<GoldCost gold={gold} times />)</span>;
}

/**
 * 머리 판 — 금화 · 건축 자재 · 군량(보유/최대) (2026-11-25 기획자 — 용병 시장 머리 판과 같은 꼴).
 * 줄마다 붙던 「(현재 : n)」을 여기로 올렸다. `MarketScreen`이 `.place-body` 밖에 그린다
 */
export function GoodsStatus({ profile }: { profile: PlayerProfile }): React.JSX.Element {
  const cap = grainCap(profile);
  const can = canBuyGrain(profile, Date.now());
  /** 창고에 한 묶음이 안 들어가 막혔는가 — 판정은 규칙(`canBuyGrain`)의 것을 그대로 읽는다 */
  const full = !can.ok && can.code === 'market.grainFull';
  return (
    <section className="place-panel mkt-status mkt-merc-status" data-field="goodsStatus">
      <span className="mkt-cur" data-currency="gold" data-field="gold" data-gold={profile.gold}>
        <img src="market/gold.png" alt={t('market.gold')} title={t('market.gold')} data-tip={t('market.gold')} />
        <b className="v">{profile.gold.toLocaleString('en-US')}</b>
      </span>
      <span className="mkt-cur" data-field="materialsNow" data-materials={profile.materials}>
        <GameIcon name="res-materials" label={t('market.goods.materials')} />
        <b className="v">{profile.materials.toLocaleString('en-US')}</b>
      </span>
      <span className="mkt-cur" data-field="grainNow" data-full={full ? '1' : '0'} data-grain={profile.grain} data-cap={cap}>
        <GameIcon name={full ? 'grain-full' : 'res-grain'} label={t('market.goods.grain')} />
        <b className="v">{profile.grain}/{cap}</b>
        {/* 최대 군량 인장 — 눌러도 아무것도 안 산다(인장이 전파를 막는다, 2026-10-15) */}
        <CityBonusMark profile={profile} keys={['grainCap']} />
      </span>
    </section>
  );
}

/** 가격 띠의 붓 획 색 — 용병 시장과 같은 그림(`.mkt-pack-price[data-stroke]`) */
const GOOD_STROKE: Record<Good, number> = { materials: 2, grain: 5, academyReset: 7, respec: 6, cure: 3, wire: 4, forgeReset: 5 };

export function GoodsView({ profile, onChange, busy, run, onBack }: {
  profile: PlayerProfile;
  onChange: (next: PlayerProfile) => void;
  busy: boolean;
  run: ServerCall;
  onBack: () => void;
}): React.JSX.Element {
  const [step, setStep] = useState<Step>(null);
  const [page, setPage] = useState(0);
  // 내관이 초기화 물건을 하나씩 가리킬 때 그 물건이 있는 쪽으로 — 제조 초기화는 둘째 쪽이다 (2026-12-17 기획자)
  useEffect(() => {
    const frame = document.getElementById('frame');
    if (!frame) return;
    const seek = new MutationObserver(() => {
      const spot = frame.dataset.guideSpot;
      if (spot === 'resetAcademy') setPage(0);
      else if (spot === 'resetForge') setPage(1);
    });
    seek.observe(frame, { attributes: true, attributeFilter: ['data-guide-spot'] });
    return () => seek.disconnect();
  }, []);
  /** 막힌 칸을 눌렀을 때 내관이 하는 말 — 누를 때마다 다시 선다(용병 시장과 같은 몸짓) */
  const [why, setWhy] = useState<{ text: string; code: string } | null>(null);
  const now = Date.now();

  /** 재설계는 **장수마다** 되는지가 갈려 여기서는 「되감을 장수가 있는가 + 금화」만 본다 */
  const respecAny: MetaResult = (() => {
    if (!Object.values(profile.roster).some((i) => i.level >= 2)) return { ok: false, reason: t('market.goods.respecNone'), code: 'respecNone' };
    if (profile.gold < RESPEC_GOLD) {
      return { ok: false, reason: '', code: 'market.notEnoughGold', params: { have: profile.gold, need: RESPEC_GOLD } };
    }
    return { ok: true };
  })();

  /** 요양은 **장수마다** 되는지가 갈려 여기서는 「고칠 장수가 있는가 + 금화」만 본다 */
  const curable = curableOfficers(profile, now);
  const cureAny: MetaResult = curable.length === 0 ? { ok: false, reason: t('market.goods.cureNone'), code: 'cureNone' }
    : canCure(profile, curable[0]!, now);

  const goods: { id: Good; icon: string; gold: number; can: MetaResult; amount?: number; desc: string }[] = [
    {
      id: 'materials', icon: 'market/materials.png', gold: materialPackCost(), can: canBuyMaterials(profile), amount: MATERIAL_PACK,
      desc: t('market.goods.materials.desc', { n: MATERIAL_PACK }),
    },
    {
      id: 'grain', icon: 'market/grain.png', gold: grainPackCost(), can: canBuyGrain(profile, now), amount: GRAIN_PACK,
      desc: t('market.goods.grain.desc', { n: GRAIN_PACK }),
    },
    {
      id: 'academyReset', icon: 'market/respec-scroll.png', gold: freeResetsOf(profile, 'academy') > 0 ? 0 : ACADEMY_RESET_GOLD, can: canResetAcademy(profile, now),
      desc: t('market.goods.academyReset.desc'),
    },
    // 「초심의 서」 (2026-09-25 개명) — 그림도 두루마리에서 책 한 권으로
    { id: 'respec', icon: 'market/gacha-single.png', gold: RESPEC_GOLD, can: respecAny, desc: t('market.goods.respec.desc') },
    // 둘째 쪽 (2026-12-14 기획자) — 요양 그림은 병원 [입원시키기]와 같은 것(같은 뜻이라서다)
    { id: 'cure', icon: 'icons/facility/hosp-admit.png', gold: CURE_GOLD, can: cureAny, desc: t('market.goods.cure.desc') },
    { id: 'wire', icon: 'market/wire.png', gold: RAID_WIRE_GOLD, can: canBuyRaidWire(profile), amount: 1, desc: t('market.goods.wire.desc') },
    {
      id: 'forgeReset', icon: 'icons/facility/forge-craft.png', gold: freeResetsOf(profile, 'forge') > 0 ? 0 : FORGE_RESET_GOLD, can: canResetForge(profile, now),
      desc: t('market.goods.forgeReset.desc'),
    },
  ];
  /* 긴 칸 둘(연구 초기화 · 초심의 서)의 높이는 열 언어 가운데 가장 큰 것에 맞춘다 — 어느 언어로 봐도 판이 같은 크기다
     (`useAllLangLayout`, 2026-11-13 기획자). `sig`는 언어와 무관한 값만 */
  const listRef = useRef<HTMLElement>(null);
  useAllLangLayout(
    // 판 높이는 박지 않는다(`panel: false`) — 두 쪽을 한 칸에 겹쳐 그려 「판 = 줄 수 × 줄 높이」가 아니다(다섯 줄을 다 더해 판이 270px 커졌다).
    // 줄 높이(`--row-h`)만 열 언어 가장 큰 것으로 박으면 겹친 칸이 가장 큰 쪽을 따라 판도 언어마다 같다
    [{ box: listRef, rows: ':scope .mkt-good-wide', panel: false }],
    JSON.stringify([goods.map((g) => [g.id, g.gold, g.can.ok]), profile.materials, profile.grain, profile.gold]),
  );

  /** 못 사는 까닭 — 규칙이 코드를 실었으면 그 언어 문구로, 아니면 화면이 지은 문장(`respecNone`) 그대로 */
  const whyText = (r: MetaResult): string =>
    r.ok ? '' : r.code === 'respecNone' || r.code === 'cureNone' ? r.reason : reasonText(r);

  /**
   * 칸을 누르면 다음 판이 곧장 뜬다. 자재 · 군량은 「구매할까요?」 확인 판, 연구 초기화는 제 확인 판, 초심의 서는 장수 고르기 판.
   * **막힌 칸도 눌린다** — 누르면 내관이 까닭을 말한다(판에 이유 줄을 띄우지 않는다, 2026-11-25 기획자 — 용병 시장과 같은 몸짓).
   */
  const buy = (id: Good): void => {
    const g = goods.find((x) => x.id === id);
    if (!g || busy) return;
    if (!g.can.ok) { setWhy({ text: whyText(g.can), code: g.can.code ?? id }); return; }
    setWhy(null);
    if (id === 'materials' || id === 'grain' || id === 'wire') {
      setStep({ at: 'goodAsk', good: id });
    } else if (id === 'academyReset') {
      setStep({ at: 'academyAsk' });
    } else if (id === 'forgeReset') {
      setStep({ at: 'forgeAsk' });
    } else if (id === 'cure') {
      setStep({ at: 'curePick' });
    } else {
      setStep({ at: 'respecPick' });
    }
  };

  /** 확인 판의 [확정] — 서버가 사고, 늘어난 만큼을 완료 판이 말한다 */
  const purchase = (good: Pack): void => {
    if (good === 'wire') {
      const before = profile.raidWire ?? 0;
      run(buyWireOnServer, (next) => setStep({ at: 'done', good: 'wire', n: (next.raidWire ?? 0) - before }));
    } else if (good === 'materials') {
      const before = profile.materials;
      run(buyMaterialsOnServer, (next) => setStep({ at: 'done', good: 'materials', n: next.materials - before }));
    } else {
      const before = profile.grain;
      run(buyGrainOnServer, (next) => setStep({ at: 'done', good: 'grain', n: next.grain - before }));
    }
  };

  const gradeOf = (id: OfficerId): Grade => officerById.get(id)?.grade ?? 'B';
  const nameOf = (id: OfficerId): string => {
    const o = officerById.get(id);
    return o ? pickOfficerName(o) : id;
  };
  const instantUntil = academyOf(profile).done.length;
  const forgeInstantUntil = forgeOf(profile).done.length;

  /** 칸 하나 — 용병 시장과 같은 종이 카드. 막힌 칸은 잿빛이지만 눌린다(`data-locked`) */
  const card = (g: (typeof goods)[number], wide: boolean): React.JSX.Element => (
    <button key={g.id} type="button" className={`mkt-pack mkt-good${wide ? ' mkt-good-wide' : ''}`}
      data-action="buyGood" data-good={g.id} data-can={g.can.ok ? '1' : '0'} data-locked={g.can.ok ? undefined : true}
      aria-label={t(`market.goods.${g.id}`)} disabled={busy} onClick={() => buy(g.id)}>
      <span className="mkt-good-art"><img src={g.icon} alt="" /></span>
      {/* 받는 양 — 그림에서 떨어져 가격 띠(붓 획)의 오른쪽 끝에 맞춘다 (2026-11-25 기획자) */}
      {!wide && g.amount !== undefined && <span className="mkt-good-qty" data-field="goodQty">+{g.amount}</span>}
      <span className="mkt-good-body">
        <span className="mkt-good-nm">{t(`market.goods.${g.id}`)}</span>
        {wide && <span className="mkt-good-fx">{g.desc}</span>}
      </span>
      <span className="mkt-pack-price" data-stroke={GOOD_STROKE[g.id]} data-field="goodCost" data-free={g.gold === 0 ? '1' : undefined}>
        {/* 무료 연구 초기화(도시 Lv7 · Lv9 둘러보기의 상)가 있으면 값 대신 「무료」 (2026-12-18) */}
        {g.gold === 0 ? <span className="mkt-gold">{t('market.goods.free', { n: g.id === 'academyReset' ? freeResetsOf(profile, 'academy') : freeResetsOf(profile, 'forge') })}</span> : <GoldCost gold={g.gold} times />}
      </span>
    </button>
  );
  const byId = (id: Good): (typeof goods)[number] => goods.find((g) => g.id === id)!;

  return (
    <>
      {/* 용병 시장의 꼴 (2026-11-25 기획자) — 첫 줄 두 칸, 그 밑 한 줄씩. 쪽은 둘(2026-12-14) — 같은 자리에 겹쳐 그리고
          안 보이는 쪽만 숨겨 판 높이가 늘 큰 쪽이다 */}
      <section ref={listRef} className="place-panel mkt-list mkt-charge mkt-merc-shop mkt-goods" data-field="goods" data-page={page}>
        <PageArrow dir="prev" show disabled={page <= 0} onClick={() => { setWhy(null); setPage(page - 1); }} />
        <div className="mkt-goods-pages">
          {PAGES.map((pg, i) => (
            <div key={i} className="mkt-goods-page" data-goods-page={i} data-on={i === page ? '1' : undefined} aria-hidden={i !== page}>
              {pg.pair && (
                <div className="mkt-packs mkt-goods-pair">
                  {card(byId(pg.pair[0]), false)}
                  {card(byId(pg.pair[1]), false)}
                </div>
              )}
              <div className="mkt-goods-wides">
                {pg.wides.map((id) => card(byId(id), true))}
              </div>
            </div>
          ))}
        </div>
        <PageArrow dir="next" show disabled={page >= PAGES.length - 1} onClick={() => { setWhy(null); setPage(page + 1); }} />
      </section>
      <Say text={why?.text ?? null} level={profile.cityLevel} name="goodsWhy" code={why?.code} repeat />

      <section className="place-panel cmd-panel mkt-cmds">
        <div className="frg-buttons">
          <button className="btn wide" data-action="backHome" onClick={onBack}>
            <span className="lbl">{t('market.backHome')}</span>
          </button>
        </div>
      </section>

      {/* 도시 물자 구매 완료 — 전투 아이템 구매와 같은 금화 분수 도입부 → 물자 상자 앞에 물자 그림이 「쑥」 (2026-12-14 기획자) */}
      {step?.at === 'done' && (
        <GoodsDone field="goodsDone" title={t(`market.goods.${step.good}.done`)} art={`market/${step.good}.png`}
          rowField="goodsGot" good={step.good} onClose={() => setStep(null)}>
          {t(`market.goods.${step.good}.got`, { n: step.n })}
        </GoodsDone>
      )}

      {/* ── 건축 자재 · 군량 — 「구매할까요?」 (2026-11-13 기획자) ── */}
      {step?.at === 'goodAsk' && (() => {
        const g = goods.find((x) => x.id === step.good)!;
        return (
          <ConfirmModal
            title={t(`market.goods.${step.good}`)}
            field="goodAsk"
            okLabel={<OkFor gold={g.gold} />}
            disabled={busy || !g.can.ok}
            onConfirm={() => purchase(step.good)}
            onClose={() => setStep(null)}
          >
            <img className="mkt-done-art" src={g.icon} alt="" />
            <p className="mkt-confirm-lead" data-field="goodAskWhat">{g.desc}</p>
            <p className="mkt-confirm-ask">{t('market.confirm.ask')}</p>
          </ConfirmModal>
        );
      })()}

      {/* ── 태학 연구 초기화 (87쪽) ── */}
      {step?.at === 'academyAsk' && (
        <ConfirmModal
          title={t('market.goods.academyReset')}
          field="academyAsk"
          okLabel={<OkFor gold={byId('academyReset').gold} />}
          disabled={busy}
          onConfirm={() => run(resetAcademyOnServer, () => setStep({ at: 'academyDone' }))}
          onClose={() => setStep(null)}
        >
          <p className="mkt-confirm-lead">{t('market.academyReset.what')}</p>
          <p>{instantUntil > 0 ? t('market.academyReset.instant', { level: instantUntil }) : t('market.academyReset.noInstant')}</p>
          <p className="mkt-confirm-ask">{t('market.confirm.ask')}</p>
        </ConfirmModal>
      )}
      {step?.at === 'academyDone' && (
        <GoodsDone field="academyDone" title={t('market.academyReset.done')} art="market/respec-scroll.png"
          good="academyReset" onClose={() => setStep(null)}>
          {t('market.goods.academyReset')}
        </GoodsDone>
      )}

      {/* ── 대장간 연구 초기화 (2026-12-14) — 태학 것과 같은 걸음 ── */}
      {step?.at === 'forgeAsk' && (
        <ConfirmModal
          title={t('market.goods.forgeReset')}
          field="forgeAsk"
          okLabel={<OkFor gold={byId('forgeReset').gold} />}
          disabled={busy}
          onConfirm={() => run(resetForgeOnServer, () => setStep({ at: 'forgeDone' }))}
          onClose={() => setStep(null)}
        >
          <p className="mkt-confirm-lead">{t('market.forgeReset.what')}</p>
          <p>{forgeInstantUntil > 0 ? t('market.forgeReset.instant', { level: forgeInstantUntil }) : t('market.forgeReset.noInstant')}</p>
          <p className="mkt-confirm-ask">{t('market.confirm.ask')}</p>
        </ConfirmModal>
      )}
      {step?.at === 'forgeDone' && (
        <GoodsDone field="forgeDone" title={t('market.forgeReset.done')} art="icons/facility/forge-craft.png"
          good="forgeReset" onClose={() => setStep(null)}>
          {t('market.goods.forgeReset')}
        </GoodsDone>
      )}

      {/* ── 요양 (2026-12-14) — 다친 장수를 고르고 확정하면 그 자리에서 낫는다 ── */}
      {step?.at === 'curePick' && (
        <Layer>
        <OfficerPickModal
          profile={profile}
          onChange={onChange}
          title={t('market.cure.pickTitle')}
          only={(id) => curable.includes(id)}
          // 상태 칸(부상) · 무력 · 지력 · 통솔(머리를 눌러 정렬)을 보이고 줄을 누르면 곧장 「확정하시겠습니까?」.
          // 판은 늘 여섯 줄 높이, 넘으면 꺾쇠로 넘긴다 (2026-12-14 기획자)
          health
          healthStats
          pageSize={6}
          arrows
          reserve
          direct
          onPick={(officer) => setStep({ at: 'cureAsk', officer })}
          onClose={() => setStep(null)}
          className="mkt-pick-back"
        />
        </Layer>
      )}
      {step?.at === 'cureAsk' && (() => {
        const officer = step.officer;
        const can = canCure(profile, officer, now);
        return (
          <ConfirmModal
            title={t('market.goods.cure')}
            field="cureAsk"
            className="mkt-respec-ask"
            okLabel={<OkFor gold={CURE_GOLD} />}
            disabled={busy || !can.ok}
            onConfirm={() => run(() => cureOnServer(officer), () => setStep({ at: 'cureDone', officer }))}
            onClose={() => setStep({ at: 'curePick' })}
          >
            <p className="mkt-confirm-lead rsp-ask-lead cure-ask-lead">{t('market.goods.cure.desc')}</p>
            <span className="rsp-ask-fig">
              {STAND_GLOW[gradeOf(officer)] && <BlinkGlow tone={STAND_GLOW[gradeOf(officer)]!} className="rsp-ask-glow" />}
              <OfficerActionArt officer={officer} className="rsp-ask-art" />
            </span>
            <p className="rsp-ask-who" data-field="cureWho">
              <GlowGrade grade={gradeOf(officer)} />
              <b>{nameOf(officer)}</b>
            </p>
            <Say text={can.ok ? null : reasonText(can)} level={profile.cityLevel} name="cureWhy" />
            <p className="mkt-confirm-ask rsp-ask-q">{t('market.confirm.ask')}</p>
          </ConfirmModal>
        );
      })()}
      {step?.at === 'cureDone' && (
        // 큰 그림은 나은 장수의 꼬마, 줄은 「이름 → 건강 아이콘」 (2026-12-14 기획자)
        <GoodsDone field="cureDone" title={t('market.cure.done')} art="icons/facility/hosp-admit.png"
          badge={<OfficerActionArt officer={step.officer} className="itm-cel-stand" />}
          rowField="cureGot" good="cure" onClose={() => setStep(null)}>
          <b>{nameOf(step.officer)}</b> → <GameIcon name="st-healthy" label={t('squad.status.ok')} />
        </GoodsDone>
      )}

      {/* ── 장수 재설계 (88쪽) — Lv2 이상만 ── */}
      {step?.at === 'respecPick' && (
        <Layer>
        <OfficerPickModal
          profile={profile}
          onChange={onChange}
          title={t('market.respec.pickTitle')}
          only={(id) => (profile.roster[id]?.level ?? 1) >= 2}
          // 열은 카드 수 · HP · MP · AT, 줄을 누르면 곧장 「확정하시겠습니까?」 (2026-11-25 기획자)
          growth
          onPick={(officer) => setStep({ at: 'respecAsk', officer })}
          onClose={() => setStep(null)}
          // 판은 「도시 물자」 제목 바 바로 아래, [뒤로 가기]는 판 안 맨 아래 (2026-11-25 기획자)
          className="mkt-pick-back"
        />
        </Layer>
      )}
      {step?.at === 'respecAsk' && (() => {
        const officer = step.officer;
        const level = profile.roster[officer]?.level ?? 1;
        const refund = cardsSpentOn(level);
        const can = canRespec(profile, officer);
        return (
          <ConfirmModal
            title={t('market.goods.respec')}
            field="respecAsk"
            className="mkt-respec-ask"
            okLabel={<OkFor gold={RESPEC_GOLD} />}
            disabled={busy || !can.ok}
            onConfirm={() => run(() => respecOnServer(officer), () => setStep({ at: 'respecDone', officer, refund, fromLevel: level }))}
            onClose={() => setStep({ at: 'respecPick' })}
          >
            {/* 판은 화면의 폭 80% × 높이 70%, 가운데 (2026-11-26 기획자) — 「스탯 초기화」 · 장수 꼬마(장수 상세와 같은 크기 · 같은 별빛) ·
                [등급(섬광 · 광택)] 이름 · [지금 레벨] → [Lv1], [카드] ×돌려받는 수 */}
            <p className="mkt-confirm-lead rsp-ask-lead">{t('market.respec.lead')}</p>
            <span className="rsp-ask-fig">
              {STAND_GLOW[gradeOf(officer)] && <BlinkGlow tone={STAND_GLOW[gradeOf(officer)]!} className="rsp-ask-glow" />}
              <OfficerActionArt officer={officer} className="rsp-ask-art" />
            </span>
            <p className="rsp-ask-who" data-field="respecWho">
              <GlowGrade grade={gradeOf(officer)} />
              <b>{nameOf(officer)}</b>
            </p>
            <p className="rsp-ask-change" data-field="respecChange" data-refund={refund}>
              <LevelBadge level={level} />
              <img className="rsp-ask-arrow" src="ui/turn/arrowhead.png" alt="→" />
              <LevelBadge level={1} />
              <span className="rsp-ask-sep">,</span>
              <img className="rsp-ask-card" src="market/market_card.png" alt="" />
              <b>×{refund}</b>
            </p>
            <Say text={can.ok ? null : reasonText(can)} level={profile.cityLevel} name="respecWhy" />
            {/* 확정 단추 바로 위 — 가운데 무리와 떨어져 판 바닥에 붙는다 */}
            <p className="mkt-confirm-ask rsp-ask-q" data-field="respecQ">{t('market.respec.ask')}</p>
          </ConfirmModal>
        );
      })()}
      {/* 명상하는 선비 → 기의 구슬 → 어두운 무대의 장수 · 돌려받은 카드 (2026-11-26 기획자, `RespecDone`) */}
      {step?.at === 'respecDone' && (
        <RespecDone officer={step.officer} fromLevel={step.fromLevel} refund={step.refund} onClose={() => setStep(null)} />
      )}
    </>
  );
}

/**
 * 도시 물자 완료 (2026-12-14 기획자) — 전투 아이템 구매 완료(`ItemShop`의 `ItemBoughtDone`)와 같은 축하 화면: 금화 분수 도입부(`coins`) →
 * 물자 상자 앞에 물자 그림이 「쑥」, 붓 획 한 줄에 작은 그림 + 글. 단추 없이 아무 데나 누르면 닫힌다(누름 칸 `data-action="goodsClose"`).
 * 검사는 옛 완료 판처럼 `data-modal`(`goodsDone` · `academyDone` · `forgeDone` · `cureDone`)로 찾는다.
 */
function GoodsDone({ field, title, art, badge, rowField, good, onClose, children }: {
  field: string; title: string; art: string;
  /** 큰 그림 — 없으면 물자 그림(`art`). 요양은 나은 장수의 꼬마 */
  badge?: React.ReactNode;
  rowField?: string; good: Good; onClose: () => void; children: React.ReactNode;
}): React.JSX.Element {
  return (
    <Layer>
      <Celebrate modal={field} intro="coins" tier="small" className="itm-done" title={title}
        art={<img className="cel-art-img" src="ui/cel-stock.png" alt="" />}
        badge={badge ?? <img className="itm-cel-good" src={art} alt="" />}
        tone="gold" okAction="goodsClose" onClose={onClose}>
        <p className="lvd-row itm-done-row" data-field={rowField} data-good={good}>
          <img className="itm-done-medal" src={art} alt="" />
          <span>{children}</span>
        </p>
      </Celebrate>
    </Layer>
  );
}
