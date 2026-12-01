import { redirect } from "next/navigation"

import { LoginForm } from "@/components/login-form"
import { B2bApplyForm } from "@/components/b2b/apply-form"
import { b2bMe } from "@/lib/b2b"
import { getShopOptions } from "@/lib/catalog"

/** Без входа — форма входа; без одобрения — анкета или статус заявки. Иначе — страница */
export async function b2bGate(): Promise<{ ok: true } | { ok: false; view: React.ReactNode }> {
  const me = await b2bMe()
  if (!me) {
    return {
      ok: false,
      view: <LoginForm next="/" title="Оптовый кабинет" intro={<p className="mt-2 text-[14px] leading-relaxed text-muted">Каталог Laflamme для магазинов и байеров: оптовые цены, остатки по размерам, предзаказы. Вход и регистрация — по коду на почту.</p>} />,
    }
  }
  const p = me.partner
  if (!p) {
    // Приём заявок выключен в «Настройках сайта»
    if (!(await getShopOptions()).features.b2b_apply) {
      return { ok: false, view: (
        <div className="mx-auto max-w-lg px-4 py-24 text-center">
          <h1 className="text-[26px] tracking-tight">Приём заявок закрыт</h1>
          <p className="mt-3 text-[14px] leading-relaxed text-muted">Сейчас мы не подключаем новых партнёров. Остались вопросы? Напишите в Telegram <a href="https://t.me/midassin" className="underline underline-offset-4">@midassin</a>.</p>
        </div>
      ) }
    }
    return { ok: false, view: <B2bApplyForm email={me.email} /> }
  }
  if (p.status === "approved") return { ok: true }
  const text = {
    pending: ["Заявка на проверке", `Мы получили заявку от ${p.company} и скоро её проверим. Когда откроем доступ, придёт письмо на ${me.email}.`],
    rejected: ["Заявка отклонена", "Если считаете, что это ошибка, напишите нам: admin@laflamme.ru или +7 913 144-64-82."],
    blocked: ["Доступ закрыт", "Свяжитесь с менеджером: admin@laflamme.ru или +7 913 144-64-82."],
  }[p.status]
  return {
    ok: false,
    view: (
      <div className="mx-auto max-w-lg px-4 py-24 text-center">
        <h1 className="text-[26px] tracking-tight">{text[0]}</h1>
        <p className="mt-3 text-[14px] leading-relaxed text-muted">{text[1]}</p>
      </div>
    ),
  }
}

/** Внутренние страницы: без доступа — на главную кабинета */
export async function requireB2b() {
  const g = await b2bGate()
  if (!g.ok) redirect("/")
}
