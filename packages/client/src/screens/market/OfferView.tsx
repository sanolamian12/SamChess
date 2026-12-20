/**
 * **장터 금화 충전 판의 둘째 쪽 — 녹봉 · 명장 초빙 · 지정권 고르기** (2026-12-20, 수익 모델 트랙 ④⑤ · 상세제안 §9 「장터 · 금화 충전」).
 *
 * 카드 둘은 금화 꾸러미와 같은 종이 카드(`.mkt-pack`)이고 누르면 같은 결제 흐름(`MarketScreen`의 `buy`)을 지난다 — 가격 · 내용은 상품 표(meta `PRODUCTS`)와
 * 규칙 상수(meta `stipend.ts`)에서 읽는다. 명장 초빙을 받았으면 카드가 잠기고, 남은 지정권이 있으면 판 바닥에 [장수 고르기].
 *
 * 화면은 「하루 몇 판」을 말하지 않는다 — 3명 부대는 참가비가 달라 판 수가 다르다(결정 26).
 */
import { useMemo, useState } from 'react';
import { officerById } from '@samchess/data';
import type { OfficerId } from '@samchess/rules';
import {
  PRODUCTS, STARTER_GOLD, STARTER_MATERIALS, STARTER_PICKS, STIPEND_DAYS, STIPEND_GOLD_DAILY, STIPEND_GOLD_NOW,
  pickGrades, pickTargets, pickTicketsOf, starterTaken, stipendActive, stipendDaysLeft,
} from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import { t } from '../../i18n/index.ts';
import { pickOfficerName } from '../../i18n/story.ts';
import { pickCardOnServer } from '../../meta/city.ts';
import { PageArrow } from '../PageArrow.tsx';
import { Portrait } from './MercView.tsx';
import { ConfirmModal, Layer } from './parts.tsx';
import type { ServerCall } from './parts.tsx';

const productOf = (id: string) => PRODUCTS.find((p) => p.id === id)!;

export function OfferCards({ profile, priceText, disabled, onBuy, onPick }: {
  profile: PlayerProfile;
  priceText: (p: { currency: string; amount: number }) => string;
  /** 결제를 안 받거나 결제 중 — 카드를 막는다 */
  disabled: boolean;
  onBuy: (productId: string) => void;
  /** 남은 지정권으로 장수 고르기 */
  onPick: () => void;
}): React.JSX.Element {
  const now = Date.now();
  const stipend = productOf('stipend30');
  const starter = productOf('starter');
  const taken = starterTaken(profile);
  const tickets = pickGrades(profile).reduce((n, g) => n + pickTicketsOf(profile, g), 0);
  return (
    <>
      <div className="mkt-offers">
        <button type="button" className="mkt-pack mkt-offer" data-product={stipend.id} data-amount={stipend.price.amount} data-action="buyStipend"
          data-active={stipendActive(profile, now) ? '' : undefined} disabled={disabled} onClick={() => onBuy(stipend.id)}>
          <span className="mkt-offer-seal" aria-hidden="true">祿</span>
          <span className="mkt-pack-name">{t('market.offer.stipend')}</span>
          <span className="mkt-offer-desc">{t('market.offer.stipendDesc', { days: STIPEND_DAYS, now: STIPEND_GOLD_NOW, daily: STIPEND_GOLD_DAILY })}</span>
          <span className="mkt-offer-state" data-field="stipendLeft">
            {stipendActive(profile, now) ? t('market.offer.stipendLeft', { n: stipendDaysLeft(profile, now) }) : t('market.offer.stipendFarm')}
          </span>
          <span className="mkt-pack-price" data-stroke="8">{priceText(stipend.price)}</span>
        </button>
        <button type="button" className="mkt-pack mkt-offer" data-product={starter.id} data-amount={starter.price.amount} data-action="buyStarter"
          data-locked={taken ? '' : undefined} disabled={disabled || taken} onClick={() => onBuy(starter.id)}>
          <span className="mkt-offer-seal" aria-hidden="true">聘</span>
          <span className="mkt-pack-name">{t('market.offer.starter')}</span>
          <span className="mkt-offer-desc">{t('market.offer.starterDesc', { picks: STARTER_PICKS, gold: STARTER_GOLD, mat: STARTER_MATERIALS })}</span>
          <span className="mkt-offer-state" data-field="starterState">{taken ? t('market.offer.starterTaken') : t('market.offer.once')}</span>
          <span className="mkt-pack-price" data-stroke="7">{priceText(starter.price)}</span>
        </button>
      </div>
      {tickets > 0 && (
        <button type="button" className="btn wide mkt-pick-open" data-action="openPick" data-tickets={tickets} onClick={onPick}>
          <span className="lbl">{t('market.pick.open', { n: tickets })}</span>
        </button>
      )}
    </>
  );
}

/** 한 쪽에 장수 여섯(세 칸 × 두 줄 — 휴대폰 폭에서 이름이 들게) */
const PICK_PAGE = 6;

/**
 * **지정권으로 장수 고르기** — 그 등급(지금은 A) 전부를 쪽으로 넘기며 고른다. 가진 장수는 「보유」 표지(카드 한 장이 더해진다),
 * 처음이면 궁궐에 든다 — 궁궐이 가득이면 서버가 `officer.noSeat`으로 거절하고 내관이 말한다.
 */
export function PickModal({ profile, run, onClose, onDone }: {
  profile: PlayerProfile;
  run: ServerCall;
  onClose: () => void;
  onDone: (officer: OfficerId) => void;
}): React.JSX.Element | null {
  const grade = pickGrades(profile)[0];
  const ids = useMemo(() => (grade ? pickTargets(grade) : []), [grade]);
  const [page, setPage] = useState(0);
  const [asking, setAsking] = useState<OfficerId | null>(null);
  if (!grade) return null;
  const pages = Math.max(1, Math.ceil(ids.length / PICK_PAGE));
  const cur = Math.min(page, pages - 1);
  const rows = ids.slice(cur * PICK_PAGE, cur * PICK_PAGE + PICK_PAGE);
  return (
    <Layer>
      <div className="modal-back" data-modal="pickCard" onClick={onClose}>
        <div className="modal mkt-confirm mkt-pick" onClick={(e) => e.stopPropagation()}>
          {/* 등급은 제목이 말한다(지정권은 한 등급) — 칸마다 등급 표지를 달면 이름이 들 자리가 없다 */}
          <p className="modal-ttl">{t('market.pick.title', { n: pickTicketsOf(profile, grade) })}</p>
          <section className="mkt-pick-list">
            <PageArrow dir="prev" show={pages > 1} disabled={cur <= 0} onClick={() => setPage(cur - 1)} />
            <div className="mkt-pick-grid" data-page={cur}>
              {rows.map((id) => {
                const data = officerById.get(id);
                const owned = !!profile.roster[id];
                return (
                  <button key={id} type="button" className="mkt-pick-cell" data-officer={id} data-owned={owned ? '' : undefined}
                    onClick={() => setAsking(id)}>
                    <Portrait officer={id} size="sm" />
                    <span className="mkt-pick-name">{data ? pickOfficerName(data) : id}</span>
                    {owned && <span className="mkt-pick-owned">{t('market.pick.owned')}</span>}
                  </button>
                );
              })}
            </div>
            <PageArrow dir="next" show={pages > 1} disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)} />
          </section>
          <div className="mkt-confirm-acts">
            <button className="btn wide" data-action="pickClose" onClick={onClose}>{t('market.backHome')}</button>
          </div>
        </div>
      </div>
      {asking && (
        <ConfirmModal title={t('market.pick.confirm', { name: nameOf(asking) })} field="pickConfirm"
          onClose={() => setAsking(null)}
          onConfirm={() => {
            const officer = asking;
            setAsking(null);
            run(() => pickCardOnServer(officer), () => onDone(officer));
          }}>
          <Portrait officer={asking} />
        </ConfirmModal>
      )}
    </Layer>
  );
}

export const nameOf = (id: OfficerId): string => {
  const data = officerById.get(id);
  return data ? pickOfficerName(data) : id;
};
