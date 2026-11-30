import { NextResponse } from "next/server"

import { AS_COOKIE } from "@/lib/backend-auth"
import { getCartId, setAuthToken, syncLoyalty } from "@/lib/store-api"

export async function POST() {
  await setAuthToken(null)
  // Без входа скидка уровня не действует — возвращаем обычные цены
  const cartId = await getCartId()
  if (cartId) await syncLoyalty(cartId)
  const res = NextResponse.json({ ok: true })
  res.cookies.delete(AS_COOKIE)
  return res
}
