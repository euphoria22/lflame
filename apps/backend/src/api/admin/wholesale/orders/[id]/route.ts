import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { ws } from "../../../../../lib/wholesale/core"
import { loadWholesaleBase } from "../../../../../lib/wholesale/catalog"
import { orderFiles, refreshDropTrack } from "../../../../../lib/wholesale/dropship"
import { deleteOrder, orderWithItems, updateOrder } from "../../../../../lib/wholesale/orders"
import { Payment } from "../../../../../lib/wholesale/pricing"

type Body = { items?: { id?: string; variant_id?: string; qty: number; price?: number }[]; payment?: Payment; manager_note?: string | null; comment?: string | null }

export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const d = await orderWithItems(req.scope, (req.params as { id: string }).id)
  if (!d) { res.status(404).json({ message: "Заявка не найдена" }); return }
  const [partner] = await ws(req.scope).listWholesalePartners({ id: d.order.partner_id })
  const files = await orderFiles(req.scope, d.order.id)
  const label = [...files].reverse().find((f) => f.kind === "label")
  if (d.order.kind === "dropship") await refreshDropTrack(req.scope, d.order).catch(() => null)
  // Текущая себестоимость товаров (для плашки «Требуется уточнение», если её нет)
  // Себестоимость размера (у предзаказа в пути её может не быть)
  const cost = new Map((await loadWholesaleBase(req.scope)).flatMap((p) => p.variants.map((v) => [v.id, v.cost] as const)))
  res.json({ ...d, items: d.items.map((i) => ({ ...i, cost: i.variant_id ? cost.get(i.variant_id) ?? null : null })), partner, label: label ? { name: label.name } : null, files })
}

/** Правка состава, цен, способа оплаты, заметки. Изменения уходят в МойСклад, если заявка уже там */
export async function POST(req: MedusaRequest<Body>, res: MedusaResponse) {
  const who = (req as unknown as { auth_context?: { actor_id?: string } }).auth_context?.actor_id ? "Менеджер" : "Админка"
  const b = req.body ?? {}
  const d = await updateOrder(req.scope, (req.params as { id: string }).id, who, {
    items: Array.isArray(b.items) ? b.items : undefined,
    payment: b.payment === "cash" || b.payment === "transfer" ? b.payment : undefined,
    manager_note: b.manager_note, comment: b.comment,
  })
  res.json(d)
}

/** Удалить заказ (не во взаимозачёте): резерв в МС снимается, депозит за заказ откатывается */
export async function DELETE(req: MedusaRequest, res: MedusaResponse) {
  await deleteOrder(req.scope, (req.params as { id: string }).id, "Менеджер")
  res.json({ ok: true })
}
