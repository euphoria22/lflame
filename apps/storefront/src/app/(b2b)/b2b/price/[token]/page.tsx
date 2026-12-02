import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { connection } from "next/server"

import { B2bPriceListView } from "@/components/b2b/price-list"
import type { B2bPriceList } from "@/lib/b2b-types"
import { storeFetch } from "@/lib/store-api"

export const metadata: Metadata = { title: "Прайс" }


// Страница ждёт данные целиком (как остальные страницы кабинета)
export const instant = false

/** Прайс партнёра по секретной ссылке — открывается без входа (ссылку можно переслать менеджеру или коллеге) */
export default async function PricePage({ params }: { params: Promise<{ token: string }> }) {
  await connection()
  const { token } = await params
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) notFound()
  const d = await storeFetch<{ list: B2bPriceList }>(`/store/price/${token}`).catch(() => null)
  if (!d) notFound()
  return <B2bPriceListView list={d.list} xlsx={`/price/${token}/xlsx`} />
}
