import { NextResponse } from "next/server"

import { getAuthToken, StoreApiError, storeFetch } from "@/lib/store-api"

/** Убрать сотрудника (только владелец кабинета) */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const token = await getAuthToken()
  if (!token) return NextResponse.json({ error: "Войдите по коду" }, { status: 401 })
  const { id } = await params
  try {
    return NextResponse.json(await storeFetch(`/store/wholesale/team/${encodeURIComponent(id)}`, { method: "DELETE", token }))
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof StoreApiError ? e.status : 500 })
  }
}
