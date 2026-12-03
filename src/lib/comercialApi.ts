// Lançamentos do menu Comercial (venda, distrato, reserva). A escrita passa
// sempre pela RPC: é ela que muda a situação da unidade na Tabela de Vendas no
// mesmo passo em que grava o lançamento.
import { supabase } from './supabase';
import { SiengeVendaSituacao } from '../types';
import { UPLOAD_LIMITS, sanitizeFileName, uploadToStorage } from './storage';

export type ComercialMovimentoTipo = 'venda' | 'distrato' | 'reserva';
export type ComercialReservaStatus = 'ativa' | 'convertida' | 'expirada' | 'cancelada';

export interface ComercialMovimento {
  id: string;
  tipo: ComercialMovimentoTipo;
  projectId: string;
  unidadeId: string | null;
  unidade: string;
  cliente: string;
  corretor: string;
  imobiliaria: string | null;
  dataAssinatura: string | null;
  dataDistrato: string | null;
  diasParaCair: number | null;
  reservaExpiraEm: string | null;
  reservaStatus: ComercialReservaStatus | null;
  situacaoAnterior: SiengeVendaSituacao;
  situacaoNova: SiengeVendaSituacao;
  createdAt: string;
}

// Espelha as transições validadas em registrar_movimento_comercial: de quais
// situações cada lançamento pode partir e para qual ele leva a unidade.
export const COMERCIAL_TRANSICOES: Record<ComercialMovimentoTipo, { de: SiengeVendaSituacao[]; para: SiengeVendaSituacao }> = {
  venda:    { de: ['disponivel', 'reservado'], para: 'vendida' },
  reserva:  { de: ['disponivel'],              para: 'reservado' },
  distrato: { de: ['vendida'],                 para: 'disponivel' },
};

function toMovimento(r: any): ComercialMovimento {
  return {
    id: r.id,
    tipo: r.tipo,
    projectId: r.project_id,
    unidadeId: r.unidade_id ?? null,
    unidade: r.unidade,
    cliente: r.cliente,
    corretor: r.corretor,
    imobiliaria: r.imobiliaria ?? null,
    dataAssinatura: r.data_assinatura ?? null,
    dataDistrato: r.data_distrato ?? null,
    diasParaCair: r.dias_para_cair ?? null,
    reservaExpiraEm: r.reserva_expira_em ?? null,
    reservaStatus: r.reserva_status ?? null,
    situacaoAnterior: r.situacao_anterior,
    situacaoNova: r.situacao_nova,
    createdAt: r.created_at,
  };
}

export async function fetchComercialMovimentos(): Promise<ComercialMovimento[]> {
  const { data, error } = await supabase
    .from('comercial_movimentos')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []).map(toMovimento);
}

export async function registrarMovimentoComercial(params: {
  tipo: ComercialMovimentoTipo;
  unidadeId: string;
  cliente: string;
  corretor: string;
  imobiliaria?: string | null;
  /** yyyy-mm-dd — assinatura do contrato (venda) ou data do distrato. */
  data?: string | null;
  diasParaCair?: number | null;
}): Promise<string> {
  const { data, error } = await supabase.rpc('registrar_movimento_comercial', {
    p_tipo: params.tipo,
    p_unidade_id: params.unidadeId,
    p_cliente: params.cliente,
    p_corretor: params.corretor,
    p_data: params.data ?? null,
    p_dias_para_cair: params.diasParaCair ?? null,
    p_imobiliaria: params.imobiliaria ?? null,
  });
  if (error) throw error;
  return String(data);
}

// ─── Propostas ────────────────────────────────────────────────────────────
// Acompanhamento da negociação. Não mexe na situação da unidade: é CRUD simples.

export type PropostaEtapa = 'visita' | 'realizada' | 'em_analise' | 'contra_proposta' | 'venda' | 'perdido';

export const PROPOSTA_ETAPAS: { id: PropostaEtapa; label: string; dot: string; accentBg: string; accentBorder: string; texto: string; borda: string }[] = [
  // Paleta: o funil anda em tons de azul (base da marca); verde, âmbar e vermelho,
  // suavizados, só onde a etapa tem significado (ganho, atenção, perda).
  { id: 'visita',          label: 'Visitas',              dot: 'bg-slate-400',      accentBg: 'bg-slate-500/[0.04]',   accentBorder: 'border-slate-500/30',   texto: 'text-slate-300',      borda: 'border-l-slate-400/60' },
  { id: 'realizada',       label: 'Propostas', dot: 'bg-indigo-400',     accentBg: 'bg-indigo-500/[0.04]',  accentBorder: 'border-indigo-500/30',  texto: 'text-indigo-300',     borda: 'border-l-indigo-400/70' },
  { id: 'em_analise',      label: 'Propostas em análise', dot: 'bg-blue-400',       accentBg: 'bg-blue-500/[0.04]',    accentBorder: 'border-blue-500/30',    texto: 'text-blue-300',       borda: 'border-l-blue-400/70' },
  { id: 'contra_proposta', label: 'Contra proposta',      dot: 'bg-amber-300/80',   accentBg: 'bg-amber-500/[0.03]',   accentBorder: 'border-amber-400/25',   texto: 'text-amber-200/90',   borda: 'border-l-amber-300/50' },
  { id: 'venda',           label: 'Venda',                dot: 'bg-emerald-400/80', accentBg: 'bg-emerald-500/[0.03]', accentBorder: 'border-emerald-400/25', texto: 'text-emerald-300/90', borda: 'border-l-emerald-400/50' },
  { id: 'perdido',         label: 'Perdido/cancelado',    dot: 'bg-rose-400/70',    accentBg: 'bg-rose-500/[0.03]',    accentBorder: 'border-rose-400/25',    texto: 'text-rose-300/80',    borda: 'border-l-rose-400/40' },
];

export interface PropostaAnexo {
  name: string;
  url: string;
}

export interface PropostaParcela {
  descricao: string;
  quantidade: number;
  valorUnitario: number;
  /** yyyy-mm-dd */
  primeiroVencimento: string;
  atualizacao: 'FIXA' | 'INCC';
  /** Meses entre parcelas (0 = única). Ausente nas fichas anteriores ao campo. */
  periodicidade?: number;
}

export interface PropostaAutorizacao {
  torre: string;
  /** yyyy-mm-dd (fichas antigas: yyyy-mm) */
  dataContrato: string;
  emails: string;
  /** Ausente nas fichas anteriores ao campo. */
  telefone?: string;
  /** yyyy-mm-dd (fichas antigas: yyyy-mm) */
  vigenciaTabela: string;
  areaPrivativa: number | null;
  valorTabela: number;
  formaPagamentoSinal: string;
  parcelas: PropostaParcela[];
  observacoes: string;
}

const centavos = (v: number) => Math.round(v * 100) / 100;

// Tudo o que a ficha deriva do que foi digitado: o valor contratado é sempre a
// soma das parcelas, para os dois nunca divergirem.
export function calcularAutorizacao(a: Pick<PropostaAutorizacao, 'areaPrivativa' | 'valorTabela' | 'parcelas'>) {
  const totais = a.parcelas.map(p => centavos(p.quantidade * p.valorUnitario));
  const contratado = centavos(totais.reduce((s, t) => s + t, 0));
  const area = a.areaPrivativa && a.areaPrivativa > 0 ? a.areaPrivativa : null;
  let acumulado = 0;
  return {
    contratado,
    m2Tabela: area ? a.valorTabela / area : null,
    m2Contratado: area ? contratado / area : null,
    difValor: centavos(contratado - a.valorTabela),
    difPercentual: a.valorTabela > 0 ? (contratado / a.valorTabela - 1) * 100 : null,
    linhas: totais.map(total => {
      acumulado += total;
      return {
        total,
        percentual: contratado > 0 ? (total / contratado) * 100 : 0,
        acumulado: contratado > 0 ? (acumulado / contratado) * 100 : 0,
      };
    }),
  };
}

/** dispensada = desconto dentro do limite; as demais só existem acima dele. */
export type PropostaAprovacao = 'dispensada' | 'pendente' | 'aprovada' | 'recusada';

// ── Ficha da visita ─────────────────────────────────────────────────────────
// Cliente que passou por um dos pontos de atendimento. Fica no card da coluna
// "Visitas" e acompanha o card quando ele vira proposta.

export const LOCAIS_VISITA = ['Casa Uchôa', 'Stand Gênova', 'Escritório Central', 'Obra Gênova', 'Obra Rivage'];
export const ESTADOS_CIVIS = ['Solteiro(a)', 'Casado(a)', 'União estável', 'Divorciado(a)', 'Viúvo(a)'];

export interface PropostaVisita {
  local: string;
  /** HH:MM */
  hora: string;
  /** especifico = um empreendimento (project_id); geral = veio conhecer todos. */
  interesse: 'especifico' | 'geral';
  /** Opcionais; ausentes nas visitas antigas. */
  telefone?: string;
  email?: string;
  profissao: string;
  ondeMora: string;
  idade: number | null;
  estadoCivil: string;
  observacao: string;
}

export interface ComercialProposta {
  id: string;
  /** Número de registro sequencial, atribuído pelo banco. Nulo antes da migration. */
  numero: number | null;
  autorizacao: PropostaAutorizacao | null;
  /** Ficha da visita; nula nas propostas lançadas direto e nas visitas antigas. */
  visita: PropostaVisita | null;
  /** Nulo só em visita generalista (o banco exige o empreendimento fora de Visitas). */
  projectId: string | null;
  unidadeId: string | null;
  unidade: string | null;
  cliente: string;
  corretor: string;
  /** Cadastro do corretor no Programa de Parceiros (base do CV); nulo se digitado à mão. */
  corretorId: string | null;
  imobiliaria: string | null;
  fluxoPagamento: string;
  anexos: PropostaAnexo[];
  etapa: PropostaEtapa;
  /** yyyy-mm-dd */
  enviadaEm: string;
  createdAt: string;
  /** yyyy-mm-dd: quando entrou em "Visitas" (gravado por trigger). */
  visitaEm: string | null;
  /** yyyy-mm-dd: quando virou proposta (realizada em diante), gravado por trigger. */
  propostaEm: string | null;
  /** Quem conduz a proposta (users_profile.id). */
  responsavelId: string | null;
  /** Quando chegou a Venda ou Perdido (trigger); nulo enquanto está em aberto. */
  encerradaEm: string | null;
  /** Calculados pelo banco na gravação. Nulos nas propostas sem ficha. */
  descontoPct: number | null;
  descontoLimitePct: number | null;
  aprovacao: PropostaAprovacao;
  aprovacaoPorNome: string | null;
  aprovacaoEm: string | null;
  aprovacaoObs: string | null;
  /** O responsável editou a proposta depois da contra proposta: precisa reenviar ao Diretor. */
  contraEditada: boolean;
}

/** "P0001": o número de registro como aparece na tela. */
export const codigoProposta = (numero: number | null) => (numero == null ? null : `P${String(numero).padStart(4, '0')}`);

function toProposta(r: any): ComercialProposta {
  return {
    id: r.id,
    numero: r.numero == null ? null : Number(r.numero),
    autorizacao: r.autorizacao ?? null,
    visita: r.visita ?? null,
    projectId: r.project_id ?? null,
    unidadeId: r.unidade_id ?? null,
    unidade: r.unidade ?? null,
    cliente: r.cliente,
    corretor: r.corretor,
    corretorId: r.corretor_participante_id ?? null,
    imobiliaria: r.imobiliaria ?? null,
    fluxoPagamento: r.fluxo_pagamento ?? '',
    anexos: Array.isArray(r.anexos) ? r.anexos : [],
    etapa: r.etapa,
    enviadaEm: r.enviada_em,
    createdAt: r.created_at,
    // Sem as colunas (migration ainda não aplicada), a etapa atual e a data de envio.
    visitaEm: r.visita_em ?? (r.etapa === 'visita' ? r.enviada_em : null),
    propostaEm: r.proposta_em ?? (r.etapa !== 'visita' ? r.enviada_em : null),
    responsavelId: r.responsavel_id ?? null,
    encerradaEm: r.encerrada_em ?? null,
    descontoPct: r.desconto_pct == null ? null : Number(r.desconto_pct),
    descontoLimitePct: r.desconto_limite_pct == null ? null : Number(r.desconto_limite_pct),
    aprovacao: r.aprovacao ?? 'dispensada',
    aprovacaoPorNome: r.aprovacao_por_nome ?? null,
    aprovacaoEm: r.aprovacao_em ?? null,
    aprovacaoObs: r.aprovacao_obs ?? null,
    contraEditada: !!r.contra_editada,
  };
}

export async function fetchComercialPropostas(): Promise<ComercialProposta[]> {
  const { data, error } = await supabase
    .from('comercial_propostas')
    .select('*')
    .order('enviada_em', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []).map(toProposta);
}

export async function criarProposta(params: {
  projectId: string;
  unidadeId?: string | null;
  unidade?: string | null;
  cliente: string;
  corretor: string;
  /** Código do corretor escolhido da lista; com ele, a pontuação não depende do nome. */
  corretorId: string | null;
  imobiliaria?: string | null;
  fluxoPagamento: string;
  /** yyyy-mm-dd */
  enviadaEm: string;
  arquivos: File[];
  autorizacao?: PropostaAutorizacao | null;
}): Promise<void> {
  // O id nasce no cliente para os anexos já irem para a pasta da própria proposta.
  const id = crypto.randomUUID();
  const anexos: PropostaAnexo[] = [];
  for (const file of params.arquivos) {
    const url = await uploadToStorage(
      'attachments',
      `comercial/propostas/${id}/${Date.now()}-${sanitizeFileName(file.name)}`,
      file,
      UPLOAD_LIMITS.task,
    );
    anexos.push({ name: file.name, url });
  }

  const { error } = await supabase.from('comercial_propostas').insert({
    id,
    project_id: params.projectId,
    unidade_id: params.unidadeId ?? null,
    unidade: params.unidade ?? null,
    cliente: params.cliente,
    corretor: params.corretor,
    corretor_participante_id: params.corretorId,
    imobiliaria: params.imobiliaria ?? null,
    fluxo_pagamento: params.fluxoPagamento,
    anexos,
    enviada_em: params.enviadaEm,
    // Só envia a coluna quando há ficha.
    ...(params.autorizacao ? { autorizacao: params.autorizacao } : {}),
  });
  if (error) throw error;
}

/** Dados do formulário de visita (cadastro e edição). */
export interface VisitaParams {
  /** Nulo = visita generalista. */
  projectId: string | null;
  cliente: string;
  /** Quem atendeu; pode ficar em branco. */
  corretor: string;
  /** Código do corretor escolhido da lista. */
  corretorId: string | null;
  imobiliaria: string | null;
  /** yyyy-mm-dd: dia da visita. */
  data: string;
  visita: PropostaVisita;
}

const linhaVisita = (v: VisitaParams) => ({
  project_id: v.projectId,
  cliente: v.cliente,
  corretor: v.corretor,
  corretor_participante_id: v.corretorId,
  imobiliaria: v.imobiliaria,
  enviada_em: v.data,
  visita: v.visita,
});

/** A visita nasce na coluna "Visitas"; quem cadastra vira o responsável (default do banco). */
export async function criarVisita(v: VisitaParams): Promise<void> {
  const { error } = await supabase.from('comercial_propostas').insert({ ...linhaVisita(v), etapa: 'visita' });
  if (error) throw error;
}

export async function atualizarVisita(id: string, v: VisitaParams): Promise<void> {
  const { error } = await supabase.from('comercial_propostas').update(linhaVisita(v)).eq('id', id);
  if (error) throw error;
}

export async function moverProposta(id: string, etapa: PropostaEtapa): Promise<void> {
  const { error } = await supabase.from('comercial_propostas').update({ etapa }).eq('id', id);
  if (error) throw error;
}

/** Só o gestor (master/administrador): o banco recusa os demais. */
export async function decidirAprovacaoProposta(id: string, decisao: 'aprovada' | 'recusada', obs?: string): Promise<void> {
  const { error } = await supabase
    .from('comercial_propostas')
    .update({ aprovacao: decisao, aprovacao_obs: obs?.trim() || null })
    .eq('id', id);
  if (error) throw error;
}

/**
 * Edição da proposta. O banco decide quem pode: o responsável nas etapas em
 * aberto (visita, realizada, contra proposta) e o Diretor (master/admin) em qualquer uma.
 */
export async function atualizarProposta(id: string, params: {
  projectId: string;
  unidadeId: string | null;
  unidade: string | null;
  cliente: string;
  corretor: string;
  corretorId: string | null;
  imobiliaria: string | null;
  autorizacao: PropostaAutorizacao;
  /** Anexos já salvos que continuam na proposta. */
  anexosMantidos: PropostaAnexo[];
  /** Arquivos novos, enviados para a pasta da proposta. */
  arquivos: File[];
}): Promise<void> {
  const anexos: PropostaAnexo[] = [...params.anexosMantidos];
  for (const file of params.arquivos) {
    const url = await uploadToStorage(
      'attachments',
      `comercial/propostas/${id}/${Date.now()}-${sanitizeFileName(file.name)}`,
      file,
      UPLOAD_LIMITS.task,
    );
    anexos.push({ name: file.name, url });
  }
  const { error } = await supabase.from('comercial_propostas').update({
    project_id: params.projectId,
    unidade_id: params.unidadeId,
    unidade: params.unidade,
    cliente: params.cliente,
    corretor: params.corretor,
    corretor_participante_id: params.corretorId,
    imobiliaria: params.imobiliaria,
    autorizacao: params.autorizacao,
    anexos,
  }).eq('id', id);
  if (error) throw error;
}

/** Quem pode editar a proposta nesta etapa (mesma regra do trigger comercial_propostas_edicao). */
export const ETAPAS_EDITAVEIS_PELO_RESPONSAVEL: PropostaEtapa[] = ['visita', 'realizada', 'contra_proposta'];
export function podeEditarProposta(p: ComercialProposta, usuarioId: string | null | undefined, diretor: boolean): { pode: boolean; motivo: string | null } {
  if (diretor) return { pode: true, motivo: null };
  const etapa = PROPOSTA_ETAPAS.find(e => e.id === p.etapa)?.label ?? p.etapa;
  if (!ETAPAS_EDITAVEIS_PELO_RESPONSAVEL.includes(p.etapa)) {
    return { pode: false, motivo: `Em "${etapa}" só o Diretor edita a proposta.` };
  }
  if (!usuarioId || p.responsavelId !== usuarioId) {
    return { pode: false, motivo: p.responsavelId ? 'Só o responsável pela proposta (ou o Diretor) pode editar.' : 'Defina um responsável: só ele (ou o Diretor) edita a proposta.' };
  }
  return { pode: true, motivo: null };
}

export async function definirResponsavelProposta(id: string, responsavelId: string | null): Promise<void> {
  const { error } = await supabase.from('comercial_propostas').update({ responsavel_id: responsavelId }).eq('id', id);
  if (error) throw error;
}

// ─── Conversa da proposta ────────────────────────────────────────────────
// Mensagens dos usuários e eventos (mudança de etapa, responsável) gravados
// pelo banco. Autor e data também vêm do banco.

export interface PropostaMensagem {
  id: string;
  propostaId: string;
  autorId: string | null;
  autorNome: string | null;
  texto: string;
  tipo: 'mensagem' | 'evento';
  createdAt: string;
}

export async function fetchPropostaMensagens(): Promise<PropostaMensagem[]> {
  const { data, error } = await supabase
    .from('comercial_propostas_mensagens')
    .select('*')
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data || []).map((r: any) => ({
    id: r.id,
    propostaId: r.proposta_id,
    autorId: r.autor_id ?? null,
    autorNome: r.autor_nome ?? null,
    texto: r.texto,
    tipo: r.tipo ?? 'mensagem',
    createdAt: r.created_at,
  }));
}

export async function enviarPropostaMensagem(propostaId: string, texto: string): Promise<void> {
  const { error } = await supabase.from('comercial_propostas_mensagens').insert({ proposta_id: propostaId, texto: texto.trim() });
  if (error) throw error;
}

export async function apagarPropostaMensagem(id: string): Promise<void> {
  const { error } = await supabase.from('comercial_propostas_mensagens').delete().eq('id', id);
  if (error) throw error;
}

export async function excluirProposta(id: string): Promise<void> {
  const { error } = await supabase.from('comercial_propostas').delete().eq('id', id);
  if (error) throw error;
}

// ─── Histórico de situação das unidades ───────────────────────────────────
// Gravado por trigger a cada mudança de situação na Tabela de Vendas; o client
// só lê.

export type UnidadeHistoricoOrigem = 'comercial' | 'tabela' | 'prazo' | 'importado';

export const HISTORICO_ORIGEM_LABELS: Record<UnidadeHistoricoOrigem, string> = {
  comercial: 'Lançamento no Comercial',
  tabela: 'Alterar Situação (Tabela de Vendas)',
  prazo: 'Reserva caiu por prazo',
  importado: 'Registro anterior ao histórico',
};

export interface UnidadeHistorico {
  id: string;
  projectId: string;
  unidade: string;
  situacaoAnterior: SiengeVendaSituacao | null;
  situacaoNova: SiengeVendaSituacao;
  motivo: string | null;
  cliente: string | null;
  corretor: string | null;
  imobiliaria: string | null;
  origem: UnidadeHistoricoOrigem;
  alteradoPorNome: string | null;
  createdAt: string;
}

export async function fetchUnidadeHistorico(): Promise<UnidadeHistorico[]> {
  const { data, error } = await supabase
    .from('sienge_unidade_historico')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []).map((r: any) => ({
    id: r.id,
    projectId: r.project_id,
    unidade: r.unidade,
    situacaoAnterior: r.situacao_anterior ?? null,
    situacaoNova: r.situacao_nova,
    motivo: r.motivo ?? null,
    cliente: r.cliente ?? null,
    corretor: r.corretor ?? null,
    imobiliaria: r.imobiliaria ?? null,
    origem: r.origem,
    alteradoPorNome: r.alterado_por_nome ?? null,
    createdAt: r.created_at,
  }));
}

// ── Aprovador das propostas ──────────────────────────────────────────────────
// Quem recebe no WhatsApp as propostas enviadas para aprovação (e pode
// respondê-las com 1/2). Fica em whatsapp_config.proposta_aprovador_id; o banco
// só aceita a troca vinda de master/administrador e só para um deles.

export async function fetchAprovadorPropostas(): Promise<string | null> {
  const { data, error } = await supabase
    .from('whatsapp_config')
    .select('proposta_aprovador_id')
    .eq('id', 'default')
    .maybeSingle();
  if (error) throw error;
  return data?.proposta_aprovador_id ?? null;
}

export async function salvarAprovadorPropostas(usuarioId: string | null): Promise<void> {
  const { error } = await supabase
    .from('whatsapp_config')
    .update({ proposta_aprovador_id: usuarioId, updated_at: new Date().toISOString() })
    .eq('id', 'default');
  if (error) throw error;
}
