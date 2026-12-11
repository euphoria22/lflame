import { MedusaContainer } from "@medusajs/framework/types"

import { BaseProduct, forPartner, loadWholesaleBase } from "./catalog"
import { getConfig, hiddenFor, isHidden, PartnerRow, rulesFor } from "./core"

/**
 * Фид товаров для дропшиппинг-партнёра: весь видимый ему каталог, по строке на размер.
 * Цена продажи — наша розница (рекомендованная), закупочная — его цена дропшиппинга, остаток по размеру, все фото.
 * Размеры без остатка тоже в фиде (available="false", остаток 0) — чтобы у партнёра товар снимался с продажи.
 * YML — для сайтов, Яндекса и маркетплейсов; CSV (UTF-8, «;») открывается в Excel.
 */
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;")
const GENDER: Record<string, string> = { men: "Мужской", women: "Женский", unisex: "Унисекс" }

function groupId(handle: string): number {
  let h = 0
  for (const ch of handle) h = (h * 31 + ch.charCodeAt(0)) % 999_999_937
  return h + 1
}

type Row = { p: BaseProduct; size: { variant_id: string; size: string; sku: string | null; stock: number; retail: number; compare_at: number | null; drop?: number; preorder?: boolean } }

async function rows(container: MedusaContainer, partner: PartnerRow): Promise<Row[]> {
  const [base, rules, cfg, hidden] = await Promise.all([loadWholesaleBase(container), rulesFor(container, partner.id), getConfig(container), hiddenFor(container, partner.id)])
  const out: Row[] = []
  for (const p of base) {
    if (isHidden(p, hidden) || !p.images.length) continue
    // Цена требует уточнения — в фид не отдаём (иначе у партнёра будет неверная закупочная)
    for (const size of forPartner(p, partner.id, rules, cfg, false, true).sizes) if (!size.drop_ask) out.push({ p, size })
  }
  return out
}

const describe = (p: BaseProduct) => [p.description, p.specs].filter(Boolean).join("\n\n").replace(/<[^>]+>/g, " ").replace(/[ \t]+/g, " ").trim()

export async function partnerYml(container: MedusaContainer, partner: PartnerRow): Promise<string> {
  const list = await rows(container, partner)
  const cats = new Map<string, { id: number; name: string }>()
  for (const { p } of list) if (p.category && !cats.has(p.category.handle)) cats.set(p.category.handle, { id: cats.size + 1, name: p.category.name })
  const offers = list.map(({ p, size: s }) => {
    const cat = p.category ? cats.get(p.category.handle) : undefined
    // Под заказ без остатка не продаём — только то, что есть в МойСклад
    const available = s.stock > 0
    return `<offer id="${esc(s.sku || s.variant_id)}" group_id="${groupId(p.handle)}" available="${available ? "true" : "false"}">
<price>${s.retail}</price>${s.compare_at && s.compare_at > s.retail ? `\n<oldprice>${s.compare_at}</oldprice>` : ""}
<purchase_price>${s.drop}</purchase_price>
<currencyId>RUB</currencyId>${cat ? `\n<categoryId>${cat.id}</categoryId>` : ""}
${p.images.map((u) => `<picture>${esc(u)}</picture>`).join("\n")}
<name>${esc(p.title)}</name>${p.brand ? `\n<vendor>${esc(p.brand.name)}</vendor>` : ""}${s.sku ? `\n<vendorCode>${esc(s.sku)}</vendorCode>` : ""}
<description>${esc(describe(p))}</description>
<count>${s.stock}</count>
<param name="Размер">${esc(s.size)}</param>${p.color_name ? `\n<param name="Цвет">${esc(p.color_name)}</param>` : ""}
<param name="Пол">${esc(GENDER[p.gender] ?? p.gender)}</param>${s.preorder ? `\n<param name="Предзаказ">${esc(p.preorder_date ?? "да")}</param>` : ""}${p.outlet ? `\n<param name="Аутлет">да</param>` : ""}
</offer>`
  })
  const date = new Date().toISOString().slice(0, 16).replace("T", " ")
  return `<?xml version="1.0" encoding="UTF-8"?>
<yml_catalog date="${date}">
<shop>
<name>${esc(partner.company)}</name>
<company>${esc(partner.company)}</company>
<currencies><currency id="RUB" rate="1"/></currencies>
<categories>
${[...cats.values()].map((c) => `<category id="${c.id}">${esc(c.name)}</category>`).join("\n")}
</categories>
<offers>
${offers.join("\n")}
</offers>
</shop>
</yml_catalog>
`
}

const cell = (v: unknown) => {
  const s = String(v ?? "")
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export async function partnerCsv(container: MedusaContainer, partner: PartnerRow): Promise<string> {
  const list = await rows(container, partner)
  const head = ["Артикул", "Бренд", "Название", "Категория", "Пол", "Цвет", "Размер", "Остаток", "Ваша цена", "Рекомендованная цена", "Старая цена", "Предзаказ", "Аутлет", "Фото", "Описание"]
  const lines = list.map(({ p, size: s }) => [
    s.sku ?? "", p.brand?.name ?? "", p.title, p.category?.name ?? "", GENDER[p.gender] ?? p.gender, p.color_name ?? "", s.size, s.stock,
    s.drop, s.retail, s.compare_at && s.compare_at > s.retail ? s.compare_at : "", s.preorder ? (p.preorder_date ?? "да") : "", p.outlet ? "да" : "",
    p.images.join(" "), describe(p),
  ].map(cell).join(";"))
  // BOM — чтобы Excel открыл кириллицу без вопросов
  return `﻿${[head.join(";"), ...lines].join("\r\n")}\r\n`
}
