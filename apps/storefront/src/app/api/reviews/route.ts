import { NextRequest, NextResponse } from "next/server"

import { looksLikeBot, type HumanFields } from "@/lib/human-form"
import { rateLimit } from "@/lib/rate-limit"
import { currentCustomer, getAuthToken, StoreApiError, storeFetch } from "@/lib/store-api"

/** Отзывы (ТЗ, п. 9.9): вошёл ли покупатель и писал ли уже отзыв на этот товар */
export async function GET(req: NextRequest) {
  const pid = (req.nextUrl.searchParams.get("product_id") ?? "").slice(0, 100)
  const token = await getAuthToken()
  const customer = token ? await currentCustomer() : null
  let mine: unknown = null
  if (customer && pid) {
    const r = await storeFetch<{ mine: unknown }>(`/store/product-reviews?product_id=${encodeURIComponent(pid)}`, { token }).catch(() => null)
    mine = r?.mine ?? null
  }
  return NextResponse.json({ customer: customer ? { first_name: customer.first_name } : null, mine }, { headers: { "Cache-Control": "no-store" } })
}

/** Новый отзыв: только вошедший покупатель; на сайт попадёт после проверки */
export async function POST(req: NextRequest) {
  const limited = rateLimit(req, "review", 10, 3600)
  if (limited) return limited
  const token = await getAuthToken()
  if (!token) return NextResponse.json({ error: "Войдите, чтобы оставить отзыв" }, { status: 401 })
  const body = (await req.json().catch(() => ({}))) as { product_id?: string; rating?: number; text?: string; size_fit?: string; name?: string } & HumanFields
  if (looksLikeBot(body)) return NextResponse.json({ ok: true })
  try {
    const r = await storeFetch<{ review: unknown }>("/store/product-reviews", {
      method: "POST", token, form: req,
      body: { product_id: body.product_id, rating: body.rating, text: body.text, size_fit: body.size_fit, name: body.name },
    })
    return NextResponse.json({ ok: true, review: r.review })
  } catch (e) {
    const status = e instanceof StoreApiError && e.status === 401 ? 401 : 400
    return NextResponse.json({ error: e instanceof StoreApiError && e.status < 500 ? e.message : "Не получилось. Попробуйте ещё раз." }, { status })
  }
}
