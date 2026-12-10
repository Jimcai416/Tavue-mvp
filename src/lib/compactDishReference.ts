const locales: readonly string[] = ["English", "Chinese (Simplified)", "Chinese (Traditional)", "French", "Italian", "Spanish", "Japanese", "Korean", "Thai"];

// Published as general reference copy, not as a claim about this restaurant.
// The catalog describes form/preparation only; never ingredients or allergens.
const entries: ReadonlyArray<readonly [readonly string[], readonly string[]]> = [
  [["risotto", "risotto ai funghi", "risotto alla milanese", "risotto al limone", "mushroom risotto"], [
    "An Italian dish typically cooked gradually for a soft, creamy texture.", "意式料理，通常慢慢烹调，口感柔软绵密。", "意式料理，通常慢慢烹調，口感柔軟綿密。",
    "Un plat italien généralement cuit progressivement pour une texture crémeuse.", "Piatto italiano in genere cotto gradualmente per una consistenza cremosa.", "Plato italiano que suele cocinarse poco a poco hasta quedar cremoso.", "少しずつ火を入れ、やわらかくクリーミーに仕上げるイタリア料理です。", "천천히 익혀 부드럽고 크리미하게 마무리하는 이탈리아 요리입니다.", "อาหารอิตาลีที่มักค่อย ๆ ปรุงจนได้เนื้อสัมผัสนุ่มข้น"]],
  [["lasagna", "lasagne", "lasagne al forno", "lasagna al forno", "lasagne alla bolognese"], [
    "An Italian dish assembled in layers and typically baked until set.", "意式分层料理，通常叠好后烘烤成形。", "意式分層料理，通常疊好後烘烤成形。",
    "Un plat italien monté en couches puis généralement cuit au four.", "Piatto italiano disposto a strati e generalmente cotto al forno.", "Plato italiano dispuesto en capas y normalmente horneado.", "何層にも重ねて、通常はオーブンで焼き上げるイタリア料理です。", "여러 겹으로 쌓아 보통 오븐에 굽는 이탈리아 요리입니다.", "อาหารอิตาลีที่จัดเรียงเป็นชั้น ๆ และมักนำไปอบ"]],
  [["gnocchi", "gnocchi al pomodoro", "gnocchi al pesto"], [
    "Small, soft Italian dumplings commonly served as a first course.", "意式小团子，口感通常柔软，常作第一道菜。", "意式小糰子，口感通常柔軟，常作第一道菜。",
    "De petites boulettes italiennes tendres, souvent servies en premier plat.", "Piccoli bocconi morbidi italiani, serviti spesso come primo.", "Pequeños bocados italianos de textura suave, típicos de un primer plato.", "やわらかい小さなイタリア風の団子で、プリモとして出されることの多い料理です。", "작고 부드러운 이탈리아식 덤플링으로, 첫 번째 요리로 자주 나옵니다.", "อาหารอิตาลีชิ้นเล็กเนื้อนุ่ม มักเสิร์ฟเป็นจานแรก"]],
  [["tempura", "天ぷら", "天麩羅", "天婦羅", "天妇罗", "野菜天ぷら"], [
    "A Japanese frying style valued for a light, crisp coating.", "日式油炸料理，通常讲究外层轻薄酥脆。", "日式油炸料理，通常講究外層輕薄酥脆。",
    "Une friture japonaise appréciée pour son enrobage léger et croustillant.", "Frittura giapponese nota per il rivestimento leggero e croccante.", "Fritura japonesa conocida por su capa exterior ligera y crujiente.", "軽くサクッとした衣が特徴の日本の揚げ料理です。", "가볍고 바삭한 겉면이 특징인 일본식 튀김입니다.", "อาหารทอดแบบญี่ปุ่นที่เด่นเรื่องผิวเคลือบบางเบาและกรอบ"]],
  [["ramen", "ラーメン", "らーめん", "味噌ラーメン", "miso ramen", "shoyu ramen"], [
    "A Japanese noodle dish usually served hot in a bowl.", "日式面料理，通常盛在碗中趁热上桌。", "日式麵料理，通常盛在碗中趁熱上桌。",
    "Un plat de nouilles japonais généralement servi chaud dans un bol.", "Piatto giapponese di noodles di solito servito caldo in una ciotola.", "Plato japonés de fideos que se suele servir caliente en un cuenco.", "熱々の状態で丼に盛られることが多い日本の麺料理です。", "보통 그릇에 담아 따뜻하게 내는 일본식 면 요리입니다.", "อาหารเส้นแบบญี่ปุ่นที่มักเสิร์ฟร้อนในชาม"]],
  [["tiramisu", "tiramisù", "tiramisu classique", "tiramisu della casa", "提拉米苏", "提拉米蘇", "ティラミス"], [
    "An Italian layered dessert usually served chilled with a soft texture.", "意式分层甜点，通常冷藏后上桌，口感柔软。", "意式分層甜點，通常冷藏後上桌，口感柔軟。",
    "Un dessert italien en couches, généralement servi frais et de texture souple.", "Dolce italiano a strati, di consistenza morbida, di solito servito freddo.", "Postre italiano en capas, de textura suave y normalmente servido frío.", "層を重ねたやわらかいイタリアのデザートで、冷やして出されることが多いです。", "여러 층을 쌓아 차갑게 내는 부드러운 이탈리아식 디저트입니다.", "ของหวานอิตาลีแบบเป็นชั้น เนื้อนุ่ม และมักเสิร์ฟแบบเย็น"]],
  [["gyoza", "gyōza", "ぎょうざ", "焼き餃子"], [
    "Japanese-style dumplings, often cooked to contrast a tender top with a crisp base.", "日式饺子，常做成上部柔软、底部焦脆的口感。", "日式餃子，常做成上部柔軟、底部焦脆的口感。",
    "Des raviolis japonais souvent préparés avec un dessus tendre et une base croustillante.", "Ravioli giapponesi spesso cotti per avere una superficie morbida e una base croccante.", "Empanadillas japonesas que suelen tener una parte superior tierna y una base crujiente.", "上はやわらかく、底は香ばしく焼き上げることの多い日本式の餃子です。", "윗부분은 부드럽고 바닥은 바삭하게 익히는 경우가 많은 일본식 만두입니다.", "เกี๊ยวแบบญี่ปุ่นที่มักปรุงให้ด้านบนนุ่มและด้านล่างกรอบ"]],
  [["pad thai", "phat thai", "ผัดไทย"], [
    "A Thai stir-fried noodle dish, usually made quickly over high heat.", "泰式炒面，通常用大火快速翻炒。", "泰式炒麵，通常用大火快速翻炒。",
    "Un plat thaïlandais de nouilles sautées, généralement préparé à feu vif.", "Piatto thailandese di noodles saltati in padella, in genere a fuoco vivo.", "Plato tailandés de fideos salteados que suele prepararse a fuego fuerte.", "強火で手早く炒めることの多いタイの麺料理です。", "강한 불에서 빠르게 볶아 내는 태국식 면 요리입니다.", "อาหารเส้นผัดของไทยที่มักปรุงอย่างรวดเร็วด้วยไฟแรง"]],
  [["paella", "paella valenciana", "paella de verduras", "paella de marisco"], [
    "A Spanish dish usually cooked in a wide, shallow pan and served for sharing.", "西班牙料理，通常用宽浅锅烹调，常供多人分食。", "西班牙料理，通常用寬淺鍋烹調，常供多人分食。",
    "Un plat espagnol généralement cuit dans une poêle large et peu profonde, souvent à partager.", "Piatto spagnolo di solito cotto in una padella larga e bassa, spesso da condividere.", "Plato español que se suele preparar en una sartén ancha y baja, a menudo para compartir.", "浅く広い鍋で作り、取り分けて食べることが多いスペイン料理です。", "넓고 얕은 팬에 조리해 나누어 먹는 경우가 많은 스페인 요리입니다.", "อาหารสเปนที่มักปรุงในกระทะกว้างตื้นและเสิร์ฟให้แบ่งกัน"]],
  [["crêpe", "crepe", "crêpes", "crepes", "crêpe nature", "crêpe sucrée"], [
    "A thin French pancake that can be served folded or rolled.", "法式薄饼，可以折叠或卷起后上桌。", "法式薄餅，可以摺疊或捲起後上桌。",
    "Une fine galette française qui peut être servie pliée ou roulée.", "Sottile crespella francese che può essere servita piegata o arrotolata.", "Tortita francesa fina que puede servirse doblada o enrollada.", "折ったり巻いたりして提供される、フランスの薄いクレープです。", "접거나 말아서 내기도 하는 프랑스식 얇은 팬케이크입니다.", "แผ่นแป้งบางแบบฝรั่งเศสที่อาจเสิร์ฟแบบพับหรือม้วน"]],
];
const normalizedName = (value: string) => value.trim().normalize("NFKC").toLowerCase().replace(/\s+/gu, " ");
const byPrintedName = new Map(entries.flatMap(([aliases, copy]) => aliases.map(alias => [normalizedName(alias), copy])));

/** Return general culinary context only when the exact printed dish can be recognized. */
export function compactDishReference(originalName: string, language: string): string | null {
  if (typeof originalName !== "string" || originalName.length > 250) return null;
  const locale = locales.indexOf(language);
  if (locale < 0) return null;
  return byPrintedName.get(normalizedName(originalName))?.[locale] ?? null;
}
