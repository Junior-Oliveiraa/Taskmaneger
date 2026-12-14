// Sucesso do Cliente — jornadas: leitura pelo RLS do módulo; gravação pelas RPCs
// sc_salvar_jornada, sc_ativar_jornada e sc_excluir_jornada (exigir_permissao).
import { supabase } from './supabase';
import { CHAVE_SC } from './sucessoClienteApi';
import type { EtapaJornada, Jornada, RascunhoJornada } from './scJornada';

export const CHAVE_JORNADAS = [...CHAVE_SC, 'jornadas'] as const;

export async function carregarJornadas(): Promise<Jornada[]> {
  const [j, e, t] = await Promise.all([
    supabase.from('sc_jornadas').select('id, nome, ativa, ativada_em').order('nome'),
    supabase.from('sc_jornada_empreendimentos').select('jornada_id, idempreendimento_cv'),
    supabase.from('sc_jornada_etapas').select('jornada_id, pesquisa_id, gatilho, prazo_dias'),
  ]);
  for (const r of [j, e, t]) if (r.error) throw new Error(r.error.message);
  const emps = (e.data ?? []) as { jornada_id: string; idempreendimento_cv: number }[];
  const etapas = (t.data ?? []) as (EtapaJornada & { jornada_id: string })[];
  return ((j.data ?? []) as Omit<Jornada, 'empreendimentos' | 'etapas'>[]).map(x => ({
    ...x,
    empreendimentos: emps.filter(y => y.jornada_id === x.id).map(y => Number(y.idempreendimento_cv)),
    etapas: etapas.filter(y => y.jornada_id === x.id).map(({ pesquisa_id, gatilho, prazo_dias }) => ({ pesquisa_id, gatilho, prazo_dias })),
  }));
}

export async function salvarJornada(r: RascunhoJornada): Promise<string> {
  const { data, error } = await supabase.rpc('sc_salvar_jornada', {
    p_id: r.id, p_nome: r.nome.trim(), p_empreendimentos: r.empreendimentos, p_etapas: r.etapas,
  });
  if (error) throw new Error(error.message);
  return data as string;
}

export async function ativarJornada(id: string, ativa: boolean): Promise<void> {
  const { error } = await supabase.rpc('sc_ativar_jornada', { p_id: id, p_ativa: ativa });
  if (error) throw new Error(error.message);
}

export async function excluirJornada(id: string): Promise<void> {
  const { error } = await supabase.rpc('sc_excluir_jornada', { p_id: id });
  if (error) throw new Error(error.message);
}
