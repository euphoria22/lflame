/**
 * Категория Google для микроразметки (ТЗ, п. 7.7): код из справочника Google по типу вещи — первым русским словам названия.
 * По разделу витрины код не определить: в «Головных уборах» и шапки, и балаклавы, в «Аксессуарах» — ремни и кошельки.
 * Тип неоднозначен («Клатч», «Олимпийка») — null: лучше без кода, чем с чужим.
 * «Сумка» сама по себе кода не даёт: только модели, проверенные по карточке и фото (docs/seo/google-merchant-2026-12.md).
 * Репортёрские, шоперы и сумки-рюкзаки остаются без кода, новая модель — тоже, пока её не проверят.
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
  [/^очки avavav panda\b/, 178, "Clothing Accessories > Sunglasses"],
  [/^ремень/, 169, "Clothing Accessories > Belts"],
  [/^колье/, 196, "Jewelry > Necklaces"],
  [/^кольцо/, 200, "Jewelry > Rings"],
  [/^(кошел[её]к|картхолдер)/, 2668, "Handbags, Wallets & Cases > Wallets & Money Clips"],
  [/^(кроссовки|кеды)/, 187, "Shoes"],
  [/^рюкзак/, 100, "Luggage & Bags > Backpacks"],
  [/^сумка(?!-).*\bwaist ?bag\b/, 104, "Luggage & Bags > Fanny Packs"],
  [/^сумка stone island 9200014\b/, 104, "Luggage & Bags > Fanny Packs"],
  [/^сумка(?!-).*\bduffle\b/, 103, "Luggage & Bags > Duffel Bags"],
  [/^сумка calvin klein (all day saddle|drawstring crossbody|(knotted|sherpa|ultralight) shoulder)\b/, 3032, "Handbags, Wallets & Cases > Handbags"],
  [/^сумка carhartt wip essential handbag\b/, 3032, "Handbags, Wallets & Cases > Handbags"],
  [/^сумка misbhv (hobo|london|(jacquard|nylon) monogram shoulder)\b/, 3032, "Handbags, Wallets & Cases > Handbags"],
]

export function googleCategory(title: string): { "@type": "CategoryCode"; inCodeSet: string; codeValue: string } | null {
  const t = title.trim().toLowerCase()
  const hit = TYPES.find(([re]) => re.test(t))
  return hit ? { "@type": "CategoryCode", inCodeSet: TAXONOMY, codeValue: String(hit[1]) } : null
}
