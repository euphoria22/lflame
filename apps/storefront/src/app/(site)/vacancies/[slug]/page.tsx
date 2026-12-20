import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { Breadcrumbs } from "@/components/breadcrumbs"
import { JsonLd } from "@/components/json-ld"
import { VacancyForm } from "@/components/vacancy-form"
import { pageMeta } from "@/lib/seo"
import { SITE_NAME, SITE_URL } from "@/lib/site"
import { VACANCIES, vacancyBySlug } from "@/lib/vacancy"

type Props = { params: Promise<{ slug: string }> }

export function generateStaticParams() {
  return VACANCIES.map((v) => ({ slug: v.slug }))
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const v = vacancyBySlug((await params).slug)
  if (!v) return { title: "Вакансия не найдена" }
  return pageMeta({ title: `Вакансия «${v.title}» в Омске`, description: v.description, path: `/vacancies/${v.slug}` })
}

const ADDRESS = "Омск, ул. Партизанская, 5а/8"

function List({ title, items, numbered }: { title: string; items: string[]; numbered?: boolean }) {
  return (
    <section>
      <h2 className="eyebrow text-muted">{title}</h2>
      <ul className="mt-4 divide-y divide-line border-y border-line">
        {items.map((t, i) => (
          <li key={t} className="flex gap-5 py-4 text-[16px] leading-snug md:text-[17px]">
            <span className="tag-font w-6 shrink-0 pt-1 text-[12px] text-muted">{numbered ? String(i + 1).padStart(2, "0") : "—"}</span>
            <span>{t}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Вакансия и анкета (ТЗ, п. 6.8): описание — в HTML для поиска, разметка JobPosting; анкета с резюме — на клиенте */
export default async function VacancyPage({ params }: Props) {
  const v = vacancyBySlug((await params).slug)
  if (!v) notFound()
  const posting = {
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: v.title,
    description: `<p>${v.lead}</p><p>Обязанности:</p><ul>${v.duties.map((d) => `<li>${d}</li>`).join("")}</ul><p>Условия:</p><ul>${v.offer.map((d) => `<li>${d}</li>`).join("")}</ul><p>Требования:</p><ul>${v.requirements.map((d) => `<li>${d}</li>`).join("")}</ul>`,
    datePosted: v.published,
    employmentType: "FULL_TIME",
    hiringOrganization: { "@type": "Organization", name: SITE_NAME, sameAs: SITE_URL },
    jobLocation: { "@type": "Place", address: { "@type": "PostalAddress", streetAddress: "ул. Партизанская, 5а/8", addressLocality: "Омск", addressCountry: "RU" } },
    directApply: true,
  }
  return (
    <div className="mx-auto max-w-[1680px] px-4 pb-16 pt-6 md:px-8 md:pb-24">
      <JsonLd data={posting} />
      <Breadcrumbs items={[{ name: "Вакансии", href: "/vacancies" }, { name: v.title, href: `/vacancies/${v.slug}` }]} />
      <div className="mt-10 grid gap-14 lg:grid-cols-[1fr_1fr] lg:gap-20">
        <div>
          <p className="eyebrow text-muted">Вакансия · Омск</p>
          <h1 className="mt-4 text-[44px] leading-[0.98] tracking-tight md:text-[80px]">{v.title}</h1>
          <p className="mt-6 max-w-xl text-[16px] leading-relaxed text-muted md:text-[18px]">{v.lead}</p>
          <div className="mt-6 flex flex-wrap gap-2 text-[14px]">
            <span className="rounded-full bg-foreground px-4 py-2 text-background">График {v.schedule}</span>
            {v.requirements.map((r) => <span key={r} className="rounded-full border border-line px-4 py-2">{r.replace(/: всему научим$/, "")}</span>)}
          </div>
          <p className="mt-6 text-[15px]">{ADDRESS}</p>
          <div className="mt-12 flex flex-col gap-10">
            <List title="Чем предстоит заниматься" items={v.duties} numbered />
            <List title="Что мы даём" items={v.offer} numbered />
            <List title="Требования" items={v.requirements} />
          </div>
        </div>
        <div className="lg:sticky lg:top-24 lg:self-start">
          <div className="rounded-3xl border border-line p-5 md:p-8">
            <h2 className="text-[26px] tracking-tight md:text-[32px]">Анкета</h2>
            <p className="mt-2 text-[14px] leading-relaxed text-muted">Займёт около 5 минут. Ответим в течение 2–3 дней.</p>
            <div className="mt-8"><VacancyForm vacancy={v.slug} /></div>
          </div>
        </div>
      </div>
    </div>
  )
}
