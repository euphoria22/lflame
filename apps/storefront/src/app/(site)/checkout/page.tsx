import type { PaymentOptions } from "@/components/checkout-form"
import type { Metadata } from "next"
import { connection } from "next/server"

import { CheckoutForm } from "@/components/checkout-form"
import { NOINDEX } from "@/lib/seo"
import { currentCustomer, storeFetch } from "@/lib/store-api"
import { pageTitle } from "@/lib/site"

export const metadata: Metadata = { title: pageTitle("Оформление заказа"), ...NOINDEX }

export default async function CheckoutPage({ searchParams }: { searchParams: Promise<{ payment?: string }> }) {
  // Страница рендерится только по запросу: настройки из админки должны быть свежими
  await connection()
  const { payment } = await searchParams
  const [options, customer] = await Promise.all([
    // Не загрузились — null: форма предложит повторить, сама ничего не включит (ТЗ, п. 6.4)
    storeFetch<PaymentOptions>("/store/checkout/options", { timeoutMs: 10_000 }).catch(() => null),
    currentCustomer(),
  ])
  const notice = payment === "failed" ? "Оплата не прошла. Попробуйте ещё раз или выберите другой способ оплаты."
    : payment === "pending" ? "Мы ещё не получили подтверждение оплаты. Если деньги списались — заказ появится в течение нескольких минут, мы позвоним. Если нет — попробуйте ещё раз."
      : null
  const defaults = customer
    ? { email: customer.email, first_name: customer.first_name ?? "", last_name: customer.last_name ?? "", phone: customer.phone ?? "" }
    : undefined
  return <CheckoutForm options={options} notice={notice} defaults={defaults} />
}

export const instant = false
