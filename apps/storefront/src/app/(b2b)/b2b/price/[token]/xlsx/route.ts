import { NextRequest } from "next/server"

import { rateLimit } from "@/lib/rate-limit"

/** Прайс партнёра в Excel по секретной ссылке: b2b.<домен>/price/<секрет>/xlsx */
const BACKEND = (process.env.MEDUSA_BACKEND_URL || "http://localhost:9000").replace(/\/+$/, "")
const KEY = process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY || ""

export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const limited = rateLimit(req, "b2b-price-xlsx", 20, 600)
  if (limited) return limited
  const { token } = await params
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return new Response("Ссылка не действует", { status: 404 })
  const res = await fetch(`${BACKEND}/store/price/${token}?format=xlsx`, { headers: { "x-publishable-api-key": KEY }, cache: "no-store", signal: AbortSignal.timeout(180_000) }).catch(() => null)
  if (!res?.ok) return new Response(res?.status === 404 ? "Ссылка не действует" : "Прайс временно недоступен — попробуйте ещё раз", { status: res?.status === 404 ? 404 : 502 })
  return new Response(await res.arrayBuffer(), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(`Прайс Laflamme ${new Date().toLocaleDateString("ru-RU")}.xlsx`)}`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  })
}
