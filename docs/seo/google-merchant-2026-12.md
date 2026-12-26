# Предупреждения Google о товарах продавца (26.12.2026)

Слито в main 26.12.2026 (`61def74`), не выложено. Владелец проверил четыре образца в Google Rich Results Test: 9 предложений действительны, предупреждения совпали с прогнозом. Коды сумок — отдельная ветка `feat/google-category-bags`.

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

## Разбор 55 товаров без кода

Каждый товар проверен по карточке (тип, «Для кого», детали) и двум фото. Код получили 23, предупреждений о категории станет 30 вместо 53. У остальных 958 товаров код не изменился.

### Код назначен

- **3032, Handbags — 20:** Сумка Calvin Klein All Day Saddle Black; Сумка Calvin Klein Drawstring Crossbody Bag Black; Сумка Calvin Klein Drawstring Crossbody Bag Sky Gray; Сумка Calvin Klein Drawstring Crossbody Bag Wind Chime; Сумка Calvin Klein Knotted Shoulder Bag Black; Сумка Calvin Klein Knotted Shoulder Bag Crockery; Сумка Calvin Klein Sherpa Shoulder Bag Black; Сумка Calvin Klein Ultralight Shoulder Bag Black; Сумка Carhartt WIP Essential Handbag Black; Сумка Carhartt WIP Essential Handbag Camo Duck Desert; Сумка Misbhv Hobo Bag Black; Сумка MISBHV Hobo Suede Bag Brown; Сумка Misbhv Jacquard Monogram Shoulder Bag Mini Multicolor; Сумка MISBHV Jacquard Monogram Shoulder Bag Small; Сумка MISBHV Jacquard Monogram Shoulder Bag Small Black; Сумка MISBHV London Bag Black; Сумка MISBHV London Bag Black & White Trim; Сумка MISBHV London Mini Bag Black; Сумка MISBHV London Mini Bag Black & White Trim; Сумка Misbhv Nylon Monogram Shoulder Bag Mini Black.
- **2668, Wallets & Money Clips:** Картхолдер Diesel Black — «для карт и наличных», не визитница (6169).
- **178, Sunglasses:** Очки AVAVAV Panda Black — в описании «солнцезащитные».
- **104, Fanny Packs:** Сумка Stone Island 9200014 COATED NYLON METAL IN ECONYL Black — в описании «поясная сумка».

Из 20 сумок с кодом 3032: Calvin Klein — 8, MISBHV — 10, Carhartt WIP — 2.

Правило сверяет название модели целиком, после него допускает только слова расцветки. Новая расцветка код получит, новая модель или бренд — нет: «Картхолдер Другой Бренд» и «Сумка MISBHV London Backpack Black» остаются без кода. Незнакомое название цвета тоже остаётся без кода, пока его не добавят в список.

Google Rich Results Test проверял образцы до этой ветки: сумка была с текстовой категорией. Коды этой ветки в Google не проверялись.

### Оставлены без кода

| Группа | Товаров | Почему |
|---|---:|---|
| UGG × Telfar и Calvin Klein Drawstring Tote | 8 | В карточках «шопер» и «тоут»: подходят и 3032 (Handbags), и 5608 (Shopping Totes) |
| Репортёрские и компактные через плечо: Calvin Klein, Carhartt WIP, Diesel, Stone Island 9200015 | 18 | 3032 или 106 (Messenger Bags): отдельного кода для небольшой сумки через плечо в справочнике нет |
| Сумки-рюкзаки C.P. Company | 3 | Носят и как сумку, и как рюкзак (100) |
| Клатч Calvin Klein | 1 | 35 × 26 см, для документов и планшета: клатч или папка |
| Набор футболок и олимпийка Calvin Klein | 2 | 212 или 2745 (Undershirts); 212 или 5598. Это группы, предупреждения у них нет |
