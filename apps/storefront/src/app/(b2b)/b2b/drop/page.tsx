import type { Metadata } from "next"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { connection } from "next/server"

import { B2bDropPage } from "@/components/b2b/drop"
import { b2bDrop, b2bDropOrders } from "@/lib/b2b"
import { requireB2b } from "../gate"

export const instant = false
export const metadata: Metadata = { title: "Дропшиппинг" }

type SP = { sent?: string; q?: string; month?: string; status?: string; limit?: string }

export default async function DropPage({ searchParams }: { searchParams: Promise<SP> }) {
  await connection()
  await requireB2b()
  const sp = await searchParams
  // Поиск и фильтры — в адресе страницы, ищет сервер (заказов может быть тысячи)
  const filter = { q: sp.q?.slice(0, 80) ?? "", month: /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : "", status: sp.status ?? "", limit: Math.min(500, Number(sp.limit) || 30) }
  const [drop, list] = await Promise.all([b2bDrop(), b2bDropOrders(filter)])
  if (!drop) redirect("/")
  const h = await headers()
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "").split(",")[0].trim()
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.includes(".localhost") ? "http" : "https")
  const sent = sp.sent?.replace(/\D/g, "") || null
  return <B2bDropPage drop={drop} orders={list?.orders ?? []} found={list?.found ?? null} filter={filter} origin={`${proto}://${host}`} sent={sent} />
}
