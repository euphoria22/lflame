import { NextRequest, NextResponse } from "next/server"

import { rateLimit } from "@/lib/rate-limit"

import { authToken as auth, hasActor } from "@/lib/backend-auth"
import { inCartQueue } from "@/lib/cart-queue"
import { getCartId, setAuthToken, storeFetch, syncLoyalty } from "@/lib/store-api"

/**
 * Вход по коду: проверка кода -> (первый вход) создание покупателя -> токен в httpOnly-cookie.
 * Текущая корзина привязывается к покупателю.
 */
export async function POST(req: NextRequest) {
  const limited = rateLimit(req, "login", 15, 600)
  if (limited) return limited
  const { email, code } = (await req.json().catch(() => ({}))) as { email?: string; code?: string }
  const mail = String(email ?? "").trim().toLowerCase()
  try {
    let token = await auth("/auth/customer/otp", { body: { email: mail, code: String(code ?? "").replace(/\D/g, "") } })
    if (!hasActor(token)) {
      await storeFetch("/store/customers", { method: "POST", body: { email: mail }, token })
      token = await auth("/auth/token/refresh", { token })
    }
    await setAuthToken(token)
    const cartId = await getCartId()
    if (cartId) await inCartQueue(cartId, () => syncLoyalty(cartId))
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message || "Не получилось войти" }, { status: 401 })
  }
}
