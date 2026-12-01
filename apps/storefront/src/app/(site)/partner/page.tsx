import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { connection } from "next/server"

import { LoginForm } from "@/components/login-form"
import { PartnerApply, PartnerCabinet } from "@/components/partner-cabinet"
import { getShopOptions } from "@/lib/catalog"
import type { PartnerMe } from "@/lib/partner-types"
import { NOINDEX } from "@/lib/seo"
import { pageTitle, SITE_URL } from "@/lib/site"
import { getAuthToken, storeFetch } from "@/lib/store-api"

export const metadata: Metadata = { title: pageTitle("Партнёрская программа"), ...NOINDEX }
export const instant = false

/** Как устроена программа — над формой входа и заявкой */
function About({ terms }: { terms: PartnerMe["terms"] | null }) {
  const t = terms ?? { rate: 7, outlet_rate: 3, promo_pct: 5, cookie_days: 30, hold_days: 14, tier_threshold: 300000, tier_rate: 10, min_payout: 3000 }
  return (
    <div className="mx-auto max-w-[760px] px-4 pt-10 md:px-6">
      <h1 className="text-[28px] tracking-tight">Партнёрская программа</h1>
      <p className="mt-3 text-[15px] leading-relaxed text-muted">
        Рассказываете о Laflamme в блоге, канале или на сайте — получаете {t.rate}% с каждой покупки по вашей ссылке или промокоду.
      </p>
      <ul className="mt-5 space-y-2 text-[14px] leading-relaxed">
        <li>— Своя ссылка на любой товар или раздел. Покупатель помнится {t.cookie_days} дней после перехода.</li>
        <li>— Личный промокод: покупателю −{t.promo_pct}%, вам — {t.rate}% с заказа. Работает и без ссылки — для сторис и видео.</li>
        <li>— На аутлет — {t.outlet_rate}%. При продажах больше {Math.round(t.tier_threshold / 1000)} тыс. ₽ за 30 дней — {t.tier_rate}%.</li>
        <li>— Начисление подтверждается через {t.hold_days} дней после получения заказа. Выплата — от {t.min_payout.toLocaleString("ru-RU")} ₽, самозанятым или ИП.</li>
      </ul>
    </div>
  )
}

export default async function PartnerPage() {
  await connection()
  // Программа выключена в админке — страницы нет
  if (!(await getShopOptions()).affiliate) notFound()
  const token = await getAuthToken()
  const me = token ? await storeFetch<PartnerMe>("/store/affiliate/me", { token }).catch(() => null) : null
  if (!me) {
    return (
      <>
        <About terms={null} />
        <LoginForm next="/partner" title="Вход и заявка" intro={<p className="mt-2 text-[14px] leading-relaxed text-muted">Вход и регистрация — по коду на почту. После входа — короткая заявка.</p>} />
      </>
    )
  }
  const p = me.partner
  if (!p || p.status === "rejected") return (<><About terms={me.terms} /><PartnerApply email={me.email} rejected={p?.status === "rejected"} /></>)
  if (p.status !== "approved") {
    const text = p.status === "pending"
      ? ["Заявка на проверке", `Мы получили заявку и скоро её рассмотрим. Когда одобрим, придёт письмо на ${me.email}.`]
      : ["Доступ закрыт", "Свяжитесь с нами: admin@laflamme.ru или +7 913 144-64-82."]
    return (
      <div className="mx-auto max-w-lg px-4 py-24 text-center">
        <h1 className="text-[26px] tracking-tight">{text[0]}</h1>
        <p className="mt-3 text-[14px] leading-relaxed text-muted">{text[1]}</p>
      </div>
    )
  }
  return <PartnerCabinet me={me} site={SITE_URL} />
}
