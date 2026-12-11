import { NextRequest, NextResponse } from "next/server"

import { rateLimit } from "@/lib/rate-limit"
import { getAuthToken, StoreApiError, storeFetch } from "@/lib/store-api"

/** Партнёр меняет состав дроп-заказа, пока он не отправлен */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = rateLimit(req, "b2b-drop-edit", 60, 600)
  if (limited) return limited
  const token = await getAuthToken()
  if (!token) return NextResponse.json({ error: "Войдите по коду" }, { status: 401 })
  const { id } = await params
  try {
    return NextResponse.json(await storeFetch(`/store/wholesale/orders/${encodeURIComponent(id)}/items`, { method: "POST", token, body: await req.json() }))
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof StoreApiError ? e.status : 500 })
  }
}
