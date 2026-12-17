/**
 * 크레딧의 글 — 열 언어 (2026-12-17)
 *
 * 한 줄이 한 문구이고 `|`로 열 언어를 가른다. 차례는 `COLS` — 설정의 언어 차례와 같다.
 * `i18n/strings/*.json`이 아니라 여기에 둔 까닭: 150줄이 넘는데 크레딧에서만 쓴다 — 크레딧을 열 때만 받는 묶음에 함께 들어간다.
 * 빠진 칸은 `test/credits.test.ts`가 잡는다(한국어로 조용히 물러나지 않는다).
 *
 * **사람 이름은 번역하지 않는다** — `Jungeun Jeong`은 어느 언어에서나 그대로다(기획자 지정). 도구 이름도 같다(`creditsRoll.ts`).
 */

import type { Lang } from '../../i18n/index.ts';

export const COLS: readonly Lang[] = ['ko', 'en', 'es_419', 'it', 'ja', 'mn', 'pt_BR', 'pt_PT', 'zh_Hans', 'zh_Hant'];

const ROWS = {
  /* ── 단추 · 인사 ── */
  exit: '나가기|Exit|Salir|Esci|終了|Гарах|Sair|Sair|退出|離開',
  thanks: '플레이해 주셔서 감사합니다|Thank you for playing|Gracias por jugar|Grazie per aver giocato|プレイしてくださり、ありがとうございました|Тоглосон танд баярлалаа|Obrigado por jogar|Obrigado por jogar|感谢您的游玩|感謝您的遊玩',

  /* ── Claude의 세션 이름 ── */
  's.lead': '개발 총괄 세션|Lead Session|Sesión principal|Sessione principale|開発統括セッション|Ерөнхий хөгжүүлэлтийн сесс|Sessão principal|Sessão principal|开发统筹会话|開發統籌工作階段',
  's.design': '기획 정리 세션|Design Session|Sesión de diseño|Sessione di design|企画整理セッション|Дизайны сесс|Sessão de design|Sessão de design|策划整理会话|企劃整理工作階段',
  's.engine': '전투 엔진 세션|Battle Engine Session|Sesión del motor de combate|Sessione motore di battaglia|戦闘エンジンセッション|Тулааны хөдөлгүүрийн сесс|Sessão do motor de batalha|Sessão do motor de batalha|战斗引擎会话|戰鬥引擎工作階段',
  's.balance': '밸런스 세션|Balance Session|Sesión de balance|Sessione di bilanciamento|バランスセッション|Тэнцвэрийн сесс|Sessão de balanceamento|Sessão de equilíbrio|平衡性会话|平衡性工作階段',
  's.server': '서버 세션|Server Session|Sesión del servidor|Sessione server|サーバーセッション|Серверийн сесс|Sessão do servidor|Sessão do servidor|服务器会话|伺服器工作階段',
  's.admin': '운영 도구 세션|Admin Tools Session|Sesión de herramientas de gestión|Sessione strumenti di gestione|運営ツールセッション|Удирдлагын хэрэгслийн сесс|Sessão de ferramentas de gestão|Sessão de ferramentas de gestão|运营工具会话|營運工具工作階段',
  's.client': '클라이언트 세션|Client Session|Sesión del cliente|Sessione client|クライアントセッション|Клиентийн сесс|Sessão do cliente|Sessão do cliente|客户端会话|用戶端工作階段',
  's.ui': '화면 디자인 세션|Interface Session|Sesión de interfaz|Sessione interfaccia|画面デザインセッション|Дэлгэцийн дизайны сесс|Sessão de interface|Sessão de interface|界面设计会话|介面設計工作階段',
  's.art': '그림 손질 세션|Art Pipeline Session|Sesión de procesado de arte|Sessione elaborazione grafica|画像加工セッション|Зураг боловсруулах сесс|Sessão de tratamento de arte|Sessão de tratamento de arte|图像处理会话|圖像處理工作階段',
  's.sound': '소리 세션|Sound Session|Sesión de sonido|Sessione audio|サウンドセッション|Дууны сесс|Sessão de som|Sessão de som|声音会话|聲音工作階段',
  's.writing': '글쓰기 세션|Writing Session|Sesión de redacción|Sessione di scrittura|執筆セッション|Бичвэрийн сесс|Sessão de escrita|Sessão de escrita|文案会话|文案工作階段',
  's.l10n': '번역 세션|Translation Session|Sesión de traducción|Sessione di traduzione|翻訳セッション|Орчуулгын сесс|Sessão de tradução|Sessão de tradução|翻译会话|翻譯工作階段',
  's.qa': '검증 세션|QA Session|Sesión de pruebas|Sessione di collaudo|検証セッション|Шалгалтын сесс|Sessão de testes|Sessão de testes|测试会话|測試工作階段',
  's.docs': '기록 세션|Documentation Session|Sesión de documentación|Sessione di documentazione|記録セッション|Баримтжуулалтын сесс|Sessão de documentação|Sessão de documentação|文档会话|文件工作階段',

  /* ── 부문 ── */
  'h.lead': '총괄|Direction|Dirección|Direzione|統括|Ерөнхий удирдлага|Direção|Direção|总监|總監',
  'h.design': '게임 기획|Game Design|Diseño de juego|Game design|ゲーム企画|Тоглоомын дизайн|Design de jogo|Design de jogo|游戏策划|遊戲企劃',
  'h.engine': '전투 엔진|Battle Engine|Motor de combate|Motore di battaglia|戦闘エンジン|Тулааны хөдөлгүүр|Motor de batalha|Motor de batalha|战斗引擎|戰鬥引擎',
  'h.balance': '밸런스|Balance|Balance|Bilanciamento|バランス|Тэнцвэр|Balanceamento|Equilíbrio|平衡性|平衡性',
  'h.server': '서버 · 온라인|Server & Online|Servidor y en línea|Server e online|サーバー・オンライン|Сервер ба онлайн|Servidor e online|Servidor e online|服务器与联机|伺服器與連線',
  'h.admin': '운영 도구|Operations|Operaciones|Gestione|運営ツール|Үйл ажиллагаа|Operações|Operações|运营工具|營運工具',
  'h.client': '게임 화면 개발|Client Development|Desarrollo del cliente|Sviluppo client|ゲーム画面開発|Клиент хөгжүүлэлт|Desenvolvimento do cliente|Desenvolvimento do cliente|客户端开发|用戶端開發',
  'h.ui': '화면 디자인|Interface Design|Diseño de interfaz|Design dell’interfaccia|画面デザイン|Дэлгэцийн дизайн|Design de interface|Design de interface|界面设计|介面設計',
  'h.charArt': '인물 · 아이콘 미술|Characters & Icons|Personajes e iconos|Personaggi e icone|人物・アイコン美術|Дүр ба дүрс тэмдэг|Personagens e ícones|Personagens e ícones|人物与图标美术|人物與圖示美術',
  'h.sceneArt': '배경 · 장면 미술|Backgrounds & Scenes|Fondos y escenas|Sfondi e scene|背景・場面美術|Арын зураг ба үзэгдэл|Cenários e cenas|Cenários e cenas|背景与场景美术|背景與場景美術',
  'h.motion': '영상 · 움직임|Video & Animation|Video y animación|Video e animazione|映像・アニメーション|Видео ба хөдөлгөөн|Vídeo e animação|Vídeo e animação|影像与动画|影像與動畫',
  'h.music': '음악|Music|Música|Musica|音楽|Хөгжим|Música|Música|音乐|音樂',
  'h.voice': '목소리|Voices|Voces|Voci|音声|Дуу хоолой|Vozes|Vozes|语音|語音',
  'h.sfx': '효과음|Sound Effects|Efectos de sonido|Effetti sonori|効果音|Дууны эффект|Efeitos sonoros|Efeitos sonoros|音效|音效',
  'h.writing': '글 · 이야기|Writing|Guion y textos|Testi e storie|文章・物語|Бичвэр ба түүх|Textos e histórias|Textos e histórias|文案与故事|文案與故事',
  'h.l10n': '번역|Localization|Localización|Localizzazione|翻訳|Орчуулга|Localização|Localização|本地化|在地化',
  'h.qa': '검증 · 기록|Testing & Records|Pruebas y registros|Collaudo e archivio|検証・記録|Шалгалт ба бүртгэл|Testes e registros|Testes e registos|测试与记录|測試與紀錄',
  'h.cast': '나오는 사람들|Cast|Reparto|Personaggi|登場人物|Дүрүүд|Elenco|Elenco|登场人物|登場人物',
  'h.source': '바탕이 된 책|Based On|Obras de origen|Opere di riferimento|原典|Эх сурвалж|Obras de origem|Obras de origem|参考典籍|參考典籍',
  'h.tech': '쓴 기술|Built With|Tecnología utilizada|Tecnologie utilizzate|使用技術|Ашигласан технологи|Tecnologias utilizadas|Tecnologias utilizadas|使用的技术|使用的技術',
  'h.fonts': '글꼴|Typefaces|Tipografías|Caratteri tipografici|書体|Үсгийн фонт|Fontes tipográficas|Tipos de letra|字体|字型',
  'h.numbers': '숫자로 보는 제작|By the Numbers|En cifras|In numeri|数字で見る制作|Тоон үзүүлэлт|Em números|Em números|数字里的制作|數字裡的製作',
  'h.ai': '함께한 인공지능|AI Collaborators|Colaboradores de IA|Collaboratori IA|共に作ったAI|Хамтран бүтээсэн хиймэл оюун|Colaboradores de IA|Colaboradores de IA|合作的人工智能|合作的人工智慧',
  'h.made': '만든 사람|Created By|Creado por|Creato da|制作|Бүтээсэн|Criado por|Criado por|制作人|製作人',

  /* ── 총괄 ── */
  'lead.idea': '원안|Original Concept|Concepto original|Idea originale|原案|Анхны санаа|Conceito original|Conceito original|原案|原案',
  'lead.director': '감독|Director|Director|Regia|ディレクター|Найруулагч|Direção geral|Direção geral|导演|導演',
  'lead.producer': '제작|Producer|Producción|Produzione|プロデューサー|Продюсер|Produção|Produção|制作人|製作人',
  'lead.art': '미술 감독|Art Director|Dirección de arte|Direzione artistica|アートディレクター|Зургийн найруулагч|Direção de arte|Direção de arte|美术总监|美術總監',
  'lead.sound': '소리 감독|Sound Director|Dirección de sonido|Direzione del suono|サウンドディレクター|Дууны найруулагч|Direção de som|Direção de som|声音总监|聲音總監',
  'lead.dev': '개발 총괄|Lead Programmer|Programación principal|Capo programmatore|リードプログラマー|Ахлах программист|Programação principal|Programação principal|首席程序员|首席程式設計師',

  /* ── 게임 기획 ── */
  'gd.rules': '전투 규칙|Battle Rules|Reglas de combate|Regole di battaglia|戦闘ルール|Тулааны дүрэм|Regras de batalha|Regras de batalha|战斗规则|戰鬥規則',
  'gd.pieces': '여섯 기물의 움직임|Movement of the Six Pieces|Movimiento de las seis piezas|Movimento dei sei pezzi|六つの駒の動き|Зургаан бодын нүүдэл|Movimento das seis peças|Movimento das seis peças|六种棋子的走法|六種棋子的走法',
  'gd.officers': '장수 선정과 능력치|Officer Selection & Stats|Selección y atributos de oficiales|Scelta e statistiche degli ufficiali|武将の選定と能力値|Жанжны сонголт ба чадвар|Seleção e atributos dos oficiais|Seleção e atributos dos oficiais|武将选定与能力值|武將選定與能力值',
  'gd.skills': '고유기술|Signature Skills|Habilidades únicas|Abilità uniche|固有技|Онцгой чадвар|Habilidades únicas|Habilidades únicas|专属技能|專屬技能',
  'gd.tactics': '책략|Tactics|Estratagemas|Stratagemmi|策略|Арга мэх|Estratagemas|Estratagemas|策略|策略',
  'gd.duel': '일기토와 설전|Duels & Debates|Duelos y debates|Duelli e dibattiti|一騎討ちと舌戦|Ганцаарчилсан тулаан ба мэтгэлцээн|Duelos e debates|Duelos e debates|单挑与舌战|單挑與舌戰',
  'gd.city': '도시와 건물|City & Buildings|Ciudad y edificios|Città ed edifici|都市と建物|Хот ба барилга|Cidade e construções|Cidade e edifícios|城市与建筑|城市與建築',
  'gd.economy': '경제와 보상|Economy & Rewards|Economía y recompensas|Economia e ricompense|経済と報酬|Эдийн засаг ба шагнал|Economia e recompensas|Economia e recompensas|经济与奖励|經濟與獎勵',
  'gd.siege': '공성전과 야전|Sieges & Field Battles|Asedios y batallas campales|Assedi e battaglie campali|攻城戦と野戦|Бүслэлт ба хээрийн тулаан|Cercos e batalhas campais|Cercos e batalhas campais|攻城战与野战|攻城戰與野戰',
  'gd.raid': '도적떼 방어전|Bandit Defense|Defensa contra bandidos|Difesa dai banditi|盗賊防衛戦|Дээрэмчдээс хамгаалах тулаан|Defesa contra bandidos|Defesa contra bandidos|抵御盗贼|抵禦盜賊',
  'gd.collection': '컬렉션|Collections|Colecciones|Collezioni|コレクション|Цуглуулга|Coleções|Coleções|收藏|收藏',
  'gd.tutorial': '튜토리얼|Tutorials|Tutoriales|Tutorial|チュートリアル|Сургалт|Tutoriais|Tutoriais|教程|教學',
  'gd.doc': '기획 문서|Design Documents|Documentos de diseño|Documenti di design|企画書|Дизайны баримт|Documentos de design|Documentos de design|策划文档|企劃文件',

  /* ── 전투 엔진 ── */
  'en.clock': '시간과 차례|Time & Turn Order|Tiempo y turnos|Tempo e turni|時間と手番|Цаг ба ээлж|Tempo e turnos|Tempo e turnos|时间与行动顺序|時間與行動順序',
  'en.attack': '이동과 공격 판정|Movement & Combat Resolution|Movimiento y ataques|Movimento e attacchi|移動と攻撃判定|Нүүдэл ба довтолгооны шийдвэр|Movimento e ataques|Movimento e ataques|移动与攻击判定|移動與攻擊判定',
  'en.effects': '책략 효과 해석기|Tactic Effect Interpreter|Intérprete de efectos|Interprete degli effetti|策略効果インタープリター|Арга мэхийн үр нөлөө хөрвүүлэгч|Interpretador de efeitos|Interpretador de efeitos|策略效果解释器|策略效果直譯器',
  'en.skills': '고유기술 구현|Signature Skill Programming|Programación de habilidades|Programmazione delle abilità|固有技プログラム|Онцгой чадварын программ|Programação das habilidades|Programação das habilidades|专属技能编程|專屬技能程式',
  'en.terrain': '지형과 상태 효과|Terrain & Status Effects|Terreno y estados|Terreno e stati|地形と状態効果|Газрын байдал ба төлөв|Terreno e estados|Terreno e estados|地形与状态效果|地形與狀態效果',
  'en.duel': '일기토 · 설전 엔진|Duel & Debate Engine|Motor de duelos y debates|Motore di duelli e dibattiti|一騎討ち・舌戦エンジン|Тулаан, мэтгэлцээний хөдөлгүүр|Motor de duelos e debates|Motor de duelos e debates|单挑·舌战引擎|單挑·舌戰引擎',
  'en.ai': '적장의 인공지능|Enemy AI|IA enemiga|IA nemica|敵将AI|Дайсны хиймэл оюун|IA inimiga|IA inimiga|敌将 AI|敵將 AI',
  'en.garrison': '수성군 방침|Garrison Orders|Órdenes de la guarnición|Ordini della guarnigione|守城軍の方針|Хот хамгаалагчдын заавар|Ordens da guarnição|Ordens da guarnição|守城军方针|守城軍方針',
  'en.supply': '군량고 쟁탈|Supply Depot Capture|Captura del granero|Conquista del granaio|兵糧庫の争奪|Хүнсний агуулах булаалдах|Captura do celeiro|Captura do celeiro|粮仓争夺|糧倉爭奪',
  'en.replay': '전투 재생과 검증|Battle Replay & Verification|Repetición y verificación|Replay e verifica|戦闘の再生と検証|Тулааны давталт ба баталгаажуулалт|Replay e verificação|Repetição e verificação|战斗回放与校验|戰鬥重播與驗證',

  /* ── 밸런스 ── */
  'bl.power': '전투력 계산식|Battle Power Formula|Fórmula de poder de combate|Formula della potenza|戦闘力の計算式|Тулааны хүчний томьёо|Fórmula de poder de combate|Fórmula de poder de combate|战斗力公式|戰鬥力公式',
  'bl.sim': '자동 대전 수천 판|Thousands of Simulated Battles|Miles de batallas simuladas|Migliaia di battaglie simulate|数千回の自動対戦|Мянга мянган туршилтын тулаан|Milhares de batalhas simuladas|Milhares de batalhas simuladas|数千场自动对战|數千場自動對戰',
  'bl.siege': '공성전 밸런스|Siege Balance|Balance de asedios|Bilanciamento degli assedi|攻城戦バランス|Бүслэлтийн тэнцвэр|Balanceamento dos cercos|Equilíbrio dos cercos|攻城战平衡|攻城戰平衡',
  'bl.duel': '일기토 · 설전 밸런스|Duel & Debate Balance|Balance de duelos y debates|Bilanciamento di duelli e dibattiti|一騎討ち・舌戦バランス|Тулаан, мэтгэлцээний тэнцвэр|Balanceamento de duelos e debates|Equilíbrio de duelos e debates|单挑·舌战平衡|單挑·舌戰平衡',
  'bl.call': '최종 수치 결정|Final Tuning|Ajuste final|Messa a punto finale|最終調整|Эцсийн тохируулга|Ajuste final|Afinação final|最终数值决定|最終數值決定',

  /* ── 서버 ── */
  'sv.battle': '대전 서버|Battle Server|Servidor de batallas|Server di battaglia|対戦サーバー|Тулааны сервер|Servidor de batalhas|Servidor de batalhas|对战服务器|對戰伺服器',
  'sv.rejoin': '끊긴 전투 이어 하기|Battle Reconnection|Reconexión a la batalla|Riconnessione alla battaglia|途切れた戦闘の再開|Тасарсан тулааныг үргэлжлүүлэх|Reconexão à batalha|Religação à batalha|断线重连|斷線重連',
  'sv.account': '계정과 저장|Accounts & Saves|Cuentas y guardado|Account e salvataggi|アカウントと保存|Бүртгэл ба хадгалалт|Contas e salvamento|Contas e gravação|账号与存档|帳號與存檔',
  'sv.verify': '전투 결과 검증|Result Verification|Verificación de resultados|Verifica dei risultati|戦闘結果の検証|Тулааны дүнгийн баталгаажуулалт|Verificação de resultados|Verificação de resultados|战斗结果校验|戰鬥結果驗證',
  'sv.war': '선전포고|Declarations of War|Declaraciones de guerra|Dichiarazioni di guerra|宣戦布告|Дайн зарлах|Declarações de guerra|Declarações de guerra|宣战|宣戰',
  'sv.defense': '방어 기록|Defense Records|Registro de defensas|Registro delle difese|防衛記録|Хамгаалалтын бүртгэл|Registro de defesas|Registo de defesas|防守记录|防守紀錄',
  'sv.ranking': '랭킹|Rankings|Clasificaciones|Classifiche|ランキング|Жагсаалт|Rankings|Classificações|排行榜|排行榜',
  'sv.mail': '우편함|Mailbox|Buzón|Posta|郵便箱|Шуудангийн хайрцаг|Correio|Correio|邮箱|信箱',
  'sv.db': '데이터베이스|Database|Base de datos|Database|データベース|Өгөгдлийн сан|Banco de dados|Base de dados|数据库|資料庫',
  'sv.security': '보안|Security|Seguridad|Sicurezza|セキュリティ|Аюулгүй байдал|Segurança|Segurança|安全|安全',

  /* ── 운영 ── */
  'ad.web': '관리자 화면|Admin Dashboard|Panel de administración|Pannello di amministrazione|管理画面|Удирдлагын самбар|Painel de administração|Painel de administração|管理后台|管理後台',
  'ad.roles': '권한과 감사 기록|Permissions & Audit Log|Permisos y auditoría|Permessi e registro attività|権限と監査記録|Эрх ба хяналтын бүртгэл|Permissões e auditoria|Permissões e auditoria|权限与审计日志|權限與稽核紀錄',
  'ad.watch': '이상 징후 감시|Anomaly Monitoring|Detección de anomalías|Monitoraggio anomalie|異常検知|Хэвийн бус үзэгдлийн хяналт|Monitoramento de anomalias|Monitorização de anomalias|异常监测|異常監測',
  'ad.policy': '운영 방침|Operating Policy|Políticas de operación|Linee di gestione|運営方針|Үйл ажиллагааны бодлого|Políticas de operação|Políticas de operação|运营方针|營運方針',

  /* ── 클라이언트 ── */
  'cl.battle': '전투 화면|Battle Screen|Pantalla de combate|Schermata di battaglia|戦闘画面|Тулааны дэлгэц|Tela de batalha|Ecrã de batalha|战斗画面|戰鬥畫面',
  'cl.camera': '카메라와 연출 박자|Camera & Timing|Cámara y ritmo|Telecamera e ritmo|カメラと演出のテンポ|Камер ба хэмнэл|Câmera e ritmo|Câmara e ritmo|镜头与演出节奏|鏡頭與演出節奏',
  'cl.command': '명령과 조준|Commands & Targeting|Órdenes y objetivos|Comandi e bersagli|コマンドと照準|Тушаал ба онилолт|Comandos e mira|Comandos e mira|指令与瞄准|指令與瞄準',
  'cl.skillfx': '고유기술 연출|Signature Skill Scenes|Escenas de habilidades|Scene delle abilità|固有技の演出|Онцгой чадварын үзэгдэл|Cenas das habilidades|Cenas das habilidades|专属技能演出|專屬技能演出',
  'cl.duel': '일기토 · 설전 무대|Duel & Debate Stage|Escenario de duelos y debates|Scena di duelli e dibattiti|一騎討ち・舌戦の舞台|Тулаан, мэтгэлцээний тайз|Palco de duelos e debates|Palco de duelos e debates|单挑·舌战舞台|單挑·舌戰舞台',
  'cl.palace': '궁궐|Palace|Palacio|Palazzo|宮殿|Ордон|Palácio|Palácio|宫殿|宮殿',
  'cl.barracks': '병영|Barracks|Cuartel|Caserma|兵営|Хуаран|Quartel|Quartel|兵营|兵營',
  'cl.market': '장터|Market|Mercado|Mercato|市場|Зах|Mercado|Mercado|市集|市集',
  'cl.academy': '태학|Academy|Academia|Accademia|太学|Академи|Academia|Academia|太学|太學',
  'cl.forge': '대장간|Forge|Herrería|Fucina|鍛冶屋|Дархны газар|Forja|Forja|铁匠铺|鐵匠鋪',
  'cl.farm': '농지|Farmland|Tierras de cultivo|Campi|農地|Тариалан|Terras de cultivo|Terras de cultivo|农田|農田',
  'cl.hospital': '병원|Infirmary|Enfermería|Infermeria|病院|Эмнэлэг|Enfermaria|Enfermaria|医馆|醫館',
  'cl.board': '대자보와 컬렉션|Notice Board & Collections|Tablón y colecciones|Bacheca e collezioni|掲示板とコレクション|Зарын самбар ба цуглуулга|Mural e coleções|Painel e coleções|告示榜与收藏|告示榜與收藏',
  'cl.travel': '성 안과 마을을 잇는 길|Roads Between City & Village|Caminos entre ciudad y aldea|Strade tra città e villaggio|城内と村をつなぐ道|Хот, тосгоныг холбосон зам|Caminhos entre cidade e vila|Caminhos entre cidade e aldeia|连接城内与村庄的路|連接城內與村莊的路',
  'cl.loading': '기다림을 채우는 장면|Loading Scenes|Escenas de carga|Scene di caricamento|ロード中の場面|Хүлээлтийн үзэгдэл|Cenas de carregamento|Cenas de carregamento|加载场景|載入場景',
  'cl.guide': '안내 인물|In-Game Guides|Guías del juego|Guide del gioco|案内役|Хөтөч дүрүүд|Guias do jogo|Guias do jogo|引导人物|引導人物',

  /* ── 화면 디자인 ── */
  'ui.mock': '화면 구성과 목업|Layouts & Mockups|Bocetos y maquetas|Layout e bozzetti|画面構成とモックアップ|Дэлгэцийн зохиомж ба загвар|Layouts e protótipos|Layouts e maquetes|界面构成与样稿|介面構成與樣稿',
  'ui.style': '화풍 지정|Visual Style|Estilo visual|Stile visivo|画風の決定|Зургийн хэв маяг|Estilo visual|Estilo visual|画风设定|畫風設定',
  'ui.panel': '목판 · 죽간 · 두루마리|Wood, Bamboo & Scroll Panels|Paneles de madera, bambú y pergamino|Pannelli di legno, bambù e pergamene|木板・竹簡・巻物|Модон самбар, хулсан ном, хуйлмал|Painéis de madeira, bambu e pergaminho|Painéis de madeira, bambu e pergaminho|木板·竹简·卷轴|木板·竹簡·卷軸',
  'ui.type': '글자 크기와 가독성|Typography & Legibility|Tipografía y legibilidad|Tipografia e leggibilità|文字サイズと読みやすさ|Үсгийн хэмжээ ба уншигдац|Tipografia e legibilidade|Tipografia e legibilidade|字号与易读性|字級與易讀性',
  'ui.langfit': '열 언어의 화면 맞춤|Ten-Language Layouts|Diseño para diez idiomas|Layout per dieci lingue|十言語のレイアウト調整|Арван хэлний дэлгэцийн тохируулга|Layouts em dez idiomas|Layouts em dez idiomas|十种语言的排版|十種語言的排版',
  'ui.review': '화면 검수|Screen Review|Revisión de pantallas|Revisione delle schermate|画面チェック|Дэлгэцийн хяналт|Revisão das telas|Revisão dos ecrãs|界面审核|介面審核',

  /* ── 인물 · 아이콘 ── */
  'ar.portrait': '장수 초상 260점|260 Officer Portraits|260 retratos de oficiales|260 ritratti di ufficiali|武将の肖像260点|Жанжны 260 хөрөг|260 retratos de oficiais|260 retratos de oficiais|260 幅武将肖像|260 幅武將肖像',
  'ar.ink': '수묵 흉상|Ink-Wash Busts|Bustos a tinta|Busti a inchiostro|水墨の胸像|Бэхэн зургийн цээж хөрөг|Bustos a nanquim|Bustos a tinta-da-china|水墨胸像|水墨胸像',
  'ar.action': '전투 동작|Battle Poses|Poses de combate|Pose di battaglia|戦闘ポーズ|Тулааны хөдөлгөөн|Poses de batalha|Poses de batalha|战斗动作|戰鬥動作',
  'ar.mini': '꼬마 장수|Miniature Officers|Oficiales en miniatura|Ufficiali in miniatura|ミニ武将|Бяцхан жанжид|Oficiais em miniatura|Oficiais em miniatura|迷你武将|迷你武將',
  'ar.guide': '안내 인물 그림|Guide Characters|Personajes guía|Personaggi guida|案内役の絵|Хөтөч дүрийн зураг|Personagens guia|Personagens-guia|引导人物图|引導人物圖',
  'ar.arms': '병기 그림|Weapons & Armor|Armas y armaduras|Armi e armature|武具の絵|Зэвсэг, хуягийн зураг|Armas e armaduras|Armas e armaduras|兵器图|兵器圖',
  'ar.items': '전투 아이템 그림|Battle Items|Objetos de combate|Oggetti da battaglia|戦闘アイテムの絵|Тулааны хэрэглэлийн зураг|Itens de batalha|Itens de batalha|战斗道具图|戰鬥道具圖',
  'ar.icons': '책략과 건물 아이콘|Tactic & Building Icons|Iconos de estratagemas y edificios|Icone di stratagemmi ed edifici|策略と建物のアイコン|Арга мэх, барилгын дүрс|Ícones de estratagemas e construções|Ícones de estratagemas e edifícios|策略与建筑图标|策略與建築圖示',
  'ar.badges': '등급과 레벨 배지|Grade & Level Badges|Insignias de rango y nivel|Distintivi di grado e livello|等級とレベルのバッジ|Зэрэг, түвшний тэмдэг|Insígnias de grau e nível|Insígnias de grau e nível|品级与等级徽章|品級與等級徽章',
  'ar.prompt': '그림 주문서|Art Prompts|Instrucciones de arte|Prompt artistici|画像プロンプト|Зургийн даалгавар|Prompts de arte|Instruções de arte|绘图提示词|繪圖提示詞',
  'ar.pick': '그림 선별과 감수|Art Selection & Supervision|Selección y supervisión de arte|Selezione e supervisione artistica|画像の選定と監修|Зургийн сонголт ба хяналт|Seleção e supervisão de arte|Seleção e supervisão de arte|图像挑选与监修|圖像挑選與監修',

  /* ── 배경 · 장면 ── */
  'sc.city': '도시의 낮과 밤|The City by Day & Night|La ciudad de día y de noche|La città di giorno e di notte|都市の昼と夜|Хотын өдөр, шөнө|A cidade de dia e de noite|A cidade de dia e de noite|城市的昼与夜|城市的晝與夜',
  'sc.rooms': '건물 안 풍경|Building Interiors|Interiores de los edificios|Interni degli edifici|建物の内部|Барилгын дотор тал|Interiores das construções|Interiores dos edifícios|建筑内景|建築內景',
  'sc.sky': '입성의 하늘|The Sky Above the Gates|El cielo sobre las puertas|Il cielo sopra le porte|入城の空|Хотын хаалган дээрх тэнгэр|O céu sobre os portões|O céu sobre os portões|入城的天空|入城的天空',
  'sc.opening': '첫 이야기의 여덟 장면|Eight Opening Scenes|Ocho escenas de apertura|Otto scene d’apertura|オープニングの八場面|Нээлтийн найман үзэгдэл|Oito cenas de abertura|Oito cenas de abertura|开场八幕|開場八幕',
  'sc.skill': '고유기술 두루마리|Signature Skill Scrolls|Pergaminos de habilidades|Pergamene delle abilità|固有技の巻物|Онцгой чадварын хуйлмал|Pergaminhos das habilidades|Pergaminhos das habilidades|专属技能卷轴|專屬技能卷軸',
  'sc.duel': '일기토 장면|Duel Scenes|Escenas de duelo|Scene di duello|一騎討ちの場面|Ганцаарчилсан тулааны үзэгдэл|Cenas de duelo|Cenas de duelo|单挑场景|單挑場景',
  'sc.debate': '설전 장면|Debate Scenes|Escenas de debate|Scene di dibattito|舌戦の場面|Мэтгэлцээний үзэгдэл|Cenas de debate|Cenas de debate|舌战场景|舌戰場景',
  'sc.collection': '컬렉션 그림|Collection Paintings|Pinturas de colección|Dipinti delle collezioni|コレクションの絵|Цуглуулгын зураг|Pinturas das coleções|Pinturas das coleções|收藏绘图|收藏繪圖',
  'sc.map': '전장의 지도|Battlefield Maps|Mapas del campo de batalla|Mappe del campo di battaglia|戦場の地図|Тулааны талбарын газрын зураг|Mapas do campo de batalha|Mapas do campo de batalha|战场地图|戰場地圖',
  'sc.terrain': '불과 물과 성지|Fire, Water & Holy Ground|Fuego, agua y tierra sagrada|Fuoco, acqua e terra sacra|火と水と聖地|Гал, ус, ариун газар|Fogo, água e solo sagrado|Fogo, água e solo sagrado|火、水与圣地|火、水與聖地',

  /* ── 영상 · 움직임 ── */
  'mo.film': '크레딧의 장면들|Scenes in These Credits|Escenas de estos créditos|Scene di questi titoli|このクレジットの場面|Энэ төгсгөлийн үзэгдлүүд|Cenas destes créditos|Cenas destes créditos|本片尾的画面|本片尾的畫面',
  'mo.mini': '꼬마 장수의 움직임|Miniature Officer Animation|Animación de oficiales en miniatura|Animazione degli ufficiali in miniatura|ミニ武将の動き|Бяцхан жанждын хөдөлгөөн|Animação dos oficiais em miniatura|Animação dos oficiais em miniatura|迷你武将动画|迷你武將動畫',
  'mo.cut': '배경 지우기와 프레임 굽기|Background Removal & Frame Baking|Recorte y preparación de fotogramas|Scontorno e preparazione dei fotogrammi|背景除去とフレーム加工|Дэвсгэр арилгах, кадр бэлтгэх|Recorte e preparação de quadros|Recorte e preparação de fotogramas|去背与逐帧处理|去背與逐格處理',
  'mo.vfx': '섬광과 시각 효과|Flashes & Visual Effects|Destellos y efectos visuales|Lampi ed effetti visivi|閃光と視覚効果|Гялбаа ба дүрсний эффект|Clarões e efeitos visuais|Clarões e efeitos visuais|闪光与视觉特效|閃光與視覺特效',
  'mo.celebrate': '축하 연출|Celebration Scenes|Escenas de celebración|Scene celebrative|祝福の演出|Баярын үзэгдэл|Cenas de comemoração|Cenas de celebração|庆祝演出|慶祝演出',

  /* ── 음악 ── */
  'mu.compose': '작곡과 연주|Composition & Performance|Composición e interpretación|Composizione ed esecuzione|作曲・演奏|Зохиомж ба тоглолт|Composição e execução|Composição e execução|作曲与演奏|作曲與演奏',
  'mu.pick': '음악 감독과 선곡|Music Direction & Selection|Dirección y selección musical|Direzione e selezione musicale|音楽監督・選曲|Хөгжмийн найруулга ба сонголт|Direção e seleção musical|Direção e seleção musical|音乐监督与选曲|音樂監督與選曲',
  'mu.code': '화면과 음악 잇기|Music Integration|Integración musical|Integrazione musicale|画面と音楽の連動|Хөгжмийг дэлгэцтэй холбох|Integração musical|Integração musical|画面与音乐衔接|畫面與音樂銜接',
  'mu.tracks': '수록곡|Soundtrack|Banda sonora|Colonna sonora|収録曲|Хөгжмийн жагсаалт|Trilha sonora|Banda sonora|收录曲目|收錄曲目',
  't.main': '도시|The City|La ciudad|La città|都市|Хот|A cidade|A cidade|城市|城市',
  't.create': '새 도시|A New City|Una nueva ciudad|Una nuova città|新しい都市|Шинэ хот|Uma nova cidade|Uma nova cidade|新城|新城',
  't.roster': '병영|The Barracks|El cuartel|La caserma|兵営|Хуаран|O quartel|O quartel|兵营|兵營',
  't.shop': '장터|The Market|El mercado|Il mercato|市場|Зах|O mercado|O mercado|市集|市集',
  't.prep': '전투 전야|Before the Battle|Antes de la batalla|Prima della battaglia|決戦前夜|Тулааны өмнө|Antes da batalha|Antes da batalha|战前|戰前',
  't.battle': '전투|Battle|Batalla|Battaglia|戦闘|Тулаан|Batalha|Batalha|战斗|戰鬥',
  't.siege': '공성전|Siege|Asedio|Assedio|攻城戦|Бүслэлт|Cerco|Cerco|攻城战|攻城戰',
  't.raid': '도적떼|Bandits|Bandidos|Banditi|盗賊|Дээрэмчид|Bandidos|Bandidos|盗贼|盜賊',
  't.duel': '일기토|Duel|Duelo|Duello|一騎討ち|Ганцаарчилсан тулаан|Duelo|Duelo|单挑|單挑',
  't.debate': '설전|Debate|Debate|Dibattito|舌戦|Мэтгэлцээн|Debate|Debate|舌战|舌戰',
  't.tutorial': '첫 가르침|First Lessons|Primeras lecciones|Prime lezioni|最初の教え|Анхны хичээл|Primeiras lições|Primeiras lições|初次教习|初次教習',
  't.tutorialS': '명장의 길|Path of the Great Generals|La senda de los grandes generales|La via dei grandi generali|名将の道|Их жанждын зам|O caminho dos grandes generais|O caminho dos grandes generais|名将之路|名將之路',
  't.win': '승리|Victory|Victoria|Vittoria|勝利|Ялалт|Vitória|Vitória|胜利|勝利',
  't.draw': '무승부|Draw|Empate|Pareggio|引き分け|Тэнцээ|Empate|Empate|平局|平手',
  't.lose': '패배|Defeat|Derrota|Sconfitta|敗北|Ялагдал|Derrota|Derrota|败北|敗北',
  't.credits': '크레딧|End Credits|Créditos finales|Titoli di coda|クレジット|Төгсгөлийн аялгуу|Créditos finais|Créditos finais|片尾曲|片尾曲',

  /* ── 목소리 ── */
  'vo.skill': '고유기술 대사|Signature Skill Lines|Frases de habilidades|Battute delle abilità|固有技のセリフ|Онцгой чадварын үг|Falas das habilidades|Falas das habilidades|专属技能台词|專屬技能台詞',
  'vo.turn': '출전 장수의 목소리|Officer Battle Voices|Voces de los oficiales|Voci degli ufficiali|出陣武将の声|Жанжны тулааны дуу|Vozes dos oficiais|Vozes dos oficiais|出战武将语音|出戰武將語音',
  'vo.tutorial': '튜토리얼 대사|Tutorial Dialogue|Diálogos del tutorial|Dialoghi del tutorial|チュートリアルのセリフ|Сургалтын яриа|Diálogos do tutorial|Diálogos do tutorial|教程对白|教學對白',
  'vo.duel': '일기토 · 설전 대사|Duel & Debate Lines|Frases de duelos y debates|Battute di duelli e dibattiti|一騎討ち・舌戦のセリフ|Тулаан, мэтгэлцээний үг|Falas de duelos e debates|Falas de duelos e debates|单挑·舌战台词|單挑·舌戰台詞',
  'vo.guide': '안내 인물의 목소리|Guide Voices|Voces de los guías|Voci delle guide|案内役の声|Хөтөч дүрийн дуу|Vozes dos guias|Vozes dos guias|引导人物语音|引導人物語音',
  'vo.langs': '더빙 언어|Dubbed Languages|Idiomas de doblaje|Lingue del doppiaggio|吹き替え言語|Дуу оруулсан хэл|Idiomas de dublagem|Línguas de dobragem|配音语言|配音語言',
  'vo.pick': '목소리 선정|Voice Casting|Selección de voces|Selezione delle voci|キャスティング|Дуу хоолойн сонголт|Seleção de vozes|Seleção de vozes|选声|選聲',
  'vo.cut': '녹음 자르기와 연결|Voice Editing & Integration|Edición e integración de voces|Montaggio e integrazione vocale|音声編集と組み込み|Дуу засварлах, холбох|Edição e integração de vozes|Edição e integração de vozes|语音剪辑与接入|語音剪輯與接入',

  /* ── 효과음 ── */
  'fx.battle': '전투 효과음|Battle Sounds|Sonidos de combate|Suoni di battaglia|戦闘効果音|Тулааны дуу чимээ|Sons de batalha|Sons de batalha|战斗音效|戰鬥音效',
  'fx.pick': '효과음 선별|Sound Selection|Selección de sonidos|Selezione dei suoni|効果音の選定|Дуу чимээний сонголт|Seleção de sons|Seleção de sons|音效挑选|音效挑選',
  'fx.city': '도시의 소리|Sounds of the City|Sonidos de la ciudad|Suoni della città|都市の音|Хотын дуу чимээ|Sons da cidade|Sons da cidade|城市的声音|城市的聲音',
  'fx.sync': '소리와 동작 맞추기|Sound Synchronization|Sincronización de sonido|Sincronizzazione audio|音と動きの同期|Дуу, хөдөлгөөнийг тааруулах|Sincronização de som|Sincronização de som|音画同步|音畫同步',

  /* ── 글 ── */
  'wr.story': '장수 열전 260편|260 Officer Biographies|260 biografías de oficiales|260 biografie di ufficiali|武将列伝260篇|Жанжны 260 намтар|260 biografias de oficiais|260 biografias de oficiais|260 篇武将列传|260 篇武將列傳',
  'wr.skill': '고유기술의 유래|Origins of the Skills|Origen de las habilidades|Origini delle abilità|固有技の由来|Онцгой чадварын гарал|Origens das habilidades|Origens das habilidades|专属技能的由来|專屬技能的由來',
  'wr.tutorial': '튜토리얼 대본|Tutorial Script|Guion del tutorial|Copione del tutorial|チュートリアル台本|Сургалтын зохиол|Roteiro do tutorial|Guião do tutorial|教程剧本|教學劇本',
  'wr.collection': '컬렉션 이야기|Collection Stories|Historias de las colecciones|Storie delle collezioni|コレクションの物語|Цуглуулгын түүх|Histórias das coleções|Histórias das coleções|收藏故事|收藏故事',
  'wr.arms': '병기 해설|Weapon Lore|Historia de las armas|Storia delle armi|武具の解説|Зэвсгийн тайлбар|História das armas|História das armas|兵器解说|兵器解說',
  'wr.guide': '안내 인물의 말|Guide Dialogue|Diálogos de los guías|Dialoghi delle guide|案内役のセリフ|Хөтөч дүрийн үг|Falas dos guias|Falas dos guias|引导人物台词|引導人物台詞',
  'wr.quotes': '기다리는 동안의 격언|Loading Screen Quotes|Citas de carga|Citazioni di caricamento|ロード中の格言|Хүлээлтийн зүйр үг|Citações de carregamento|Citações de carregamento|加载时的格言|載入時的格言',

  /* ── 검증 · 기록 ── */
  'qa.rules': '규칙 자동 검사|Automated Rule Tests|Pruebas automáticas de reglas|Test automatici delle regole|ルールの自動テスト|Дүрмийн автомат шалгалт|Testes automáticos de regras|Testes automáticos de regras|规则自动测试|規則自動測試',
  'qa.smoke': '처음부터 끝까지 걸어 보기|End-to-End Walkthroughs|Recorridos de principio a fin|Prove dall’inizio alla fine|通しプレイ検証|Эхнээс төгсгөл хүртэлх туршилт|Testes de ponta a ponta|Testes de ponta a ponta|全流程测试|全流程測試',
  'qa.look': '열 언어 눈 확인|Visual Checks in Ten Languages|Revisión visual en diez idiomas|Controllo visivo in dieci lingue|十言語の目視確認|Арван хэлээр нүдэн шалгалт|Checagem visual em dez idiomas|Verificação visual em dez línguas|十种语言目视检查|十種語言目視檢查',
  'qa.play': '플레이 테스트|Playtesting|Pruebas de juego|Playtest|テストプレイ|Тоглож турших|Testes de jogo|Testes de jogo|试玩|試玩',
  'qa.bug': '버그 잡기|Bug Hunting|Caza de errores|Caccia ai bug|バグ退治|Алдаа засварлах|Caça aos bugs|Caça aos erros|捉虫|抓蟲',
  'qa.notes': '개발 일지|Development Journal|Diario de desarrollo|Diario di sviluppo|開発日誌|Хөгжүүлэлтийн тэмдэглэл|Diário de desenvolvimento|Diário de desenvolvimento|开发日志|開發日誌',

  /* ── 번역 · 출연 · 원전 · 숫자 ── */
  'l10n.source': '원문|Original Text|Texto original|Testo originale|原文|Эх бичвэр|Texto original|Texto original|原文|原文',
  'cast.sub': '삼국의 장수 260명|260 Officers of the Three Kingdoms|260 oficiales de los Tres Reinos|260 ufficiali dei Tre Regni|三国の武将260名|Гурван улсын 260 жанжин|260 oficiais dos Três Reinos|260 oficiais dos Três Reinos|三国武将 260 人|三國武將 260 人',
  'src.sgz': '삼국지|Records of the Three Kingdoms|Registros de los Tres Reinos|Cronache dei Tre Regni|三国志|Гурван улсын түүхэн тэмдэглэл|Registros dos Três Reinos|Registos dos Três Reinos|三国志|三國志',
  'src.sgz.by': '진수|Chen Shou|Chen Shou|Chen Shou|陳寿|Чэнь Шоу|Chen Shou|Chen Shou|陈寿|陳壽',
  'src.yanyi': '삼국지연의|Romance of the Three Kingdoms|Romance de los Tres Reinos|Romanzo dei Tre Regni|三国志演義|Гурван улсын үлгэр|Romance dos Três Reinos|Romance dos Três Reinos|三国演义|三國演義',
  'src.yanyi.by': '나관중|Luo Guanzhong|Luo Guanzhong|Luo Guanzhong|羅貫中|Ло Гуаньжун|Luo Guanzhong|Luo Guanzhong|罗贯中|羅貫中',
  'src.zgzy': '정관정요|The Essentials of Governance|Principios de gobierno de Zhenguan|I fondamenti del governo dell’era Zhenguan|貞観政要|Жэньгуаны төрийн эрхэм зарчим|Fundamentos do governo de Zhenguan|Fundamentos do governo de Zhenguan|贞观政要|貞觀政要',
  'src.zgzy.by': '오긍|Wu Jing|Wu Jing|Wu Jing|呉兢|У Жин|Wu Jing|Wu Jing|吴兢|吳兢',
  'n.start': '첫 기록|First Commit|Primer registro|Primo commit|最初のコミット|Анхны бүртгэл|Primeiro commit|Primeiro commit|首次提交|首次提交',
  'n.commits': '쌓인 기록|Commits|Registros acumulados|Commit totali|積み重ねたコミット|Нийт бүртгэл|Commits|Commits|累计提交|累計提交',
  'n.notes': '개발 일지|Journal Entries|Entradas del diario|Pagine di diario|開発日誌|Өдрийн тэмдэглэл|Páginas do diário|Páginas do diário|开发日志|開發日誌',
  'n.officers': '장수|Officers|Oficiales|Ufficiali|武将|Жанжин|Oficiais|Oficiais|武将|武將',
  'n.langs': '언어|Languages|Idiomas|Lingue|言語|Хэл|Idiomas|Línguas|语言|語言',
} as const;

export type CreditKey = keyof typeof ROWS;
export const CREDIT_KEYS = Object.keys(ROWS) as CreditKey[];

/** 한 문구의 열 언어 — 검사가 빈 칸 · 칸 수를 본다 */
export const creditCells = (key: CreditKey): string[] => ROWS[key].split('|');

export const creditText = (key: CreditKey, lang: Lang): string => creditCells(key)[COLS.indexOf(lang)]!;
