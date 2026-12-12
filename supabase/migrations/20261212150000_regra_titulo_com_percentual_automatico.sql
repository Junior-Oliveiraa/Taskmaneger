-- O título de toda regra de cálculo mostra o percentual usado, e isso passa a
-- ser automático: ao gravar a regra, qualquer "(x%)" digitado no fim do título
-- é removido e o percentual atual é acrescentado. Mudou o percentual (inclusive
-- pelo vínculo entre versões), o título acompanha. O Valor do m² (título com
-- m²/m2/metro) e regras de 100% não levam sufixo.
create or replace function public.regra_titulo_com_percentual()
returns trigger
language plpgsql
as $$
declare
  v_base text;
  v_pct text;
begin
  v_base := btrim(regexp_replace(NEW.titulo, '\s*\(\s*[0-9]+([.,][0-9]+)?\s*%\s*\)\s*$', ''));
  v_base := regexp_replace(v_base, '^([0-9]+)([A-Za-zÀ-ÿ])', '\1 \2');
  if v_base = '' then
    v_base := btrim(NEW.titulo);
  end if;

  if NEW.percentual is not null and NEW.percentual <> 100
     and v_base !~* '(m²|m2\M|metro)' then
    v_pct := replace(trim_scale(round(NEW.percentual, 2))::text, '.', ',');
    NEW.titulo := v_base || ' (' || v_pct || '%)';
  else
    NEW.titulo := v_base;
  end if;
  return NEW;
end;
$$;

drop trigger if exists regra_titulo_com_percentual on public.sienge_calculo_regras;
create trigger regra_titulo_com_percentual
  before insert or update of titulo, percentual on public.sienge_calculo_regras
  for each row execute function public.regra_titulo_com_percentual();

-- Regras existentes: reescreve o título uma vez.
update public.sienge_calculo_regras set titulo = titulo;
