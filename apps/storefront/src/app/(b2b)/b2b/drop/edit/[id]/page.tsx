import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { connection } from "next/server"

import { B2bDropEdit, type EditOrder } from "@/components/b2b/drop-edit"
import { b2bCatalog, b2bDrop } from "@/lib/b2b"
import { getAuthToken, storeFetch } from "@/lib/store-api"
import { requireB2b } from "../../../gate"

export const instant = false
export const metadata: Metadata = { title: "Изменить дроп-заказ" }

export default async function DropEditPage({ params }: { params: Promise<{ id: string }> }) {
  await connection()
  await requireB2b()
  const { id } = await params
  const token = await getAuthToken()
  const [drop, catalog, data] = await Promise.all([
    b2bDrop(), b2bCatalog(),
    storeFetch<EditOrder>(`/store/wholesale/orders/${encodeURIComponent(id.slice(0, 80))}/items`, { token }).catch(() => null),
  ])
  if (!drop || !catalog) redirect("/")
  if (!data) notFound()
  const noCommission = data.order.from_site && drop.terms.site_deferred && drop.terms.site_no_commission
  return <B2bDropEdit data={data} catalog={catalog.items} noCommission={noCommission} saleOwn={Boolean(drop.terms.sale_own)} depositK={drop.terms.deposit_k} />
}
