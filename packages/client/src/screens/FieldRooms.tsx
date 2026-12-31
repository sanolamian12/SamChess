/**
 * 방 목록과 방 만들기 (2026-12-28) — 비무대와 영웅결집이 함께 쓴다. 다른 것은 줄에 적는 수와 앉힐 장수뿐이다.
 * 방이 꽉 차면 상단 글이 붉어지고 [방 만들기]가 막힌다. 줄을 누르면 물어본 뒤 들어간다.
 */
import { useEffect, useRef, useState } from 'react';
import { officerById } from '@samchess/data';
import { ROOM_TITLE_MAX } from '@samchess/meta';
import type { MetaResult, PlayerProfile } from '@samchess/meta';
import type { OfficerId, PieceType } from '@samchess/rules';
import { t } from '../i18n/index.ts';
import { reasonText } from '../i18n/reason.ts';
import { FieldScreen } from './FieldScreen.tsx';
import { PageArrow } from './PageArrow.tsx';
import { Say } from './Steward.tsx';
import { TeamStrip } from './TeamStrip.tsx';

const PAGE = 5;
/** 목록을 다시 받는 사이 — 서버는 1초 묵힌 값을 준다 */
const REFRESH_MS = 3_000;

interface Row { id: string; title: string; cityName: string }
interface List<R> { rooms: R[]; count: number; cap: number }

/** 방 이름 — 제목을 안 정한 방은 도시 이름으로, 보는 사람의 언어로 짓는다 */
export const roomName = (title: string, cityName: string): string => title || t('arena.roomOf', { city: cityName });

/** `undefined`는 아직 받는 중, `null`은 못 받았다 */
function useRooms<R>(pull: () => Promise<List<R> | null>): List<R> | null | undefined {
  const [list, setList] = useState<List<R> | null | undefined>(undefined);
  const ask = useRef(pull);
  useEffect(() => {
    let on = true;
    let timer = 0;
    const go = (): void => void ask.current().then((r) => {
      if (!on) return;
      setList(r);
      timer = window.setTimeout(go, REFRESH_MS);
    });
    go();
    return () => { on = false; window.clearTimeout(timer); };
  }, []);
  return list;
}

const isFull = (list: List<unknown> | null | undefined): boolean => !list || list.count >= list.cap;

function Count({ list }: { list: List<unknown> | null | undefined }): React.JSX.Element {
  return (
    <p className="arena-count" data-field="rooms" data-full={list && isFull(list) ? '1' : '0'}>
      <img src="icons/battle.png" alt="" />{t('arena.rooms')} <b>{list ? `${list.count} / ${list.cap}` : '–'}</b>
    </p>
  );
}

interface Common<R> {
  place: 'arena' | 'rally';
  profile: PlayerProfile;
  busy: boolean;
  /** 거절 · 닫힌 방을 말하는 무관 */
  say: React.ReactNode;
  can: MetaResult;
  pull: () => Promise<List<R> | null>;
  onHome: () => void;
}

export function RoomList<R extends Row>({ place, profile, busy, say, can, pull, onHome, onMake, onJoin, count, note }: Common<R> & {
  onMake: () => void; onJoin: (id: string) => void;
  /** 줄 오른쪽 위 · 오른쪽 아래 */
  count: (r: R) => React.ReactNode;
  note: (r: R) => React.ReactNode;
}): React.JSX.Element {
  const list = useRooms(pull);
  const [page, setPage] = useState(0);
  const [ask, setAsk] = useState<R | null>(null);
  const rooms = list?.rooms ?? [];
  const pages = Math.max(1, Math.ceil(rooms.length / PAGE));
  const at = Math.min(page, pages - 1);
  return (
    <FieldScreen place={place} guide={place} onHome={onHome} top={<Count list={list} />}
      actions={<button className="btn wide primary" data-action="arenaMake" disabled={!can.ok || isFull(list)} onClick={onMake}><span className="lbl">{t('arena.make')}</span></button>}
      layer={<>
        {say}
        {ask && (
          <div className="modal-back" data-modal="arenaJoin" onClick={() => setAsk(null)}>
            <div className="modal frg-confirm" onClick={(e) => e.stopPropagation()}>
              <p className="modal-ttl">{roomName(ask.title, ask.cityName)}</p>
              <p className="frg-confirm-body">{t('arena.join.ask')}</p>
              <div className="frg-confirm-acts">
                <button className="btn primary wide" data-action="arenaJoin" disabled={busy || !can.ok} onClick={() => { setAsk(null); onJoin(ask.id); }}><span className="lbl">{t('arena.join')}</span></button>
                <button className="btn wide" data-action="arenaJoinBack" onClick={() => setAsk(null)}><span className="lbl">{t('tut.back')}</span></button>
              </div>
            </div>
          </div>
        )}
      </>}
    >
      <section className="place-panel arena-rooms" data-field="arenaRooms" data-state={list === undefined ? 'loading' : list === null ? 'failed' : 'ready'} data-n={rooms.length}>
        <PageArrow dir="prev" show={pages > 1} disabled={at === 0} onClick={() => setPage(at - 1)} />
        <div className="arena-list">
          {rooms.slice(at * PAGE, (at + 1) * PAGE).map((r) => (
            <button key={r.id} type="button" className="arena-room" data-room={r.id} disabled={busy} onClick={() => setAsk(r)}>
              <b>{roomName(r.title, r.cityName)}</b><span className="n">{count(r)}</span>
              <small>{r.cityName}</small>{note(r)}
            </button>
          ))}
          {list !== undefined && rooms.length === 0 && <p className="waves-none">{t(list ? 'arena.none' : 'arena.listFailed')}</p>}
        </div>
        <PageArrow dir="next" show={pages > 1} disabled={at === pages - 1} onClick={() => setPage(at + 1)} />
      </section>
      <Say text={can.ok ? null : reasonText(can)} who="army" level={profile.cityLevel} name={`${place}Why`} />
    </FieldScreen>
  );
}

export function MakeRoom<R extends Row>({ place, profile, busy, say, can, pull, onHome, onMake, onBack, heading, grain, members }: Common<R> & {
  onMake: (title: string) => void; onBack: () => void;
  heading: string;
  grain: number;
  members: readonly { piece: PieceType; officer: OfficerId }[];
}): React.JSX.Element {
  const list = useRooms(pull);
  const [title, setTitle] = useState('');
  return (
    <FieldScreen place={place} title={t('arena.make')} onHome={onHome} top={<Count list={list} />} layer={say}
      actions={<>
        <button className="btn wide primary" data-action="arenaCreate" disabled={busy || !can.ok || isFull(list)} onClick={() => onMake(title)}><span className="lbl">{t('arena.create')}</span></button>
        <button className="btn wide" data-action="arenaMakeBack" onClick={onBack}><span className="lbl">{t('tut.back')}</span></button>
      </>}
    >
      <section className="place-panel arena-form">
        <label htmlFor="arenaTitle">{t('arena.title')}</label>
        <div className="arena-field">
          <input id="arenaTitle" value={title} placeholder={roomName('', profile.cityName)} autoComplete="off"
            onChange={(e) => setTitle([...e.target.value].slice(0, ROOM_TITLE_MAX).join(''))} />
          <small>{[...title].length} / {ROOM_TITLE_MAX}</small>
        </div>
      </section>
      <section className="place-panel camp-unit" data-field="arenaTeam" data-n={members.length} data-place={place}>
        <div className="camp-sky">
          <p className="camp-ttl"><b>{heading}</b></p>
          <TeamStrip bg="field" mine members={members.map(({ piece, officer }) => {
            const data = officerById.get(officer)!;
            return { piece, officer, name: data.name, grade: data.grade, level: profile.roster[officer]!.level };
          })}>
            <span className="frm-stroke frm-stroke-locked frm-stroke-attack">{t('barracks.squad.unformed')}</span>
          </TeamStrip>
        </div>
      </section>
      <p className="arena-out"><img src="market/grain.png" alt="" />{t('arena.cost', { n: grain })}</p>
    </FieldScreen>
  );
}
