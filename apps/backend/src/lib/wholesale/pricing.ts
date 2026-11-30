/**
 * Оптовая цена партнёра.
 * Правило выбирается самое точное: сначала правила партнёра, потом общие; внутри — правило только для опта или только для
 * дропшиппинга важнее общего для обоих; правило «только предзаказ» для предзаказа важнее остальных; дальше бренд + категория, бренд, категория, «на всё».
 * markup_cost — закупка + наценка %, discount_retail — розница − скидка %. Цена не ниже закупки и не выше розницы.
 * Нет закупки, а правило «наценка» — скидка от розницы из настроек (no_cost_discount_pct).
 * Физлицо — эта цена, юрлицо (перевод на счёт) — плюс transfer_pct. Округление вверх до `rounding` ₽.
 */
export type RuleMode = "markup_cost" | "discount_retail"
export type Scope = "wholesale" | "dropship"
export type PriceRule = { partner_id: string | null; brand: string | null; category: string | null; mode: RuleMode; value: number; scope?: Scope | null; preorder?: boolean }
export type PricingConfig = { transfer_pct: number; no_cost_discount_pct: number; rounding: number }
export type Payment = "cash" | "transfer"
/**
 * ask — у размера нет себестоимости: цену не показываем, заказать нельзя («требует уточнения»).
 * Опт — при любом правиле (иначе можно продать ниже себестоимости); дроп — только при «себестоимость + %»
 * (цена от розницы покупателю безопасна).
 */
export type WholesalePrice = { cash: number; transfer: number; rule: PriceRule | null; below_cost: boolean; ask: boolean }

export const DEFAULT_RULE: PriceRule = { partner_id: null, brand: null, category: null, mode: "discount_retail", value: 30 }

/** Насколько точное правило: больше — точнее; -1 — не подходит к товару */
function rank(r: PriceRule, partnerId: string, brand: string | null, category: string | null, scope: Scope, preorder: boolean): number {
  if (r.partner_id && r.partner_id !== partnerId) return -1
  if (r.preorder && !preorder) return -1
  if (r.scope && r.scope !== scope) return -1
  if (r.brand && r.brand !== brand) return -1
  if (r.category && r.category !== category) return -1
  return (r.partner_id ? 16 : 0) + (r.scope ? 8 : 0) + (r.preorder ? 5 : 0) + (r.brand ? 2 : 0) + (r.category ? 1 : 0) + (r.brand && r.category ? 1 : 0)
}

export function pickRule(rules: PriceRule[], partnerId: string, brand: string | null, category: string | null, scope: Scope = "wholesale", preorder = false): PriceRule | null {
  let best: PriceRule | null = null, bestRank = -1
  for (const r of rules) {
    const k = rank(r, partnerId, brand, category, scope, preorder)
    if (k > bestRank) { best = r; bestRank = k }
  }
  return best
}

// Сначала до копеек: 13500 × 1.1 в дробях — 14850.000000000002, без этого округлилось бы до 14860
const up = (v: number, step: number) => {
  const x = Math.round(v * 100) / 100
  return step > 1 ? Math.ceil(x / step) * step : Math.ceil(x)
}

export function wholesalePrice(
  input: { retail: number; cost: number | null; brand: string | null; category: string | null; preorder?: boolean },
  partnerId: string, rules: PriceRule[], cfg: PricingConfig, scope: Scope = "wholesale",
): WholesalePrice {
  const rule = pickRule(rules, partnerId, input.brand, input.category, scope, Boolean(input.preorder)) ?? DEFAULT_RULE
  const cost = input.cost && input.cost > 0 ? input.cost : null
  let base: number
  if (rule.mode === "markup_cost" && cost) base = cost * (1 + rule.value / 100)
  else if (rule.mode === "markup_cost") base = input.retail * (1 - cfg.no_cost_discount_pct / 100)
  else base = input.retail * (1 - rule.value / 100)
  const belowCost = Boolean(cost && base < cost)
  if (cost) base = Math.max(base, cost)
  if (input.retail > 0) base = Math.min(base, input.retail)
  const cash = up(base, cfg.rounding)
  const transfer = up(cash * (1 + cfg.transfer_pct / 100), cfg.rounding)
  return { cash, transfer, rule: rule === DEFAULT_RULE ? null : rule, below_cost: belowCost, ask: !cost && (rule.mode === "markup_cost" || scope === "wholesale") }
}

export const priceFor = (p: { cash: number; transfer: number }, pay: Payment) => (pay === "transfer" ? p.transfer : p.cash)
