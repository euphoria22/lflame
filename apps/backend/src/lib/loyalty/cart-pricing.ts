import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules, PromotionActions } from "@medusajs/framework/utils"
import { updateCartPromotionsWorkflow } from "@medusajs/medusa/core-flows"
import { getSettings as affiliateSettings, partnerByPromo } from "../affiliate/core"
import { activeCampaignInfo } from "../campaign"
import { closeCartPayments } from "../payments/cart-payment"
import { applyCartLoyalty, CartLoyalty } from "./cart"
import { syncPromoScope } from "./promo-scope"

export type CartPromo = { code: string; applied: boolean; saved: number; note: string | null } | null
export type CartPricing = { loyalty: CartLoyalty; promo: CartPromo; error?: string }

type CartRow = { id: string; completed_at: string | null; customer_id: string | null; metadata: Record<string, unknown> | null; discount_total: unknown; promotions?: { code: string | null }[]; items?: { adjustments?: { code?: string | null; amount?: unknown }[] | null }[] }

const normalize = (code: unknown) => String(code ?? "").trim().toUpperCase().replace(/\s+/g, "").slice(0, 40) || null

async function load(c: MedusaContainer, cartId: string): Promise<CartRow | undefined> {
  const query = c.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "cart",
    fields: ["id", "completed_at", "customer_id", "metadata", "discount_total", "promotions.code", "items.adjustments.code", "items.adjustments.amount"],
    filters: { id: cartId },
  })
  return data[0] as unknown as CartRow | undefined
}

async function setPromotions(c: MedusaContainer, cartId: string, codes: string[]) {
  await updateCartPromotionsWorkflow(c).run({ input: { cart_id: cartId, promo_codes: codes, action: PromotionActions.REPLACE } })
}

async function setCode(c: MedusaContainer, cart: CartRow, code: string | null, note: string | null = null) {
  if ((cart.metadata?.promo_code ?? null) === code && (cart.metadata?.promo_note ?? null) === note) return
  await c.resolve(Modules.CART).updateCarts(cart.id, { metadata: { promo_code: code, promo_note: note } })
}

/**
 * Цены корзины: скидка уровня LAFLAMME или промокод — не суммируются, действует выгодная покупателю.
 * Введённый код хранится в metadata.promo_code и пересматривается при каждом изменении корзины
 * (поменялись товары, покупатель вошёл в кабинет). `code`: строка — применить, null — убрать, undefined — как было.
 */
export async function priceCart(c: MedusaContainer, cartId: string, customerId: string | null, code?: string | null): Promise<CartPricing> {
  let cart = await load(c, cartId)
  if (!cart || cart.completed_at) return { loyalty: null, promo: null }
  const wanted = code === undefined ? normalize(cart.metadata?.promo_code) : normalize(code)
  // Код попадает в заказ: пока открыта прошлая оплата, менять его нельзя (ТЗ, п. 4.3)
  if (wanted !== normalize(cart.metadata?.promo_code)) await closeCartPayments(c, cartId)
  const active = (cart.promotions ?? []).map((p) => p.code).filter(Boolean) as string[]
  // Промокоды и акции не действуют на предзаказ и товары распродажи без промокодов (ТЗ, п. 6.7): строки помечаются «без скидок»
  const scope = await syncPromoScope(c, cartId)
  if (scope.changed) await setPromotions(c, cartId, active)

  if (!wanted) {
    if (active.length) await setPromotions(c, cartId, [])
    await setCode(c, cart, null)
    return { loyalty: await applyCartLoyalty(c, cartId, customerId), promo: null }
  }

  // Промокод секретной акции (цены таблицы): цена строки, как скидка уровня; с Club не суммируется — действует выгодная
  const camp = await activeCampaignInfo(c)
  if (camp?.settings.promo_code && camp.settings.promo_code === wanted) {
    if (active.length) await setPromotions(c, cartId, [])
    const force = { pct: 0, code: wanted, prices: camp.promo }
    const club = (await applyCartLoyalty(c, cartId, customerId, { dryRun: true }))?.saved ?? 0
    const promo = (await applyCartLoyalty(c, cartId, customerId, { dryRun: true, force }))?.saved ?? 0
    if (club > promo || promo <= 0) {
      const note = promo <= 0 ? "Промокод действует только на товары акции" : "Скидка Laflamme Club выгоднее — применили её. Промокод и скидка не суммируются."
      await setCode(c, cart, wanted, note)
      const loyalty = await applyCartLoyalty(c, cartId, customerId)
      return { loyalty, promo: { code: wanted, applied: false, saved: promo, note } }
    }
    await setCode(c, cart, wanted)
    await applyCartLoyalty(c, cartId, customerId, { force })
    return { loyalty: null, promo: { code: wanted, applied: true, saved: Math.round(promo), note: null } }
  }

  // Промокод партнёра (партнёрская программа): скидка ценой строки, как скидка уровня; не на аутлет; с Club не суммируется
  const partner = await partnerByPromo(c, wanted)
  if (partner) {
    const pct = (await affiliateSettings(c)).promo_pct
    if (active.length) await setPromotions(c, cartId, [])
    const club = (await applyCartLoyalty(c, cartId, customerId, { dryRun: true }))?.saved ?? 0
    const promo = pct > 0 ? (await applyCartLoyalty(c, cartId, customerId, { dryRun: true, force: { pct, code: wanted } }))?.saved ?? 0 : 0
    // Код помним в любом случае: по нему заказ засчитается партнёру
    if (club > promo || promo <= 0) {
      const note = club > promo ? "Скидка Laflamme Club выгоднее — применили её. Промокод и скидка не суммируются." : "Скидка по промокоду не действует на эти товары"
      await setCode(c, cart, wanted, note)
      const loyalty = await applyCartLoyalty(c, cartId, customerId)
      return { loyalty, promo: { code: wanted, applied: false, saved: promo, note } }
    }
    await setCode(c, cart, wanted)
    await applyCartLoyalty(c, cartId, customerId, { force: { pct, code: wanted } })
    return { loyalty: null, promo: { code: wanted, applied: true, saved: Math.round(promo), note: null } }
  }

  // Сколько дала бы скидка уровня (без изменений в корзине)
  const potential = (await applyCartLoyalty(c, cartId, customerId, { dryRun: true }))?.saved ?? 0

  // Промокод считается от обычных цен
  await applyCartLoyalty(c, cartId, customerId, { off: true })
  let error: string | undefined
  try {
    await setPromotions(c, cartId, [wanted])
  } catch {
    error = "Такого промокода нет или он больше не действует"
  }
  cart = (await load(c, cartId))!
  const applied = (cart.promotions ?? []).some((p) => p.code?.toUpperCase() === wanted)
  // Только скидка по промокоду (без автоматических акций)
  const saved = applied ? Math.round((cart.items ?? []).flatMap((i) => i.adjustments ?? []).filter((a) => String(a.code ?? "").toUpperCase() === wanted).reduce((s, a) => s + Number(a.amount ?? 0), 0)) : 0
  if (!error && (!applied || saved <= 0)) {
    error = scope.blocked.some(Boolean) && !scope.blocked.some((b) => !b)
      ? "Промокод не действует на предзаказ и товары распродажи"
      : "Промокод не действует на товары в корзине"
  }
  // Автоматическая акция (распродажа) уже действует в корзине — промокод с ней не суммируется
  const auto = (cart.items ?? []).flatMap((i) => i.adjustments ?? []).some((a) => Number(a.amount ?? 0) > 0 && String(a.code ?? "").toUpperCase() !== wanted)
  if (!error && auto) error = "Промокод не суммируется с действующей акцией"

  if (error) {
    if ((cart.promotions ?? []).length) await setPromotions(c, cartId, [])
    await setCode(c, cart, null)
    return { loyalty: await applyCartLoyalty(c, cartId, customerId), promo: null, error }
  }

  await setCode(c, cart, wanted)
  if (potential > saved) {
    // Скидка уровня выгоднее: промокод снимаем, код помним (вдруг корзина изменится)
    await setPromotions(c, cartId, [])
    const loyalty = await applyCartLoyalty(c, cartId, customerId)
    return { loyalty, promo: { code: wanted, applied: false, saved, note: `Скидка ${loyalty ? `Laflamme Club ${loyalty.level}` : "Laflamme Club"} выгоднее — применили её` } }
  }
  return { loyalty: null, promo: { code: wanted, applied: true, saved, note: null } }
}
