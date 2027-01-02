/**
 * 호주 등급을 받기 전의 표시 「Check the Classification」 (2027-01-02 기획자 — 표시를 달고 열어 둔다).
 * 모양 · 색 · 자리 · 시간은 Classification (Advertising of Unclassified Films and Computer Games Scheme) Determination 2009,
 * Schedule 1의 2.4(왼쪽 아래) · 2.5(영상: 처음 3초 15% · 그 뒤 띠 5% 또는 32px) · 2.10(상자). 글은 번역하지 않는다. 게임을 알리는 쪽(첫 화면 · 상품)에만 띄운다 — 약관 · 개인정보 같은 글은 가리지 않는다.
 * **등급을 받으면 7일 안에 걷는다**(2.7) — 이 값을 false로 하고 다시 올린다.
 */
export const UNRATED = true;
export const CTC = 'Check the Classification';
/** 영상 처음에 크게 보이는 시간(초) — 60초 안 되는 영상 */
export const CTC_OPEN = 3;
