import { NextRequest } from "next/server"

import { rateLimit } from "@/lib/rate-limit"

/**
 * Фид товаров дропшиппинг-партнёра: b2b.<домен>/feed/<секрет>.xml (YML) или .csv (Excel).
 * Без входа — ссылку забирает сайт или маркетплейс партнёра; секрет можно заменить в кабинете.
 */
const BACKEND = (process.env.MEDUSA_BACKEND_URL || "http://localhost:9000").replace(/\/+$/, "")
const KEY = process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY || ""

export async function GET(req: NextRequest, { params }: { params: Promise<{ file: string }> }) {
  const limited = rateLimit(req, "b2b-feed", 60, 600)
  if (limited) return limited
  const m = /^([A-Za-z0-9_-]{20,64})\.(xml|csv)$/.exec((await params).file)
  if (!m) return new Response("Ссылка не действует", { status: 404 })
  const res = await fetch(`${BACKEND}/store/partner-feed/${m[1]}${m[2] === "csv" ? "?format=csv" : ""}`, { headers: { "x-publishable-api-key": KEY }, cache: "no-store" }).catch(() => null)
  if (!res?.ok) return new Response(res?.status === 404 ? "Ссылка не действует" : "Фид временно недоступен", { status: res?.status === 404 ? 404 : 502 })
  return new Response(await res.text(), {
    headers: {
      "Content-Type": m[2] === "csv" ? "text/csv; charset=utf-8" : "application/xml; charset=utf-8",
      ...(m[2] === "csv" ? { "Content-Disposition": `attachment; filename="laflamme-catalog-${new Date().toISOString().slice(0, 10)}.csv"` } : {}),
      "Cache-Control": "private, max-age=600",
      "X-Robots-Tag": "noindex",
    },
  })
}
