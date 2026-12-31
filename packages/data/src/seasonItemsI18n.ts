/**
 * 시즌 아이템의 다른 아홉 언어 — 이름과 효과 한 줄 (2026-12-26, 수익 모델 ⑥-2).
 *
 * **효과 글은 적지 않고 `effects`에서 조립한다** — 수치를 고치면 아홉 언어가 함께 따라온다(컬렉션 효과 글과 같은 결). 한국어(`text`)만 손으로 적는다.
 * 말은 장터 아이템의 번역(`marketItems.json`)과 맞췄다. 해설(`LORES`)은 2026-12-31에 더한 여섯만 있다 — 나머지는 화면이 한국어로 물러난다.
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
  'gilt-incense-burner': ['Gilt Censer', 'Incensario Dorado', 'Incensiere Dorato', '金銅香炉', 'Алтадсан бойпор', 'Incensário Dourado', 'Incensário Dourado', '金铜香炉', '金銅香爐'],
  'eulji-poem': ["Eulji's Poem", 'Poema de Eulji', 'Poesia di Eulji', '乙支文徳の詩', 'Ылжигийн шүлэг', 'Poema de Eulji', 'Poema de Eulji', '乙支文德之诗', '乙支文德之詩'],
  'cup-of-tea': ['Cup of Tea', 'Taza de Té', 'Tazza di Tè', '一杯の紅茶', 'Аяга цай', 'Xícara de Chá', 'Chávena de Chá', '一杯红茶', '一杯紅茶'],
  bagpipes: ['Bagpipes', 'Gaita', 'Cornamusa', 'バグパイプ', 'Уут хөгжим', 'Gaita de Fole', 'Gaita de Foles', '风笛', '風笛'],
  'four-leaf-clover': ['Four-Leaf Clover', 'Trébol de la Suerte', 'Quadrifoglio', '四つ葉クローバー', 'Дөрвөн навч', 'Trevo da Sorte', 'Trevo da Sorte', '四叶草', '四葉草'],
  'gentleman-umbrella': ["Gentleman's Umbrella", 'Paraguas Elegante', 'Ombrello Elegante', '紳士の傘', 'Ноёны шүхэр', 'Guarda-chuva', 'Guarda-chuva', '绅士雨伞', '紳士雨傘'],
  watermelon: ['Watermelon', 'Sandía', 'Anguria', 'スイカ', 'Тарвас', 'Melancia', 'Melancia', '西瓜', '西瓜'],
  'water-gun': ['Water Gun', 'Pistola de Agua', "Pistola ad Acqua", '水鉄砲', 'Усан буу', "Pistola d'Água", 'Pistola de Água', '水枪', '水槍'],
  sunscreen: ['Sunscreen', 'Protector Solar', 'Crema Solare', '日焼け止め', 'Нарны тос', 'Protetor Solar', 'Protetor Solar', '防晒霜', '防曬霜'],
  'swim-ring': ['Swim Ring', 'Flotador', 'Salvagente', '浮き輪', 'Сэлэлтийн цагираг', 'Boia', 'Boia', '游泳圈', '游泳圈'],
  songpyeon: ['Songpyeon', 'Songpyeon', 'Songpyeon', '松餅', 'Сонпён', 'Songpyeon', 'Songpyeon', '松饼', '松餅'],
  'allowance-envelope': ['Gift Money Envelope', 'Sobre con Dinero', 'Busta con la Mancia', 'お小遣い袋', 'Мөнгөтэй дугтуй', 'Envelope de Mesada', 'Envelope de Mesada', '零花钱红包', '零用錢紅包'],
  'lucky-pouch': ['Lucky Pouch', 'Bolsa de la Suerte', 'Sacchetto Fortuna', '福巾着', 'Азын даалин', 'Bolsinha da Sorte', 'Bolsinha da Sorte', '福袋', '福袋'],
  ganggangsullae: ['Ganggangsullae', 'Ganggangsullae', 'Ganggangsullae', 'カンガンスルレ', 'Кангансуллэ', 'Ganggangsullae', 'Ganggangsullae', '强羌水越来', '強羌水越來'],
  'warmed-sandals': ['Warmed Sandals', 'Sandalias Tibias', 'Sandali Riscaldati', '温めた草履', 'Дулаан сандаал', 'Sandálias Aquecidas', 'Sandálias Aquecidas', '怀温草鞋', '懷溫草鞋'],
  'cuckoo-cage': ['Cuckoo Cage', 'Jaula del Cuco', 'Gabbia del Cuculo', 'ホトトギスの籠', 'Хөхөөний тор', 'Gaiola do Cuco', 'Gaiola do Cuco', '杜鹃鸟笼', '杜鵑鳥籠'],
  matchlock: ['Matchlock', 'Arcabuz de Mecha', 'Archibugio a Miccia', '火縄銃', 'Бөхт буу', 'Arcabuz de Mecha', 'Arcabuz de Mecha', '火绳枪', '火繩槍'],
  'golden-tea-room': ['Golden Tea Room', 'Salón de Té Dorado', 'Sala da Tè Dorata', '黄金の茶室', 'Алтан цайхана', 'Sala de Chá Dourada', 'Sala de Chá Dourada', '黄金茶室', '黃金茶室'],
  'marathon-sandals': ["Marathon Sandals", "Sandalias de Maratón", "Sandali di Maratona", "伝令のサンダル", "Марафоны сандаал", "Sandálias de Maratona", "Sandálias de Maratona", "马拉松信使凉鞋", "馬拉松信使涼鞋"],
  'gold-daric': ["Gold Daric", "Dárico de Oro", "Darico d'Oro", "ダレイコス金貨", "Дарик алтан зоос", "Dárico de Ouro", "Dárico de Ouro", "大流克金币", "大流克金幣"],
  immortals: ["The Immortals", "Los Inmortales", "Gli Immortali", "不死隊", "Мөнхийн цэрэг", "Os Imortais", "Os Imortais", "不死军", "不死軍"],
  'pass-phalanx': ["Phalanx of the Pass", "Falange del Paso", "Falange del Passo", "峠のファランクス", "Хавцлын фаланг", "Falange do Desfiladeiro", "Falange do Desfiladeiro", "隘口方阵", "隘口方陣"],
  'hot-cocoa': ['Hot Cocoa', 'Chocolate Caliente', 'Cioccolata Calda', 'ホットココア', 'Халуун какао', 'Chocolate Quente', 'Chocolate Quente', '热可可', '熱可可'],
  snowball: ['Snowball', 'Bola de Nieve', 'Palla di Neve', '雪玉', 'Цасан бөмбөг', 'Bola de Neve', 'Bola de Neve', '雪球', '雪球'],
  'christmas-stocking': ['Christmas Stocking', 'Calcetín Navideño', 'Calza di Natale', 'クリスマスの靴下', 'Зул сарын оймс', 'Meia de Natal', 'Meia de Natal', '圣诞袜', '聖誕襪'],
  'santa-sack': ["Santa's Sack", 'Saco de Santa', 'Sacco di Natale', 'サンタの袋', 'Сантагийн шуудай', 'Saco do Papai Noel', 'Saco do Pai Natal', '圣诞老人的礼物袋', '聖誕老人的禮物袋'],
  'sports-drink': ['Sports Drink', 'Bebida Deportiva', 'Bevanda Sportiva', 'スポーツドリンク', 'Спортын ундаа', 'Bebida Esportiva', 'Bebida Desportiva', '运动饮料', '運動飲料'],
  baseball: ['Baseball', 'Pelota de Béisbol', 'Palla da Baseball', '野球ボール', 'Бейсболын бөмбөг', 'Bola de Beisebol', 'Bola de Basebol', '棒球', '棒球'],
  'yellow-card': ['Yellow Card', 'Tarjeta Amarilla', 'Cartellino Giallo', 'イエローカード', 'Шар карт', 'Cartão Amarelo', 'Cartão Amarelo', '黄牌', '黃牌'],
  'cheer-stick': ['Cheer Stick', 'Bastón Luminoso', 'Bastone Luminoso', '応援ライト', 'Дэмжигчийн гэрэл', 'Bastão de Torcida', 'Bastão de Claque', '应援棒', '應援棒'],
  'goalkeeper-gloves': ["Goalkeeper Gloves", "Guantes de Arquero", "Guanti da Portiere", "キーパーグローブ", "Хаалгачийн бээлий", "Luvas de Goleiro", "Luvas de Guarda-Redes", "守门员手套", "守門員手套"],
  football: ["Football", "Balón de Fútbol", "Pallone da Calcio", "サッカーボール", "Хөлбөмбөг", "Bola de Futebol", "Bola de Futebol", "足球", "足球"],
};

/** 해설 — `LANGS` 차례 */
const LORES: typeof NAMES = {
  'marathon-sandals': [
    "A runner covered 40 km to bring word of victory. These sandals only run a single tile, so there is no fear of collapsing.",
    "Un mensajero corrió 40 km para anunciar la victoria. Estas sandalias solo corren una casilla: nadie va a desplomarse.",
    "Un messaggero corse 40 km per annunciare la vittoria. Questi sandali corrono una sola casella: nessun rischio di crollare.",
    "40kmを走って勝利を伝えた。このサンダルは一マスしか走らないので、倒れる心配はない。",
    "Элч 40 км гүйж ялалтын мэдээ хүргэжээ. Энэ сандаал ганцхан нүд гүйдэг тул ойчих вий гэж санаа зовохгүй.",
    "Um mensageiro correu 40 km para anunciar a vitória. Estas sandálias só correm uma casa: ninguém vai desmaiar.",
    "Um mensageiro correu 40 km para anunciar a vitória. Estas sandálias só correm uma casa: ninguém vai desfalecer.",
    "信使跑了40公里，送来胜利的消息。这双凉鞋只跑一格，不必担心累倒。",
    "信使跑了40公里，送來勝利的消息。這雙涼鞋只跑一格，不必擔心累倒。",
  ],
  'gold-daric': [
    "The Great King's gold coin. It won over the Greek cities one after another — today it is our turn.",
    "La moneda de oro del Gran Rey. Se ganó a las ciudades griegas una tras otra; hoy nos toca a nosotros.",
    "La moneta d'oro del Gran Re. Conquistò le città greche una dopo l'altra: oggi tocca a noi.",
    "大王の金貨。ギリシャの都市の心を次々と買った ― 今日はこちらの番だ。",
    "Их хааны алтан зоос. Грекийн хотуудын сэтгэлийг ээлж дараалан татжээ — өнөөдөр бидний ээлж.",
    "A moeda de ouro do Grande Rei. Conquistou as cidades gregas uma após a outra — hoje é a nossa vez.",
    "A moeda de ouro do Grande Rei. Conquistou as cidades gregas uma após outra — hoje é a nossa vez.",
    "大王的金币，依次买下了希腊各城的心 — 今天轮到我们。",
    "大王的金幣，依序買下了希臘各城的心 — 今天輪到我們。",
  ],
  immortals: [
    "When one of the ten thousand fell, another soon took his place. We cannot refill the ranks, so we refill HP instead.",
    "Cuando caía uno de los diez mil, otro ocupaba pronto su lugar. No podemos reponer hombres, así que reponemos HP.",
    "Quando uno dei diecimila cadeva, un altro ne prendeva subito il posto. Gli uomini non si possono rimpiazzare: gli HP sì.",
    "一万人のうち一人が倒れれば、すぐに一人が補われた。人は補えないので、せめてHPを補う。",
    "Арван мянгаас нэг нь унавал удалгүй өөр нэг нь орыг нь нөхдөг байв. Хүн нөхөж чадахгүй тул HP-г нь нөхнө.",
    "Quando um dos dez mil caía, outro logo tomava o seu lugar. Não dá para repor homens, então repomos HP.",
    "Quando um dos dez mil caía, outro logo tomava o seu lugar. Não podemos repor homens, por isso repomos HP.",
    "一万人中倒下一人，很快就有一人补上。人补不了，那就补HP吧。",
    "一萬人中倒下一人，很快就有一人補上。人補不了，那就補HP吧。",
  ],
  'pass-phalanx': [
    "On a narrow road it is not numbers but the line of shields that counts. My neighbor's shield covers half of me.",
    "En un camino estrecho no cuenta el número, sino la línea de escudos. El escudo del vecino cubre la mitad de mí.",
    "In un passaggio stretto non conta il numero, ma la linea degli scudi. Lo scudo del vicino copre metà di me.",
    "狭い道では数ではなく盾の列がものを言う。隣の盾が自分の半身を守る。",
    "Нарийн замд тоо биш, бамбайн эгнээ чухал. Хажуугийн хүний бамбай миний талыг хаана.",
    "Num caminho estreito, o que conta não é o número, e sim a linha de escudos. O escudo do vizinho cobre metade de mim.",
    "Num caminho estreito, o que conta não é o número, mas a linha de escudos. O escudo do vizinho cobre metade de mim.",
    "狭路之上，靠的不是人数，而是盾牌连成的线。身旁之人的盾护住我的半身。",
    "狹路之上，靠的不是人數，而是盾牌連成的線。身旁之人的盾護住我的半身。",
  ],
  'goalkeeper-gloves': [
    "Whatever flies in today, the fingertips get to it. It helps to think of spears as balls.",
    "Hoy, venga lo que venga, la punta de los dedos llega. Ayuda pensar que las lanzas son balones.",
    "Oggi, qualunque cosa arrivi, la punta delle dita ci arriva. Aiuta pensare che le lance siano palloni.",
    "今日一日は何が飛んできても指先が届く。槍もボールだと思えば気が楽だ。",
    "Өнөөдөр юу ч нисээд ирсэн хурууны үзүүрт тээглэнэ. Жадыг ч бөмбөг гэж бодвол амар.",
    "Hoje, venha o que vier, a ponta dos dedos alcança. Ajuda pensar que as lanças são bolas.",
    "Hoje, venha o que vier, a ponta dos dedos chega lá. Ajuda pensar que as lanças são bolas.",
    "今天不管飞来什么，指尖都够得着。把长枪也当成球，心里就轻松了。",
    "今天不管飛來什麼，指尖都搆得著。把長槍也當成球，心裡就輕鬆了。",
  ],
  football: [
    "No need to bend it. It flies straight as a rook and finds a head instead of the goal.",
    "No hace falta darle efecto. Vuela recto como una torre y, en vez del arco, encuentra una cabeza.",
    "Non serve l'effetto. Vola dritto come una torre e, invece della porta, trova una testa.",
    "曲げるまでもない。ルークのようにまっすぐ飛び、ゴールの代わりに頭に当たる。",
    "Муруйлгах ч хэрэггүй. Тэрэг шиг шулуун нисэж, хаалганы оронд толгойг онино.",
    "Nem precisa de efeito. Voa reto como uma torre e, em vez do gol, acerta uma cabeça.",
    "Nem precisa de efeito. Voa a direito como uma torre e, em vez da baliza, acerta numa cabeça.",
    "不必踢弧线。它像车一样直直飞去，没进球门，正中脑袋。",
    "不必踢弧線。它像城堡一樣直直飛去，沒進球門，正中腦袋。",
  ],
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
  regen: ['HP +{n} daily for {d} day(s)', 'HP +{n} diario durante {d} día(s)', 'HP +{n} al giorno per {d} giorno/i', '{d}日間、毎日HP +{n}', '{d} хоног өдөр бүр HP +{n}', 'HP +{n} por dia durante {d} dia(s)', 'HP +{n} por dia durante {d} dia(s)', '{d}天内每天HP +{n}', '{d}天內每天HP +{n}'],
  untargetable: ['cannot be targeted for {d} day(s)', 'no puede ser objetivo durante {d} día(s)', 'non può essere bersaglio per {d} giorno/i', '{d}日間、攻撃対象にならない', '{d} хоног бай болохгүй', 'não pode ser alvo por {d} dia(s)', 'não pode ser alvo durante {d} dia(s)', '{d}天内不会成为攻击目标', '{d}天內不會成為攻擊目標'],
  itemZeroMp: ['tactics cost 0 MP for {d} day(s)', 'las tácticas cuestan 0 MP durante {d} día(s)', 'le tattiche costano 0 MP per {d} giorno/i', '{d}日間、策略の消費MP 0', '{d} хоног сургаалын MP 0', 'táticas custam 0 MP por {d} dia(s)', 'táticas custam 0 MP durante {d} dia(s)', '{d}天内策略消耗MP 0', '{d}天內策略消耗MP 0'],
  itemCounter: ['counterattacks when hit for {d} day(s)', 'contraataca al ser golpeado durante {d} día(s)', 'contrattacca se colpito per {d} giorno/i', '{d}日間、攻撃されると反撃', '{d} хоног цохиулбал хариу цохино', 'contra-ataca ao ser atingido por {d} dia(s)', 'contra-ataca ao ser atingido durante {d} dia(s)', '{d}天内受击时反击', '{d}天內受擊時反擊'],
} as const satisfies Record<string, Row>;
type Key = keyof typeof P;

interface Target { kind: string; withinRadius?: number; notSelf?: boolean; female?: boolean; lines?: { length: number } }
interface Fx { t: string; target?: Target; flat?: number; value?: number; delta?: number; turns?: number; status?: string; magnitude?: number; duration?: number }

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
      return say(i, e.status as Key, e.magnitude, days(e.duration));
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

export function seasonItemI18n(id: string, effects: readonly unknown[], ladies: boolean): { nameI18n: Record<L, string>; textI18n: Record<L, string>; loreI18n?: Record<L, string> } {
  const by = (f: (i: number) => string): Record<L, string> => Object.fromEntries(LANGS.map((l, i) => [l, f(i)])) as Record<L, string>;
  const lore = LORES[id];
  return {
    nameI18n: by((i) => NAMES[id]![i]!), textI18n: by((i) => describe(i, effects as Fx[], ladies)),
    ...(lore ? { loreI18n: by((i) => lore[i]!) } : {}),
  };
}
