import { NextRequest, NextResponse } from "next/server"

import { getAuthToken, StoreApiError, storeFetch } from "@/lib/store-api"

/** Получить ссылку на фид или заменить её (renew) */
export async function POST(req: NextRequest) {
  const token = await getAuthToken()
  if (!token) return NextResponse.json({ error: "Войдите по коду" }, { status: 401 })
  try {
    return NextResponse.json(await storeFetch("/store/wholesale/drop/feed", { method: "POST", token, body: await req.json().catch(() => ({})) }))
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof StoreApiError ? e.status : 500 })
  }
}
