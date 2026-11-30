/** Партнёрская программа: типы для кабинета (общие для сервера и браузера) */
export type PartnerTerms = { rate: number; outlet_rate: number; promo_pct: number; cookie_days: number; hold_days: number; tier_threshold: number; tier_rate: number; min_payout: number }
export type PartnerMe = {
  email: string
  partner: { name: string; email: string; phone: string | null; status: "pending" | "approved" | "rejected" | "blocked"; code: string; promo_code: string | null; rate: number | null; outlet_rate: number | null; payout_details: string | null } | null
  terms: PartnerTerms
}
export type PartnerSummary = {
  clicks: number; orders: number; sales: number; earned: number; pending: number; confirmed: number; paid: number; requested: number; balance: number
  days: { day: string; clicks: number; orders: number; earned: number }[]
  subs: { sub: string; clicks: number; orders: number; earned: number }[]
}
export type PartnerCommission = {
  id: string; order_number: number; created_at: string; source: "link" | "promo"; sub: string | null; goods: number; outlet_goods: number
  rate: number; outlet_rate: number; amount: number; status: "pending" | "confirmed" | "paid" | "canceled"; delivered_at: string | null; confirmed_at: string | null; note: string | null
}
export type PartnerPayout = { id: string; amount: number; status: "requested" | "paid" | "canceled"; created_at: string; paid_at: string | null }
