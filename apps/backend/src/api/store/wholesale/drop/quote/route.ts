import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { approvedPartner } from "../../../../../lib/wholesale/auth"
import { loadWholesaleBase } from "../../../../../lib/wholesale/catalog"
import { quoteDrop, Recipient } from "../../../../../lib/wholesale/dropship"
import { ItemInput } from "../../../../../lib/wholesale/orders"

/** Сколько стоит отправка СДЭК от магазина до получателя */
export async function POST(req: AuthenticatedMedusaRequest<{ items?: ItemInput[]; recipient?: Partial<Recipient> }>, res: MedusaResponse) {
  const p = await approvedPartner(req)
  if (!p.dropship || !p.drop_cdek) { res.status(403).json({ message: "Отправка СДЭК от магазина не подключена" }); return }
  const base = await loadWholesaleBase(req.scope)
  const byVariant = new Map(base.flatMap((x) => x.variants.map((v) => [v.id, x.title] as const)))
  const items = (req.body?.items ?? []).filter((i) => byVariant.has(i.variant_id)).map((i) => ({ title: byVariant.get(i.variant_id)!, qty: Math.max(1, Math.floor(Number(i.qty)) || 1) }))
  if (!items.length) { res.status(400).json({ message: "Добавьте товары" }); return }
  const r = req.body?.recipient ?? {}
  res.json(await quoteDrop(items, { delivery: r.delivery === "door" ? "door" : "pvz", city_code: Number(r.city_code) || null }))
}
