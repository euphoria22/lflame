import type { Metadata } from "next"
import { connection } from "next/server"

import { B2bOrdersList } from "@/components/b2b/orders-list"
import { b2bOrders } from "@/lib/b2b"
import { requireB2b } from "../gate"

export const instant = false
export const metadata: Metadata = { title: "Заявки" }

export default async function B2bOrdersPage({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  await connection()
  await requireB2b()
  const orders = await b2bOrders()
  const sent = (await searchParams).sent?.replace(/\D/g, "") || null
  return <B2bOrdersList orders={(orders ?? []).filter((o) => o.kind !== "dropship")} sent={sent} />
}
