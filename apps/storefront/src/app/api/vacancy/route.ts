import { NextRequest, NextResponse } from "next/server"

import { looksLikeBot, type HumanFields } from "@/lib/human-form"
import { rateLimit } from "@/lib/rate-limit"
import { StoreApiError, storeFetch } from "@/lib/store-api"

/** Отклик на вакансию (ТЗ, п. 6.8): анкета и резюме уходят в Medusa, оттуда — в админку и владельцу в Telegram */
export async function POST(req: NextRequest) {
  const limited = rateLimit(req, "vacancy", 10, 3600)
  if (limited) return limited
  const body = (await req.json().catch(() => ({}))) as { vacancy?: string; answers?: Record<string, unknown>; resume?: { name?: string; data?: string } | null } & HumanFields
  if (looksLikeBot(body)) return NextResponse.json({ ok: true })
  try {
    await storeFetch("/store/job-applications", {
      method: "POST", formSecret: true,
      body: { vacancy: String(body.vacancy ?? "").slice(0, 80), answers: body.answers ?? {}, resume: body.resume?.data ? body.resume : undefined },
    })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: e instanceof StoreApiError && e.status < 500 ? e.message : "Не получилось отправить. Попробуйте ещё раз." }, { status: 400 })
  }
}
