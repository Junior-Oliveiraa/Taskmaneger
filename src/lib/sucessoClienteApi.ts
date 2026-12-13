// Sucesso do Cliente — leitura e gravação no Supabase. A leitura obedece ao RLS
// (módulo sucesso_cliente); toda gravação passa por RPC com exigir_permissao.
import { supabase } from './supabase';
import type { EmpreendimentoSc, PessoaSc, ReservaSc, VinculoSc } from './sucessoCliente';

/** Prefixo das chaves do React Query desta seção (invalidar tudo de uma vez). */
export const CHAVE_SC = ['sucesso-cliente'] as const;

const COLUNAS_PESSOA =
  'idpessoa_cv, nome, tipo_pessoa, documento_final, email_cv, celular_cv, telefone_cv, email_manual, celular_manual, ' +
  'canal_preferido, bloqueado, bloqueio_motivo, descadastrado_em, atualizado_cv_em';
const COLUNAS_RESERVA =
  'idreserva_cv, idempreendimento_cv, empreendimento, etapa, bloco, idunidade_cv, unidade, idcliente_cv, situacao, ' +
  'data_venda, data_contrato, data_cancelamento, distrato, data_distrato, ativo_cv, data_vistoria, data_chaves';
const COLUNAS_VINCULO = 'idreserva_cv, idpessoa_cv, papel, tipo_associacao, ativo_cv, recebe_pesquisa';

/** Lê a tabela inteira em páginas de 1000 (limite do PostgREST). */
async function tudo<T>(tabela: string, colunas: string, ordem: string): Promise<T[]> {
  const out: T[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await supabase.from(tabela).select(colunas).order(ordem).range(de, de + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export interface BaseSc {
  pessoas: PessoaSc[];
  reservas: ReservaSc[];
  vinculos: VinculoSc[];
}

export async function carregarBase(): Promise<BaseSc> {
  const [pessoas, reservas, vinculos] = await Promise.all([
    tudo<PessoaSc>('sc_pessoas', COLUNAS_PESSOA, 'idpessoa_cv'),
    tudo<ReservaSc>('sc_reservas', COLUNAS_RESERVA, 'idreserva_cv'),
    tudo<VinculoSc>('sc_reserva_pessoas', COLUNAS_VINCULO, 'idreserva_cv'),
  ]);
  return { pessoas, reservas, vinculos };
}

export interface EmpreendimentoLinha extends EmpreendimentoSc {
  projeto: string | null;
  /** Empreendimento de terceiros no Orbit (mantém o nome do CV nas listas). */
  terceiros: boolean;
}

export async function carregarEmpreendimentos(): Promise<EmpreendimentoLinha[]> {
  const { data, error } = await supabase
    .from('sc_empreendimentos')
    .select('idempreendimento_cv, nome, project_id, data_prevista_entrega, projects(name, terceiros)')
    .order('nome');
  if (error) throw new Error(error.message);
  return (data ?? []).map((e: any) => ({
    idempreendimento_cv: e.idempreendimento_cv,
    nome: e.nome,
    project_id: e.project_id,
    data_prevista_entrega: e.data_prevista_entrega,
    projeto: e.projects?.name ?? null,
    terceiros: !!e.projects?.terceiros,
  }));
}

export interface PendenciaSc {
  id: string;
  tipo: 'data_vistoria' | 'data_chaves';
  idreserva_cv: number;
  aberta_em: string;
}

export async function carregarPendencias(): Promise<PendenciaSc[]> {
  const { data, error } = await supabase
    .from('sc_pendencias')
    .select('id, tipo, idreserva_cv, aberta_em')
    .eq('status', 'aberta')
    .order('aberta_em');
  if (error) throw new Error(error.message);
  return (data ?? []) as PendenciaSc[];
}

export interface SyncSc {
  iniciado_em: string | null;
  concluido_em: string | null;
  status: 'em_andamento' | 'ok' | 'erro' | null;
  erro: string | null;
  origem: 'manual' | 'agendada' | 'venda' | null;
  pendente_desde: string | null;
  estatisticas: Record<string, number> | null;
}

export async function carregarSync(): Promise<SyncSc | null> {
  const { data, error } = await supabase
    .from('sc_sync').select('iniciado_em, concluido_em, status, erro, origem, estatisticas, pendente_desde').eq('id', 'default').maybeSingle();
  if (error) throw new Error(error.message);
  return data as SyncSc | null;
}

export interface UsuarioCandidato { id: string; nome: string }

export async function carregarAvisos(): Promise<{ selecionados: string[]; usuarios: UsuarioCandidato[] }> {
  const [cfg, usuarios] = await Promise.all([
    supabase.from('sc_config').select('pendencias_avisar').eq('id', 'default').maybeSingle(),
    supabase.rpc('sc_usuarios_candidatos'),
  ]);
  if (cfg.error) throw new Error(cfg.error.message);
  if (usuarios.error) throw new Error(usuarios.error.message);
  return { selecionados: (cfg.data?.pendencias_avisar ?? []) as string[], usuarios: (usuarios.data ?? []) as UsuarioCandidato[] };
}

export interface AlteracaoSc {
  id: number;
  em: string;
  usuario: string | null;
  tabela: string;
  registro: string;
  acao: string;
  antes: Record<string, unknown> | null;
  depois: Record<string, unknown> | null;
}

/** Alterações feitas no Orbit sobre um cliente e as unidades dele. */
export async function carregarAlteracoes(idpessoa: number, idsReserva: number[]): Promise<AlteracaoSc[]> {
  const registros = [
    `and(tabela.eq.sc_pessoas,registro.eq.${idpessoa})`,
    ...idsReserva.map(r => `and(tabela.eq.sc_reservas,registro.eq.${r})`),
    ...idsReserva.map(r => `and(tabela.eq.sc_reserva_pessoas,registro.eq.${r}/${idpessoa})`),
  ];
  const { data, error } = await supabase
    .from('sc_auditoria')
    .select('id, em, usuario_id, tabela, registro, acao, antes, depois')
    .or(registros.join(','))
    .order('em', { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  const ids = [...new Set((data ?? []).map((a: any) => a.usuario_id).filter(Boolean))];
  const nomes = new Map<string, string>();
  if (ids.length) {
    const { data: us } = await supabase.from('users_profile').select('id, name, email').in('id', ids);
    (us ?? []).forEach((u: any) => nomes.set(u.id, u.name || u.email));
  }
  return (data ?? []).map((a: any) => ({ ...a, usuario: a.usuario_id ? nomes.get(a.usuario_id) ?? 'Usuário removido' : null }));
}

async function rpc(nome: string, args: Record<string, unknown>) {
  const { error } = await supabase.rpc(nome, args);
  if (error) throw new Error(error.message);
}

export const salvarContato = (idpessoa: number, c: {
  email: string; celular: string; canal: 'whatsapp' | 'email' | null; bloqueado: boolean; motivo: string;
}) => rpc('sc_salvar_contato', {
  p_idpessoa: idpessoa, p_email: c.email, p_celular: c.celular, p_canal: c.canal, p_bloqueado: c.bloqueado, p_motivo: c.motivo,
});

export const definirRecebe = (idreserva: number, idpessoa: number, recebe: boolean) =>
  rpc('sc_definir_recebe', { p_idreserva: idreserva, p_idpessoa: idpessoa, p_recebe: recebe });

export const salvarDatas = (idreserva: number, vistoria: string | null, chaves: string | null) =>
  rpc('sc_salvar_datas', { p_idreserva: idreserva, p_vistoria: vistoria, p_chaves: chaves });

export const salvarPrevisao = (idempreendimento: number, data: string | null) =>
  rpc('sc_salvar_previsao', { p_idempreendimento: idempreendimento, p_data: data });

export const salvarAvisos = (usuarios: string[]) => rpc('sc_salvar_avisos', { p_usuarios: usuarios });

/** "Sincronizar agora": chama a edge function com o login do usuário. */
export async function sincronizarAgora(): Promise<{ aviso: string }> {
  const { data: s } = await supabase.auth.getSession();
  const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/sc-cvcrm-sync`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
      Authorization: `Bearer ${s.session?.access_token ?? import.meta.env.VITE_SUPABASE_ANON_KEY}`,
    },
  });
  const body = await res.json().catch(() => ({}));
  if (body?.ignorado) return { aviso: body.motivo };
  if (!res.ok || body?.ok === false) throw new Error(body?.erro || `A sincronização falhou (erro ${res.status}).`);
  return { aviso: 'Sincronização concluída.' };
}
