/**
 * Триггер истории текстов (ТЗ, п. 9.12). История и правка — одна операция базы: не записалась история — не изменился и товар.
 * Так фиксируется любой путь правки: карточка Medusa, массовое редактирование, партия, скрипты.
 * Правки без изменения текстов (цены, фото, флажки, синхронизация) выходят до записи и от истории не зависят.
 * Кто и откуда — из настроек операции lflame.*: их ставит lib/product-texts/write.ts; у карточки и массовой правки имя дописывает lib/product-texts/actor.ts.
 */
export const TRIGGER_NAME = "lf_product_text_history"

export const INSTALL_SQL = [
  `create or replace function lf_product_texts(d text, m jsonb) returns jsonb language sql immutable as $f$
     select jsonb_build_object('description', d) || coalesce((
       select jsonb_object_agg(key, value) from jsonb_each(case when jsonb_typeof(m) = 'object' then m else '{}'::jsonb end)
       where key in ('old_site_specs', 'seo_title', 'seo_description')), '{}'::jsonb)
   $f$;`,
  `create or replace function lf_product_text_history() returns trigger language plpgsql as $f$
   declare
     b jsonb; a jsonb; f text[];
   begin
     a := lf_product_texts(new.description, new.metadata);
     if tg_op = 'UPDATE' then
       b := lf_product_texts(old.description, old.metadata);
       select array_agg(k order by k) into f from (select jsonb_object_keys(a || b) k) x
         where (a -> k) is distinct from (b -> k);
       if f is null then return null; end if;
     else
       select array_agg(k order by k) into f from (select jsonb_object_keys(a) k) x;
     end if;
     insert into product_text_version (id, product_id, before, after, fields, source, actor_id, actor_name, batch_id, restored_from, created_at, updated_at)
     values (
       coalesce(nullif(current_setting('lflame.text_version', true), ''), 'ptv_' || replace(gen_random_uuid()::text, '-', '')),
       new.id, b, a, f,
       coalesce(nullif(current_setting('lflame.text_source', true), ''), case when tg_op = 'INSERT' then 'created' else 'other' end),
       nullif(current_setting('lflame.text_actor', true), ''), nullif(current_setting('lflame.text_actor_name', true), ''),
       nullif(current_setting('lflame.text_batch', true), ''), nullif(current_setting('lflame.text_restored', true), ''),
       clock_timestamp(), clock_timestamp());
     return null;
   end $f$;`,
  `drop trigger if exists ${TRIGGER_NAME} on product;`,
  `create trigger ${TRIGGER_NAME} after insert or update of description, metadata on product for each row execute function lf_product_text_history();`,
]

/** Исходный снимок: нулевая версия у каждого товара, о котором истории ещё нет */
export const SNAPSHOT_SQL = `
  insert into product_text_version (id, product_id, before, after, fields, source, created_at, updated_at)
  select 'ptv_' || replace(gen_random_uuid()::text, '-', ''), p.id, null, t.a, (select array_agg(k order by k) from jsonb_object_keys(t.a) k), 'snapshot', clock_timestamp(), clock_timestamp()
  from product p cross join lateral (select lf_product_texts(p.description, p.metadata) a) t
  where p.deleted_at is null and not exists (select 1 from product_text_version v where v.product_id = p.id)`
