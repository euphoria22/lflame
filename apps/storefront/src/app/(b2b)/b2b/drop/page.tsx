import type { Metadata } from "next"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { connection } from "next/server"

import { B2bDropPage } from "@/components/b2b/drop"
import { b2bDrop, b2bOrders } from "@/lib/b2b"
import { requireB2b } from "../gate"

export const instant = false
export const metadata: Metadata = { title: "Дропшиппинг" }

export default async function DropPage({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  await connection()
  await requireB2b()
  const [drop, orders] = await Promise.all([b2bDrop(), b2bOrders()])
  if (!drop) redirect("/")
  const h = await headers()
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "").split(",")[0].trim()
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.includes(".localhost") ? "http" : "https")
  const sent = (await searchParams).sent?.replace(/\D/g, "") || null
  return <B2bDropPage drop={drop} orders={(orders ?? []).filter((o) => o.kind === "dropship")} origin={`${proto}://${host}`} sent={sent} />
}
