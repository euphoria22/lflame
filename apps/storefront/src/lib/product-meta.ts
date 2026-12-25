import { formatPrice } from "./format"
import { specRows } from "./product-specs"
import { TITLE_SUFFIX } from "./site"
import type { CatalogItem } from "./types"

/**
 * Title и description карточки товара (ТЗ, п. 7.5). Правила:
 * - название модели — целиком и без изменений, как в H1; 70 знаков — рекомендация, а не предел;
 * - цвет по-русски — там, где он что-то добавляет: «Ivy Green, хаки». «Black, чёрный» — повтор, такой цвет идёт в описание;
 * - только факты из карточки; если цвет в карточке спорит с названием («Jura Green» — «серый»), цвет не пишем;
 * - «купить» — только если товар можно купить сейчас: распродан — без него, целиком под предзаказ — «предзаказ»;
 * - состав — с указанием части вещи («верх — …, наполнитель — …»); непонятная часть («верхний слов») не выводится;
 * - если поля карточки спорят между собой (брифы и транки, молния и круглый вырез), спорное не пишем;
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
/** Первая буква строчная; сокращения («PU», «ECONYL») не трогаем */
const lower = (s: string) => (/^[A-ZА-ЯЁ]{2}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1))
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
export function productColor(title: string, colorName: string | null, specs?: string | null): { name: string; kind: "added" | "stated" } | { name: string; kind: "doubt" } | null {
  const name = plain(colorName ?? "").trim()
  if (!(name in COLORS) || /\bmulti(color)?\b/i.test(title)) return null
  // В характеристиках есть свой «Цвет», и это другой цвет («Серый» и «Verde Militare»)
  const second = specRows(specs).filter((r) => r.key.toLowerCase() === "цвет").map((r) => plain(r.value))[0]
  if (second && !second.includes(name.slice(0, -2))) {
    const said = (second.match(/[a-z]+/g) ?? []).filter((w) => w in ENGLISH)
    if (!said.length || !ENGLISH[said[0]].same.includes(name)) return { name, kind: "doubt" }
  }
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
  const color = productColor(p.title, p.color_name, p.specs)
  const tags = [
    ...(color?.kind === "added" && type ? [COLORS[color.name][type.form]] : []),
    // Женская вещь — без этого её не отличить от мужской; у белья это уже в названии
    ...(p.gender === "women" && type && !/женск/i.test(p.title) ? [["женский", "женская", "женское", "женские"][type.form]] : []),
  ]
  const core = tags.length ? `${p.title}, ${tags.join(" ")}` : p.title
  // Дополнения — только если помещаются; само название с цветом не сокращается никогда
  // «Купить» — только когда есть что купить сейчас; preorder — вся карточка под предзаказ (часть размеров — это обычная продажа)
  const action = !p.in_stock ? null : p.preorder ? "предзаказ" : "купить"
  return [...(action ? [`${core} — ${action}${TITLE_SUFFIX}`] : []), `${core}${TITLE_SUFFIX}`].find((t) => t.length <= 70) ?? core
}

const MAIN_PART = /^(верх|верх \(shell\)|внешняя ткань|внешний слой|основная ткань|основной материал|флис)$/i
const FILLER_PART = /^(пуховый )?(наполнитель|утеплитель)$/i

/**
 * Состав с ролью материала, от полного варианта к короткому: «верх — 100% полиэстер, наполнитель — 80% утиный пух, 20% перо».
 * Если рядом с подкладкой или утеплителем основной материал не подписан, один он не выводится: «100% полиэстер» читалось бы как весь пуховик.
 */
function composition(value: string): string[] {
  const parts = value.replace(/(\d)\s+%/g, "$1%").replace(/\/(?=\d+%)/g, ", ").replace(/([а-яё])\s+(?=\d+%)/gi, "$1, ")
    .split(/;|\.\s+(?=[А-ЯЁ])|,\s*(?=[А-ЯЁа-яё][а-яё ]{3,40}(?::|\s[—–-])\s)/)
    .map((x) => {
      const m = /^([А-ЯЁа-яё][^:—–\d]*?)\s*(?::|\s[—–-])\s+(.+)$/.exec(x.trim())
      const text = (m ? m[2] : x).replace(/\s+[—–]\s.*$/, "").replace(/\s*\([^)]*\)/g, "").replace(/[.\s]+$/, "").trim()
      return { part: m ? m[1].trim().toLowerCase() : null, text: lower(text.replace(/%\s*([А-ЯЁ])/g, (_, c: string) => `% ${c.toLowerCase()}`)) }
    })
    .filter((x) => x.text && x.text.length <= 60)
  const main = parts.find((x) => x.part && MAIN_PART.test(x.part))
  const bare = parts.find((x) => !x.part)
  const filler = parts.find((x) => x.part && FILLER_PART.test(x.part))
  const lining = parts.find((x) => x.part === "подкладка")
  const fillName = filler?.part?.replace("пуховый ", "")
  const fill = filler ? `${fillName} — ${filler.text}` : null
  // Короче, но так же верно: «80% утиный пух, 20% перо» — «пух и перо»
  const short = filler && /пух/.test(filler.text) ? `${fillName} — ${/перо/.test(filler.text) ? "пух и перо" : "пух"}` : null
  if (main) {
    const top = `${/^(внешн|верх)/.test(main.part ?? "") ? "верх" : main.part} — ${main.text}`
    return [...[fill, short].filter(Boolean).map((x) => `${top}, ${x}`), top]
  }
  if (!bare) return []
  if (fill) return [fill, short].filter((x): x is string => Boolean(x)).flatMap((x) => [`${bare.text}, ${x}`, x]).sort((a, b) => b.length - a.length)
  if (lining) return [`${bare.text}, подкладка — ${lining.text}`]
  return parts.length === 1 ? [bare.text] : []
}

/** Детали карточки по отдельности. Есть «;» — делит только она («рубчатые воротник, манжеты и низ» — одна деталь); запятая внутри числа, скобок и перед продолжением фразы («…, но не толстый») не разделяет */
function details(value: string): string[] {
  return value.replace(/\.\s*$/, "").split(value.includes(";") ? /;\s*/ : /,\s+(?![^(]*\))(?!(?:но |а |котор|вдохновл|выполненн|дополненн)|манжеты и (?:низ|подол)(?:[,.]|$))/).map((x) => x.trim())
    .filter((x) => x.length >= 6 && x.length <= 60 && !/[.:!?]|рекоменд|посадка|маломер|большемер|рост модели|фирменный дизайн|^(комплект|набор) из/i.test(x))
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

/** «Футболка MISBHV из хлопка» → «Футболка MISBHV 999 Baby из хлопка»: только перед предлогом или «выполнена», где имя встаёт без ошибок */
function withName(text: string, name: string, brand: string): string | null {
  const m = /^([А-ЯЁа-яё-]+)\s+(.*)$/.exec(text)
  if (!m || !brand || !name.startsWith(brand)) return null
  // Имя может быть уже названо частично: «Свитер Tommy Jeans Intarsia Flag Logo с …». Tommy Jeans в части описаний назван старшим брендом
  const words = name.split(" ")
  const said = [...words.map((_, i) => words.slice(0, words.length - i).join(" ")), ...(brand === "Tommy Jeans" ? ["Tommy Hilfiger"] : [])].find((x) => m[2].startsWith(`${x} `))
  const rest = said ? m[2].slice(said.length + 1) : m[2]
  return /^(из|с|со|в|на|для|через|выполнен[аоы]?)\s/.test(rest) && !rest.includes(brand) ? `${m[1]} ${name} ${rest}` : null
}

/** Конец предложения: точка в инициалах и сокращениях («D.D. Shell», «C.P. Company») не считается */
function firstSentence(text: string | null): string | null {
  const t = (text ?? "").replace(/\s+/g, " ").trim()
  for (const m of t.matchAll(/[.!](?=\s+[А-ЯЁA-Z«"]|\s*$)/g)) {
    const before = t.slice(0, m.index)
    if (m[0] === "." && m.index < t.length - 1 && /(^|[\s.(«"])([A-ZА-ЯЁ]|St|Dr|Mr|No|vs|т|др|пр|ок|арт)$/.test(before)) continue
    return before
  }
  return null
}

/** Первое предложение описания, если оно начинается с типа вещи и не спорит с характеристиками */
function sentence(p: MetaProduct, details: string): { text: string; form: Form } | null {
  const s = firstSentence(p.description)
  const word = plain(s ?? "").split(/[\s-]+/)[0]
  // Короткая фраза ни о чём не говорит, «вы / наши / рекомендуем» — не описание вещи
  if (!s || s.length < 45 || !(word in NOUNS) || /рекоменд|наш[аие]|размер|["«]?модель (сочетает|—)/i.test(s)) return null
  if (/молни/i.test(s) && /круглый вырез/i.test(details) && !/молни/i.test(`${details} ${p.title}`)) return null
  return { text: s, form: NOUNS[word] }
}

/** Набор белья или футболок: «Набор из 3 боксеров-брифов». Название и текст спорят о виде (брифы / транки) — просто «боксеров» */
function setNoun(p: MetaProduct): { noun: string; name: string } | null {
  const title = plain(p.title)
  const text = plain(`${p.description ?? ""} ${p.specs ?? ""}`)
  const kind = /транк/.test(title) ? "боксеров-транков" : /бриф/.test(title) ? "боксеров-брифов" : /бикини/.test(title) ? "трусов-бикини" : /стринг/.test(title) ? "стрингов"
    : /боксер/.test(title) ? "боксеров" : /набор футболок/.test(title) ? "футболок" : null
  if (!kind) return null
  const n = /(\d+)-pack/.exec(title)?.[1] ?? /(?:комплект|набор) из (\d+)/.exec(text)?.[1] ?? { двух: "2", трех: "3", пяти: "5" }[/(?:комплект|набор) из (двух|трех|пяти)/.exec(text)?.[1] ?? ""]
  if (!n && !/комплект|набор/.test(`${title} ${text}`)) return null
  const clash = (/бриф/.test(title) && /транк/.test(text)) || (/транк/.test(title) && /бриф/.test(text))
  const name = p.title.replace(/[А-ЯЁа-яё][А-ЯЁа-яё-]*/g, " ").replace(n ? /\d+-Pack/i : /$^/, " ").replace(/\s+/g, " ").trim()
  return { noun: `набор ${n ? `из ${n} ` : ""}${clash ? "боксеров" : kind}`, name }
}

export function productDescription(p: MetaProduct): string {
  const LIMIT = 160
  const type = productType(p.title)
  const color = productColor(p.title, p.color_name, p.specs)
  const adj = color && color.kind !== "doubt" ? color.name : null
  // «Чёрная футболка», но «Футболка …, хаки»
  const painted = (noun: string, form: Form) => (!adj || adj === "хаки" ? upper(noun) : `${upper(COLORS[adj][form])} ${lower(noun)}`)

  const was = p.compare_at && p.compare_at > p.price ? ` вместо ${formatPrice(p.compare_at)}` : ""
  const status = !p.in_stock
    ? "Оригинал. Нет в наличии — сообщим о поступлении."
    : `${p.outlet ? "Outlet, оригинал" : p.preorder ? "Предзаказ, оригинал" : "Оригинал"}, ${formatPrice(p.price)}${was}. Доставка по России.`
  const room = LIMIT - status.length - 2

  const rows = specRows(p.specs)
  const get = (key: string) => rows.filter((r) => r.key.toLowerCase() === key).map((r) => r.value)
  const cut = get("крой")[0] ?? ""
  const fit = /\bfit\b/i.test(p.title) ? undefined : /([A-Z0-9][\w’'-]*\s)*Fit\b/.exec(cut)?.[0].trim()
  const set = setNoun(p)
  const rise = set && !/\brise\b/i.test(p.title) ? /\b(low|mid|high) rise\b/i.exec(cut)?.[1] : undefined
  const size = [...get("размер"), ...get("параметры")].map((v) => /\d+(?:[.,]\d+)?(?:\s*×\s*\d+(?:[.,]\d+)?){1,2}\s*см/.exec(v)?.[0]).find(Boolean)
  const spec = get("детали")
  // Каждый факт — варианты от полного к короткому
  const facts: string[][] = [
    ...get("состав").slice(0, 1).map(composition),
    ...(fit ? [[`посадка ${fit}`]] : []), ...(rise ? [[`посадка ${upper(rise.toLowerCase())} Rise`]] : []), ...(size ? [[size]] : []),
    ...spec.flatMap(details).map((d) => [d]),
  ].filter((f) => f.length)

  const brand = p.brand?.name ?? ""
  const name = set?.name ?? modelName(p.title, type?.text ?? "", color?.kind === "stated" ? color.name : null)
  const fullName = set?.name ?? modelName(p.title, type?.text ?? "", null)
  const noun = set?.noun ?? type?.text ?? "вещь"
  const form: Form = set ? 0 : (type?.form ?? 1)
  const khaki = adj === "хаки" ? ", хаки" : ""

  /** «Чёрная сумка {имя}: факты» — сколько поместится; min — меньше фактов не подходит */
  const template = (head: string, min: number): string | null => {
    let lead = head
    let used = 0
    for (const f of facts) {
      const fact = f.find((x) => lead.length + x.length + 2 <= room)
      if (!fact) continue
      lead += `${used ? ", " : ": "}${fact}`
      if (++used === 6) break
    }
    return used >= min && lead.length <= room ? lead : null
  }
  /** Предложение из карточки: цвет — если его там нет, посадка — если помещается */
  const own = set ? null : sentence(p, spec.join("; "))
  const said = (text: string | null): string | null => {
    if (!own || !text) return null
    const known = plain(own.text).split(/[^а-я]+/).some((w) => /^(цвет|оттен|расцвет)/.test(w) || (adj && w.startsWith(adj === "хаки" ? adj : adj.slice(0, -2)) && w.length <= adj.length + 2))
    const lead = known ? text : adj === "хаки" ? text.replace(/^([А-ЯЁа-яё-]+)/, "$1 цвета хаки") : painted(text, own.form)
    if (lead.length > room) return null
    const more = fit && !/fit|посадк|силуэт|крой|кроя/.test(plain(own.text)) ? `${lead}, посадка ${fit}` : lead
    return more.length <= room ? more : lead
  }

  const full = `${painted(noun, form)} ${name}${khaki}`.trim()
  const unpainted = `${upper(noun)} ${fullName}`.trim()
  const lead = (own && said(withName(own.text, name, brand)))
    ?? template(full, set ? 1 : Math.max(1, Math.min(2, facts.length)))
    ?? (set && full.length <= room ? full : null)
    ?? (own && (said(withName(own.text, brand, brand)) ?? said(own.text)))
    ?? template(full, 1)
    ?? (color?.kind === "added" ? null : template(unpainted, 1))
    ?? template(`${painted(noun, form)} ${brand}${khaki}`.trim(), 1)
    ?? (full.length <= room ? full : `${painted(noun, form)} ${brand}`.trim())
  const text = `${lead}. ${status}`
  return text.length + 19 <= LIMIT && p.in_stock ? text.replace(/Доставка по России\.$/, "Доставка по России, оплата частями.") : text
}
