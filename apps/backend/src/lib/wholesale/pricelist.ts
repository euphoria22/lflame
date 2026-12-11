import { MedusaContainer } from "@medusajs/framework/types"
import ExcelJS from "exceljs"
import sharp from "sharp"

import { forPartner, loadWholesaleBase } from "./catalog"
import { getConfig, hiddenFor, isHidden, PartnerRow, rulesFor } from "./core"

/**
 * Прайс партнёра: товары в наличии (и предзаказ) с его оптовыми и дроп-ценами, по брендам, внутри — по категориям.
 * Для страницы по ссылке (JSON) и для Excel-файла (фото в ячейках, описание — всплывающим примечанием).
 */
export type PriceSize = { size: string; stock: number; cash: number | null; transfer: number | null; drop: number | null; retail: number; /** Размер под предзаказ */ preorder?: boolean }
export type PriceProduct = {
  id: string; handle: string; title: string; sku: string | null; color: string | null; image: string | null
  description: string | null; preorder: boolean; preorder_date: string | null; sizes: PriceSize[]
}
export type PriceList = {
  date: string; company: string; dropship: boolean; transfer_pct: number
  brands: { name: string; categories: { name: string; products: PriceProduct[] }[] }[]
}

const text = (s: string | null | undefined) => (s ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim()

export async function buildPriceList(container: MedusaContainer, partner: PartnerRow): Promise<PriceList> {
  const [base, rules, cfg, hidden] = await Promise.all([loadWholesaleBase(container), rulesFor(container, partner.id), getConfig(container), hiddenFor(container, partner.id)])
  const brands = new Map<string, Map<string, PriceProduct[]>>()
  for (const p of base) {
    if (isHidden(p, hidden)) continue
    const f = forPartner(p, partner.id, rules, cfg, true, partner.dropship)
    // Только то, что можно заказать: размеры в наличии (размеры под предзаказ — все)
    const sizes = f.sizes.filter((s) => s.preorder || s.stock > 0).map((s) => ({
      size: s.size, stock: s.stock, retail: s.retail, ...(s.preorder ? { preorder: true } : {}),
      // Цена требует уточнения (нет себестоимости) — без цены
      cash: s.ask ? null : s.cash, transfer: s.ask ? null : s.transfer,
      drop: partner.dropship && !s.drop_ask ? s.drop ?? null : null,
    }))
    if (!sizes.length) continue
    const brand = p.brand?.name ?? "Без бренда"
    const cat = p.category?.name ?? "Разное"
    if (!brands.has(brand)) brands.set(brand, new Map())
    const cats = brands.get(brand)!
    if (!cats.has(cat)) cats.set(cat, [])
    cats.get(cat)!.push({
      id: p.id, handle: p.handle, title: p.title, sku: p.variants.find((v) => v.sku)?.sku ?? null, color: p.color_name,
      image: p.images[0] ?? null, description: text([p.description, p.specs].filter(Boolean).join("\n\n")) || null,
      preorder: p.preorder, preorder_date: p.preorder_date, sizes,
    })
  }
  const byName = (a: string, b: string) => a.localeCompare(b, "ru")
  return {
    date: new Date().toISOString(), company: partner.company, dropship: partner.dropship, transfer_pct: cfg.transfer_pct,
    brands: [...brands.entries()].sort(([a], [b]) => byName(a, b)).map(([name, cats]) => ({
      name,
      categories: [...cats.entries()].sort(([a], [b]) => byName(a, b)).map(([c, products]) => ({ name: c, products: products.sort((x, y) => byName(x.title, y.title)) })),
    })),
  }
}

/** Цена товара для строки прайса: одна на все размеры или «от …»; нет цены — «уточняйте» */
export function priceLabel(sizes: PriceSize[], key: "cash" | "drop"): string {
  const vals = sizes.map((s) => s[key]).filter((v): v is number => v !== null)
  if (!vals.length) return "уточняйте"
  const min = Math.min(...vals), max = Math.max(...vals)
  const rub = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} ₽`
  return min === max ? rub(min) : `от ${rub(min)}`
}

// ——— Excel ———

// Маленькие копии фото (одни и те же для всех партнёров) — в памяти, чтобы следующий файл собирался быстро
const thumbs = new Map<string, Buffer | null>()
async function thumb(url: string): Promise<Buffer | null> {
  if (thumbs.has(url)) return thumbs.get(url)!
  let out: Buffer | null = null
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(10_000) })
    if (r.ok) out = await sharp(Buffer.from(await r.arrayBuffer())).resize(120, 160, { fit: "contain", background: "#ffffff" }).flatten({ background: "#ffffff" }).jpeg({ quality: 70 }).toBuffer()
  } catch { /* без фото */ }
  if (thumbs.size > 5000) thumbs.clear()
  thumbs.set(url, out)
  return out
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let i = 0
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]) }
  }))
  return out
}

/** Имя листа Excel: до 31 знака, без []:*?/\ и без повторов */
function sheetName(name: string, used: Set<string>): string {
  const base = name.replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 28) || "Бренд"
  let n = base, k = 2
  while (used.has(n.toLowerCase())) n = `${base.slice(0, 26)} ${k++}`
  used.add(n.toLowerCase())
  return n
}

export async function priceListXlsx(list: PriceList): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  wb.creator = "Laflamme"
  const date = new Date(list.date).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" })
  const all = list.brands.flatMap((b) => b.categories.flatMap((c) => c.products))
  const pics = new Map<string, Buffer | null>()
  await mapLimit([...new Set(all.map((p) => p.image).filter(Boolean) as string[])], 8, async (u) => { pics.set(u, await thumb(u)) })

  const used = new Set<string>()
  const cols = [
    { header: "Фото", width: 11 }, { header: "Модель", width: 46 }, { header: "Размеры — остаток", width: 26 },
    { header: "Опт, физлицо", width: 15 }, { header: `Опт, юрлицо (+${list.transfer_pct}%)`, width: 17 },
    ...(list.dropship ? [{ header: "Дроп", width: 14 }] : []), { header: "Розница", width: 13 },
  ]
  for (const b of list.brands) {
    const ws = wb.addWorksheet(sheetName(b.name, used), { views: [{ state: "frozen", ySplit: 3 }] })
    ws.columns = cols.map((c) => ({ width: c.width }))
    ws.mergeCells(1, 1, 1, cols.length)
    ws.getCell(1, 1).value = `${b.name} — прайс для ${list.company} на ${date}`
    ws.getCell(1, 1).font = { size: 14, bold: true }
    ws.mergeCells(2, 1, 2, cols.length)
    ws.getCell(2, 1).value = "Описание товара — наведите на название модели. Остатки и цены — на дату таблицы."
    ws.getCell(2, 1).font = { size: 9, color: { argb: "FF777777" } }
    const head = ws.getRow(3)
    cols.forEach((c, i) => { head.getCell(i + 1).value = c.header })
    head.font = { bold: true }
    head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF2F2F2" } }
    let r = 4
    for (const c of b.categories) {
      ws.mergeCells(r, 1, r, cols.length)
      const cell = ws.getCell(r, 1)
      cell.value = c.name
      cell.font = { bold: true, size: 12 }
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8E8E8" } }
      r++
      for (const p of c.products) {
        const row = ws.getRow(r)
        row.height = 64
        const name = [p.title, [p.sku ? `арт. ${p.sku}` : null, p.color, p.preorder ? `предзаказ${p.preorder_date ? ` до ${p.preorder_date}` : ""}` : null].filter(Boolean).join(" · ")].filter(Boolean).join("\n")
        row.getCell(2).value = name
        row.getCell(2).alignment = { wrapText: true, vertical: "middle" }
        if (p.description) row.getCell(2).note = { texts: [{ text: p.description.slice(0, 2000) }] } as never
        row.getCell(3).value = p.sizes.map((s) => `${s.size} — ${s.preorder && s.stock < 1 ? "предзаказ" : `${s.stock} шт${s.preorder ? ", предзаказ" : ""}`}`).join("\n")
        row.getCell(3).alignment = { wrapText: true, vertical: "middle" }
        let col = 4
        row.getCell(col++).value = priceLabel(p.sizes, "cash")
        row.getCell(col++).value = priceLabel(p.sizes.map((s) => ({ ...s, cash: s.transfer })), "cash")
        if (list.dropship) row.getCell(col++).value = priceLabel(p.sizes, "drop")
        const retail = Math.max(...p.sizes.map((s) => s.retail))
        row.getCell(col).value = `${Math.round(retail).toLocaleString("ru-RU")} ₽`
        row.getCell(col).font = { strike: true, color: { argb: "FF888888" } }
        for (let k = 4; k <= cols.length; k++) row.getCell(k).alignment = { vertical: "middle" }
        const pic = p.image ? pics.get(p.image) : null
        if (pic) {
          const id = wb.addImage({ buffer: pic as never, extension: "jpeg" })
          ws.addImage(id, { tl: { col: 0.1, row: r - 1 + 0.05 }, ext: { width: 60, height: 80 } })
        }
        r++
      }
    }
  }
  if (!list.brands.length) wb.addWorksheet("Прайс").getCell(1, 1).value = "Сейчас нет товаров в наличии"
  return Buffer.from(await wb.xlsx.writeBuffer())
}
