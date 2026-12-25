import assert from "node:assert/strict"
import { test } from "node:test"

import { emptyCartState } from "../cart-state"

test("корзина: первая загрузка без связи — не «пусто»", () => {
  assert.equal(emptyCartState(false, null), "loading")
  assert.equal(emptyCartState(false, "Нет связи. Попробуйте ещё раз."), "failed")
  assert.equal(emptyCartState(true, null), "empty")
  // Сервер уже подтвердил, что корзина пуста, а сбой был позже (например, при добавлении товара)
  assert.equal(emptyCartState(true, "Этого размера больше нет в наличии"), "empty")
})
