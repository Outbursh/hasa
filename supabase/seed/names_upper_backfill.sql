-- Convert existing Hasa names to UPPERCASE (after migration 0014). Run once in the Supabase SQL editor.
-- Touching the three columns fires the hasa_profiles_names_upper trigger, which trims and uppercases them.
-- Only Hasa profiles; Chainage's public.profiles is not changed. Safe to re-run.
update public.hasa_profiles set first_name = first_name, last_name = last_name, full_name = full_name
 where first_name is distinct from upper(btrim(first_name))
    or last_name is distinct from upper(btrim(last_name))
    or full_name is distinct from upper(btrim(full_name));
