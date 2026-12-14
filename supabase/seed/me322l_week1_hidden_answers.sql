-- ME 322L Week 1 "Lab activity and Test Yourself": turn the 7 answer boxes (callouts w1b101–w1b107) into hidden-answer
-- blocks ("Show answer to 1" … "Show answer to 7") so students see an answer only when they tap it. Earl, 2026-12-14.
-- Needs the app with the `reveal` block (branch lesson-practice-reveal) deployed first; older app code shows nothing for it.
-- Text is kept exactly; only type/label change. Safe to re-run (blocks already converted are left alone).
-- Undo: the same update with type 'callout', tone 'note' and no label.
update public.hasa_lessons l
   set blocks = (
     select jsonb_agg(
              case when b->>'type' = 'callout' and b->>'id' between 'w1b101' and 'w1b107'
                   then jsonb_build_object('id', b->>'id', 'type', 'reveal',
                                           'label', 'Show answer to ' || (right(b->>'id', 3)::int - 100), 'md', b->>'md')
                   else b end
              order by ord)
       from jsonb_array_elements(l.blocks) with ordinality as e(b, ord))
 where l.id = '6aa662ef-72d1-417e-8e6f-3c19b2447348'
   and l.title = 'Lab activity and Test Yourself'
   and exists (select 1 from jsonb_array_elements(l.blocks) b where b->>'type' = 'callout' and b->>'id' = 'w1b101');
