import { timingSafeEqual } from "crypto"
import { revalidateTag } from "next/cache"
import { after, NextRequest, NextResponse } from "next/server"

import { getCatalog, getSort, getTaxonomy } from "@/lib/catalog"

/** Сброс кэша витрины по событию из Medusa или CMS (ТЗ, п. 7.1). */
export async function POST(req: NextRequest) {
  const secret = process.env.REVALIDATE_SECRET ?? ""
  const got = req.headers.get("x-revalidate-secret") ?? ""
  const ok = secret.length > 0 && got.length === secret.length && timingSafeEqual(Buffer.from(got), Buffer.from(secret))
  if (!ok) {
    return NextResponse.json({ ok: false }, { status: 401 })
  }
  const body = (await req.json().catch(() => ({}))) as { tags?: string[]; soft?: boolean }
  const tags = (body.tags ?? ["catalog"]).filter((t) => /^[a-z0-9:_-]{1,100}$/i.test(t))
  // Правка в админке — сразу устаревает: следующий посетитель получает свежие данные, а не прежнюю версию
  // (иначе первый после правки видел старую страницу — например, без пометки «Предзаказ»).
  // Автоматические обновления (остатки раз в 10 минут, порядок товаров) — soft: посетитель сразу получает
  // готовую страницу, свежая собирается в фоне. Иначе каждые 10 минут кто-то ждал сборку страницы 15–20 секунд.
  for (const tag of tags) {
    if (body.soft) revalidateTag(tag, "max")
    else revalidateTag(tag, { expire: 0 })
  }
  // Жёсткий сброс каталога: сразу загружаем свежий каталог сами, чтобы его не ждал первый посетитель (~5 с)
  if (!body.soft && tags.includes("catalog")) {
    after(async () => { await Promise.allSettled([getCatalog(), getSort(), getTaxonomy()]) })
  }
  return NextResponse.json({ ok: true, tags })
}
