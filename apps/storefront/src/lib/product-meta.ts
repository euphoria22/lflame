import { formatPrice } from "./format"
import { specRows } from "./product-specs"
import { TITLE_SUFFIX } from "./site"
import type { CatalogItem } from "./types"

/**
 * Title и description карточки товара (ТЗ, п. 7.5). Правила:
 * - название модели — целиком и без изменений, как в H1; 70 знаков — рекомендация, а не предел;
 * - цвет по-русски — там, где он что-то добавляет: «Ivy Green, хаки». «Black, чёрный» — повтор, такой цвет идёт в описание;
 * - только факты из карточки; если цвет в карточке спорит с названием («Jura Green» — «серый»), цвет не пишем;
 * - заполненные вручную SEO-поля главнее (это решает страница товара).
 */
export type MetaProduct = Pick<CatalogItem, "title" | "brand" | "gender" | "color_name" | "price" | "compare_at" | "in_stock" | "preorder" | "outlet"> & {
  description: string | null
  specs?: string | null
}

type Form = 0 | 1 | 2 | 3 // муж., жен., ср., мн.

/** Род и число по главному слову: «Утепленная куртка» — куртка */
const NOUNS: Record<string, Form> = {
  свитшот: 0, свитер: 0, пуховик: 0, лонгслив: 0, рюкзак: 0, кошелек: 0, бомбер: 0, шарф: 0, ремень: 0, кардиган: 0, жилет: 0, картхолдер: 0,
  клатч: 0, топ: 0, набор: 0, комплект: 0, анорак: 0, пиджак: 0, плащ: 0, галстук: 0, брелок: 0, джемпер: 0, пуловер: 0, костюм: 0, жакет: 0,
  футболка: 1, сумка: 1, куртка: 1, шапка: 1, бейсболка: 1, кепка: 1, рубашка: 1, балаклава: 1, панама: 1, майка: 1, олимпийка: 1, ветровка: 1,
  парка: 1, обувь: 1, юбка: 1, толстовка: 1, жилетка: 1, водолазка: 1, дубленка: 1, безрукавка: 1,
  худи: 2, поло: 2, колье: 2, кольцо: 2, платье: 2, пальто: 2, боди: 2,
  брюки: 3, шорты: 3, джинсы: 3, кроссовки: 3, кеды: 3, трусы: 3, очки: 3, носки: 3, ботинки: 3, перчатки: 3, леггинсы: 3, джоггеры: 3, варежки: 3,
  сандалии: 3, тапочки: 3, сланцы: 3, угги: 3, сапоги: 3, лоферы: 3, плавки: 3,
}

/** Цвет карточки → формы прилагательного. «Мульти» и составные цвета сюда не входят — их не пишем */
const COLORS: Record<string, [string, string, string, string]> = {
  черный: ["чёрный", "чёрная", "чёрное", "чёрные"], белый: ["белый", "белая", "белое", "белые"], серый: ["серый", "серая", "серое", "серые"],
  синий: ["синий", "синяя", "синее", "синие"], голубой: ["голубой", "голубая", "голубое", "голубые"], зеленый: ["зелёный", "зелёная", "зелёное", "зелёные"],
  хаки: ["хаки", "хаки", "хаки", "хаки"], бежевый: ["бежевый", "бежевая", "бежевое", "бежевые"], коричневый: ["коричневый", "коричневая", "коричневое", "коричневые"],
  красный: ["красный", "красная", "красное", "красные"], бордовый: ["бордовый", "бордовая", "бордовое", "бордовые"], розовый: ["розовый", "розовая", "розовое", "розовые"],
  оранжевый: ["оранжевый", "оранжевая", "оранжевое", "оранжевые"], желтый: ["жёлтый", "жёлтая", "жёлтое", "жёлтые"], фиолетовый: ["фиолетовый", "фиолетовая", "фиолетовое", "фиолетовые"],
}

/** Английский цвет в названии: какой русский он значит дословно (повтор) и какой уточняет («Green» — хаки) */
const ENGLISH: Record<string, { same: string[]; adds?: string[] }> = {
  black: { same: ["черный"] }, white: { same: ["белый"] }, grey: { same: ["серый"] }, gray: { same: ["серый"] }, navy: { same: ["синий"] },
  blue: { same: ["синий"], adds: ["голубой"] }, green: { same: ["зеленый"], adds: ["хаки"] }, olive: { same: ["хаки"], adds: ["зеленый"] }, khaki: { same: ["хаки"], adds: ["бежевый"] },
  beige: { same: ["бежевый"] }, brown: { same: ["коричневый"] }, red: { same: ["красный"], adds: ["бордовый"] }, burgundy: { same: ["бордовый"] }, pink: { same: ["розовый"] },
  orange: { same: ["оранжевый"] }, yellow: { same: ["желтый"] }, purple: { same: ["фиолетовый"] }, cream: { same: [], adds: ["бежевый", "белый"] }, silver: { same: ["серый"] },
}

const plain = (s: string) => s.toLowerCase().replace(/ё/g, "е")
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Тип вещи — русские слова в начале названия («Утепленная куртка») и его род */
export function productType(title: string): { text: string; form: Form } | null {
  const text = /^[А-Яа-яЁё][А-Яа-яЁё\s-]*/.exec(title)?.[0].trim()
  if (!text) return null
  const word = plain(text).split(/[\s-]+/).find((w) => w in NOUNS)
  return word ? { text: text.toLowerCase(), form: NOUNS[word] } : null
}

/**
 * Цвет для текста: added — добавить в title, stated — уже назван в названии по-английски, doubt — карточка спорит с названием.
 */
export function productColor(title: string, colorName: string | null): { name: string; kind: "added" | "stated" } | { name: string; kind: "doubt" } | null {
  const name = plain(colorName ?? "").trim()
  if (!(name in COLORS) || /\bmulti(color)?\b/i.test(title)) return null
  // Комплект из вещей разных цветов («3-Pack White / Navy / Light Pink») одним цветом не называем
  if (/ ?\/ ?/.test(title.replace(/[SL]\/[SL]|\d\/\d|W\//gi, "")) && /трусы|набор|комплект/i.test(title)) return null
  const words = (title.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => w in ENGLISH)
  // «Blue/White» при цвете «Белый»: первый цвет другой — одним словом такую вещь не назвать
  if (words.length > 1 && title.includes("/") && ![...ENGLISH[words[0]].same, ...(ENGLISH[words[0]].adds ?? [])].includes(name)) return { name, kind: "doubt" }
  if (words.some((w) => ENGLISH[w].same.includes(name))) return { name, kind: "stated" }
  if (!words.length || words.some((w) => ENGLISH[w].adds?.includes(name))) return { name, kind: "added" }
  return { name, kind: "doubt" }
}

export function productTitle(p: MetaProduct): string {
  const type = productType(p.title)
  const color = productColor(p.title, p.color_name)
  const tags = [
    ...(color?.kind === "added" && type ? [COLORS[color.name][type.form]] : []),
    // Женская вещь — без этого её не отличить от мужской; у белья это уже в названии
    ...(p.gender === "women" && type && !/женск/i.test(p.title) ? [["женский", "женская", "женское", "женские"][type.form]] : []),
  ]
  const core = tags.length ? `${p.title}, ${tags.join(" ")}` : p.title
  // Дополнения — только если помещаются; само название с цветом не сокращается никогда
  return [`${core} — купить${TITLE_SUFFIX}`, `${core}${TITLE_SUFFIX}`].find((t) => t.length <= 70) ?? core
}

/** «верх: 100 % Хлопок.» → «верх — 100% хлопок»; длинный состав из нескольких частей — только основная ткань */
function composition(value: string): string | null {
  const v = value.replace(/(\d)\s+%/g, "$1%").replace(/\/(?=\d+%)/g, ", ").replace(/^(верх|внешняя ткань|основная ткань|основной материал)\s*[:—–-]\s*/i, "").split(/;|\.\s|,\s*(?=подклад|наполн|отделк)/i)[0].replace(/[.\s]+$/, "").trim()
  return v && v.length <= 60 && !/[:(]/.test(v) ? lower(v.replace(/%\s*([А-ЯЁ])/g, (_, c: string) => `% ${c.toLowerCase()}`)) : null
}

/** Детали карточки по отдельности; запятая внутри числа («5,5 см») и скобок не разделяет */
function details(value: string): string[] {
  return value.replace(/\.\s*$/, "").split(/;\s*|,\s+(?![^(]*\))/).map((x) => x.trim())
    .filter((x) => x.length >= 6 && x.length <= 60 && !/[.:!?]|рекоменд|посадка|маломер|большемер|рост модели|фирменный дизайн/i.test(x))
    .map((x) => (/^[А-ЯЁ][а-яё]/.test(x) ? lower(x) : x))
}

/** После этих слов цвет — просто цвет («… Tee Black»). После прочих он может быть частью оттенка («Flint Grey») — тогда имя не трогаем */
const PLAIN_BEFORE = /^(tee|t-shirt|shirt|shirts|jacket|coat|hoodie|sweatshirt|sweater|cap|hat|beanie|bag|tote|backpack|wallet|belt|shorts|pants|joggers|jeans|trousers|chinos|cargo|logo|monologo|monogram|graphic|relaxed|fit|leg|zip|half-zip|crewneck|neck|sleeve|polo|fleece|cotton|nylon|knit|label|print|sneakers|mini|small|medium|large|vest|windbreaker|parka|puffer|scarf|balaclava|crossbody|pouch|bifold|henley|rib|terry)$/i

/** Имя модели без типа вещи. Обычный цвет на конце («… Tee Black») снимаем: он уже назван по-русски */
export function modelName(title: string, type: string, stated: string | null): string {
  const words = title.slice(type.length).replace(/\s+-\s+Outlet$/i, "").trim().split(/\s+/)
  const last = words[words.length - 1].toLowerCase()
  const before = words[words.length - 2] ?? ""
  if (stated && words.length > 3 && ENGLISH[last]?.same.includes(stated) && PLAIN_BEFORE.test(before)) words.pop()
  return words.join(" ")
}

/** «Футболка из хлопка» → «Футболка MISBHV 999 Baby из хлопка»: только перед предлогом, где имя встаёт без ошибок */
function withName(text: string, name: string, brand: string, max: number): string {
  const m = /^([А-ЯЁа-яё-]+)\s+(.*)$/.exec(text)
  if (!m || !brand || !name.startsWith(brand)) return text
  // Tommy Jeans — линия Tommy Hilfiger, и в части описаний стоит имя старшего бренда
  const said = [brand, ...(brand === "Tommy Jeans" ? ["Tommy Hilfiger"] : [])].find((b) => m[2].startsWith(`${b} `))
  const rest = said ? m[2].slice(said.length + 1) : m[2]
  if (!/^(из|с|со|в|на|для|через)\s/.test(rest) || rest.includes(brand)) return text
  return [`${m[1]} ${name} ${rest}`, `${m[1]} ${brand} ${rest}`].find((t) => t.length <= max) ?? text
}

/** Первое предложение описания, если оно начинается с типа вещи: «Шапка из мягкого трикотажа: …» */
function sentence(text: string | null, max: number): { text: string; form: Form } | null {
  const s = /^.*?[.!](?=\s+[А-ЯЁA-Z]|\s*$)/.exec((text ?? "").replace(/\s+/g, " ").trim())?.[0].replace(/[.!]$/, "")
  const word = plain(s ?? "").split(/[\s-]+/)[0]
  // Короткая фраза ни о чём не говорит, «вы / наши / рекомендуем» — не описание вещи
  return s && s.length >= 45 && s.length <= max && word in NOUNS && !/рекоменд|наш[аие]|размер|["«]?модель (сочетает|—)/i.test(s) ? { text: s, form: NOUNS[word] } : null
}

export function productDescription(p: MetaProduct): string {
  const LIMIT = 160
  const type = productType(p.title)
  const color = productColor(p.title, p.color_name)
  const adj = color && color.kind !== "doubt" ? color.name : null
  // «Чёрная футболка», но «Футболка цвета хаки»
  const painted = (noun: string, form: Form) => (!adj ? upper(noun) : adj === "хаки" ? noun : `${upper(COLORS[adj][form])} ${lower(noun)}`)

  const was = p.compare_at && p.compare_at > p.price ? ` вместо ${formatPrice(p.compare_at)}` : ""
  const status = !p.in_stock
    ? `Оригинал. Сейчас нет в наличии — сообщим о поступлении.`
    : `${p.outlet ? "Outlet, оригинал" : p.preorder ? "Предзаказ, оригинал" : "Оригинал"}, ${formatPrice(p.price)}${was}. Доставка по России.`

  const room = LIMIT - status.length - 1
  const rows = specRows(p.specs)
  const get = (key: string) => rows.filter((r) => r.key.toLowerCase() === key).map((r) => r.value)
  const fit = /\bfit\b/i.test(p.title) ? undefined : /([A-Z0-9][\w’'-]*\s)*Fit\b/.exec(get("крой")[0] ?? "")?.[0].trim()
  const size = [...get("размер"), ...get("параметры")].map((v) => /\d+(?:[.,]\d+)?(?:\s*×\s*\d+(?:[.,]\d+)?){1,2}\s*см/.exec(v)?.[0]).find(Boolean)

  const own = sentence(p.description, room - 13)
  const name = modelName(p.title, type?.text ?? "", color?.kind === "stated" ? color.name : null)
  let lead: string
  let facts: string[]
  if (own) {
    // «чёрного», «в цвете …» — цвет уже есть в тексте; «выцветания» — не про это
    const known = plain(own.text).split(/[^а-я]+/).some((w) => /^(цвет|оттен|расцвет)/.test(w) || (adj && w.startsWith(adj === "хаки" ? adj : adj.slice(0, -2)) && w.length <= adj.length + 2))
    const text = withName(own.text, name, p.brand?.name ?? "", room - 13)
    lead = known ? text : adj === "хаки" ? text.replace(/^([А-ЯЁа-яё-]+)/, "$1 цвета хаки") : painted(text, own.form)
    const has = plain(own.text)
    facts = fit && !/fit|посадк|силуэт|крой|кроя/.test(has) ? [`посадка ${fit}`] : []
    for (const f of facts) if (lead.length + f.length + 3 <= room) lead += `, ${f}`
    lead += "."
  } else {
    const noun = type?.text ?? "вещь"
    const lead1 = (who: string) => upper(`${painted(noun, type?.form ?? 1)} ${who}${adj === "хаки" ? ", хаки" : ""}`.trim())
    facts = [...get("состав").map(composition).filter((x): x is string => Boolean(x)).slice(0, 1), ...(fit ? [`посадка ${fit}`] : []), ...(size ? [size] : []), ...get("детали").flatMap(details)]
    // Полное имя модели — если рядом остаётся место хотя бы на один факт; иначе тип, бренд и факты
    const full = lead1(name)
    lead = !facts.length || facts.some((f) => full.length + f.length + 3 <= room) ? full : lead1(p.brand?.name ?? "")
    if (lead.length + 1 > room) lead = lead1(p.brand?.name ?? "")
    let used = 0
    for (const f of facts) {
      const next = `${lead}${used ? ", " : ": "}${f}`
      if (next.length + 1 > room) continue
      lead = next
      if (++used === 6) break
    }
    lead += "."
  }
  const text = `${lead} ${status}`
  return text.length + 19 <= LIMIT && p.in_stock ? text.replace(/Доставка по России\.$/, "Доставка по России, оплата частями.") : text
}

