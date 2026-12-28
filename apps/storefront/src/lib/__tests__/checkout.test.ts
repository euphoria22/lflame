import assert from "node:assert/strict"
import { test } from "node:test"

import { availablePayments, stockVerdict } from "../checkout"

const cart = ["v1", "v2"]
const yes = { ok: true, short: [], checked: cart }

test("наличие: к оплате — только если проверены все позиции", () => {
  assert.equal(stockVerdict(yes, cart), "ok")
  assert.equal(stockVerdict({ ...yes, checked: ["v1"] }, cart), "unknown")
  // Корзина без товаров: проверять нечего — это не «всё есть»
  assert.equal(stockVerdict({ ...yes, checked: [] }, []), "unknown")
})

test("наличие: сбой или пустой ответ — не «в наличии»", () => {
  for (const answer of [null, undefined, {}, { ok: true }, { ok: true, short: [] }, { ok: false, short: [], checked: cart }]) {
    assert.equal(stockVerdict(answer, cart), "unknown", JSON.stringify(answer))
  }
})

test("наличие: чего-то не хватает", () => {
  assert.equal(stockVerdict({ ok: false, short: [{ title: "Худи", size: "M", available: 0 }], checked: cart }, cart), "short")
})

const shop = { online_payment: true, split_payment: true, manual_payment: false, cod_methods: ["pickup"] }

test("оплата: настройки не загрузились — ни одного способа, даже ручного", () => {
  assert.deepEqual(availablePayments(null, "pickup"), [])
})

test("оплата: только включённое, при получении — только для своей доставки", () => {
  assert.deepEqual(availablePayments(shop, "pickup"), ["tbank", "split", "cod"])
  assert.deepEqual(availablePayments(shop, "cdek-pvz"), ["tbank", "split"])
  assert.deepEqual(availablePayments({ online_payment: false, manual_payment: true, cod_methods: [] }, "pickup"), ["manual"])
})
