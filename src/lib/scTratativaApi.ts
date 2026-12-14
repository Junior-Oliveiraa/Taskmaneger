// Sucesso do Cliente — fase 4: leitura (RLS do módulo sucesso_cliente) e
// gravação (RPCs com exigir_permissao) das tratativas e das regras.
import { supabase } from './supabase';
import { CHAVE_SC } from './sucessoClienteApi';
import type {
  AnexoTratativa, CanalContato, ContatoTratativa, ItemCatalogo, Prioridade, RegraTratativa, RespostaResumo, StatusTratativa, TratativaSc,
} from './scTratativa';

export const CHAVE_TRATATIVAS = [...CHAVE_SC, 'tratativas'] as const;

async function rpc<T = void>(nome: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(nome, args);
  if (error) throw new Error(error.message);
  return data as T;
}

/** Todas as tratativas, com o histórico (são poucas: só notas baixas). */
export async function carregarTratativas(): Promise<TratativaSc[]> {
  const { data, error } = await supabase.from('sc_tratativas')
    .select('*, sc_tratativa_notas(*), sc_respostas(motivo)')
    .order('aberta_em', { ascending: false })
    .limit(5000);
  if (error) throw new Error(error.message);
  // O comentário do cliente vem da resposta que originou a tratativa (usado no card do quadro).
  type Linha = TratativaSc & { sc_respostas?: { motivo: string | null } | null };
  return ((data ?? []) as Linha[]).map(({ sc_respostas, ...t }) => ({
    ...t,
    comentario: sc_respostas?.motivo?.trim() || null,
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
      .select('id, idpessoa_cv, idreserva_cv, indicador, nota, sentimento, respondido_em')
      .eq('teste', false).order('respondido_em').range(de, de + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as RespostaResumo[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

// ── Configuração e regras ────────────────────────────────────────────────────

export interface ConfigTratativas {
  automaticas: boolean;
  neutras: boolean;
  /** Antecedência do aviso de vencimento, em horas (nulo = desligado). */
  avisoHoras: number | null;
  escalarGestor: boolean;
  gestores: string[];
}

export async function carregarConfigTratativas(): Promise<ConfigTratativas> {
  const { data, error } = await supabase.from('sc_config')
    .select('tratativas_automaticas, tratativas_neutras, aviso_vencimento_horas, escalar_gestor, gestores').eq('id', 'default').maybeSingle();
  if (error) throw new Error(error.message);
  return {
    automaticas: !!data?.tratativas_automaticas, neutras: !!data?.tratativas_neutras,
    avisoHoras: data?.aviso_vencimento_horas ?? null, escalarGestor: !!data?.escalar_gestor, gestores: (data?.gestores ?? []) as string[],
  };
}

export const salvarConfigTratativas = (c: Pick<ConfigTratativas, 'automaticas' | 'neutras'>) =>
  rpc('sc_salvar_config_tratativas', { p_automaticas: c.automaticas, p_neutras: c.neutras });

export const salvarAvisosTratativas = (c: Pick<ConfigTratativas, 'avisoHoras' | 'escalarGestor' | 'gestores'>) =>
  rpc('sc_salvar_avisos_tratativas', { p_horas: c.avisoHoras, p_escalar: c.escalarGestor, p_gestores: c.gestores });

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

export interface AlteracaoTratativa {
  status?: StatusTratativa;
  responsavel?: string | null;
  prazo?: string;
  categoria_id?: string | null;
  subcategoria_id?: string | null;
  setor_id?: string | null;
  prioridade?: Prioridade;
  causa?: string | null;
  solucao?: string | null;
}

export const atualizarTratativa = (id: string, p: AlteracaoTratativa) =>
  rpc('sc_atualizar_tratativa', { p_id: id, p });

/** Reabre uma tratativa resolvida (motivo obrigatório; prazo opcional, senão o da regra). */
export const reabrirTratativa = (id: string, motivo: string, prazo?: string) =>
  rpc('sc_reabrir_tratativa', { p_id: id, p_motivo: motivo, p_prazo: prazo ?? null });

// ── Catálogo, contatos e anexos ──────────────────────────────────────────────

export const CHAVE_CATALOGO = [...CHAVE_SC, 'tratativa-catalogo'] as const;

export async function carregarCatalogo(): Promise<ItemCatalogo[]> {
  const { data, error } = await supabase.from('sc_catalogo').select('id, tipo, nome, pai_id, ativa, ordem');
  if (error) throw new Error(error.message);
  return (data ?? []) as ItemCatalogo[];
}

export const salvarCatalogo = (id: string | null, p: { tipo: ItemCatalogo['tipo']; nome: string; pai_id?: string | null; ativa?: boolean; ordem?: number }) =>
  rpc<string>('sc_salvar_catalogo', { p_id: id, p });

export const excluirCatalogo = (id: string) => rpc('sc_excluir_catalogo', { p_id: id });

export async function carregarContatos(tratativaId: string): Promise<ContatoTratativa[]> {
  const { data, error } = await supabase.from('sc_tratativa_contatos')
    .select('*').eq('tratativa_id', tratativaId).order('em', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as ContatoTratativa[];
}

export const registrarContato = (tratativaId: string, p: { canal: CanalContato; em: string; resumo: string; combinado?: string; combinado_ate?: string | null }) =>
  rpc<string>('sc_registrar_contato', { p_tratativa: tratativaId, p });

export const excluirContato = (id: string) => rpc('sc_excluir_contato', { p_id: id });

export const TIPOS_ANEXO = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
export const TAMANHO_MAX_ANEXO = 10 * 1024 * 1024;

export async function carregarAnexos(tratativaId: string): Promise<AnexoTratativa[]> {
  const { data, error } = await supabase.from('sc_tratativa_anexos')
    .select('*').eq('tratativa_id', tratativaId).order('criado_em', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as AnexoTratativa[];
}

/** Envia o arquivo ao bucket privado sc-anexos e registra. Se o registro falhar, o arquivo é apagado. */
export async function enviarAnexo(tratativaId: string, arquivo: File): Promise<void> {
  if (!TIPOS_ANEXO.includes(arquivo.type)) throw new Error('Só PDF, JPG, PNG ou WebP.');
  if (arquivo.size > TAMANHO_MAX_ANEXO) throw new Error('O arquivo passa de 10 MB.');
  const limpo = arquivo.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-80);
  const caminho = `${tratativaId}/${crypto.randomUUID()}-${limpo}`;
  const up = await supabase.storage.from('sc-anexos').upload(caminho, arquivo, { contentType: arquivo.type, upsert: false });
  if (up.error) throw new Error(up.error.message);
  try {
    await rpc('sc_registrar_anexo', { p_tratativa: tratativaId, p_nome: arquivo.name, p_caminho: caminho, p_tamanho: arquivo.size, p_tipo: arquivo.type });
  } catch (e) {
    await supabase.storage.from('sc-anexos').remove([caminho]);
    throw e;
  }
}

/** Link temporário (5 min) para abrir o anexo. */
export async function linkDoAnexo(caminho: string): Promise<string> {
  const { data, error } = await supabase.storage.from('sc-anexos').createSignedUrl(caminho, 300);
  if (error || !data) throw new Error(error?.message ?? 'Não foi possível abrir o anexo.');
  return data.signedUrl;
}

export async function excluirAnexo(id: string): Promise<void> {
  const caminho = await rpc<string>('sc_excluir_anexo', { p_id: id });
  await supabase.storage.from('sc-anexos').remove([caminho]);
}

export const anotarTratativa = (id: string, texto: string) => rpc('sc_anotar_tratativa', { p_id: id, p_texto: texto });
