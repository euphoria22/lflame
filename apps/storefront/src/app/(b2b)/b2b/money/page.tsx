import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { connection } from "next/server"

import { B2bMoneyView } from "@/components/b2b/money"
import { b2bMoney } from "@/lib/b2b"
import { requireB2b } from "../gate"

export const instant = false
export const metadata: Metadata = { title: "Расчёты" }

export default async function MoneyPage() {
  await connection()
  await requireB2b()
  const data = await b2bMoney()
  if (!data) redirect("/")
  return <B2bMoneyView data={data} />
}
