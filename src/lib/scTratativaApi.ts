// Sucesso do Cliente — fase 4: leitura (RLS do módulo sucesso_cliente) e
// gravação (RPCs com exigir_permissao) das tratativas e das regras.
import { supabase } from './supabase';
import { CHAVE_SC } from './sucessoClienteApi';
import type { RegraTratativa, RespostaResumo, StatusTratativa, TratativaSc } from './scTratativa';

export const CHAVE_TRATATIVAS = [...CHAVE_SC, 'tratativas'] as const;

async function rpc<T = void>(nome: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(nome, args);
  if (error) throw new Error(error.message);
  return data as T;
}

/** Todas as tratativas, com o histórico (são poucas: só notas baixas). */
export async function carregarTratativas(): Promise<TratativaSc[]> {
  const { data, error } = await supabase.from('sc_tratativas')
    .select('*, sc_tratativa_notas(*)')
    .order('aberta_em', { ascending: false })
    .limit(5000);
  if (error) throw new Error(error.message);
  return ((data ?? []) as TratativaSc[]).map(t => ({
    ...t,
    sc_tratativa_notas: [...t.sc_tratativa_notas].sort((a, b) => a.criada_em.localeCompare(b.criada_em)),
  }));
}

export interface RespostaCompleta {
  id: string;
  motivo: string | null;
  respondido_em: string;
  nota_nps: number | null;
  nota_csat: number | null;
  nota_ces: number | null;
  respostas: { id: string; tipo: string; titulo: string; valor: unknown }[];
}

export async function carregarResposta(id: string): Promise<RespostaCompleta | null> {
  const { data, error } = await supabase.from('sc_respostas')
    .select('id, motivo, respondido_em, nota_nps, nota_csat, nota_ces, respostas').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return data as RespostaCompleta | null;
}

/** Respostas de clientes (sem testes), para a última nota na lista de clientes. */
export async function carregarResumoRespostas(): Promise<RespostaResumo[]> {
  const out: RespostaResumo[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await supabase.from('sc_respostas')
      .select('idpessoa_cv, indicador, nota, sentimento, respondido_em')
      .eq('teste', false).order('respondido_em').range(de, de + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as RespostaResumo[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

// ── Configuração e regras ────────────────────────────────────────────────────

export interface ConfigTratativas { automaticas: boolean; neutras: boolean }

export async function carregarConfigTratativas(): Promise<ConfigTratativas> {
  const { data, error } = await supabase.from('sc_config')
    .select('tratativas_automaticas, tratativas_neutras').eq('id', 'default').maybeSingle();
  if (error) throw new Error(error.message);
  return { automaticas: !!data?.tratativas_automaticas, neutras: !!data?.tratativas_neutras };
}

export const salvarConfigTratativas = (c: ConfigTratativas) =>
  rpc('sc_salvar_config_tratativas', { p_automaticas: c.automaticas, p_neutras: c.neutras });

export async function carregarRegras(): Promise<RegraTratativa[]> {
  const { data, error } = await supabase.from('sc_tratativa_regras')
    .select('id, idempreendimento_cv, fase, responsavel, avisar, prazo_horas');
  if (error) throw new Error(error.message);
  return (data ?? []) as RegraTratativa[];
}

export const salvarRegra = (id: string | null, r: Omit<RegraTratativa, 'id'>) =>
  rpc<string>('sc_salvar_regra_tratativa', { p_id: id, p: r });

export const excluirRegra = (id: string) => rpc('sc_excluir_regra_tratativa', { p_id: id });

/** Quem tem acesso ao Sucesso do Cliente; pode_editar = pode ser responsável. */
export interface Responsavel { id: string; nome: string; pode_editar: boolean }

export const carregarResponsaveis = () => rpc<Responsavel[]>('sc_responsaveis_candidatos', {}).then(r => r ?? []);

// ── Ações na tratativa ───────────────────────────────────────────────────────

export const abrirTratativa = (respostaId: string) => rpc<string>('sc_abrir_tratativa', { p_resposta: respostaId });

export const atualizarTratativa = (id: string, p: { status?: StatusTratativa; responsavel?: string | null; prazo?: string; desfecho?: string }) =>
  rpc('sc_atualizar_tratativa', { p_id: id, p });

export const anotarTratativa = (id: string, texto: string) => rpc('sc_anotar_tratativa', { p_id: id, p_texto: texto });
