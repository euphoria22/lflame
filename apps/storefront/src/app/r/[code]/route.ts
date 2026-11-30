import { NextRequest, NextResponse } from "next/server"

import { rateLimit } from "@/lib/rate-limit"
import { storeFetch } from "@/lib/store-api"

/**
 * Ссылка партнёра: laflamme.ru/r/<код>?to=/product/…&sub=insta
 * Считаем переход, запоминаем партнёра в cookie (на срок из условий программы; последний переход важнее) и ведём на страницу
 * с метками для Метрики: utm_source=partner, utm_campaign=<код>.
 */
const AFF_COOKIE = "lf_ref"

export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  const url = req.nextUrl
  const rawTo = url.searchParams.get("to") ?? "/"
  // Только адреса этого сайта
  const to = rawTo.startsWith("/") && !rawTo.startsWith("//") ? rawTo : "/"
  const sub = (url.searchParams.get("sub") ?? "").trim().slice(0, 40)
  const proto = req.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "")
  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? url.host).split(",")[0].trim()
  const target = new URL(to, `${proto}://${host}`)
  const limited = rateLimit(req, "aff-click", 120, 600)
  const res = await (limited ? null : storeFetch<{ ok: boolean; code: string; cookie_days: number }>("/store/aff-click", { method: "POST", body: { code, sub } }).catch(() => null))
  if (res?.ok) {
    target.searchParams.set("utm_source", "partner")
    target.searchParams.set("utm_medium", "affiliate")
    target.searchParams.set("utm_campaign", res.code)
    if (sub) target.searchParams.set("utm_content", sub)
  }
  const out = NextResponse.redirect(target, 302)
  if (res?.ok) {
    out.cookies.set(AFF_COOKIE, JSON.stringify({ code: res.code, sub, at: Date.now() }), {
      maxAge: res.cookie_days * 86_400, path: "/", sameSite: "lax", httpOnly: true, secure: proto === "https",
    })
  }
  return out
}
