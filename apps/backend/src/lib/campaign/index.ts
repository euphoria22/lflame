import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { updateProductsWorkflow, updateProductVariantsWorkflow } from "@medusajs/medusa/core-flows"
import ExcelJS from "exceljs"

import { CAMPAIGN_MODULE } from "../../modules/campaign"
import CampaignModuleService from "../../modules/campaign/service"
import { revalidateCatalog } from "../brands/admin"
import { resetWholesaleCatalog } from "../wholesale/catalog"
import { isPreorderVariant } from "../catalog/preorder"

/**
 * Акции: цены из таблицы распродажи ставятся товарам на сайте, исходные запоминаются.
 * Пока акция идёт, синхронизация с МойСклад цены не перезаписывает (новую цену МС запоминает — её и вернём).
 * По окончании (дата или кнопка) цены и зачёркнутые «старые» возвращаются как были.
 */
export const campaigns = (c: MedusaContainer) => c.resolve<CampaignModuleService>(CAMPAIGN_MODULE)

export type SaleRow = { title: string; brand: string; old: number; price: number }

const cellValue = (v: ExcelJS.CellValue): unknown => (v && typeof v === "object" ? ("result" in v ? v.result : "text" in v ? v.text : "richText" in v ? v.richText.map((t) => t.text).join("") : null) : v)
export const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е").replace(/[«»"“”']/g, "").replace(/\s+/g, " ").trim()

/**
 * Таблица распродажи: на каждом листе — столбцы «Модель», «Цена сейчас», «Цена со скидкой» (итоговая, после защиты от минуса).
 * Скидки брендов (для каталога, когда цены таблицы — по промокоду) — лист с «Бренд» и «Скидка бренда» (0,2 или 20 — это 20%).
 */
export async function parseSaleXlsx(data: Buffer): Promise<SaleRow[]> {
  return (await parseSaleFile(data)).rows
}

export async function parseSaleFile(data: Buffer): Promise<{ rows: SaleRow[]; brandPct: Record<string, number> }> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(data as never)
  const out: SaleRow[] = []
  const brandPct: Record<string, number> = {}
  for (const ws of wb.worksheets) {
    // Скидки брендов: строка заголовков «Бренд» | «Скидка бренда» где угодно на листе
    let bCol = 0, pCol = 0
    for (let r = 1; r <= Math.min(80, ws.rowCount); r++) {
      const row = ws.getRow(r)
      if (!bCol) {
        row.eachCell((c, i) => { const t = String(cellValue(c.value) ?? "").trim().toLowerCase(); if (t === "бренд") bCol = i; if (t === "скидка бренда") pCol = i })
        if (!(bCol && pCol)) { bCol = 0; pCol = 0 }
        continue
      }
      const b = String(cellValue(row.getCell(bCol).value) ?? "").trim()
      const v = Number(cellValue(row.getCell(pCol).value))
      if (!b) break
      if (Number.isFinite(v) && v >= 0) brandPct[b] = Math.round((v <= 1 ? v * 100 : v) * 10) / 10
    }
    let head = 0
    const col: Record<string, number> = {}
    for (let r = 1; r <= Math.min(5, ws.rowCount) && !head; r++) {
      ws.getRow(r).eachCell((c, i) => { const t = String(cellValue(c.value) ?? "").trim(); if (t) col[t] = i })
      if (col["Модель"] && col["Цена со скидкой"] && col["Цена сейчас"]) head = r
      else for (const k of Object.keys(col)) delete col[k]
    }
    if (!head) continue
    for (let r = head + 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r)
      const title = String(cellValue(row.getCell(col["Модель"]).value) ?? "").trim()
      const old = Number(cellValue(row.getCell(col["Цена сейчас"]).value))
      const price = Number(cellValue(row.getCell(col["Цена со скидкой"]).value))
      if (!title || /^итого/i.test(title) || !(old > 0) || !(price > 0)) continue
      out.push({ title, brand: col["Бренд"] ? String(cellValue(row.getCell(col["Бренд"]).value) ?? "") : ws.name, old, price: Math.round(price) })
    }
  }
  return { rows: out, brandPct }
}

type VariantRow = { id: string; title: string; metadata?: Record<string, unknown> | null; prices?: { amount: number; currency_code: string }[] }
type ProductRow = { id: string; title: string; discountable?: boolean | null; metadata?: Record<string, unknown> | null; variants?: VariantRow[] }

/**
 * Настройки акции.
 * markup_pct — наценка на цены таблицы (но не выше цены до акции); rounding — до 10 ₽ или «на 90» (2 790);
 * min_discount_pct — меньшая скидка не ставится; exclude_brands — бренды из таблицы, которые не участвуют;
 * loyalty — скидка Club на товары акции: stack (от цены акции, как обычно), max (большая из двух: от цены до акции
 * или цена акции), none (не действует); promo_codes — действуют ли промокоды; b2b — цены партнёров от цены акции
 * (sale) или от обычной (regular); strike — показывать цену до акции зачёркнутой.
 */
export type CampaignSettings = {
  markup_pct: number; rounding: "10" | "90"; min_discount_pct: number; exclude_brands: string[]
  loyalty: "stack" | "max" | "none"; promo_codes: boolean; b2b: "sale" | "regular"; strike: boolean
  /**
   * Секретная акция: promo_code задан — цены таблицы только по этому промокоду, а в каталоге — скидки брендов (brand_pct, %;
   * «Прочие» — для брендов, которых нет в списке). Пусто — цены таблицы сразу в каталоге.
   */
  promo_code: string; brand_pct: Record<string, number>
  /** Название акции для подписи постов в Telegram: «скидка 70% по акции «…» до … по промокоду …» */
  label: string
  /** Скидка на предзаказы: выключено (по умолчанию) — товары с меткой «Предзаказ» в акции не участвуют */
  preorders: boolean
}
export const DEFAULT_CAMPAIGN_SETTINGS: CampaignSettings = { markup_pct: 0, rounding: "10", min_discount_pct: 0, exclude_brands: [], loyalty: "stack", promo_codes: false, b2b: "sale", strike: true, promo_code: "", brand_pct: {}, label: "Финальная распродажа", preorders: false }

export function cleanSettings(v: Partial<CampaignSettings> | null | undefined): CampaignSettings {
  const d = DEFAULT_CAMPAIGN_SETTINGS
  const num = (x: unknown, def: number, max: number) => { const n = Number(x); return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 10) / 10 : def }
  return {
    markup_pct: num(v?.markup_pct, d.markup_pct, 500), rounding: v?.rounding === "90" ? "90" : "10", min_discount_pct: num(v?.min_discount_pct, d.min_discount_pct, 95),
    exclude_brands: Array.isArray(v?.exclude_brands) ? v!.exclude_brands.map(String).slice(0, 200) : [],
    loyalty: v?.loyalty === "max" || v?.loyalty === "none" ? v.loyalty : "stack", promo_codes: v?.promo_codes !== false,
    b2b: v?.b2b === "regular" ? "regular" : "sale", strike: v?.strike !== false,
    promo_code: String(v?.promo_code ?? "").trim().toUpperCase().replace(/\s+/g, "").slice(0, 40),
    brand_pct: Object.fromEntries(Object.entries(v?.brand_pct ?? {}).map(([k, x]) => [String(k).slice(0, 80), num(x, 0, 95)]).slice(0, 300)),
    label: String(v?.label ?? d.label).trim().slice(0, 80) || d.label,
    preorders: v?.preorders === true,
  }
}

const roundPrice = (p: number, rounding: CampaignSettings["rounding"]) => (rounding === "90" ? Math.max(90, Math.round(p / 100) * 100 - 10) : Math.round(p / 10) * 10)

/** Скидка бренда для каталога (секретная акция): по названию бренда, иначе «Прочие» */
export function brandPctOf(brand: string, s: CampaignSettings): number {
  const map = new Map(Object.entries(s.brand_pct).map(([k, v]) => [norm(k), v]))
  return map.get(norm(brand)) ?? map.get("прочие") ?? 0
}

/**
 * Цены размера в акции. Секретная (есть промокод): в каталоге — цена со скидкой бренда, по промокоду — цена таблицы
 * (если дешевле). Обычная: в каталоге — цена таблицы. null — размер не участвует.
 */
export function campaignPrices2(cur: number, row: Pick<SaleRow, "old" | "price" | "brand">, s: CampaignSettings): { price: number; promo: number | null } | null {
  const table = campaignPrice(cur, row, s)
  if (!s.promo_code) return table === null ? null : { price: table, promo: null }
  const pct = brandPctOf(row.brand, s)
  const pub = pct > 0 ? roundPrice(cur * (1 - pct / 100), s.rounding) : cur
  // Скидка бренда не ниже цены таблицы: там учтены «своя скидка 0%» и защита от продажи ниже себестоимости
  const price = Math.min(cur, Math.max(pub, tableBase(cur, row, s)))
  const promo = table !== null && table < price ? table : null
  return price < cur || promo !== null ? { price, promo } : null
}

/** Цена таблицы для размера без наценки (пропорционально, если цена размера другая) — нижняя граница для скидки бренда */
export function tableBase(cur: number, row: Pick<SaleRow, "old" | "price">, s: CampaignSettings): number {
  return roundPrice(Math.abs(cur - row.old) < 1 ? row.price : (cur * row.price) / row.old, s.rounding)
}

/**
 * Секретная акция: что с размером по промокоду, когда он не дешевле каталога.
 * brand_only — своей скидки в таблице нет, цена таблицы = цена со скидкой бренда (не проблема);
 * capped — в таблице скидка меньше скидки бренда (своя 0% или защита от минуса): в каталоге цена таблицы;
 * problem — по промокоду должно быть дешевле, но не прошло по настройкам (мин. скидка, наценка).
 */
export function promoKind(cur: number, catalog: number, row: Pick<SaleRow, "old" | "price" | "brand">, s: CampaignSettings): "brand_only" | "capped" | "problem" {
  const base = tableBase(cur, row, s)
  const pct = brandPctOf(row.brand, s)
  const pub = pct > 0 ? roundPrice(cur * (1 - pct / 100), s.rounding) : cur
  if (base > pub && catalog === Math.min(cur, base)) return "capped"
  if (base >= catalog) return "brand_only"
  return "problem"
}

/** Цена размера в акции: цена таблицы (пропорционально, если цена размера другая) + наценка, округление; null — не участвует */
export function campaignPrice(cur: number, row: Pick<SaleRow, "old" | "price">, s: CampaignSettings): number | null {
  let p = Math.abs(cur - row.old) < 1 ? row.price : (cur * row.price) / row.old
  p *= 1 + s.markup_pct / 100
  p = roundPrice(p, s.rounding)
  if (p >= cur) return null
  if ((1 - p / cur) * 100 < s.min_discount_pct - 1e-9) return null
  return p
}

/** Почему размер не попал в акцию — понятным текстом для списка в админке */
export function skipReason(cur: number, row: Pick<SaleRow, "old" | "price" | "brand">, s: CampaignSettings): string {
  if (!(cur > 0)) return "у размера нет цены на сайте"
  let p = Math.abs(cur - row.old) < 1 ? row.price : (cur * row.price) / row.old
  p = roundPrice(p * (1 + s.markup_pct / 100), s.rounding)
  const rub = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} ₽`
  const why = p >= cur
    ? `цена таблицы ${rub(p)}${s.markup_pct ? " (с наценкой)" : ""} не ниже цены на сайте ${rub(cur)}`
    : `скидка ${String(Math.floor((1 - p / cur) * 1000) / 10).replace(".", ",")}% меньше минимальной ${s.min_discount_pct}%`
  return s.promo_code && brandPctOf(row.brand, s) === 0 ? `нет скидки бренда, а ${why}` : why
}

/** Секретная акция: почему по промокоду не дешевле, чем в каталоге со скидкой бренда */
export function promoSkipReason(cur: number, catalog: number, row: Pick<SaleRow, "old" | "price">, s: CampaignSettings): string {
  let p = Math.abs(cur - row.old) < 1 ? row.price : (cur * row.price) / row.old
  p = roundPrice(p * (1 + s.markup_pct / 100), s.rounding)
  const rub = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} ₽`
  if (p >= catalog) return `по промокоду не дешевле: цена таблицы ${rub(p)}${s.markup_pct ? " (с наценкой)" : ""} не ниже цены в каталоге ${rub(catalog)}`
  return `по промокоду не дешевле: скидка таблицы ${String(Math.floor((1 - p / cur) * 1000) / 10).replace(".", ",")}% меньше минимальной ${s.min_discount_pct}%`
}

export type PlanItem = { variant_id: string; product_id: string; title: string; old_price: number; old_compare_at: number | null; new_price: number; new_compare_at: number | null; promo_price: number | null }
/** skipped — модели, где акция не применилась (по размерам), с причиной */
export type Plan = { items: PlanItem[]; products: number; unmatched: SaleRow[]; same: number; rows: number; brands: string[]; skipped: string[]; brand_only: string[]; capped: string[]; banned: string[] }

/** Сопоставить строки таблицы с товарами сайта (по названию) и посчитать цену каждого размера */
export async function planCampaign(container: MedusaContainer, rows: SaleRow[], settings: CampaignSettings = DEFAULT_CAMPAIGN_SETTINGS): Promise<Plan> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const all: ProductRow[] = []
  for (let skip = 0; ; skip += 500) {
    const { data } = await query.graph({ entity: "product", fields: ["id", "title", "discountable", "metadata", "variants.id", "variants.title", "variants.metadata", "variants.prices.amount", "variants.prices.currency_code"], pagination: { take: 500, skip } })
    all.push(...(data as ProductRow[]))
    if (data.length < 500) break
  }
  const byTitle = new Map<string, ProductRow[]>()
  for (const p of all) byTitle.set(norm(p.title), [...(byTitle.get(norm(p.title)) ?? []), p])
  const excluded = new Set(settings.exclude_brands.map(norm))
  // Идёт другая акция — считаем от цен до неё, а не от уже сниженных
  const running = await campaignPrices(container)
  const items: PlanItem[] = []
  const unmatched: SaleRow[] = []
  let same = 0
  const seen = new Set<string>()
  // Не применилась: модель + причина → размеры
  const skip = new Map<string, string[]>()
  // Для справки (не ошибки): только скидка бренда; скидка бренда ограничена ценой таблицы
  const brandOnly = new Map<string, string[]>()
  const capped = new Map<string, string[]>()
  const noDiscount = new Map<string, string[]>()
  const banReason = new Map<string, string>()
  const addSkip = (title: string, reason: string, size: string) => { const k = `${title} — ${reason}`; skip.set(k, [...(skip.get(k) ?? []), size]) }
  let excludedRows = 0
  for (const r of rows) {
    if (excluded.has(norm(r.brand))) { excludedRows++; continue }
    const products = byTitle.get(norm(r.title))
    if (!products?.length) { unmatched.push(r); continue }
    for (const p of products) {
      // Товары, где скидки запрещены: «Без скидок вообще» в карточке и (если не включено в настройках) предзаказы
      const ban = p.discountable === false ? "в товаре выключены скидки («Без скидок вообще»)" : null
      // Предзаказ — только отмеченные размеры (предзаказ может быть не на все размеры)
      const preBan = (vid: string) => !settings.preorders && isPreorderVariant(p.metadata, vid) ? "предзаказ — скидки на предзаказы выключены в настройках акции" : null
      for (const v of p.variants ?? []) {
        if (seen.has(v.id)) continue
        seen.add(v.id)
        const why = ban ?? preBan(v.id)
        if (why) { noDiscount.set(p.title, [...(noDiscount.get(p.title) ?? []), v.title]); banReason.set(p.title, why); continue }
        const run = running.get(v.id)
        const cur = run ? run.old_price : Number(v.prices?.find((x) => x.currency_code === "rub")?.amount ?? 0)
        if (!(cur > 0)) { addSkip(p.title, skipReason(cur, r, settings), v.title); continue }
        const next = campaignPrices2(cur, r, settings)
        if (next === null) { same++; addSkip(p.title, skipReason(cur, r, settings), v.title); continue }
        // Секретная акция: скидка бренда есть, а по промокоду не дешевле — тоже в список, с причиной
        if (settings.promo_code && next.promo === null) {
          const kind = promoKind(cur, next.price, r, settings)
          if (kind === "problem") addSkip(p.title, promoSkipReason(cur, next.price, r, settings), v.title)
          else (kind === "capped" ? capped : brandOnly).set(p.title, [...((kind === "capped" ? capped : brandOnly).get(p.title) ?? []), v.title])
        }
        const compare = run ? run.old_compare_at : typeof v.metadata?.compare_at_price === "number" ? (v.metadata.compare_at_price as number) : null
        // Зачёркнутая — только если цена в каталоге правда снижена
        const strike = settings.strike && next.price < cur ? Math.max(compare ?? 0, cur) : compare
        items.push({ variant_id: v.id, product_id: p.id, title: `${p.title} · ${v.title}`, old_price: cur, old_compare_at: compare, new_price: next.price, new_compare_at: strike, promo_price: next.promo })
      }
    }
  }
  const brands = [...new Set(rows.map((r) => r.brand).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ru"))
  const skipped = [...skip.entries()].map(([k, sizes]) => `${k.replace(" — ", ` (${sizes.join(", ")}) — `)}`)
  if (excludedRows) skipped.unshift(`Исключены бренды из настроек: ${excludedRows} моделей`)
  const list = (m: Map<string, string[]>) => [...m.entries()].map(([t, sizes]) => `${t} (${sizes.join(", ")})`)
  const banned = [...noDiscount.entries()].map(([t, sizes]) => `${t} (${sizes.join(", ")}) — ${banReason.get(t)}`)
  return { items, products: new Set(items.map((i) => i.product_id)).size, unmatched, same, rows: rows.length, brands, skipped, brand_only: list(brandOnly), capped: list(capped), banned }
}

/** Записать цены размеров (пачками). metadata — целиком: ключи, которых нет, Medusa удаляет */
async function writePrices(container: MedusaContainer, list: { id: string; price: number; compare_at: number | null; campaign_id: string | null; title?: string }[]): Promise<string[]> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const errors: string[] = []
  for (let i = 0; i < list.length; i += 200) {
    const chunk = list.slice(i, i + 200)
    try { await writeChunk(query as never, container, chunk) } catch {
      // Пачка не записалась — пробуем по одному, чтобы найти, какой размер мешает, а остальные записать
      for (const x of chunk) {
        try { await writeChunk(query as never, container, [x]) } catch (e) { errors.push(`${x.title ?? x.id}: ${(e as Error).message}`.slice(0, 300)) }
      }
    }
  }
  return errors
}

async function writeChunk(query: { graph: (q: { entity: string; fields: string[]; filters: Record<string, unknown> }) => Promise<{ data: unknown[] }> }, container: MedusaContainer, chunk: { id: string; price: number; compare_at: number | null; campaign_id: string | null }[]) {
  {
    const { data } = await query.graph({ entity: "product_variant", fields: ["id", "metadata"], filters: { id: chunk.map((x) => x.id) } })
    const meta = new Map((data as { id: string; metadata?: Record<string, unknown> | null }[]).map((v) => [v.id, v.metadata ?? {}]))
    await updateProductVariantsWorkflow(container).run({
      input: {
        product_variants: chunk.map((x) => ({
          id: x.id,
          prices: [{ currency_code: "rub", amount: x.price }],
          metadata: { ...meta.get(x.id), compare_at_price: x.compare_at, campaign_id: x.campaign_id },
        })),
      } as never,
    })
  }
}

/** Промокоды не на товары акции: товарам ставится «без скидок» (discountable), запоминаем кому — вернём */
async function setDiscountable(container: MedusaContainer, productIds: string[], value: boolean) {
  for (let i = 0; i < productIds.length; i += 100) {
    await updateProductsWorkflow(container).run({ input: { products: productIds.slice(i, i + 100).map((id) => ({ id, discountable: value })) } as never })
  }
}

async function refreshSite() {
  resetWholesaleCatalog()
  activeCache = null
  await revalidateCatalog()
}

export async function activeCampaign(container: MedusaContainer) {
  const [c] = await campaigns(container).listSaleCampaigns({ status: "active" }, { take: 1 })
  return c ?? null
}

/** Идущая акция для корзины и каталога b2b: настройки и товары, у которых сняты промокоды (кэш 60 с) */
export type CampaignInfo = {
  id: string; name: string; ends_at: Date | null; settings: CampaignSettings; noPromo: Set<string>
  /** Секретные цены по промокоду: размер → цена; товар → самая низкая цена по промокоду и цена до акции (для постов) */
  promo: Map<string, number>; productPromo: Map<string, { price: number; old: number }>
  /** Все товары акции (цена на сайте снижена акцией) — для подписи постов «скидка N% по акции «…»» */
  products: Set<string>
}
let activeCache: { at: number; value: CampaignInfo | null } | null = null
export async function activeCampaignInfo(container: MedusaContainer): Promise<CampaignInfo | null> {
  if (activeCache && Date.now() - activeCache.at < 60_000) return activeCache.value
  const c = await activeCampaign(container)
  let value: CampaignInfo | null = null
  if (c) {
    const settings = cleanSettings(c.settings as never)
    const promo = new Map<string, number>()
    const productPromo = new Map<string, { price: number; old: number }>()
    const products = new Set<string>()
    for (const it of await campaigns(container).listSaleCampaignItems({ campaign_id: c.id }, { take: 100000, select: ["variant_id", "product_id", "promo_price", "old_price", "old_compare_at"] })) {
      products.add(it.product_id)
      if (settings.promo_code) {
        if (it.promo_price === null || it.promo_price === undefined) continue
        promo.set(it.variant_id, it.promo_price)
        const old = Math.max(it.old_price, it.old_compare_at ?? 0)
        const cur = productPromo.get(it.product_id)
        if (!cur || it.promo_price < cur.price) productPromo.set(it.product_id, { price: it.promo_price, old })
      }
    }
    value = { id: c.id, name: c.name, ends_at: c.ends_at ? new Date(c.ends_at) : null, settings, noPromo: new Set(((c.stats as { no_promo?: string[] } | null)?.no_promo) ?? []), promo, productPromo, products }
  }
  activeCache = { at: Date.now(), value }
  return value
}

type StartInput = { name: string; startsAt: Date | null; endsAt: Date | null; rows: SaleRow[]; file: string | null; settings: CampaignSettings }

/** Создать акцию: сразу (цены ставятся) или запланированную (цены поставит задача в дату начала). Одна за раз */
export async function createCampaign(container: MedusaContainer, input: StartInput) {
  const busy = await campaigns(container).listSaleCampaigns({ status: ["active", "scheduled"] }, { take: 1 })
  if (busy.length) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Уже есть идущая или запланированная акция — сначала завершите или отмените её")
  if (input.endsAt && input.startsAt && input.endsAt <= input.startsAt) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Дата окончания раньше даты начала")
  const plan = await planCampaign(container, input.rows, input.settings)
  if (!plan.items.length) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Ни один товар из таблицы не получит скидку — проверьте таблицу и настройки")
  const later = input.startsAt && input.startsAt.getTime() > Date.now() + 60_000
  const c = await campaigns(container).createSaleCampaigns({
    name: input.name.trim().slice(0, 200) || "Распродажа", status: later ? "scheduled" : "active", starts_at: input.startsAt, ends_at: input.endsAt,
    settings: input.settings as never, source: { file: input.file, rows: input.rows } as never,
    stats: { products: plan.products, variants: plan.items.length, unmatched: plan.unmatched.map((u) => `${u.brand}: ${u.title}`).slice(0, 500), skipped: plan.skipped.slice(0, 1000), brand_only: plan.brand_only.slice(0, 1500), capped: plan.capped.slice(0, 1500), banned: plan.banned.slice(0, 1500), same: plan.same, rows: plan.rows } as never,
  })
  // Цены у тысяч размеров ставятся несколько минут — в фоне, чтобы админка не ждала; страница видит статус «ставим цены»
  if (!later) {
    await campaigns(container).updateSaleCampaigns({ id: c.id, status: "scheduled", starts_at: new Date() })
    applyCampaign(container, c.id).catch((e) => container.resolve(ContainerRegistrationKeys.LOGGER).error(`Акция «${c.name}»: цены не поставились: ${(e as Error).message}`))
  }
  const [fresh] = await campaigns(container).listSaleCampaigns({ id: c.id })
  return { campaign: fresh, plan }
}

/** Поставить цены акции (пересчёт по текущим ценам сайта — к дате начала они могли измениться) */
const applying = new Set<string>()
export async function applyCampaign(container: MedusaContainer, id: string) {
  // Задача по расписанию не запускает ту же акцию второй раз, пока цены ставятся
  if (applying.has(id)) return
  applying.add(id)
  try { await applyCampaignNow(container, id) } finally { applying.delete(id) }
}

async function applyCampaignNow(container: MedusaContainer, id: string) {
  const svc = campaigns(container)
  const [c] = await svc.listSaleCampaigns({ id })
  if (!c) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Акция не найдена")
  if (c.status !== "scheduled") return
  const settings = cleanSettings(c.settings as never)
  let items = await svc.listSaleCampaignItems({ campaign_id: id }, { take: 100000 })
  let stats = (c.stats ?? {}) as Record<string, unknown>
  // Позиции уже есть — прошлый запуск прервался (перезапуск сервера): докручиваем, не пересчитывая.
  // Иначе часть размеров уже с ценой акции, и пересчёт запомнил бы её как «цену до акции»
  if (!items.length) {
    const plan = await planCampaign(container, ((c.source ?? {}) as { rows?: SaleRow[] }).rows ?? [], settings)
    for (let i = 0; i < plan.items.length; i += 500) await svc.createSaleCampaignItems(plan.items.slice(i, i + 500).map((it) => ({ ...it, campaign_id: id })))
    items = await svc.listSaleCampaignItems({ campaign_id: id }, { take: 100000 })
    // Промокоды не действуют на товары акции — снимаем «участвует в скидках» только у тех, у кого оно было
    let noPromo: string[] = []
    if (!settings.promo_codes) {
      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({ entity: "product", fields: ["id", "discountable"], filters: { id: [...new Set(plan.items.map((i) => i.product_id))] } })
      noPromo = (data as { id: string; discountable?: boolean | null }[]).filter((p) => p.discountable !== false).map((p) => p.id)
    }
    stats = { ...stats, products: plan.products, variants: plan.items.length, unmatched: plan.unmatched.map((u) => `${u.brand}: ${u.title}`).slice(0, 500), skipped: plan.skipped.slice(0, 1000), brand_only: plan.brand_only.slice(0, 1500), capped: plan.capped.slice(0, 1500), banned: plan.banned.slice(0, 1500), same: plan.same, rows: plan.rows, no_promo: noPromo }
    await svc.updateSaleCampaigns({ id, stats: stats as never })
  }
  const noPromo = (stats.no_promo as string[] | undefined) ?? []
  if (noPromo.length) await setDiscountable(container, noPromo, false)
  const res = await writeMissing(container, id, items)
  // Ошибки записи цен — в карточку акции (что не применилось и почему)
  await svc.updateSaleCampaigns({ id, status: "active", starts_at: c.starts_at ?? new Date(), stats: { ...stats, errors: res.errors.slice(0, 300) } as never })
  await refreshSite()
  container.resolve(ContainerRegistrationKeys.LOGGER).info(`Акция «${c.name}»: цены поставлены у ${items.length} размеров`)
}

/** Поставить цену акции размерам, у которых её ещё нет (после прерванного запуска) */
async function writeMissing(container: MedusaContainer, id: string, items: { variant_id: string; title: string; new_price: number; new_compare_at: number | null }[]): Promise<{ count: number; errors: string[] }> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const done = new Set<string>()
  for (let i = 0; i < items.length; i += 500) {
    const { data } = await query.graph({ entity: "product_variant", fields: ["id", "metadata"], filters: { id: items.slice(i, i + 500).map((x) => x.variant_id) } })
    for (const v of data as { id: string; metadata?: Record<string, unknown> | null }[]) if (v.metadata?.campaign_id === id) done.add(v.id)
  }
  const todo = items.filter((it) => !done.has(it.variant_id))
  const errors = todo.length ? await writePrices(container, todo.map((it) => ({ id: it.variant_id, title: it.title, price: it.new_price, compare_at: it.new_compare_at, campaign_id: id }))) : []
  return { count: todo.length - errors.length, errors }
}

/** Проверка идущей акции (раз в час): все ли размеры с ценой акции — например, после перезапуска сервера */
export async function repairCampaign(container: MedusaContainer, id: string): Promise<number> {
  const svc = campaigns(container)
  const items = await svc.listSaleCampaignItems({ campaign_id: id }, { take: 100000 })
  const res = await writeMissing(container, id, items)
  if (res.count) await refreshSite()
  // Список ошибок — актуальный: что так и не записалось
  const [c] = await svc.listSaleCampaigns({ id })
  if (c) await svc.updateSaleCampaigns({ id, stats: { ...((c.stats ?? {}) as object), errors: res.errors.slice(0, 300) } as never })
  return res.count
}

/** Завершить акцию: вернуть цены до неё (с поправкой на изменения в МойСклад во время акции). Запланированную — отменить */
export async function endCampaign(container: MedusaContainer, id: string, who = "Менеджер") {
  const svc = campaigns(container)
  const [c] = await svc.listSaleCampaigns({ id })
  if (!c) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Акция не найдена")
  if (c.status === "scheduled") return svc.updateSaleCampaigns({ id, status: "ended", ended_at: new Date() })
  if (c.status !== "active") return c
  // Отметка «возвращаем цены»: если сервер перезапустится на середине, задача по расписанию доделает возврат, а не поставит цены акции обратно
  await svc.updateSaleCampaigns({ id, stats: { ...((c.stats ?? {}) as object), ending: true } as never })
  const items = await svc.listSaleCampaignItems({ campaign_id: id }, { take: 100000 })
  // Размеры, удалённые с сайта за время акции, пропускаем
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const alive = new Set<string>()
  for (let i = 0; i < items.length; i += 500) {
    const { data } = await query.graph({ entity: "product_variant", fields: ["id"], filters: { id: items.slice(i, i + 500).map((x) => x.variant_id) } })
    for (const v of data as { id: string }[]) alive.add(v.id)
  }
  const endErrors = await writePrices(container, items.filter((it) => alive.has(it.variant_id)).map((it) => ({ id: it.variant_id, title: it.title, price: it.old_price, compare_at: it.old_compare_at, campaign_id: null })))
  // Не у всех размеров вернулась цена — акция остаётся с отметкой «возвращаем цены», задача по расписанию повторит
  if (endErrors.length) {
    await svc.updateSaleCampaigns({ id, stats: { ...((c.stats ?? {}) as object), ending: true, end_errors: endErrors.slice(0, 300) } as never })
    await refreshSite()
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, `Цены вернулись не у всех: ${endErrors.length} размеров с ошибкой — повторим через час или нажмите ещё раз`)
  }
  const noPromo = ((c.stats as { no_promo?: string[] } | null)?.no_promo) ?? []
  if (noPromo.length) await setDiscountable(container, noPromo, true).catch(() => null)
  const done = await svc.updateSaleCampaigns({ id, status: "ended", ended_at: new Date(), stats: { ...((c.stats ?? {}) as object), ending: false, end_errors: [] } as never })
  await refreshSite()
  container.resolve(ContainerRegistrationKeys.LOGGER).info(`Акция «${c.name}»: цены возвращены (${who})`)
  return done
}

/**
 * Для синхронизации с МС: размеры в идущей акции. МС прислал новую цену — запоминаем её как «цену до акции»
 * (её и вернём), а на сайте оставляем цену акции.
 */
export async function campaignPrices(container: MedusaContainer): Promise<Map<string, { item_id: string; campaign_id: string; price: number; compare_at: number | null; old_price: number; old_compare_at: number | null }>> {
  const c = await activeCampaign(container)
  if (!c) return new Map()
  const items = await campaigns(container).listSaleCampaignItems({ campaign_id: c.id }, { take: 100000 })
  return new Map(items.map((it) => [it.variant_id, { item_id: it.id, campaign_id: c.id, price: it.new_price, compare_at: it.new_compare_at, old_price: it.old_price, old_compare_at: it.old_compare_at ?? null }]))
}

export async function rememberMsPrice(container: MedusaContainer, itemId: string, price: number, compareAt: number | null) {
  await campaigns(container).updateSaleCampaignItems({ id: itemId, old_price: price, old_compare_at: compareAt })
}
