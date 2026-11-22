import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { connection } from "next/server"

import { B2bProductView } from "@/components/b2b/product-view"
import { b2bProduct } from "@/lib/b2b"
import { requireB2b } from "../../gate"

export const instant = false
export const metadata: Metadata = { title: "Товар" }

export default async function B2bProductPage({ params }: { params: Promise<{ handle: string }> }) {
  await connection()
  await requireB2b()
  const data = await b2bProduct((await params).handle)
  if (!data) notFound()
  return <B2bProductView product={data.product} config={data.config} />
}
