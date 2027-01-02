/**
 * 계정 삭제 팝업 (2027-01-02 기획자) — 환경설정의 [계정 삭제]가 연다. 한 판이 걸음마다 갈린다:
 *
 *   무엇이 사라지나 → 한 번 더 묻는다 → (지우는 중) → 지웠다 / 지금은 못 지운다
 *
 * 못 지운 까닭은 판 안에 숨었다 나타나는 줄이 아니라 **걸음 하나**다(판 크기가 안 출렁인다). 지우고 나면 어디를 눌러도 간판으로 간다 —
 * 그 계정의 화면에 남을 수 없다.
 */
import { useState } from 'react';
import { ERASED_COPY_DAYS } from '@samchess/meta';
import type { PlayerProfile } from '@samchess/meta';
import { eraseAccount } from '../meta/account.ts';
import { t } from '../i18n/index.ts';
import { reasonText } from '../i18n/reason.ts';
import { useLang } from '../i18n/useLang.ts';

/** 문의 메일 — 홈페이지의 주소와 같다(`packages/site`의 `support@{도메인}`) */
const SUPPORT_MAIL = 'support@everyonesamguk.com';

type Step = { at: 'what' } | { at: 'sure' } | { at: 'busy' } | { at: 'done' } | { at: 'blocked'; why: string };

export function AccountDeleteModal({ email, profile, onClose, onDeleted }: {
  email: string;
  /** 간판에서는 계정을 아직 안 읽었다 — 그때는 금화 · 도시 이름 없이 말한다 */
  profile: PlayerProfile | null;
  onClose: () => void;
  /** 지웠다 — 간판으로 */
  onDeleted: () => void;
}): React.JSX.Element {
  useLang();
  const [step, setStep] = useState<Step>({ at: 'what' });
  const leave = step.at === 'busy' ? undefined : step.at === 'done' ? onDeleted : onClose;
  const run = (): void => {
    setStep({ at: 'busy' });
    void eraseAccount().then((r) => setStep(r.ok ? { at: 'done' } : { at: 'blocked', why: reasonText(r) }));
  };
  const title = step.at === 'done' ? t('erase.done.title') : step.at === 'blocked' ? t('erase.blocked.title') : t('erase.title');

  return (
    <div className="modal-back" data-modal="accountDelete" data-step={step.at} onClick={leave}>
      <div className="modal mod-plank cty-modal erase-modal" onClick={(e) => e.stopPropagation()}>
        <p className="modal-ttl">{title}</p>
        <div className="erase-body">
          {step.at === 'what' && <>
            <p className="row">{t('erase.what')}</p>
            <ul className="erase-list">
              <li data-field="gold">{profile ? t('erase.gold', { n: profile.gold.toLocaleString() }) : t('erase.goldAny')}</li>
              <li>{t('erase.goods')}</li>
              <li>{profile ? t('erase.city', { city: profile.cityName }) : t('erase.cityAny')}</li>
            </ul>
            <p className="row dim">{t('erase.restore', { days: ERASED_COPY_DAYS, mail: SUPPORT_MAIL })}</p>
          </>}
          {(step.at === 'sure' || step.at === 'busy') && <>
            <p className="erase-mail" data-field="email">{email}</p>
            <p className="row">{t('erase.sure')}</p>
            <p className="row dim">{t('erase.sureNote')}</p>
          </>}
          {step.at === 'done' && <p className="row">{t('erase.done.text')}</p>}
          {step.at === 'blocked' && <p className="row" data-field="why">{step.why}</p>}
        </div>
        <div className="cty-acts">
          {step.at === 'done' ? (
            <button className="btn primary wide" data-action="eraseDone" onClick={onDeleted}>{t('ban.ok')}</button>
          ) : step.at === 'blocked' ? (
            <button className="btn primary wide" data-action="eraseClose" onClick={onClose}>{t('settings.close')}</button>
          ) : <>
            <button className="btn wide erase-go" data-action={step.at === 'what' ? 'eraseNext' : 'eraseConfirm'} disabled={step.at === 'busy'}
              onClick={step.at === 'what' ? () => setStep({ at: 'sure' }) : run}>
              {step.at === 'busy' ? t('erase.busy') : step.at === 'sure' ? t('erase.final') : t('erase.next')}
            </button>
            <button className="btn primary wide" data-action="eraseCancel" disabled={step.at === 'busy'} onClick={onClose}>{t('city.rename.cancel')}</button>
          </>}
        </div>
      </div>
    </div>
  );
}
