# Предупреждения Google о товарах продавца (26.12.2026)

Ветка `fix/google-merchant-ld`. В main не слито, на сайте не менялось.

## Первоисточники

[Разметка продавца](https://developers.google.com/search/docs/appearance/structured-data/merchant-listing), [варианты товара](https://developers.google.com/search/docs/appearance/structured-data/product-variants), [справочник категорий](https://www.google.com/basepages/producttype/taxonomy-with-ids.en-US.txt) (версия 2021-09-21), [schema.org](https://schema.org/ReturnFeesCustomerResponsibility).

| Поле | Что сказано | Решение |
|---|---|---|
| `returnFees` | `ReturnShippingFees` — плату берёт магазин, нужна ненулевая сумма. `ReturnFeesCustomerResponsibility` — покупатель сам организует и оплачивает возврат, сумму не указывать | Второе: так написано на `/returns` |
| `handlingTime` | Время от заказа до передачи перевозчику, рекомендуемое поле. По schema.org — рабочие дни | 0–1 день, только у `InStock` |
| `category` | Текст и `CategoryCode` разрешены, можно вместе | Код у товара, раздел у группы. Предупреждение на тексте — наблюдение из теста, запрета в правилах нет |
| `shippingRate` | Нужна `value` или `maxValue`; 0 — бесплатно. Без цены товар не получает показ условий доставки | Ноль от порога, ниже — без суммы |

## Весь каталог, снимок 26.12.2026 11:29 UTC

1 013 товаров, 4 037 предложений: 1 741 `InStock`, 124 `PreOrder`, 2 172 `OutOfStock`; 590 карточек со смешанными статусами. Старый код воспроизвёл живую разметку всех 1 013 товаров без отличий, новый запущен на тех же данных. На снимке 25.12 результат тот же.

| Предупреждение | До | После | Почему осталось |
|---|---|---|---|
| Сумма платы за возврат | 4 037 | 0 | — |
| Срок подготовки | 4 037 | 2 296 | 2 172 распродано, 124 предзаказа: отправка за 0–1 день для них неправда |
| Категория | 4 037 | 53 | Одиночные сумки, клатч, картхолдер и очки: тип по названию неоднозначен |
| Стоимость доставки | 3 709 | 3 709 | Цена ниже порога 20 000 ₽, тариф зависит от адреса и посылки |

Предупреждения посчитаны локально по правилам Google, не его валидатором. Кроме `returnFees`, `handlingTime` и `category`, в разметке не изменилось ничего: цены, статусы, даты, артикулы, ссылки, доставка — 0 отличий. Код выгрузок не менялся.

Порог, отключённая бесплатная доставка, предзаказ, распроданное, смешанные размеры и одиночный товар — тесты `product-ld.test.ts`.

## Стоимость доставки

Достоверной ставки или верхней границы нет. Сайт запрашивает цену у СДЭК для города и посылки и прибавляет наценку из настроек; предела нет ни в коде, ни на `/delivery`. Регионы внутри страны Google поддерживает только для США, Австралии, Канады и Японии, поэтому одна сумма означала бы всю Россию. Честно закрыть предупреждение можно, только если магазин введёт единый тариф или гарантированный максимум.

## Товары без кода (55)

47 сумок, 3 сумки-рюкзака, клатч, картхолдер, очки; ещё набор футболок и олимпийка — группы, раздел указан у группы. Сумкам мог бы подойти код 3032 (Handbags), но среди них репортёрские, шоперы и мужские модели — решает владелец.

- Картхолдер Diesel Black
- Клатч Calvin Klein Monologo Zip Pouch Black
- Набор футболок Calvin Klein Cotton Classics 3-Pack Grey Heather Multi
- Очки AVAVAV Panda Black
- Олимпийка Calvin Klein Tech Knit Track Black
- Сумка Calvin Klein All Day Saddle Black
- Сумка Calvin Klein Cargo Reporter Bag Black
- Сумка Calvin Klein Drawstring Crossbody Bag Black
- Сумка Calvin Klein Drawstring Crossbody Bag Sky Gray
- Сумка Calvin Klein Drawstring Crossbody Bag Wind Chime
- Сумка Calvin Klein Drawstring Tote Bag Black
- Сумка Calvin Klein Emblem Logo Slim Reporter Bag
- Сумка Calvin Klein Jeans Monologo Black
- Сумка Calvin Klein Jeans Ring Black
- Сумка Calvin Klein Knotted Shoulder Bag Black
- Сумка Calvin Klein Knotted Shoulder Bag Crockery
- Сумка Calvin Klein Matte Nylon Reporter Bag Decadent Chocolate
- Сумка Calvin Klein Nylon Reporter Bag Black
- Сумка Calvin Klein Pebbled Reporter Bag Black
- Сумка Calvin Klein Sherpa Shoulder Bag Black
- Сумка Calvin Klein Slim Reporter Bag Black
- Сумка Calvin Klein Sport Essentials Black
- Сумка Calvin Klein Structured Reporter Bag Granite Gray
- Сумка Calvin Klein Ultralight Shoulder Bag Black
- Сумка Carhartt WIP Essential Handbag Black
- Сумка Carhartt WIP Essential Handbag Camo Duck Desert
- Сумка Carhartt WIP Essentials Bag Small Office Green
- Сумка Carhartt WIP Essentials Bag Small Highland
- Сумка Carhartt WIP Essentials Bag Small Peanut
- Сумка Carhartt WIP Essentials Bag Small Shale
- Сумка Carhartt WIP Kickflip Shoulder Bag Black
- Сумка Carhartt WIP Richmond Shoulder Bag Black
- Сумка Diesel RAVE CROSSBODY Black
- Сумка Misbhv Hobo Bag Black
- Сумка MISBHV Hobo Suede Bag Brown
- Сумка Misbhv Jacquard Monogram Shoulder Bag Mini Multicolor
- Сумка MISBHV Jacquard Monogram Shoulder Bag Small
- Сумка MISBHV Jacquard Monogram Shoulder Bag Small Black
- Сумка MISBHV London Bag Black
- Сумка MISBHV London Bag Black & White Trim
- Сумка MISBHV London Mini Bag Black
- Сумка MISBHV London Mini Bag Black & White Trim
- Сумка Misbhv Nylon Monogram Shoulder Bag Mini Black
- Сумка-рюкзак C.P. Company Plain Paper Touch Beige
- Сумка-рюкзак C.P. Company Plain Paper Touch Brown
- Сумка-рюкзак C.P. Company x Palace Nylon B Black
- Сумка Stone Island 9200014 COATED NYLON METAL IN ECONYL Black
- Сумка Stone Island 9200015 COATED NYLON METAL IN ECONYL®
- Сумка Ugg X Telfar Large Suede Baby Blue
- Сумка Ugg X Telfar Medium Crinkle Taxi
- Сумка Ugg X Telfar Medium Crinkle White
- Сумка Ugg X Telfar Small Crinkle Spicy Pumpkin
- Сумка Ugg X Telfar Small Crinkle Taxi
- Сумка Ugg X Telfar Small Crinkle White
- Сумка Ugg X Telfar Small Fleece
