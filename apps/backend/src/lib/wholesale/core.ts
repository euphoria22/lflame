import { MedusaContainer } from "@medusajs/framework/types"

import { WHOLESALE_MODULE } from "../../modules/wholesale"
import WholesaleModuleService from "../../modules/wholesale/service"
import { PriceRule, PricingConfig } from "./pricing"

/** Общие функции опта: настройки, партнёр, правила цен */
export type WholesaleConfigRow = PricingConfig & { min_order: number }
export type PartnerRow = {
  id: string; email: string; company: string; inn: string | null; contact_name: string; phone: string; city: string
  links: string | null; about: string | null; status: "pending" | "approved" | "rejected" | "blocked"
  manager_note: string | null; approved_at: Date | null; ms_counterparty_id: string | null; created_at: Date
  dropship: boolean; drop_payment: "prepay" | "deferred"; drop_days: number; drop_limit: number | null; drop_cdek: boolean
  drop_auto: boolean; drop_site_deferred: boolean; sale_enabled: boolean; deposit_enabled: boolean; custom_price_enabled: boolean; custom_price_mode: "commission" | "discount"; deposit_k: number; site_no_commission: boolean; sale_own_enabled: boolean; deposit_high_from: number | null; deposit_k_high: number | null; sale_own_promo?: string | null
  drop_sender: string | null; ms_channel: string | null; feed_token: string | null; terms_template_id?: string | null
}

export const ws = (container: MedusaContainer) => container.resolve<WholesaleModuleService>(WHOLESALE_MODULE)

const DEFAULT_CONFIG: WholesaleConfigRow = { transfer_pct: 10, no_cost_discount_pct: 30, min_order: 0, rounding: 10 }

export async function getConfig(container: MedusaContainer): Promise<WholesaleConfigRow> {
  const [row] = await ws(container).listWholesaleConfigs({ id: "default" })
  if (!row) return DEFAULT_CONFIG
  return { transfer_pct: row.transfer_pct, no_cost_discount_pct: row.no_cost_discount_pct, min_order: row.min_order, rounding: row.rounding }
}

export async function saveConfig(container: MedusaContainer, patch: Partial<WholesaleConfigRow>): Promise<WholesaleConfigRow> {
  const cur = await getConfig(container)
  const next = { ...cur, ...patch }
  const [row] = await ws(container).listWholesaleConfigs({ id: "default" })
  if (row) await ws(container).updateWholesaleConfigs({ id: "default", ...next })
  else await ws(container).createWholesaleConfigs({ id: "default", ...next })
  return next
}

/** Партнёр по почте: владелец кабинета или сотрудник юрлица */
export async function partnerByEmail(container: MedusaContainer, email: string): Promise<PartnerRow | null> {
  const e = email.trim().toLowerCase()
  const [p] = await ws(container).listWholesalePartners({ email: e })
  if (p) return p as unknown as PartnerRow
  const [m] = await ws(container).listWholesaleMembers({ email: e })
  if (!m) return null
  const [byMember] = await ws(container).listWholesalePartners({ id: m.partner_id })
  return (byMember as unknown as PartnerRow) ?? null
}

/** Правила для расчёта цен партнёра: общие и его собственные */
export async function rulesFor(container: MedusaContainer, partnerId: string): Promise<PriceRule[]> {
  const rows = await ws(container).listWholesalePriceRules({ $or: [{ partner_id: null }, { partner_id: partnerId }] } as never, { take: 5000 })
  return rows.map((r) => ({ partner_id: r.partner_id, brand: r.brand, category: r.category, mode: r.mode as PriceRule["mode"], value: r.value, scope: (r.scope ?? null) as PriceRule["scope"], preorder: Boolean(r.preorder) }))
}

/** Партнёр в оптовом кабинете — без служебных полей */
export function publicPartner(p: PartnerRow, me?: string) {
  return {
    company: p.company, inn: p.inn, contact_name: p.contact_name, phone: p.phone, city: p.city, email: p.email, status: p.status,
    // Владелец кабинета (почта анкеты) управляет сотрудниками
    owner: !me || me.toLowerCase() === p.email.toLowerCase(),
    dropship: p.status === "approved" && p.dropship
      ? { payment: p.drop_payment, days: p.drop_days, limit: p.drop_limit, cdek: p.drop_cdek, site_deferred: p.drop_site_deferred, sale: p.sale_enabled, custom: p.custom_price_enabled ? p.custom_price_mode : null, deposit: p.deposit_enabled, deposit_k: p.deposit_k, sale_own: p.sale_own_enabled, deposit_high_from: p.deposit_high_from, deposit_k_high: p.deposit_k_high, site_no_commission: p.site_no_commission, feed: Boolean(p.feed_token) }
      : null,
  }
}

/** Скрытое в оптовом кабинете для партнёра: общее (для всех) и его собственное */
export type Hidden = { brands: Set<string>; categories: Set<string>; products: Set<string> }

export async function hiddenFor(container: MedusaContainer, partnerId: string): Promise<Hidden> {
  const rows = await ws(container).listWholesaleHiddens({ $or: [{ partner_id: null }, { partner_id: partnerId }] } as never, { take: 10000 })
  const h: Hidden = { brands: new Set(), categories: new Set(), products: new Set() }
  for (const r of rows) (r.kind === "brand" ? h.brands : r.kind === "category" ? h.categories : h.products).add(r.value)
  return h
}

export const isHidden = (p: { id: string; brand: { handle: string } | null; category: { handle: string } | null }, h: Hidden) =>
  h.products.has(p.id) || (!!p.brand && h.brands.has(p.brand.handle)) || (!!p.category && h.categories.has(p.category.handle))

/** Показывать депозит партнёру: включён и есть распродажа в депозит или уже были движения (ТЗ, п. 9.10) */
export const showDeposit = (p: Pick<PartnerRow, "deposit_enabled" | "sale_own_enabled">, balance: number, entries = 0) =>
  p.deposit_enabled && (p.sale_own_enabled || balance !== 0 || entries > 0)
