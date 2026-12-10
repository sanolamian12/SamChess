/**
 * 게임 아이콘 — 이름 → 그림 경로 (2026-10-26, `Design/아이콘_제작목록_이미지프롬프트.md`).
 *
 * 그림은 `assets/icons/ui/{장}/ic_*.png`를 `tools/build_ui.py`가 `public/icons/{장}/`에 128²로 굽는다. 이름은 의뢰서의 id에서
 * `ic_`를 떼고 밑줄을 하이픈으로 바꾼 것이다(`ic_stat_hp` → `stat-hp`). 「재사용」 줄은 이미 있던 그림을 그대로 가리킨다.
 * 이름이 리터럴 타입이라 **없는 이름을 적으면 `typecheck`가 깨진다.**
 *
 * 놓는 규칙(기획자 확정 2026-10-26): **좁은 자리**(표 머리 · 칩 · 수치 라벨)는 아이콘이 글자를 **대신**하고 글자는 `title`로,
 * **단추 · 상태 줄**처럼 문장이 있는 자리는 아이콘 + 글자. 그림이 안 오면(에셋이 없는 빌드) 글자로 물러난다.
 * React 화면은 `screens/GameIcon.tsx`, 전투 화면(DOM)은 아래 `gameIconEl()`을 쓴다. 크기는 `style.css`의 「게임 아이콘」 절.
 */

export const GAME_ICONS = {
  'battle-point': 'icons/stat/battle-point.png',
  'stat-at': 'icons/stat/stat-at.png',
  'stat-chance': 'icons/stat/stat-chance.png',
  'stat-charges': 'icons/stat/stat-charges.png',
  'stat-crit': 'icons/stat/stat-crit.png',
  'stat-hp': 'icons/stat/stat-hp.png',
  'stat-instakill': 'icons/stat/stat-instakill.png',
  'stat-level': 'icons/stat/stat-level.png',
  'stat-mp': 'icons/stat/stat-mp.png',
  'rec-draw': 'icons/record/rec-draw.png',
  'rec-fallen': 'icons/record/rec-fallen.png',
  'rec-lose': 'icons/record/rec-lose.png',
  'rec-points': 'icons/record/rec-points.png',
  'rec-win': 'icons/record/rec-win.png',
  // 랭킹 「컬렉션」 줄 — 관우 꼬마 얼굴 메달 (2026-11-20, `build_icons_composed.py`의 `ic_rec_collection`)
  'rec-collection': 'icons/record/rec-collection.png',
  'goal-convert': 'icons/outcome/goal-convert.png',
  // 출정하기 온라인 전투 지도의 군세 (2026-12-07 기획자) — 깃발을 금테 메달에
  'goal-convert-badge': 'icons/outcome/goal-convert-badge.png',
  'goal-hpbelow': 'icons/outcome/goal-hpbelow.png',
  'goal-killcount': 'icons/outcome/goal-killcount.png',
  'goal-killtarget': 'icons/outcome/goal-killtarget.png',
  'goal-protect': 'icons/outcome/goal-protect.png',
  'goal-reach': 'icons/outcome/goal-reach.png',
  'goal-survive': 'icons/outcome/goal-survive.png',
  'goal-timeup': 'icons/outcome/goal-timeup.png',
  'goal-unitlost': 'icons/outcome/goal-unitlost.png',
  'out-king': 'icons/outcome/out-king.png',
  // 수비 방침의 행동 다섯(2026-12-03) — `tools/build_policy_icons.py`가 `assets/icons/ui/policy/`에서 굽는다
  'stance-hold': 'icons/policy/stance-hold.png',
  'stance-escort': 'icons/policy/stance-escort.png',
  'stance-occupy': 'icons/policy/stance-occupy.png',
  'stance-advance': 'icons/policy/stance-advance.png',
  'stance-assassinate': 'icons/policy/stance-assassinate.png',
  /** 책략 판의 빈 칸 — `magics.png`의 오른쪽 아이콘을 흑백으로(2026-12-04, `build_policy_icons.py`) */
  'tactic-empty': 'icons/policy/tactic-empty.png',
  'out-objective': 'icons/outcome/out-objective.png',
  'out-supply': 'icons/outcome/out-supply.png',
  'out-surrender': 'icons/outcome/out-surrender.png',
  'out-timelimit': 'icons/outcome/out-timelimit.png',
  'out-wipe': 'icons/outcome/out-wipe.png',
  // 출정하기 지도의 격파한 AI 성 표 (2026-12-07 기획자) — 전멸 그림을 금테 메달에
  'out-wipe-badge': 'icons/outcome/out-wipe-badge.png',
  'emperor': 'icons/officer/emperor.png',
  'grade-score': 'icons/officer/grade-score.png',
  'mode-3v3': 'icons/officer/mode-3v3.png',
  'mode-5v5': 'icons/officer/mode-5v5.png',
  // 북군 색 한 벌 — 수성군 줄 (2026-11-17, `build_icons_composed.py`의 `ic_mode_*_foe`)
  'mode-3v3-foe': 'icons/officer/mode-3v3-foe.png',
  'mode-5v5-foe': 'icons/officer/mode-5v5-foe.png',
  // 병영 부대 판의 공격군 표 — 교차한 칼 금테 메달(2026-12-01 기획자, `build_icons_composed.py`)
  'mode-attack-badge': 'icons/officer/mode-attack-badge.png',
  // 병영 부대 판의 전투력 표 — 레벨업 축하 그림 금테 메달(2026-12-01 기획자, `build_icons_composed.py`)
  'stat-power-badge': 'icons/stat/stat-power-badge.png',
  'stat-crit-badge': 'icons/stat/stat-crit-badge.png',
  'opp-ai': 'icons/officer/opp-ai.png',
  // 출정하기 지도의 AI 상대 표 · 상대 상세의 이름 옆 (2026-12-07 기획자) — AI 그림을 금테 메달에
  'opp-ai-badge': 'icons/officer/opp-ai-badge.png',
  'opp-online': 'icons/officer/opp-online.png',
  'st-healthy': 'icons/officer/st-healthy.png',
  'st-injured': 'icons/officer/st-injured.png',
  'st-recover': 'icons/officer/st-recover.png',
  'bld-academy': 'icons/city/bld-academy.png',
  'bld-barracks': 'icons/city/bld-barracks.png',
  'bld-farm': 'icons/city/bld-farm.png',
  'bld-forge': 'icons/city/bld-forge.png',
  'bld-hospital': 'icons/city/bld-hospital.png',
  'bld-market': 'icons/city/bld-market.png',
  'bld-max': 'icons/city/bld-max.png',
  'bld-palace': 'icons/city/bld-palace.png',
  'bld-soon': 'icons/city/bld-soon.png',
  'build-credit': 'icons/city/build-credit.png',
  'city-upgrade': 'icons/city/city-upgrade.png',
  'grain-full': 'icons/city/grain-full.png',
  'bandit': 'icons/facility/bandit.png',
  'equip-give': 'icons/facility/equip-give.png',
  'equip-givebtn': 'icons/facility/equip-givebtn.png',
  'equip-none': 'icons/facility/equip-none.png',
  'equip-revoke': 'icons/facility/equip-revoke.png',
  'equip-revokebtn': 'icons/facility/equip-revokebtn.png',
  'equip-tab-item': 'icons/facility/equip-tab-item.png',
  'equip-tab-weapon': 'icons/facility/equip-tab-weapon.png',
  'forge-assign': 'icons/facility/forge-assign.png',
  'forge-craft': 'icons/facility/forge-craft.png',
  'grain-rate': 'icons/facility/grain-rate.png',
  'guard': 'icons/facility/guard.png',
  /** 보초병 배치 화면의 머리 한 줄 — 같은 망루를 금테 메달에 (2026-12-10) */
  'guard-badge': 'icons/facility/guard-badge.png',
  'hosp-admit': 'icons/facility/hosp-admit.png',
  'hosp-cooldown': 'icons/facility/hosp-cooldown.png',
  'hosp-ward': 'icons/facility/hosp-ward.png',
  'raid-cleared': 'icons/facility/raid-cleared.png',
  'raid-looted': 'icons/facility/raid-looted.png',
  'raid-none': 'icons/facility/raid-none.png',
  'mail-empty': 'icons/shop/mail-empty.png',
  'mail-gift': 'icons/shop/mail-gift.png',
  'mk-checkout': 'icons/shop/mk-checkout.png',
  // 보관함 「가나다」 정렬 — 축하 두루마리 그림을 그대로(재사용, `build_ui.py`가 `ui/cel-scroll.png`로 굽는다, 2026-11-28)
  'cel-scroll': 'ui/cel-scroll.png',
  'mk-soldout': 'icons/shop/mk-soldout.png',
  'mk-stock': 'icons/shop/mk-stock.png',
  'mk-storage': 'icons/shop/mk-storage.png',
  'seal-forge': 'icons/seal/seal-forge.png',
  'seal-graincap': 'icons/seal/seal-graincap.png',
  'seal-grainrate': 'icons/seal/seal-grainrate.png',
  'seal-heal': 'icons/seal/seal-heal.png',
  'seal-raidloot': 'icons/seal/seal-raidloot.png',
  'seal-raidresp': 'icons/seal/seal-raidresp.png',
  'seal-research': 'icons/seal/seal-research.png',
  // 자동 포커싱 단추 — 돋보기(`icon_search`, 2026-10-27 기획자). 그려 둔 `control/cam-focus`는 작게 얹으면 무엇인지 안 읽혔다
  'cam-focus': 'icons/search.png',
  'cmd-ready': 'icons/control/cmd-ready.png',
  'cmd-reset': 'icons/control/cmd-reset.png',
  'cmd-unique': 'icons/control/cmd-unique.png',
  // 일기토 · 설전 (2026-11-05, `Design/일기토_설전_이미지프롬프트.md` — `npm run duel` · `ui`가 굽는다)
  'cmd-duel': 'icons/control/cmd-duel.png',
  'cmd-debate': 'icons/control/cmd-debate.png',
  'stat-morale': 'icons/control/stat-morale.png',
  'stat-mental': 'icons/control/stat-mental.png',
  'duel-initiative': 'icons/control/duel-initiative.png',
  'duel-fled': 'icons/control/duel-fled.png',
  'rps-rock': 'icons/control/rps-rock.png',
  'rps-paper': 'icons/control/rps-paper.png',
  'rps-scissors': 'icons/control/rps-scissors.png',
  'debate-1': 'icons/control/debate-1.png',
  'debate-2': 'icons/control/debate-2.png',
  'debate-3': 'icons/control/debate-3.png',
  'set-account': 'icons/control/set-account.png',
  'set-bgm': 'icons/control/set-bgm.png',
  'set-fx': 'icons/control/set-fx.png',
  'set-language': 'icons/control/set-language.png',
  'set-voice': 'icons/control/set-voice.png',
  'skill-preview': 'icons/control/skill-preview.png',
  'skill-preview-badge': 'icons/control/skill-preview-badge.png',
  'mk-claim': 'icons/mark/mk-claim.png',
  'mk-done': 'icons/mark/mk-done.png',
  'mk-done-blue': 'icons/mark/mk-done-blue.png',
  'mk-edit': 'icons/mark/mk-edit.png',
  'mk-filter': 'icons/mark/mk-filter.png',
  'mk-infinite': 'icons/mark/mk-infinite.png',
  'mk-lock': 'icons/mark/mk-lock.png',
  'mk-logout': 'icons/mark/mk-logout.png',
  'mk-minus': 'icons/mark/mk-minus.png',
  'mk-new': 'icons/mark/mk-new.png',
  'mk-noskill': 'icons/mark/mk-noskill.png',
  'mk-plus': 'icons/mark/mk-plus.png',
  'mk-replay': 'icons/mark/mk-replay.png',
  'mk-rotate': 'icons/mark/mk-rotate.png',
  'mk-sort': 'icons/mark/mk-sort.png',
  'mk-swap': 'icons/mark/mk-swap.png',
  'mk-swapbtn': 'icons/mark/mk-swapbtn.png',
  'mk-tap': 'icons/mark/mk-tap.png',
  'mk-trash': 'icons/mark/mk-trash.png',
  'mk-view': 'icons/mark/mk-view.png',
  'mk-warn': 'icons/mark/mk-warn.png',
  // 재사용 — 있는 그림을 그대로 (의뢰서 「재사용」)
  'stat-damage': 'ui/cmd/attack.png',
  'stat-barrier': 'blacksmith/shield.png',
  'stat-wt': 'ui/cmd/endTurn.png',
  'rec-kills': 'ui/cmd/attack.png',
  'rec-sorties': 'icons/battle.png',
  'rec-rank': 'icons/medal-gold.png',
  /** 랭킹 순위 열의 시상대 (2026-12-09 기획자) — 가로로 넓은 그림(227×128), `build_ui.py`가 굽는다 */
  'rank-podium': 'icons/rank-podium.png',
  'st-healing': 'market-items/tang-yak.png',
  'raid-alert': 'icons/raid-prepare.png',
  'mk-topup': 'market/pack-large.png',
  'mk-shop': 'icons/city/bld-market.png',
  'item-active': 'market-items/pok-yak.png',
  'item-passive': 'market-items/tae-pyeong-yo-sul.png',
  'cmd-taketurn': 'ui/gi/turnover.png',
  'cmd-intel': 'market-items/cheok-hu-gi.png',
  'cmd-surrender': 'icons/raid-surrender.png',
  'mk-close': 'icons/close.png',
  // [안내] — 머리 막대의 도움말과 같은 책 그림(부대 배치 편집, 2026-11-17)
  'guide-info': 'icons/info.png',
  'mk-inprogress': 'ui/cmd/endTurn.png',
  // 자원 — 장터가 굽는 그림 그대로 (금화 · 군량 · 자재 · 장수 카드)
  'res-gold': 'market/gold.png',
  'res-grain': 'market/grain.png',
  'res-materials': 'market/materials.png',
  'res-card': 'market/market_card.png',
  'res-recycle': 'market/recycle.png',
  // 기존 탭 아이콘 — 도시 · 장수 (랭킹 메뉴의 그림)
  'tab-city': 'icons/tab-city.png',
  'tab-officer': 'icons/tab-officer.png',
  // 튜토리얼 목록 (2026-11-11 기획자) — 전투 기초 다섯 판의 얼굴 · 클리어 · 다음 목표 · 고른 갈래.
  // 책략은 전투 명령 판의 [책략] 그림, 다음 목표는 붉은 투구 메달, 고른 갈래는 확인 체크
  'tut-tactic': 'ui/cmd/castTactic.png',
  'tut-unique': 'icons/tutorial/unique.png',
  'tut-next': 'icons/tutorial/next.png',
  'tut-picked': 'icons/confirm.png',
} as const;

export type GameIconName = keyof typeof GAME_ICONS;

export const gameIconUrl = (name: GameIconName): string => GAME_ICONS[name];

/**
 * 전투 화면(DOM)용 — `<span class="gic" data-ic>` 안에 그림. `text`면 글자를 뒤에 붙이고, 아니면 글자는 `title` · `aria-label`.
 * 그림이 실패하면 글자로 바꾼다(`GameIcon`과 같은 물러나기).
 */
export function gameIconEl(name: GameIconName, label: string, text = false): HTMLSpanElement {
  const el = document.createElement('span');
  el.className = 'gic';
  el.dataset['ic'] = name;
  const img = document.createElement('img');
  img.src = gameIconUrl(name);
  img.alt = text ? '' : label;
  img.draggable = false;
  img.onerror = () => { img.remove(); if (!text) el.append(label); };
  el.append(img);
  if (text) {
    const s = document.createElement('span');
    s.className = 'gic-t';
    s.textContent = label;
    el.append(s);
  } else {
    el.title = label;
  }
  return el;
}
