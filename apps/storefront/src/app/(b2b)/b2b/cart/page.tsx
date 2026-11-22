import type { Metadata } from "next"
import { connection } from "next/server"

import { B2bCartPage } from "@/components/b2b/cart-page"
import { b2bMe } from "@/lib/b2b"
import { requireB2b } from "../gate"

export const instant = false
export const metadata: Metadata = { title: "Корзина" }

export default async function B2bCart() {
  await connection()
  await requireB2b()
  const me = await b2bMe()
  return <B2bCartPage config={me!.config} />
}
