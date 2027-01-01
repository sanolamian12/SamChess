/**
 * 게임 글꼴 — 전부 우리 서버에서 받는다 (2027-01-02 기획자).
 *
 * Google Fonts에서 받으면 손님의 접속 주소가 Google에 전해진다. 개인정보 처리방침이 「글꼴은 게임 안에 있다」고
 * 적으므로 **`fonts.googleapis.com` · `fonts.gstatic.com`을 다시 부르지 않는다.** 글꼴을 더할 때도 `@fontsource/…`를 여기에 한 줄 더하고,
 * `public/fonts/LICENSES.txt`에 저작권 줄을 함께 더한다(OFL은 글꼴을 나눠 줄 때 저작권 글과 라이선스를 함께 두라고 한다 — `test/fonts.test.ts`).
 *
 * 글꼴마다 글자 범위(`unicode-range`) 조각으로 나뉘어 있어 화면에 나온 글자의 조각만 받는다(한중일은 통째로 3 ~ 4 MB다).
 * v5에 묶어 둔다 — v5의 조각은 Google이 주던 파일과 바이트까지 같고, v6은 조각을 새로 나눴다.
 *
 * 쓰는 자리
 * - Song Myung — 바탕 명조(`style.css`의 `--serif`) · PT Serif — Song Myung에 없는 키릴(몽골어)
 * - Nanum Brush Script — 한국어 제목 · 기술 설명의 붓글씨 · Cinzel Decorative — 로마자 언어의 첫 화면 제목
 * - Nanum Myeongjo — 결과 두루마리 · Noto Serif SC · TC · JP — 한자권의 제목 · 본문
 */
import '@fontsource/song-myung/400.css';
import '@fontsource/nanum-brush-script/400.css';
import '@fontsource/nanum-myeongjo/700.css';
import '@fontsource/nanum-myeongjo/800.css';
import '@fontsource/cinzel-decorative/700.css';
import '@fontsource/noto-serif-sc/700.css';
import '@fontsource/noto-serif-tc/700.css';
import '@fontsource/noto-serif-jp/700.css';
import '@fontsource/pt-serif/400.css';
import '@fontsource/pt-serif/700.css';
