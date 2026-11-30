"use client"

import { useEffect, useRef, useState } from "react"

/**
 * Ловушка для ботов в формах с email: поле, которого человек не видит (бот его заполняет),
 * и время, когда форма появилась на экране (бот отправляет мгновенно). Проверка — в lib/human-form.ts.
 */
export function useHoneypot() {
  const [hp, setHp] = useState("")
  const ts = useRef(0)
  useEffect(() => { ts.current = Date.now() }, [])
  const field = (
    <input type="text" name="website" value={hp} onChange={(e) => setHp(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true"
      className="pointer-events-none absolute -left-[9999px] h-0 w-0 opacity-0" />
  )
  return { field, extra: () => ({ hp, ts: ts.current }) }
}
