/**
 * 시즌 아이템의 다른 아홉 언어 — 이름과 효과 한 줄 (2026-12-26, 수익 모델 ⑥-2).
 *
 * **효과 글은 적지 않고 `effects`에서 조립한다** — 수치를 고치면 아홉 언어가 함께 따라온다(컬렉션 효과 글과 같은 결). 한국어(`text`)만 손으로 적는다.
 * 말은 장터 아이템의 번역(`marketItems.json`)과 맞췄다. 해설(`lore`)은 아직 없다 — 화면이 한국어로 물러난다.
 */
import type { StoryLang } from './index.ts';

const LANGS = ['en', 'es_419', 'it', 'ja', 'mn', 'pt_BR', 'pt_PT', 'zh_Hans', 'zh_Hant'] as const satisfies readonly StoryLang[];
type L = (typeof LANGS)[number];

/** 이름 — `LANGS` 차례 */
const NAMES: Readonly<Record<string, readonly [string, string, string, string, string, string, string, string, string]>> = {
  'courtesy-chocolate': ['Courtesy Chocolate', 'Chocolate de Cortesía', 'Cioccolato di Cortesia', '義理チョコ', 'Ёслолын шоколад', 'Chocolate de Cortesia', 'Chocolate de Cortesia', '人情巧克力', '人情巧克力'],
  'candy-basket': ['Candy Basket', 'Cesta de Dulces', 'Cesto di Caramelle', 'キャンディかご', 'Чихэртэй сагс', 'Cesta de Doces', 'Cesto de Doces', '糖果篮', '糖果籃'],
  'love-letter': ['Love Letter', 'Carta de Amor', "Lettera d'Amore", '恋文', 'Хайрын захидал', 'Carta de Amor', 'Carta de Amor', '情书', '情書'],
  'rose-bouquet': ['Rose Bouquet', 'Ramo de Rosas', 'Mazzo di Rose', 'バラの花束', 'Сарнайн баглаа', 'Buquê de Rosas', 'Ramo de Rosas', '玫瑰花束', '玫瑰花束'],
  'hwarang-feather': ['Hwarang Feather', 'Pluma Hwarang', 'Piuma Hwarang', '花郎の羽', 'Хваран өд', 'Pena Hwarang', 'Pena Hwarang', '花郎之羽', '花郎之羽'],
  'maek-bow': ['Goguryeo Horn Bow', 'Arco de Goguryeo', 'Arco di Goguryeo', '貊弓', 'Когурё нум', 'Arco de Goguryeo', 'Arco de Goguryeo', '貊弓', '貊弓'],
  'gilt-incense-burner': ['Gilt Incense Burner', 'Incensario Dorado', 'Incensiere Dorato', '金銅香炉', 'Алтадсан бойпор', 'Incensário Dourado', 'Incensário Dourado', '金铜香炉', '金銅香爐'],
  'eulji-poem': ["Eulji Mundeok's Poem", 'Poema de Eulji Mundeok', 'Poesia di Eulji Mundeok', '乙支文徳の詩', 'Ылжи Мундогийн шүлэг', 'Poema de Eulji Mundeok', 'Poema de Eulji Mundeok', '乙支文德之诗', '乙支文德之詩'],
  'cup-of-tea': ['Cup of Tea', 'Taza de Té', 'Tazza di Tè', '一杯の紅茶', 'Аяга цай', 'Xícara de Chá', 'Chávena de Chá', '一杯红茶', '一杯紅茶'],
  bagpipes: ['Bagpipes', 'Gaita', 'Cornamusa', 'バグパイプ', 'Уут хөгжим', 'Gaita de Fole', 'Gaita de Foles', '风笛', '風笛'],
  'four-leaf-clover': ['Four-Leaf Clover', 'Trébol de Cuatro Hojas', 'Quadrifoglio', '四つ葉のクローバー', 'Дөрвөн навчит хошоонгор', 'Trevo de Quatro Folhas', 'Trevo de Quatro Folhas', '四叶草', '四葉草'],
  'gentleman-umbrella': ["Gentleman's Umbrella", 'Paraguas de Caballero', 'Ombrello da Gentiluomo', '紳士の傘', 'Ноёны шүхэр', 'Guarda-chuva de Cavalheiro', 'Guarda-chuva de Cavalheiro', '绅士雨伞', '紳士雨傘'],
  watermelon: ['Watermelon', 'Sandía', 'Anguria', 'スイカ', 'Тарвас', 'Melancia', 'Melancia', '西瓜', '西瓜'],
  'water-gun': ['Water Gun', 'Pistola de Agua', "Pistola ad Acqua", '水鉄砲', 'Усан буу', "Pistola d'Água", 'Pistola de Água', '水枪', '水槍'],
  sunscreen: ['Sunscreen', 'Protector Solar', 'Crema Solare', '日焼け止め', 'Нарны тос', 'Protetor Solar', 'Protetor Solar', '防晒霜', '防曬霜'],
  'swim-ring': ['Swim Ring', 'Flotador', 'Salvagente', '浮き輪', 'Сэлэлтийн цагираг', 'Boia', 'Boia', '游泳圈', '游泳圈'],
  songpyeon: ['Songpyeon', 'Songpyeon', 'Songpyeon', '松餅', 'Сонпён', 'Songpyeon', 'Songpyeon', '松饼', '松餅'],
  'allowance-envelope': ['Gift Money Envelope', 'Sobre con Dinero', 'Busta con la Mancia', 'お小遣い袋', 'Мөнгөтэй дугтуй', 'Envelope de Mesada', 'Envelope de Mesada', '零花钱红包', '零用錢紅包'],
  'lucky-pouch': ['Lucky Pouch', 'Bolsa de la Suerte', 'Sacchetto della Fortuna', '福巾着', 'Азын даалин', 'Bolsinha da Sorte', 'Bolsinha da Sorte', '福袋', '福袋'],
  ganggangsullae: ['Ganggangsullae', 'Ganggangsullae', 'Ganggangsullae', 'カンガンスルレ', 'Кангансуллэ', 'Ganggangsullae', 'Ganggangsullae', '强羌水越来', '強羌水越來'],
  'warmed-sandals': ['Warmed Sandals', 'Sandalias Tibias', 'Sandali Riscaldati', '温めた草履', 'Дулаацуулсан сандаал', 'Sandálias Aquecidas', 'Sandálias Aquecidas', '怀温草鞋', '懷溫草鞋'],
  'cuckoo-cage': ['Cuckoo Cage', 'Jaula del Cuco', 'Gabbia del Cuculo', 'ホトトギスの籠', 'Хөхөөний тор', 'Gaiola do Cuco', 'Gaiola do Cuco', '杜鹃鸟笼', '杜鵑鳥籠'],
  matchlock: ['Matchlock', 'Arcabuz de Mecha', 'Archibugio a Miccia', '火縄銃', 'Бөхт буу', 'Arcabuz de Mecha', 'Arcabuz de Mecha', '火绳枪', '火繩槍'],
  'golden-tea-room': ['Golden Tea Room', 'Salón de Té Dorado', 'Sala da Tè Dorata', '黄金の茶室', 'Алтан цайны өрөө', 'Sala de Chá Dourada', 'Sala de Chá Dourada', '黄金茶室', '黃金茶室'],
  'hot-cocoa': ['Hot Cocoa', 'Chocolate Caliente', 'Cioccolata Calda', 'ホットココア', 'Халуун какао', 'Chocolate Quente', 'Chocolate Quente', '热可可', '熱可可'],
  snowball: ['Snowball', 'Bola de Nieve', 'Palla di Neve', '雪玉', 'Цасан бөмбөг', 'Bola de Neve', 'Bola de Neve', '雪球', '雪球'],
  'christmas-stocking': ['Christmas Stocking', 'Calcetín Navideño', 'Calza di Natale', 'クリスマスの靴下', 'Зул сарын оймс', 'Meia de Natal', 'Meia de Natal', '圣诞袜', '聖誕襪'],
  'santa-sack': ["Santa's Sack", 'Saco de Santa', 'Sacco di Babbo Natale', 'サンタの袋', 'Сантагийн шуудай', 'Saco do Papai Noel', 'Saco do Pai Natal', '圣诞老人的礼物袋', '聖誕老人的禮物袋'],
  'sports-drink': ['Sports Drink', 'Bebida Deportiva', 'Bevanda Sportiva', 'スポーツドリンク', 'Спортын ундаа', 'Bebida Esportiva', 'Bebida Desportiva', '运动饮料', '運動飲料'],
  baseball: ['Baseball', 'Pelota de Béisbol', 'Palla da Baseball', '野球ボール', 'Бейсболын бөмбөг', 'Bola de Beisebol', 'Bola de Basebol', '棒球', '棒球'],
  'yellow-card': ['Yellow Card', 'Tarjeta Amarilla', 'Cartellino Giallo', 'イエローカード', 'Шар карт', 'Cartão Amarelo', 'Cartão Amarelo', '黄牌', '黃牌'],
  'cheer-stick': ['Cheer Stick', 'Bastón Luminoso', 'Bastone Luminoso', '応援ライト', 'Дэмжигчийн гэрэл', 'Bastão de Torcida', 'Bastão de Claque', '应援棒', '應援棒'],
};

/** 틀 문장 — `LANGS` 차례. `{n}` 수 · `{d}` 날 */
type Row = readonly [string, string, string, string, string, string, string, string, string];
const P = {
  // 누구에게
  self: ['Self', 'Uno mismo', 'Sé stesso', '自分', 'Өөрөө', 'Si mesmo', 'O próprio', '自身', '自身'],
  ally: ['1 adjacent ally', '1 aliado adyacente', '1 alleato adiacente', '周囲8マスの味方1人', 'Хажуугийн 1 холбоотон', '1 aliado adjacente', '1 aliado adjacente', '周围8格内友军1人', '周圍8格內友軍1人'],
  allyOther: ['1 adjacent ally (not self)', '1 aliado adyacente (no uno mismo)', '1 alleato adiacente (non sé stesso)', '周囲8マスの味方1人（自分以外）', 'Хажуугийн 1 холбоотон (өөрөөс бусад)', '1 aliado adjacente (exceto si mesmo)', '1 aliado adjacente (exceto o próprio)', '周围8格内友军1人（自身除外）', '周圍8格內友軍1人（自身除外）'],
  lady: ['Adjacent Li Ming or Lady Zhurong', 'Li Ming o Dama Zhurong adyacente', 'Li Ming o Dama Zhurong adiacente', '周囲8マスの李明・祝融夫人1人', 'Хажуугийн Ли Мин эсвэл Жүрун хатан', 'Li Ming ou Dama Zhurong adjacente', 'Li Ming ou Dama Zhurong adjacente', '周围8格内李明或祝融夫人1人', '周圍8格內李明或祝融夫人1人'],
  allies: ['All adjacent allies', 'Todos los aliados adyacentes', 'Tutti gli alleati adiacenti', '周囲8マスの味方全員', 'Хажуугийн бүх холбоотон', 'Todos os aliados adjacentes', 'Todos os aliados adjacentes', '周围8格内全体友军', '周圍8格內全體友軍'],
  allAllies: ['All allies', 'Todos los aliados', 'Tutti gli alleati', '味方全員', 'Бүх холбоотон', 'Todos os aliados', 'Todos os aliados', '全体友军', '全體友軍'],
  enemy: ['1 adjacent enemy', '1 enemigo adyacente', '1 nemico adiacente', '周囲8マスの敵1人', 'Хажуугийн 1 дайсан', '1 inimigo adjacente', '1 inimigo adjacente', '周围8格内敌军1人', '周圍8格內敵軍1人'],
  enemyWithin: ['1 enemy within {n} tiles', '1 enemigo a {n} casillas', '1 nemico entro {n} caselle', '{n}マス以内の敵1人', '{n} нүд доторх 1 дайсан', '1 inimigo a até {n} casas', '1 inimigo até {n} casas', '{n}格内敌军1人', '{n}格內敵軍1人'],
  enemyLine: ['1 enemy within {n} tiles in a straight line', '1 enemigo a {n} casillas en línea recta', '1 nemico entro {n} caselle in linea retta', '上下左右{n}マスの直線上の敵1人', 'Шулуун шугамын {n} нүд доторх 1 дайсан', '1 inimigo a até {n} casas em linha reta', '1 inimigo até {n} casas em linha reta', '上下左右{n}格直线上敌军1人', '上下左右{n}格直線上敵軍1人'],
  enemies: ['All adjacent enemies', 'Todos los enemigos adyacentes', 'Tutti i nemici adiacenti', '周囲8マスの敵全員', 'Хажуугийн бүх дайсан', 'Todos os inimigos adjacentes', 'Todos os inimigos adjacentes', '周围8格内全体敌军', '周圍8格內全體敵軍'],
  allEnemies: ['All enemies', 'Todos los enemigos', 'Tutti i nemici', '敵全員', 'Бүх дайсан', 'Todos os inimigos', 'Todos os inimigos', '全体敌军', '全體敵軍'],
  // 무엇을
  heal: ['HP +{n}', 'HP +{n}', 'HP +{n}', 'HP +{n}', 'HP +{n}', 'HP +{n}', 'HP +{n}', 'HP +{n}', 'HP +{n}'],
  mpFull: ['MP fully restored', 'MP al máximo', 'MP al massimo', 'MP全回復', 'MP бүрэн сэргэнэ', 'MP totalmente restaurado', 'MP totalmente restaurado', 'MP全满', 'MP全滿'],
  mpZero: ['MP to 0', 'MP a 0', 'MP a 0', 'MPを0に', 'MP 0 болно', 'MP para 0', 'MP para 0', 'MP归0', 'MP歸0'],
  sp: ['Army SP +{n}', 'SP del ejército +{n}', "SP dell'esercito +{n}", '陣営SP +{n}', 'Талын SP +{n}', 'SP do exército +{n}', 'SP do exército +{n}', '阵营SP +{n}', '陣營SP +{n}'],
  wt: ['WT {n}, turns: {d}', 'WT {n}, turnos: {d}', 'WT {n}, turni: {d}', 'WT {n}（{d}ターン）', 'WT {n}, ээлж: {d}', 'WT {n}, turnos: {d}', 'WT {n}, turnos: {d}', 'WT {n}（{d}回合）', 'WT {n}（{d}回合）'],
  damage: ['{n} damage (ignores halving)', '{n} de daño (ignora la reducción a la mitad)', '{n} danni (ignora il dimezzamento)', '{n}ダメージ（半減無視）', '{n} хохирол (хагасалтыг үл тооно)', '{n} de dano (ignora redução pela metade)', '{n} de dano (ignora redução para metade)', '造成{n}伤害（无视减半）', '造成{n}傷害（無視減半）'],
  cure: ['removes lasting damage', 'elimina el daño continuo', 'rimuove i danni continui', '継続ダメージ解除', 'үргэлжилсэн хохирлыг арилгана', 'remove dano contínuo', 'remove dano contínuo', '解除持续伤害', '解除持續傷害'],
  control: ['controlled by you for {d} day(s) (move and attack)', 'bajo tu mando {d} día(s) (mover y atacar)', 'sotto il tuo controllo per {d} giorno/i (movimento e attacco)', '{d}日間操作（移動・攻撃）', '{d} хоног таны удирдлагад (нүүх, довтлох)', 'sob seu comando por {d} dia(s) (mover e atacar)', 'sob o teu comando durante {d} dia(s) (mover e atacar)', '操控{d}天（移动与攻击）', '操控{d}天（移動與攻擊）'],
  strike: ['critical strike', 'golpe crítico', 'colpo critico', '会心で攻撃', 'онч цохилт', 'golpe crítico', 'golpe crítico', '以暴击攻击', '以暴擊攻擊'],
  forLadies: ['Only Li Ming and Lady Zhurong can use it', 'Solo Li Ming y Dama Zhurong pueden usarlo', 'Solo Li Ming e Dama Zhurong possono usarlo', '李明・祝融夫人のみ使用可', 'Зөвхөн Ли Мин, Жүрун хатан хэрэглэнэ', 'Só Li Ming e Dama Zhurong podem usar', 'Só Li Ming e Dama Zhurong podem usar', '仅李明与祝融夫人可用', '僅李明與祝融夫人可用'],
  // 상태
  itemIncomingHalf: ['damage taken halved for {d} day(s)', 'daño recibido a la mitad durante {d} día(s)', 'danni subiti dimezzati per {d} giorno/i', '{d}日間、被ダメージ半減', '{d} хоног хүлээх хохирол хагас', 'dano recebido pela metade por {d} dia(s)', 'dano recebido para metade durante {d} dia(s)', '{d}天内受到伤害减半', '{d}天內受到傷害減半'],
  itemCritAll: ['critical 100% for {d} day(s)', 'crítico 100% durante {d} día(s)', 'critico 100% per {d} giorno/i', '{d}日間、会心100%', '{d} хоног онч 100%', 'crítico 100% por {d} dia(s)', 'crítico 100% durante {d} dia(s)', '{d}天内暴击100%', '{d}天內暴擊100%'],
  outgoingDamageHalf: ['Fear for {d} day(s)', 'Miedo durante {d} día(s)', 'Paura per {d} giorno/i', '{d}日間「恐怖」', '{d} хоног «Айдас»', 'Medo por {d} dia(s)', 'Medo durante {d} dia(s)', '{d}天「恐惧」', '{d}天「恐懼」'],
  silence: ['Silence for {d} day(s)', 'Silencio durante {d} día(s)', 'Silenzio per {d} giorno/i', '{d}日間「沈黙」', '{d} хоног «Чимээгүй»', 'Silêncio por {d} dia(s)', 'Silêncio durante {d} dia(s)', '{d}天「沉默」', '{d}天「沉默」'],
  untargetable: ['cannot be targeted for {d} day(s)', 'no puede ser objetivo durante {d} día(s)', 'non può essere bersaglio per {d} giorno/i', '{d}日間、攻撃対象にならない', '{d} хоног бай болохгүй', 'não pode ser alvo por {d} dia(s)', 'não pode ser alvo durante {d} dia(s)', '{d}天内不会成为攻击目标', '{d}天內不會成為攻擊目標'],
  itemZeroMp: ['tactics cost 0 MP for {d} day(s)', 'las tácticas cuestan 0 MP durante {d} día(s)', 'le tattiche costano 0 MP per {d} giorno/i', '{d}日間、策略の消費MP 0', '{d} хоног сургаалын MP 0', 'táticas custam 0 MP por {d} dia(s)', 'táticas custam 0 MP durante {d} dia(s)', '{d}天内策略消耗MP 0', '{d}天內策略消耗MP 0'],
  itemCounter: ['counterattacks when hit for {d} day(s)', 'contraataca al ser golpeado durante {d} día(s)', 'contrattacca se colpito per {d} giorno/i', '{d}日間、攻撃されると反撃', '{d} хоног цохиулбал хариу цохино', 'contra-ataca ao ser atingido por {d} dia(s)', 'contra-ataca ao ser atingido durante {d} dia(s)', '{d}天内受击时反击', '{d}天內受擊時反擊'],
} as const satisfies Record<string, Row>;
type Key = keyof typeof P;

interface Target { kind: string; withinRadius?: number; notSelf?: boolean; female?: boolean; lines?: { length: number } }
interface Fx { t: string; target?: Target; flat?: number; value?: number; delta?: number; turns?: number; status?: string; duration?: number }

const say = (i: number, key: Key, n: string | number = '', d: string | number = ''): string =>
  P[key][i]!.replace('{n}', String(n)).replace('{d}', String(d))
    // 하루면 홑 · 여러 날이면 겹 — `day(s)` · `giorno/i`
    .replace('(s)', d === 1 ? '' : 's').replace('giorno/i', d === 1 ? 'giorno' : 'giorni');

function whom(i: number, t: Target): string {
  switch (t.kind) {
    case 'self': return say(i, 'self');
    case 'allyOne': return say(i, t.female ? 'lady' : t.notSelf ? 'allyOther' : 'ally');
    case 'alliesInRadius': return say(i, 'allies');
    case 'allAllies': return say(i, 'allAllies');
    case 'enemyOne': return t.lines ? say(i, 'enemyLine', t.lines.length) : t.withinRadius === 1 ? say(i, 'enemy') : say(i, 'enemyWithin', t.withinRadius);
    case 'enemiesInRadius': return say(i, 'enemies');
    case 'allEnemies': return say(i, 'allEnemies');
    default: throw new Error(`시즌 아이템 글 — 모르는 대상 ${t.kind}`);
  }
}

/** 지속 90 · 190 · 290 · 490 = 1 · 2 · 3 · 5일 */
const days = (time = 0): number => Math.round((time + 10) / 100);

function what(i: number, e: Fx): string {
  switch (e.t) {
    case 'heal': return say(i, 'heal', e.flat);
    case 'setMp': return say(i, e.value === 0 ? 'mpZero' : 'mpFull');
    case 'modifySp': return say(i, 'sp', e.delta);
    case 'modifyWt': return say(i, 'wt', e.delta! < 0 ? `−${-e.delta!}` : `+${e.delta}`, e.turns);
    case 'damage': return say(i, 'damage', e.flat);
    case 'removeStatus': return say(i, 'cure');
    case 'controlEnemy': return say(i, 'control', '', days(e.duration));
    case 'strike': return say(i, 'strike');
    case 'applyStatus':
      if (!(e.status! in P)) throw new Error(`시즌 아이템 글 — 모르는 상태 ${e.status}`);
      return say(i, e.status as Key, '', days(e.duration));
    default: throw new Error(`시즌 아이템 글 — 모르는 효과 ${e.t}`);
  }
}

/** 대상이 같은 효과는 대상을 한 번만 적는다 */
function describe(i: number, effects: readonly Fx[], ladies: boolean): string {
  const out: string[] = ladies ? [say(i, 'forLadies')] : [];
  let last = '';
  for (const e of effects) {
    const who = e.target ? whom(i, e.target) : '';
    out.push(who && who !== last ? `${who}: ${what(i, e)}` : what(i, e));
    last = who;
  }
  return out.join(' · ');
}

export function seasonItemI18n(id: string, effects: readonly unknown[], ladies: boolean): { nameI18n: Record<L, string>; textI18n: Record<L, string> } {
  const by = (f: (i: number) => string): Record<L, string> => Object.fromEntries(LANGS.map((l, i) => [l, f(i)])) as Record<L, string>;
  return { nameI18n: by((i) => NAMES[id]![i]!), textI18n: by((i) => describe(i, effects as Fx[], ladies)) };
}
