// Sucesso do Cliente — pesquisas e envios no Orbit (fases 2 e 3): leitura pelo RLS
// do módulo; gravação pelas RPCs sc_* (exigir_permissao) e pela edge function
// sc-enviar (e-mail de teste e envio manual).
import { supabase } from './supabase';
import { CHAVE_SC } from './sucessoClienteApi';
import type { AcaoPromotor, Canal, ConteudoPesquisa, Escala, Gatilho, MensagensEmail, Pergunta, Sentimento, VisualPesquisa } from './scPesquisa';

export const CHAVE_PESQUISAS = [...CHAVE_SC, 'pesquisas'] as const;

export interface VersaoSc {
  id: string;
  pesquisa_id: string;
  numero: number;
  perguntas: Pergunta[];
  visual: VisualPesquisa;
  acao_promotor: AcaoPromotor;
  mensagens: MensagensEmail;
  criada_em: string;
  criada_por: string | null;
  editada_em: string | null;
  editada_por: string | null;
}

export interface PesquisaSc {
  id: string;
  chave: string | null;
  nome: string;
  indicador: Escala;
  escalas: Escala[];
  gatilho: Gatilho;
  prazo_dias: number | null;
  empreendimentos: number[] | null;
  canal: Canal;
  ativa: boolean;
  ativada_em: string | null;
  versao_atual: string;
  ordem: number;
  updated_at: string;
  /** Versão atual. */
  versao: VersaoSc;
  versoes: VersaoSc[];
}

export async function carregarPesquisas(): Promise<PesquisaSc[]> {
  const [p, v] = await Promise.all([
    supabase.from('sc_pesquisas').select('*').order('ordem'),
    supabase.from('sc_pesquisa_versoes').select('*').order('numero', { ascending: false }),
  ]);
  if (p.error) throw new Error(p.error.message);
  if (v.error) throw new Error(v.error.message);
  const versoes = (v.data ?? []) as VersaoSc[];
  return ((p.data ?? []) as Omit<PesquisaSc, 'versao' | 'versoes'>[]).map(x => {
    const minhas = versoes.filter(y => y.pesquisa_id === x.id);
    return { ...x, versoes: minhas, versao: minhas.find(y => y.id === x.versao_atual)! };
  }).filter(x => x.versao);
}

export interface ConfigPesquisa {
  nome: string;
  prazo_dias: number | null;
  /** null = todos. */
  empreendimentos: number[] | null;
  canal: Canal;
}

export async function salvarPesquisa(id: string, config: ConfigPesquisa, conteudo: ConteudoPesquisa): Promise<{ numero: number; nova: boolean }> {
  const { data, error } = await supabase.rpc('sc_salvar_pesquisa', {
    p_id: id,
    p_config: { ...config, empreendimentos: config.empreendimentos?.map(String) ?? null },
    p_conteudo: conteudo,
  });
  if (error) throw new Error(error.message);
  return data as { numero: number; nova: boolean };
}

export async function gerarLinkTeste(pesquisaId: string): Promise<string> {
  const { data, error } = await supabase.rpc('sc_gerar_link_teste', { p_pesquisa: pesquisaId });
  if (error) throw new Error(error.message);
  return String(data);
}

export async function apagarTestes(pesquisaId: string): Promise<number> {
  const { data, error } = await supabase.rpc('sc_apagar_testes', { p_pesquisa: pesquisaId });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}

export interface ConviteSc {
  id: string;
  token: string;
  versao_id: string;
  teste: boolean;
  nome_teste: string | null;
  criado_em: string;
  expira_em: string;
  aberto_em: string | null;
  respondido_em: string | null;
}

export interface RespostaSc {
  id: string;
  convite_id: string;
  versao_id: string;
  teste: boolean;
  indicador: Escala;
  nota: number;
  sentimento: Sentimento;
  motivo: string | null;
  respostas: { id: string; tipo: string; titulo: string; valor: unknown }[];
  respondido_em: string;
  sc_indicacoes: { id: string; nome: string; celular: string | null; email: string | null }[];
  sc_depoimentos: { id: string; texto: string; autoriza_publicar: boolean }[];
}

/** Links e respostas de teste da pesquisa (fase 2: só existem os de teste). */
export async function carregarTestes(pesquisaId: string): Promise<{ convites: ConviteSc[]; respostas: RespostaSc[] }> {
  const [c, r] = await Promise.all([
    supabase.from('sc_convites')
      .select('id, token, versao_id, teste, nome_teste, criado_em, expira_em, aberto_em, respondido_em')
      .eq('pesquisa_id', pesquisaId).eq('teste', true).order('criado_em', { ascending: false }),
    supabase.from('sc_respostas')
      .select('id, convite_id, versao_id, teste, indicador, nota, sentimento, motivo, respostas, respondido_em, sc_indicacoes(id, nome, celular, email), sc_depoimentos(id, texto, autoriza_publicar)')
      .eq('pesquisa_id', pesquisaId).eq('teste', true).order('respondido_em', { ascending: false }),
  ]);
  if (c.error) throw new Error(c.error.message);
  if (r.error) throw new Error(r.error.message);
  return { convites: (c.data ?? []) as ConviteSc[], respostas: (r.data ?? []) as RespostaSc[] };
}

export async function ativarPesquisa(id: string, ativa: boolean): Promise<void> {
  const { error } = await supabase.rpc('sc_ativar_pesquisa', { p_id: id, p_ativa: ativa });
  if (error) throw new Error(error.message);
}

/** Chama a edge function sc-enviar com a sessão de quem está no Orbit. */
async function chamarEnvio(corpo: Record<string, unknown>): Promise<any> {
  const { data: s } = await supabase.auth.getSession();
  const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/sc-enviar`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
      Authorization: `Bearer ${s.session?.access_token ?? import.meta.env.VITE_SUPABASE_ANON_KEY}`,
    },
    body: JSON.stringify(corpo),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body?.ok === false) throw new Error(body?.erro || `O envio falhou (erro ${res.status}).`);
  return body;
}

export async function enviarEmailTeste(pesquisaId: string, email: string): Promise<void> {
  await chamarEnvio({ teste: { pesquisa_id: pesquisaId, email } });
}

/** Manda já o que estiver na fila manual (depois de um envio manual). */
export async function processarFilaAgora(): Promise<void> {
  await chamarEnvio({});
}

// ── Configuração do envio ─────────────────────────────────────────────────────

export interface ConfigEnvio {
  modo: 'simulacao' | 'envio';
  remetente_email: string | null;
  remetente_nome: string;
  responder_para: string | null;
  site_url: string | null;
  envio_inicio: number;
  envio_fim: number;
  limite_diario: number;
  modo_alterado_em: string | null;
}

export async function carregarConfigEnvio(): Promise<ConfigEnvio> {
  const { data, error } = await supabase.from('sc_config')
    .select('modo, remetente_email, remetente_nome, responder_para, site_url, envio_inicio, envio_fim, limite_diario, modo_alterado_em')
    .eq('id', 'default').single();
  if (error) throw new Error(error.message);
  return data as ConfigEnvio;
}

export async function salvarConfigEnvio(c: Omit<ConfigEnvio, 'modo_alterado_em'>): Promise<void> {
  const { error } = await supabase.rpc('sc_salvar_envio', { p: c });
  if (error) throw new Error(error.message);
}

export async function webhookBrevoUrl(): Promise<string> {
  const { data, error } = await supabase.rpc('sc_webhook_token');
  if (error) throw new Error(error.message);
  return `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/sc-brevo-webhook?t=${data}`;
}

export type SituacaoCandidato = 'enviar' | 'adiado' | 'sem_email' | 'bloqueado' | 'descadastrado';

export interface Candidato {
  pesquisa_id: string;
  pesquisa: string;
  idpessoa_cv: number;
  nome: string;
  idreserva_cv: number;
  empreendimento: string;
  unidade: string | null;
  evento: string;
  fato: string;
  data_disparo: string;
  email: string | null;
  situacao: SituacaoCandidato;
}

/** O que sairia hoje pelas pesquisas ativas (vale em simulação e em envio real). */
export async function carregarSimulacao(): Promise<Candidato[]> {
  const { data, error } = await supabase.rpc('sc_simulacao');
  if (error) throw new Error(error.message);
  return (data ?? []) as Candidato[];
}

export type StatusMensagem = 'pendente' | 'enviada' | 'entregue' | 'aberta' | 'clicada' | 'falhou' | 'cancelada';

export interface MensagemSc {
  id: string;
  tipo: 'convite' | 'lembrete';
  destino: string;
  manual: boolean;
  status: StatusMensagem;
  erro: string | null;
  criada_em: string;
  enviada_em: string | null;
  convite: { pesquisa_id: string; idpessoa_cv: number | null; idreserva_cv: number | null; evento: string; teste: boolean; respondido_em: string | null } | null;
}

/** Últimas mensagens (fila e histórico). */
export async function carregarMensagens(limite = 200): Promise<MensagemSc[]> {
  const { data, error } = await supabase.from('sc_mensagens')
    .select('id, tipo, destino, manual, status, erro, criada_em, enviada_em, convite:sc_convites(pesquisa_id, idpessoa_cv, idreserva_cv, evento, teste, respondido_em)')
    .order('criada_em', { ascending: false }).limit(limite);
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as MensagemSc[];
}

// ── Envio manual e histórico por cliente ─────────────────────────────────────

export async function conviteManual(pesquisaId: string, idreserva: number, idpessoa: number, referencia: string, enviar: boolean): Promise<string> {
  const { data, error } = await supabase.rpc('sc_convite_manual', {
    p_pesquisa: pesquisaId, p_idreserva: idreserva, p_idpessoa: idpessoa, p_referencia: referencia || null, p_enviar: enviar,
  });
  if (error) throw new Error(error.message);
  if (enviar) await processarFilaAgora();
  return (data as { token: string }).token;
}

export interface ConviteCliente {
  id: string;
  token: string;
  pesquisa_id: string;
  idreserva_cv: number | null;
  evento: string;
  origem: 'automatico' | 'manual' | 'teste';
  criado_em: string;
  expira_em: string;
  aberto_em: string | null;
  respondido_em: string | null;
  sc_mensagens: {
    tipo: string; status: StatusMensagem; destino: string; erro: string | null;
    enviada_em: string | null; aberta_em: string | null; clicada_em: string | null; falha_em: string | null;
  }[];
  sc_respostas: {
    id: string; nota: number; indicador: Escala; sentimento: Sentimento; motivo: string | null; respondido_em: string;
    respostas: { id: string; tipo: string; titulo: string; valor: unknown }[];
    sc_indicacoes: { nome: string; criado_em: string }[];
    sc_depoimentos: { texto: string; autoriza_publicar: boolean; criado_em: string }[];
  }[];
}

/** Convites do cliente com mensagens, respostas completas, indicações e depoimentos (perfil e linha do tempo). */
export async function carregarConvitesPessoa(idpessoa: number): Promise<ConviteCliente[]> {
  const { data, error } = await supabase.from('sc_convites')
    .select('id, token, pesquisa_id, idreserva_cv, evento, origem, criado_em, expira_em, aberto_em, respondido_em, '
      + 'sc_mensagens(tipo, status, destino, erro, enviada_em, aberta_em, clicada_em, falha_em), '
      + 'sc_respostas(id, nota, indicador, sentimento, motivo, respondido_em, respostas, sc_indicacoes(nome, criado_em), sc_depoimentos(texto, autoriza_publicar, criado_em))')
    .eq('idpessoa_cv', idpessoa).eq('teste', false).order('criado_em', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as ConviteCliente[];
}

// ── Visitas à obra ───────────────────────────────────────────────────────────

export interface VisitaSc {
  id: string;
  idempreendimento_cv: number;
  data: string;
  observacao: string | null;
  criado_em: string;
  sc_visita_pessoas: { idreserva_cv: number; idpessoa_cv: number }[];
}

export async function carregarVisitas(): Promise<VisitaSc[]> {
  const { data, error } = await supabase.from('sc_visitas_obra')
    .select('id, idempreendimento_cv, data, observacao, criado_em, sc_visita_pessoas(idreserva_cv, idpessoa_cv)')
    .order('data', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as VisitaSc[];
}

export async function salvarVisita(id: string | null, idempreendimento: number, data: string, observacao: string,
  pessoas: { idreserva_cv: number; idpessoa_cv: number }[]): Promise<string> {
  const { data: r, error } = await supabase.rpc('sc_salvar_visita', {
    p_id: id, p_idempreendimento: idempreendimento, p_data: data, p_observacao: observacao || null, p_pessoas: pessoas,
  });
  if (error) throw new Error(error.message);
  return String(r);
}

export async function excluirVisita(id: string): Promise<void> {
  const { error } = await supabase.rpc('sc_excluir_visita', { p_id: id });
  if (error) throw new Error(error.message);
}
