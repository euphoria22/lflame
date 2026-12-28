begin transaction read only;
with b as (select * from product_text_batch where name = 'SEO 1: пробная, 20 товаров' and deleted_at is null order by created_at desc limit 1),
i as (select i.*, p.description as cur, v.source, v.fields, v.before, v.after, v.actor_name,
        (select l.id from product_text_version l where l.product_id = i.product_id order by l.created_at desc, l.id desc limit 1) as last_id
      from product_text_batch_item i join b on b.id = i.batch_id join product p on p.id = i.product_id
      left join product_text_version v on v.id = i.version_id where i.deleted_at is null)
select count(*) as "строк",
  count(*) filter (where status = 'applied') as "опубликовано",
  count(*) filter (where source = 'batch' and actor_name <> '') as "записано в историю",
  count(*) filter (where fields::text = '{description}' and before - 'description' = after - 'description') as "менялось только описание",
  count(*) filter (where before ->> 'description' is not distinct from expected) as "прежний текст сохранён",
  count(*) filter (where status = 'applied' and after ->> 'description' = cur and cur = next and last_id = version_id) as "откат возможен",
  (select count(*) from product_text_version v, b where v.created_at >= b.created_at and v.batch_id is distinct from b.id) as "другие правки текстов с загрузки",
  (select count(*) from pg_trigger where tgname = 'lf_product_text_history' and tgenabled in ('O','A')) as "история включена"
from i;
rollback;
