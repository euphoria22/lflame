import { NextRequest, NextResponse } from "next/server"

import { rateLimit } from "@/lib/rate-limit"
import { getAuthToken, StoreApiError, storeFetch } from "@/lib/store-api"

/** Кабинет партнёра: запросы к /store/affiliate/* с токеном вошедшего */
const ALLOWED = new Set(["me", "apply", "summary", "commissions", "payouts", "details"])

async function run(req: NextRequest, path: string[], method: "GET" | "POST") {
  if (path.length !== 1 || !ALLOWED.has(path[0])) return NextResponse.json({ error: "Не найдено" }, { status: 404 })
  const limited = method === "POST" ? rateLimit(req, "partner", 30, 600) : null
  if (limited) return limited
  const token = await getAuthToken()
  if (!token) return NextResponse.json({ error: "Войдите по коду" }, { status: 401 })
  try {
    const qs = req.nextUrl.search
    return NextResponse.json(await storeFetch(`/store/affiliate/${path[0]}${method === "GET" ? qs : ""}`, { method, token, ...(method === "POST" ? { body: await req.json().catch(() => ({})) } : {}) }))
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof StoreApiError ? e.status : 500 })
  }
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  return run(req, (await params).path, "GET")
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  return run(req, (await params).path, "POST")
}
