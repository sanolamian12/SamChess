/**
 * 홈페이지의 언어 — **글이 다 있는 언어만** 펼침 목록에 선다. 언어를 더하려면 `{언어}.ts`를 쓰고 아래 `COPY`에 한 줄.
 * 게임 제목 · 상품 이름은 게임의 문구(packages/client의 i18n)를 그대로 읽는다 — 두 번 적지 않는다.
 */
import gameKo from '../../../client/src/i18n/strings/ko.json';
import gameEn from '../../../client/src/i18n/strings/en.json';
import { ko } from './ko.ts';
import { en } from './en.ts';

export type Copy = typeof ko;
/** slug = 주소, tag = html lang, name = 목록에 보일 그 언어의 이름, data = 게임 데이터의 언어 열쇠, voice = 고유기술 대사의 언어 */
const COPY = {
  en: { tag: 'en', name: 'English', data: 'en', voice: 'EN', copy: en, game: gameEn },
  ko: { tag: 'ko', name: '한국어', data: 'ko', voice: 'KR', copy: ko, game: gameKo },
} satisfies Record<string, { tag: string; name: string; data: string; voice: string; copy: Copy; game: Record<string, string> }>;

export type Lang = keyof typeof COPY;
export const LANGS = Object.keys(COPY) as Lang[];
export const langInfo = (l: Lang) => COPY[l];
export const langPaths = () => LANGS.map((lang) => ({ params: { lang }, props: { lang } }));
/** `{n}` 자리를 채운다. 안 채운 자리가 남으면 빌드를 멈춘다 */
export function fill(s: string, v: Record<string, string | number>): string {
  return s.replace(/\{(\w+)\}/g, (_, k: string) => {
    if (!(k in v)) throw new Error(`문구의 {${k}}에 넣을 값이 없다: ${s}`);
    return String(v[k]);
  });
}
