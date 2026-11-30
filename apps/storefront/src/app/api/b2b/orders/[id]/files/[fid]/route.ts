import { NextResponse } from "next/server"

import { getAuthToken, StoreApiError, storeFetch } from "@/lib/store-api"

/** Скачать чек к своему заказу (свой или от магазина) */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; fid: string }> }) {
  const token = await getAuthToken()
  if (!token) return NextResponse.json({ error: "Войдите по коду" }, { status: 401 })
  const { id, fid } = await params
  try {
    const f = await storeFetch<{ name: string; mime: string; data: string }>(`/store/wholesale/orders/${encodeURIComponent(id)}/files/${encodeURIComponent(fid)}`, { token })
    return new Response(Buffer.from(f.data, "base64"), {
      headers: { "Content-Type": f.mime, "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(f.name)}`, "Cache-Control": "private, no-store" },
    })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof StoreApiError ? e.status : 500 })
  }
}
