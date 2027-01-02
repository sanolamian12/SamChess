/** 첫 화면의 움직임 — 글과 첫 장면은 HTML에 다 있고, 여기서는 고르고 바꾸는 일만 한다. */
import { bandForHour } from '../../client/src/screens/backdrop.ts';
interface Star { id: string; name: string; hanja: string; might: number; intellect: number; leadership: number; story: string; skill: string; skillName: string; skillHanja: string; skillText: string }
interface Piece { type: string; note: string; move: string[]; attack: string[] }
const $ = <T extends HTMLElement>(s: string, root: ParentNode = document): T => { const e = root.querySelector<T>(s); if (!e) throw new Error(`자리가 없다: ${s}`); return e; };
const all = <T extends HTMLElement>(s: string): T[] => [...document.querySelectorAll<T>(s)];
const { stars, pieces } = JSON.parse($('#data').textContent!) as { stars: Star[]; pieces: Piece[] };
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const press = (buttons: HTMLElement[], on: HTMLElement): void => buttons.forEach((b) => b.setAttribute('aria-pressed', String(b === on)));

// 기물 — 걷는 칸 · 치는 칸
const pieceButtons = all('.pieces button');
pieceButtons.forEach((b) => b.addEventListener('click', () => {
  const p = pieces.find((x) => x.type === b.dataset['piece'])!;
  press(pieceButtons, b);
  all('.board i').forEach((c) => { c.classList.toggle('m', p.move.includes(c.dataset['c']!)); c.classList.toggle('a', p.attack.includes(c.dataset['c']!)); });
  $<HTMLImageElement>('.board img').src = $<HTMLImageElement>('img', b).src;
  $('.note').textContent = p.note;
}));

// 전투 영상 — 보일 때만 받고, 보일 때만 돈다. 사람이 멈추면 다시 켜지 않는다
const video = $<HTMLVideoElement>('.film video'), toggle = $<HTMLButtonElement>('.film button');
// 호주 등급 전 표시 — 영상의 처음 몇 초는 크게(unrated.ts). 시각은 띄엄띄엄 오므로 조금 더 둔다
const screen = $<HTMLElement>('.screen'), mark = () => screen.classList.toggle('open', video.currentTime < Number(screen.dataset.ctcOpen) + .2);
for (const e of ['playing', 'timeupdate', 'seeked']) video.addEventListener(e, mark);
let held = still;
const label = (): void => { toggle.textContent = toggle.dataset[video.paused ? 'resume' : 'pause']!; };
const play = (): void => { if (!video.src) video.src = video.dataset['src']!; video.play().catch(() => label()); };
video.addEventListener('play', label); video.addEventListener('pause', label);
toggle.addEventListener('click', () => { held = !video.paused; if (held) video.pause(); else play(); });
new IntersectionObserver(([e]) => { if (e!.isIntersecting && !held) play(); else if (!e!.isIntersecting) video.pause(); }, { threshold: .25 }).observe(video);

// 장수
const faces = all<HTMLButtonElement>('.faces button');
let now = faces.find((f) => f.getAttribute('aria-pressed') === 'true')!.dataset['id']!;
let line: HTMLAudioElement | null = null;
const of = (id: string): Star => stars.find((s) => s.id === id)!;
faces.forEach((b) => b.addEventListener('click', () => {
  const o = of(now = b.dataset['id']!);
  press(faces, b);
  line?.pause();
  const ink = $<HTMLImageElement>('.officers .ink'), art = $('.officers article');
  // 초상과 기술의 네 장면을 다 받은 뒤 한꺼번에 바꾼다 — 따로 오면 두 장수의 장면이 섞인다
  const [next, ...frames] = [`ink-${o.id}`, ...[1, 2, 3, 4].map((k) => `skill-${o.skill}-${k}`)].map((n) => { const i = new Image(); i.src = `/img/${n}.webp`; return i; }) as [HTMLImageElement, ...HTMLImageElement[]];
  void Promise.all([next, ...frames].map((i) => i.decode().catch(() => undefined))).then(() => {
    if (now !== o.id) return; // 그 사이 다른 장수를 골랐다
    ink.src = next.src; ink.alt = o.name;
    $('.name b').textContent = o.name; $('.name span').textContent = o.hanja; $('.story').textContent = o.story;
    all('.who dd').forEach((d) => { const v = o[d.dataset['stat'] as 'might' | 'intellect' | 'leadership']; d.textContent = String(v); d.style.setProperty('--v', String(v)); });
    $('.doll').style.backgroundImage = `url(/img/loop-${o.id}.webp)`;
    all<HTMLImageElement>('.skill .reel img').forEach((im, i) => { im.src = frames[i]!.src; im.getAnimations().forEach((a) => { a.currentTime = 0; }); }); // 첫 장면부터
    $('.skill .hanja').textContent = o.skillHanja; $('.sname').textContent = o.skillName; $('.stext').textContent = o.skillText;
    if (!still) art.animate([{ opacity: .25 }, { opacity: 1 }], { duration: 320, easing: 'ease-out' });
  });
}));
const voice = $<HTMLButtonElement>('.voice');
voice.addEventListener('click', () => { line?.pause(); line = new Audio(`/voice/${of(now).skill}.${voice.dataset['voice']!}.mp3`); void line.play(); });

// 도시 — 손님의 시계로 연다. 경계는 게임의 것을 그대로 부른다
const city = $('.city'), bands = all<HTMLButtonElement>('.bands button');
const band = (b: string): void => { city.dataset['band'] = b; press(bands, bands.find((x) => x.dataset['b'] === b)!); };
bands.forEach((b) => b.addEventListener('click', () => band(b.dataset['b']!)));
band(bandForHour(new Date().getHours()));

// 이야기 두루마리
const roll = $('.stories ol');
all('.turn button').forEach((b) => b.addEventListener('click', () => roll.scrollBy({ left: Number(b.dataset['step']) * (roll.firstElementChild as HTMLElement).offsetWidth, behavior: still ? 'auto' : 'smooth' })));
