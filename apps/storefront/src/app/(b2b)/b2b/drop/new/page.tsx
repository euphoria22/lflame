import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { connection } from "next/server"

import { B2bDropForm } from "@/components/b2b/drop-form"
import { b2bCatalog, b2bDrop } from "@/lib/b2b"
import { requireB2b } from "../../gate"

export const instant = false
export const metadata: Metadata = { title: "Новый дроп-заказ" }

export default async function DropNewPage({ searchParams }: { searchParams: Promise<{ product?: string }> }) {
  await connection()
  await requireB2b()
  const [drop, catalog] = await Promise.all([b2bDrop(), b2bCatalog()])
  if (!drop || !catalog) redirect("/")
  const start = (await searchParams).product?.slice(0, 200) ?? null
  return <B2bDropForm items={catalog.items} cdek={drop.terms.cdek} prepay={drop.terms.payment === "prepay"} siteDeferred={drop.terms.site_deferred} sale={drop.terms.sale} saleOwn={Boolean(drop.terms.sale_own)} depositK={drop.terms.deposit_k} customMode={drop.terms.custom} deposit={drop.terms.deposit} siteNoCommission={drop.terms.site_no_commission} start={start} />
}
