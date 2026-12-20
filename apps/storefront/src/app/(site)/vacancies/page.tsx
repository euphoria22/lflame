import type { Metadata } from "next"
import Link from "next/link"

import { Breadcrumbs } from "@/components/breadcrumbs"
import { ArrowIcon } from "@/components/icons"
import { pageMeta } from "@/lib/seo"
import { VACANCIES } from "@/lib/vacancy"

export const metadata: Metadata = pageMeta({
  title: "Вакансии — работа в магазине одежды в Омске",
  description: "Открытые вакансии Laflamme — мультибрендового магазина оригинальной одежды в Омске. Ищем людей в команду.",
  path: "/vacancies",
})

/** Открытые вакансии (ТЗ, п. 6.8) */
export default function VacanciesPage() {
  return (
    <div className="mx-auto max-w-[1680px] px-4 pb-16 pt-6 md:px-8 md:pb-24">
      <Breadcrumbs items={[{ name: "Вакансии", href: "/vacancies" }]} />
      <p className="eyebrow mt-10 text-muted">Работа в Laflamme</p>
      <h1 className="mt-4 text-[34px] leading-[1.05] tracking-tight md:text-[64px]">Вакансии</h1>
      <p className="mt-5 max-w-2xl text-[16px] leading-relaxed text-muted md:text-[18px]">
        Мультибрендовый магазин оригинальной одежды, обуви и аксессуаров в Омске. Ищем людей, которым интересны вещи и общение с покупателями.
      </p>
      <ul className="mt-10 divide-y divide-line border-y border-line">
        {VACANCIES.map((v) => (
          <li key={v.slug}>
            <Link href={`/vacancies/${v.slug}`} className="group flex items-center gap-4 py-7">
              <div className="min-w-0 flex-1">
                <p className="text-[24px] leading-tight tracking-tight md:text-[32px]">{v.title}</p>
                <p className="mt-2 text-[14px] text-muted">Омск, ул. Партизанская, 5а/8 · график {v.schedule}</p>
              </div>
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-line transition-colors group-hover:border-foreground"><ArrowIcon /></span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
