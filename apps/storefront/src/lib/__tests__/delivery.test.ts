import assert from "node:assert/strict"
import { test } from "node:test"

import { validateCheckout } from "../checkout"
import { checkDelivery, validateDelivery } from "../delivery"

test("доставка: ошибка указывает на поле, которое надо исправить", () => {
  const field = (d: Parameters<typeof checkDelivery>[0]) => checkDelivery(d)?.field ?? null
  assert.equal(field(undefined), "kind")
  assert.equal(field({ kind: "pickup" }), null)
  assert.equal(field({ kind: "omsk-courier", address: " " }), "address")
  assert.equal(field({ kind: "cdek-pvz" }), "city")
  assert.equal(field({ kind: "cdek-pvz", city: "Омск", city_code: 1 }), "pvz")
  assert.equal(field({ kind: "cdek-pvz", city: "Омск", city_code: 1, pvz_code: "OMS1" }), null)
  assert.equal(field({ kind: "cdek-door", city: "Омск", city_code: 1 }), "address")
  // Почта: сначала город — без него полей адреса и индекса ещё нет на странице
  assert.equal(field({ kind: "pochta" }), "city")
  assert.equal(field({ kind: "pochta", city: "Омск" }), "address")
  assert.equal(field({ kind: "pochta", city: "Омск", address: "Ленина, 1", postal_code: "644" }), "postal_code")
  assert.equal(validateDelivery({ kind: "pochta", city: "Омск", address: "Ленина, 1", postal_code: "644000" }), null)
})

test("контакты: пустое поле и поле с ошибкой объясняются по-разному", () => {
  const ok = { first_name: "Анна", last_name: "Тест", phone: "+7 (913) 000-00-00", email: "a@example.com", consent: true }
  assert.deepEqual(validateCheckout(ok), {})
  assert.deepEqual(Object.keys(validateCheckout({})), ["first_name", "last_name", "phone", "email", "consent"])
  assert.match(validateCheckout({ ...ok, phone: "+7 (913) 00" }).phone, /10 цифр/)
  assert.match(validateCheckout({ ...ok, email: "anna@mail" }).email, /name@mail\.ru/)
})
