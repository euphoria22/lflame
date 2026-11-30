import type { Metadata, Viewport } from "next"
import { Martian_Mono, Onest } from "next/font/google"
import { cookies } from "next/headers"
import { Suspense } from "react"

import { B2bCartProvider } from "@/components/b2b/cart"
import { B2bHeader } from "@/components/b2b/header"
import { b2bMe } from "@/lib/b2b"
import { AS_COOKIE } from "@/lib/backend-auth"
import { NOINDEX } from "@/lib/seo"
import "../(site)/globals.css"

const onest = Onest({ variable: "--font-onest", subsets: ["latin", "cyrillic"], display: "swap" })
const martian = Martian_Mono({ variable: "--font-martian", subsets: ["latin", "cyrillic"], axes: ["wdth"], display: "swap" })

/** Оптовый кабинет b2b.<домен>: отдельный макет, без шапки и подвала магазина, закрыт от поиска */
export const metadata: Metadata = { title: { default: "Laflamme b2b", template: "%s · Laflamme b2b" }, ...NOINDEX }
export const viewport: Viewport = { themeColor: "#ffffff" }

/** Менеджер вошёл в кабинет партнёра из админки — напоминание сверху, чтобы не перепутать со своим входом */
async function AsBanner() {
  const as = (await cookies()).get(AS_COOKIE)?.value
  if (!as) return null
  return <div className="bg-[#fff4d6] px-4 py-2 text-center text-[13px]">Вы в кабинете партнёра <b>{as}</b> как менеджер — заказы и изменения будут от его имени. Чтобы выйти, нажмите «Выйти».</div>
}

async function Header() {
  const me = await b2bMe()
  // null — не вошёл (без кнопок), "" — вошёл без доступа к каталогу (только «Выйти»)
  const company = !me ? null : me.partner?.status === "approved" ? me.partner.company : ""
  return <B2bHeader company={company} drop={Boolean(me?.partner?.dropship)} />
}

export default function B2bLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" className={`${onest.variable} ${martian.variable} antialiased`}>
      <body className="min-h-screen bg-background">
        <B2bCartProvider>
          <Suspense fallback={null}><AsBanner /></Suspense>
          <Suspense fallback={<div className="h-14 border-b border-line" />}><Header /></Suspense>
          <main>{children}</main>
          <footer className="mx-auto max-w-[1200px] px-4 pb-10 pt-16 text-center text-[13px] text-muted md:px-6">
            Остались вопросы? Свяжитесь в Telegram{" "}
            <a href="https://t.me/midassin" target="_blank" rel="noreferrer" className="text-foreground underline underline-offset-4 hover:text-muted">@midassin</a>
          </footer>
        </B2bCartProvider>
      </body>
    </html>
  )
}
