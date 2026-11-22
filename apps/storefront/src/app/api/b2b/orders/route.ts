import { NextRequest, NextResponse } from "next/server"

import { rateLimit } from "@/lib/rate-limit"
import { getAuthToken, StoreApiError, storeFetch } from "@/lib/store-api"

/** Отправить оптовую заявку */
export async function POST(req: NextRequest) {
  const limited = rateLimit(req, "b2b-order", 20, 600)
  if (limited) return limited
  const token = await getAuthToken()
  if (!token) return NextResponse.json({ error: "Войдите по коду" }, { status: 401 })
  try {
    return NextResponse.json(await storeFetch("/store/wholesale/orders", { method: "POST", token, body: await req.json() }))
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof StoreApiError ? e.status : 500 })
  }
}
