import { NextRequest, NextResponse } from "next/server"

import { rateLimit } from "@/lib/rate-limit"
import { getAuthToken, StoreApiError, storeFetch } from "@/lib/store-api"

type Ctx = { params: Promise<{ id: string; fid: string }> }

async function call(req: NextRequest, { params }: Ctx, method: "PUT" | "DELETE") {
  const limited = rateLimit(req, "b2b-receipt", 60, 600)
  if (limited) return limited
  const token = await getAuthToken()
  if (!token) return NextResponse.json({ error: "Войдите по коду" }, { status: 401 })
  const { id, fid } = await params
  try {
    return NextResponse.json(await storeFetch(`/store/wholesale/orders/${encodeURIComponent(id)}/receipt/${encodeURIComponent(fid)}`, { method, token, body: method === "PUT" ? await req.json() : undefined }))
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof StoreApiError ? e.status : 500 })
  }
}

/** Заменить свой чек другим файлом */
export const PUT = (req: NextRequest, ctx: Ctx) => call(req, ctx, "PUT")
/** Удалить свой чек */
export const DELETE = (req: NextRequest, ctx: Ctx) => call(req, ctx, "DELETE")
