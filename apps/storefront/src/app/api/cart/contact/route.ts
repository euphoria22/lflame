import { NextRequest, NextResponse } from "next/server"

import { inCartQueue } from "@/lib/cart-queue"
import { getCartId, storeFetch } from "@/lib/store-api"

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * Почта и согласие на новости — в корзину сразу, как покупатель их ввёл при оформлении (до нажатия «Оформить»).
 * Нужно для письма о брошенной корзине: без почты напомнить нельзя.
 * Открыта форма оплаты — не трогаем: почта заказа уже сохранена, и оплатить могут по этой форме (ТЗ, п. 4.3).
 */
export async function POST(req: NextRequest) {
  const id = await getCartId()
  if (!id) return NextResponse.json({ ok: false })
  const body = (await req.json().catch(() => ({}))) as { email?: string; marketing?: boolean }
  const email = String(body.email ?? "").trim().toLowerCase()
  if (!EMAIL.test(email) || email.length > 200) return NextResponse.json({ ok: false })
  await inCartQueue(id, async () => {
    const past = await storeFetch<{ state?: string }>(`/store/carts/${id}/payment-state`, { timeoutMs: 20_000 })
    if (past?.state === "none") await storeFetch(`/store/carts/${id}`, { method: "POST", body: { email, metadata: { marketing_consent: Boolean(body.marketing) } } })
  }).catch(() => null)
  return NextResponse.json({ ok: true })
}
