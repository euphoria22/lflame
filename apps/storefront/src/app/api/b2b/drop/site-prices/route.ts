import { NextRequest, NextResponse } from "next/server"

import { rateLimit } from "@/lib/rate-limit"
import { getAuthToken, StoreApiError, storeFetch } from "@/lib/store-api"

/** Цена на сайте для распродажи в депозит (ТЗ, п. 9.10) */
export async function POST(req: NextRequest) {
  const limited = rateLimit(req, "b2b-site-prices", 120, 600)
  if (limited) return limited
  const token = await getAuthToken()
  if (!token) return NextResponse.json({ error: "Войдите по коду" }, { status: 401 })
  try {
    return NextResponse.json(await storeFetch("/store/wholesale/drop/site-prices", { method: "POST", token, body: await req.json() }))
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof StoreApiError ? e.status : 500 })
  }
}
