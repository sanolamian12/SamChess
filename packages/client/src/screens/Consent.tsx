/**
 * **동의 판 둘** (2027-01-02, 수익 모델 ③-3) — 입장 때의 약관 동의(`JoinConsentModal`)와 결제 전의 확인(`PayConsentModal`).
 * 확인란은 언제나 빈 채로 시작하고, 누르기 전에는 [동의하고 입장] · [결제하기]가 꺼져 있다. 글의 정본은 `i18n/legalText.ts`.
 */
import { useState } from 'react';
import { legalUrl } from '@samchess/meta';
import type { LegalDoc } from '@samchess/meta';
import { currentSession } from '../meta/auth.ts';
import { giveConsent } from '../meta/consent.ts';
import { currentLang, t } from '../i18n/index.ts';
import type { StringKey } from '../i18n/index.ts';
import { legalText } from '../i18n/legalText.ts';
import { useLang } from '../i18n/useLang.ts';
import { useFitText } from './useFitText.ts';
import { AccountDeleteModal } from './AccountDeleteModal.tsx';

/** 청동 명패 — 긴 언어면 글자를 줄여 한 줄로 */
function Title({ text }: { text: string }): React.JSX.Element {
  const ref = useFitText<HTMLParagraphElement>(text);
  return <p className="modal-ttl fit" ref={ref}>{text}</p>;
}

/** 확인란 — 글 전체가 눌린다 */
export function ConsentCheck({ name = 'agree', text, on, onChange }: { name?: string; text: string; on: boolean; onChange: (on: boolean) => void }): React.JSX.Element {
  return (
    <label className="cst-check">
      <input type="checkbox" checked={on} data-field={name} onChange={(e) => onChange(e.target.checked)} />
      <span>{text}</span>
    </label>
  );
}

/** 가입 · 입장의 확인란 둘 — 나이와 약관을 따로 묻는다. 둘 다 눌러야 참 */
export function JoinChecks({ onChange }: { onChange: (all: boolean) => void }): React.JSX.Element {
  const [age, setAge] = useState(false);
  const [terms, setTerms] = useState(false);
  const lang = currentLang();
  return (
    <div className="cst-two">
      <ConsentCheck name="age" text={legalText('age', lang)} on={age} onChange={(v) => { setAge(v); onChange(v && terms); }} />
      <ConsentCheck name="terms" text={legalText('join', lang)} on={terms} onChange={(v) => { setTerms(v); onChange(age && v); }} />
    </div>
  );
}

/** 홈페이지의 글로 가는 줄 — 게임 밖의 새 창 */
export function LegalLinks({ docs }: { docs: readonly LegalDoc[] }): React.JSX.Element {
  return (
    <p className="cst-links">
      {docs.map((d) => <a key={d} href={legalUrl(d, currentLang())} target="_blank" rel="noopener noreferrer" data-doc={d}>{t(`consent.${d}` as StringKey)}</a>)}
    </p>
  );
}

export function JoinConsentModal({ onAgree, onLeave, onDeleted }: {
  onAgree: () => void;
  /** 동의하지 않고 간판으로 */
  onLeave: () => void;
  onDeleted: () => void;
}): React.JSX.Element {
  useLang();
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState<'stale' | 'down' | null>(null);
  const [erasing, setErasing] = useState(false);
  const agree = (): void => {
    setBusy(true);
    void giveConsent().then((r) => { if (r === 'ok') onAgree(); else setBlocked(r); }).finally(() => setBusy(false));
  };
  if (erasing) return <AccountDeleteModal email={currentSession()?.email ?? ''} profile={null} onClose={() => setErasing(false)} onDeleted={onDeleted} />;
  return (
    <div className="modal-back" data-modal="joinConsent">
      <div className="modal mod-plank cst-modal">
        <Title text={t('consent.title')} />
        {blocked ? (
          <>
            <div className="cst-body"><p className="row" data-field="why">{t(blocked === 'stale' ? 'reason.legal.stale' : 'reason.account.unreachable')}</p></div>
            <button className="btn primary wide" data-action="consentBack" onClick={() => setBlocked(null)}>{t('title.ok')}</button>
          </>
        ) : (
          <>
            <div className="cst-body">
              <p className="row">{t('consent.ask')}</p>
              <JoinChecks onChange={setOn} />
              <LegalLinks docs={['terms', 'privacy']} />
            </div>
            <button className="btn primary wide" data-action="consentAgree" disabled={!on || busy} onClick={agree}>{t('consent.enter')}</button>
            <button className="btn wide cst-no" data-action="consentLeave" disabled={busy} onClick={onLeave}>{t('entry.leave')}</button>
            <p className="cst-links">
              <button type="button" data-action="consentErase" disabled={busy} onClick={() => setErasing(true)}>{t('erase.title')}</button>
              <a href={legalUrl('contact', currentLang())} target="_blank" rel="noopener noreferrer" data-doc="contact">{t('consent.contact')}</a>
            </p>
          </>
        )}
      </div>
    </div>
  );
}

export function PayConsentModal({ name, price, onPay, onClose }: {
  name: React.ReactNode; price: string; onPay: () => void; onClose: () => void;
}): React.JSX.Element {
  useLang();
  const [adult, setAdult] = useState(false);
  const [agree, setAgree] = useState(false);
  const lang = currentLang();
  return (
    <div className="modal-back" data-modal="payConsent" onClick={onClose}>
      <div className="modal mod-plank cst-modal" onClick={(e) => e.stopPropagation()}>
        <Title text={t('consent.payTitle')} />
        <p className="pay-head"><b className="pay-name">{name}</b><b className="pay-price">{price}</b></p>
        <div className="cst-body">
          <ConsentCheck name="adult" text={legalText('adult', lang)} on={adult} onChange={setAdult} />
          <ConsentCheck text={legalText('purchase', lang)} on={agree} onChange={setAgree} />
          <LegalLinks docs={['refund', 'terms']} />
        </div>
        <button className="btn primary wide" data-action="consentPay" disabled={!adult || !agree} onClick={onPay}>{t('consent.pay')}</button>
        <button className="btn wide cst-no" data-action="consentCancel" onClick={onClose}>{t('title.cancel')}</button>
      </div>
    </div>
  );
}
