/**
 * Что показать вместо списка, когда товаров в корзине нет. «Пусто» — только если сервер это подтвердил:
 * при сбое первой загрузки корзина неизвестна, и вместо «пусто» предлагаем повторить.
 */
export const emptyCartState = (ready: boolean, error: string | null): "empty" | "failed" | "loading" =>
  ready ? "empty" : error ? "failed" : "loading"
