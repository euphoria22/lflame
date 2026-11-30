"use client"

import { useState } from "react"

import type { B2bTeam } from "@/lib/b2b-types"

const field = "h-11 w-full rounded-xl border border-line bg-transparent px-3 text-[14px] outline-none focus:border-foreground"

/** Сотрудники юрлица: входят по коду на свою почту в этот же кабинет. Добавляет и убирает владелец */
export function B2bTeamView({ team }: { team: B2bTeam }) {
  const [members, setMembers] = useState(team.members)
  const [f, setF] = useState({ email: "", name: "" })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const owner = team.me === team.owner.email.toLowerCase()
  const add = async () => {
    setBusy(true); setError(null)
    const r = await fetch("/api/b2b/team", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(f) }).catch(() => null)
    const d = (await r?.json().catch(() => ({}))) as { members?: B2bTeam["members"]; error?: string }
    setBusy(false)
    if (!r?.ok || !d.members) { setError(d.error ?? "Не получилось добавить"); return }
    setMembers(d.members); setF({ email: "", name: "" })
  }
  const remove = async (id: string, email: string) => {
    if (!confirm(`Убрать доступ у ${email}?`)) return
    const r = await fetch(`/api/b2b/team/${id}`, { method: "DELETE" }).catch(() => null)
    const d = (await r?.json().catch(() => ({}))) as { members?: B2bTeam["members"] }
    if (d.members) setMembers(d.members)
  }
  return (
    <div className="mx-auto max-w-[760px] px-4 pb-24 pt-6 md:px-6">
      <h1 className="text-[24px] tracking-tight">Команда</h1>
      <p className="mt-1 text-[13px] text-muted">Сотрудники входят по коду на свою почту и работают в этом же кабинете: каталог, заявки, дроп-заказы, расчёты.</p>
      <div className="mt-6 divide-y divide-line rounded-2xl border border-line">
        <div className="flex items-center justify-between gap-3 px-4 py-3 text-[14px]">
          <span>{team.owner.name} <span className="text-muted">· {team.owner.email}</span></span>
          <span className="text-[12px] text-muted">владелец</span>
        </div>
        {members.map((m) => (
          <div key={m.id} className="flex items-center justify-between gap-3 px-4 py-3 text-[14px]">
            <span>{m.name ?? "Сотрудник"} <span className="text-muted">· {m.email}</span></span>
            {owner && <button type="button" onClick={() => remove(m.id, m.email)} className="text-[12px] text-muted underline underline-offset-4 hover:text-foreground">Убрать</button>}
          </div>
        ))}
      </div>
      {owner ? (
        <div className="mt-6">
          <p className="text-[14px]">Добавить сотрудника</p>
          <div className="mt-2 grid gap-2 md:grid-cols-[1fr_1fr_auto]">
            <input value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="Почта" inputMode="email" className={field} />
            <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Имя — необязательно" className={field} />
            <button type="button" disabled={busy || !f.email} onClick={add} className="h-11 rounded-full bg-foreground px-6 text-[14px] text-background disabled:opacity-40">Добавить</button>
          </div>
          {error && <p className="mt-2 text-[13px] text-sale">{error}</p>}
          <p className="mt-2 text-[12px] text-muted">Сотруднику придёт письмо со ссылкой на кабинет.</p>
        </div>
      ) : (
        <p className="mt-6 text-[13px] text-muted">Добавлять и убирать сотрудников может владелец кабинета.</p>
      )}
    </div>
  )
}
