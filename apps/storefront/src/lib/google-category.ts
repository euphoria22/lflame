/**
 * Категория Google для микроразметки (ТЗ, п. 7.7): код из справочника Google по типу вещи — первым русским словам названия.
 * По разделу витрины код не определить: в «Головных уборах» и шапки, и балаклавы, в «Аксессуарах» — ремни и кошельки.
 * Тип неоднозначен («Клатч», «Олимпийка») — null: лучше без кода, чем с чужим.
 * «Сумка», «Картхолдер» и «Очки» сами по себе кода не дают: только модели из CHECKED, проверенные по карточке и фото
 * (docs/seo/google-merchant-2026-12.md). Репортёрские, шоперы и сумки-рюкзаки остаются без кода, новая модель — тоже, пока её не проверят.
 */
const TAXONOMY = "https://www.google.com/basepages/producttype/taxonomy-with-ids.en-US.txt"

/** Тип вещи → код и название в справочнике (версия 2021-09-21). Порядок важен: сначала частные случаи */
const TYPES: [RegExp, number, string][] = [
  [/^(утепл[её]нный )?жилет/, 1831, "Clothing > Outerwear > Vests"],
  [/^(утепл[её]нн(ая|ый) |джинсовая )?(куртка|бомбер)|^пуховик/, 5598, "Clothing > Outerwear > Coats & Jackets"],
  [/^(брюки|джинсы)/, 204, "Clothing > Pants"],
  [/^шорты.*\bswim\b/, 211, "Clothing > Swimwear"],
  [/^шорты/, 207, "Clothing > Shorts"],
  [/^(футболка|лонгслив|майка|топ|поло|рубашка|худи|свитшот|свитер|кардиган)(?![а-яё])/, 212, "Clothing > Shirts & Tops"],
  [/^((мужские|женские) )?трусы/, 2562, "Clothing > Underwear & Socks > Underwear"],
  [/^балаклава/, 1786, "Clothing Accessories > Balaclavas"],
  [/^(шапка|бейсболка|панама)/, 173, "Clothing Accessories > Hats"],
  [/^шарф/, 177, "Clothing Accessories > Scarves & Shawls"],
  [/^ремень/, 169, "Clothing Accessories > Belts"],
  [/^колье/, 196, "Jewelry > Necklaces"],
  [/^кольцо/, 200, "Jewelry > Rings"],
  [/^кошел[её]к/, 2668, "Handbags, Wallets & Cases > Wallets & Money Clips"],
  [/^(кроссовки|кеды)/, 187, "Shoes"],
  [/^рюкзак/, 100, "Luggage & Bags > Backpacks"],
  [/^сумка(?!-).*\bwaist ?bag\b/, 104, "Luggage & Bags > Fanny Packs"],
  [/^сумка(?!-).*\bduffle\b/, 103, "Luggage & Bags > Duffel Bags"],
]

/** Проверенные модели: название целиком, после него — только расцветка. «London Backpack Black» — другая модель, кода нет */
const CHECKED: [string, number][] = [
  ["картхолдер diesel", 2668], // Handbags, Wallets & Cases > Wallets & Money Clips
  ["очки avavav panda", 178], // Clothing Accessories > Sunglasses
  ["сумка stone island 9200014 coated nylon metal in econyl", 104], // Luggage & Bags > Fanny Packs
  // Handbags, Wallets & Cases > Handbags
  ["сумка calvin klein all day saddle", 3032],
  ["сумка calvin klein drawstring crossbody bag", 3032],
  ["сумка calvin klein knotted shoulder bag", 3032],
  ["сумка calvin klein sherpa shoulder bag", 3032],
  ["сумка calvin klein ultralight shoulder bag", 3032],
  ["сумка carhartt wip essential handbag", 3032],
  ["сумка misbhv hobo bag", 3032],
  ["сумка misbhv hobo suede bag", 3032],
  ["сумка misbhv jacquard monogram shoulder bag mini", 3032],
  ["сумка misbhv jacquard monogram shoulder bag small", 3032],
  ["сумка misbhv nylon monogram shoulder bag mini", 3032],
  ["сумка misbhv london bag", 3032],
  ["сумка misbhv london mini bag", 3032],
]

/** Слова расцветок. Незнакомое слово после модели считаем другой моделью: код не ставится, пока слово не добавят сюда */
const COLOR_WORDS = new Set((
  "black white off ivory cream creme bone chalk ecru natural grey gray anthracite charcoal silver ash slate stone granite pebble shale heather melange " +
  "blue navy sky indigo denim sapphire lagoon mist green olive khaki pine moss mint sage pistachio lime forest cypress spruce highland " +
  "beige sand tan taupe oat camel caramel desert tobacco brown chocolate walnut coco mahogany copper peanut cork " +
  "red burgundy merlot sangria berry pink rose petal coral mauve orange pumpkin rust amber yellow gold honey taxi purple violet lavender lilac " +
  "multi multicolor camo duck wind chime crockery beauty eclipse " +
  "dark light deep pale bright washed baby trim and"
).split(" "))

const isColor = (rest: string) => rest.split(/[\s/&,-]+/).filter(Boolean).every((w) => COLOR_WORDS.has(w))

const checked = (t: string) => CHECKED.find(([m]) => t === m || (t.startsWith(`${m} `) && isColor(t.slice(m.length))))

export function googleCategory(title: string): { "@type": "CategoryCode"; inCodeSet: string; codeValue: string } | null {
  const t = title.trim().toLowerCase().replace(/\s+/g, " ")
  const code = checked(t)?.[1] ?? TYPES.find(([re]) => re.test(t))?.[1]
  return code ? { "@type": "CategoryCode", inCodeSet: TAXONOMY, codeValue: String(code) } : null
}
