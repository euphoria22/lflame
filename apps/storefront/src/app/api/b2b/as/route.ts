import { NextRequest, NextResponse } from "next/server"

import { AS_COOKIE, authToken, hasActor } from "@/lib/backend-auth"
import { rateLimit } from "@/lib/rate-limit"
import { setAuthToken, storeFetch } from "@/lib/store-api"

/**
 * Вход менеджера в кабинет партнёра по одноразовой ссылке из админки (действует 5 минут, один раз).
 * Вход только на адресе b2b: розничный вход менеджера на основном сайте не трогается.
 */
export async function GET(req: NextRequest) {
  const limited = rateLimit(req, "b2b-as", 10, 600)
  if (limited) return limited
  const email = (req.nextUrl.searchParams.get("e") ?? "").trim().toLowerCase()
  const code = (req.nextUrl.searchParams.get("c") ?? "").replace(/\D/g, "")
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? req.nextUrl.host
  const proto = req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.replace(":", "")
  const home = new URL(`${proto}://${host}/`)
  try {
    let token = await authToken("/auth/customer/otp", { body: { email, code, as_admin: true } })
    if (!hasActor(token)) {
      await storeFetch("/store/customers", { method: "POST", body: { email }, token })
      token = await authToken("/auth/token/refresh", { token })
    }
    await setAuthToken(token)
    const res = NextResponse.redirect(home)
    res.cookies.set(AS_COOKIE, email, { sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 })
    return res
  } catch {
    return new NextResponse("Ссылка устарела или уже использована. Нажмите «Войти в кабинет» в админке ещё раз.", { status: 401, headers: { "Content-Type": "text/plain; charset=utf-8" } })
  }
}
