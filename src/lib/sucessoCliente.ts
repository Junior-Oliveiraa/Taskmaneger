// Sucesso do Cliente — regras puras da tela (sem Supabase). Testes em
// sucessoCliente.test.ts. Plano e decisões: docs/sucesso-do-cliente.md.

export interface PessoaSc {
  idpessoa_cv: number;
  nome: string;
  tipo_pessoa: 'PF' | 'PJ' | null;
  documento_final: string | null;
  email_cv: string | null;
  celular_cv: string | null;
  telefone_cv: string | null;
  email_manual: string | null;
  celular_manual: string | null;
  canal_preferido: 'whatsapp' | 'email' | null;
  bloqueado: boolean;
  bloqueio_motivo: string | null;
  descadastrado_em: string | null;
  atualizado_cv_em: string | null;
}

export interface ReservaSc {
  idreserva_cv: number;
  idempreendimento_cv: number;
  empreendimento: string;
  etapa: string | null;
  bloco: string | null;
  idunidade_cv: number | null;
  unidade: string | null;
  idcliente_cv: number | null;
  situacao: string | null;
  data_venda: string | null;
  data_contrato: string | null;
  data_cancelamento: string | null;
  distrato: boolean;
  data_distrato: string | null;
  ativo_cv: boolean;
  data_vistoria: string | null;
  data_chaves: string | null;
}

export interface VinculoSc {
  idreserva_cv: number;
  idpessoa_cv: number;
  papel: 'titular' | 'associado' | 'ex_titular';
  tipo_associacao: string | null;
  ativo_cv: boolean;
  recebe_pesquisa: boolean | null;
}

export interface EmpreendimentoSc {
  idempreendimento_cv: number;
  nome: string;
  project_id: string | null;
  data_prevista_entrega: string | null;
}

export type Fase = 'compra' | 'obra' | 'vistoria' | 'entregue' | 'encerrada';

export const FASES: { id: Fase; label: string }[] = [
  { id: 'compra', label: 'Compra' },
  { id: 'obra', label: 'Obra' },
  { id: 'vistoria', label: 'Vistoria' },
  { id: 'entregue', label: 'Entregue' },
  { id: 'encerrada', label: 'Distrato' },
];
export const rotuloFase = (f: Fase) => FASES.find(x => x.id === f)!.label;

/** Dias de "Compra" depois do contrato; depois disso a unidade está em obra. */
export const DIAS_FASE_COMPRA = 30;
/** Pendência de vistoria e chaves abre a partir de N dias antes da previsão de entrega. */
export const DIAS_ANTES_PENDENCIA = 30;

export function hojeBrasilia(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

/** Dia (yyyy-mm-dd) de um instante, no fuso de Brasília. A data UTC de um timestamp pode ser a de amanhã depois das 21h. */
export function dataBrasilia(ts: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(ts));
}

/** Dias desde que o instante `desde` ocorreu, contando dias de Brasília; nunca negativo. */
export function diasDesde(desde: string, hoje: string): number {
  return Math.max(0, diasEntre(dataBrasilia(desde), hoje));
}

/** "3 unidades · 5 datas faltando" (unidades distintas e datas pendentes). */
export function resumoPendencias(itens: { idreserva_cv: number }[]): { unidades: number; datas: number; texto: string } {
  const unidades = new Set(itens.map(i => i.idreserva_cv)).size;
  const datas = itens.length;
  return {
    unidades, datas,
    texto: `${unidades} ${unidades === 1 ? 'unidade' : 'unidades'} · ${datas} ${datas === 1 ? 'data faltando' : 'datas faltando'}`,
  };
}

/** Diferença em dias entre duas datas yyyy-mm-dd (ate − de). */
export function diasEntre(de: string, ate: string): number {
  return Math.round((Date.parse(`${ate.slice(0, 10)}T12:00:00Z`) - Date.parse(`${de.slice(0, 10)}T12:00:00Z`)) / 86_400_000);
}

export function somarDias(d: string, n: number): string {
  const t = new Date(`${d.slice(0, 10)}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

/** "2026-12-12" → "12/12/2026". */
export function dataBr(d: string | null | undefined): string {
  if (!d) return '';
  const [a, m, dd] = d.slice(0, 10).split('-');
  return `${dd}/${m}/${a}`;
}

/** Distrato, cancelamento ou removida do CV: não recebe pesquisa. */
export const reservaEncerrada = (r: Pick<ReservaSc, 'distrato' | 'data_cancelamento' | 'ativo_cv'>) =>
  r.distrato || !!r.data_cancelamento || !r.ativo_cv;

/** Data que marca a compra: contrato; na falta dele, a venda. */
export const dataCompra = (r: Pick<ReservaSc, 'data_contrato' | 'data_venda'>) => r.data_contrato ?? r.data_venda;

/** Fase da jornada de uma unidade (calculada; o CV não tem). */
export function faseDaReserva(r: ReservaSc, hoje: string): Fase {
  if (reservaEncerrada(r)) return 'encerrada';
  if (r.data_chaves) return 'entregue';
  if (r.data_vistoria) return 'vistoria';
  const base = dataCompra(r);
  if (!base || diasEntre(base, hoje) <= DIAS_FASE_COMPRA) return 'compra';
  return 'obra';
}

/** Padrão: só o titular recebe; a escolha feita no Orbit vale por cima. */
export const recebePesquisa = (v: Pick<VinculoSc, 'ativo_cv' | 'recebe_pesquisa' | 'papel'>) =>
  v.ativo_cv && v.papel !== 'ex_titular' && (v.recebe_pesquisa ?? v.papel === 'titular');

export interface Contato {
  email: string | null;
  emailOrigem: 'manual' | 'cv' | null;
  celular: string | null;
  celularOrigem: 'manual' | 'cv' | null;
}

/** O contato corrigido no Orbit vale por cima do que veio do CV. */
export function contatoEfetivo(p: Pick<PessoaSc, 'email_cv' | 'email_manual' | 'celular_cv' | 'celular_manual'>): Contato {
  return {
    email: p.email_manual ?? p.email_cv,
    emailOrigem: p.email_manual ? 'manual' : p.email_cv ? 'cv' : null,
    celular: p.celular_manual ?? p.celular_cv,
    celularOrigem: p.celular_manual ? 'manual' : p.celular_cv ? 'cv' : null,
  };
}

/** 5582999998888 → "(82) 99999-8888". */
export function formatarCelular(d: string | null | undefined): string {
  if (!d) return '';
  const s = d.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  if (s.length === 11) return `(${s.slice(0, 2)}) ${s.slice(2, 7)}-${s.slice(7)}`;
  if (s.length === 10) return `(${s.slice(0, 2)}) ${s.slice(2, 6)}-${s.slice(6)}`;
  return d;
}

/** Documento mascarado só com os 3 últimos dígitos guardados. */
export function documentoMascarado(tipo: PessoaSc['tipo_pessoa'], final: string | null): string {
  if (!final) return '';
  return tipo === 'PJ' ? `CNPJ terminado em ${final}` : `CPF terminado em ${final}`;
}

export const nomeUnidade = (r: Pick<ReservaSc, 'bloco' | 'unidade'>) =>
  [r.bloco, r.unidade].filter(Boolean).join(' · ') || 'Unidade sem número';

export interface UnidadeDoCliente {
  reserva: ReservaSc;
  vinculo: VinculoSc;
  fase: Fase;
  recebe: boolean;
}

export interface ClienteLinha {
  pessoa: PessoaSc;
  unidades: UnidadeDoCliente[];
  /** Titular de pelo menos uma unidade (os demais são compradores associados). */
  titular: boolean;
  /** Fase mais adiantada entre as unidades que não foram encerradas. */
  fase: Fase;
  empreendimentos: string[];
  contato: Contato;
  semContato: boolean;
  /** Recebe por pelo menos uma unidade (e não está bloqueado nem descadastrado). */
  recebe: boolean;
}

const ORDEM_FASE: Record<Fase, number> = { encerrada: -1, compra: 0, obra: 1, vistoria: 2, entregue: 3 };

export function montarClientes(pessoas: PessoaSc[], reservas: ReservaSc[], vinculos: VinculoSc[], hoje: string): ClienteLinha[] {
  const reservaPor = new Map(reservas.map(r => [r.idreserva_cv, r]));
  const unidadesPor = new Map<number, UnidadeDoCliente[]>();
  for (const v of vinculos) {
    const r = reservaPor.get(v.idreserva_cv);
    if (!r || v.papel === 'ex_titular' || !v.ativo_cv) continue;
    const lista = unidadesPor.get(v.idpessoa_cv) ?? [];
    lista.push({ reserva: r, vinculo: v, fase: faseDaReserva(r, hoje), recebe: recebePesquisa(v) && !reservaEncerrada(r) });
    unidadesPor.set(v.idpessoa_cv, lista);
  }

  const out: ClienteLinha[] = [];
  for (const p of pessoas) {
    const unidades = unidadesPor.get(p.idpessoa_cv);
    if (!unidades?.length) continue;
    unidades.sort((a, b) => (dataCompra(b.reserva) ?? '').localeCompare(dataCompra(a.reserva) ?? ''));
    const fase = unidades.reduce<Fase>((f, u) => (ORDEM_FASE[u.fase] > ORDEM_FASE[f] ? u.fase : f), 'encerrada');
    const contato = contatoEfetivo(p);
    out.push({
      pessoa: p,
      unidades,
      titular: unidades.some(u => u.vinculo.papel === 'titular'),
      fase,
      empreendimentos: [...new Set(unidades.map(u => u.reserva.empreendimento))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
      contato,
      semContato: !contato.email && !contato.celular,
      recebe: !p.bloqueado && !p.descadastrado_em && unidades.some(u => u.recebe),
    });
  }
  return out;
}

export type FiltroSituacao = 'todos' | 'sem_contato' | 'bloqueados' | 'encerrados';
export type Ordem = 'nome' | 'unidades' | 'fase' | 'compra';

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Compradores associados de cada titular: quem está como associado numa unidade
 * em que a outra pessoa é titular. Sem repetir, mesmo com várias unidades em comum.
 */
export function associadosPorTitular(lista: ClienteLinha[]): Map<number, ClienteLinha[]> {
  const porReserva = new Map<number, ClienteLinha[]>();
  for (const c of lista) {
    for (const u of c.unidades) {
      if (u.vinculo.papel !== 'associado') continue;
      const id = u.reserva.idreserva_cv;
      porReserva.set(id, [...(porReserva.get(id) ?? []), c]);
    }
  }
  const saida = new Map<number, ClienteLinha[]>();
  for (const c of lista) {
    const juntos = new Map<number, ClienteLinha>();
    for (const u of c.unidades) {
      if (u.vinculo.papel !== 'titular') continue;
      for (const a of porReserva.get(u.reserva.idreserva_cv) ?? []) {
        if (a.pessoa.idpessoa_cv !== c.pessoa.idpessoa_cv) juntos.set(a.pessoa.idpessoa_cv, a);
      }
    }
    if (juntos.size) saida.set(c.pessoa.idpessoa_cv, [...juntos.values()]);
  }
  return saida;
}

export function filtrarClientes(lista: ClienteLinha[], f: {
  busca?: string;
  empreendimento?: number | null;
  fase?: Fase | null;
  situacao?: FiltroSituacao;
  soTitulares?: boolean;
}): ClienteLinha[] {
  const termo = semAcento(f.busca?.trim() ?? '');
  const digitos = termo.replace(/\D/g, '');
  return lista.filter(c => {
    if (f.soTitulares && !c.titular) return false;
    if (f.empreendimento != null && !c.unidades.some(u => u.reserva.idempreendimento_cv === f.empreendimento)) return false;
    if (f.fase && c.fase !== f.fase) return false;
    if (f.situacao === 'sem_contato' && !c.semContato) return false;
    if (f.situacao === 'bloqueados' && !(c.pessoa.bloqueado || c.pessoa.descadastrado_em)) return false;
    if (f.situacao === 'encerrados' && c.fase !== 'encerrada') return false;
    if (!termo) return true;
    // Celular ou final do documento digitados sozinhos.
    if (/^[\d\s().+-]+$/.test(termo) && digitos.length >= 3
      && (c.contato.celular?.includes(digitos) || c.pessoa.documento_final === digitos.slice(-3))) return true;
    // Texto: cada palavra precisa aparecer no nome, e-mail ou em alguma unidade.
    const texto = semAcento([
      c.pessoa.nome, c.contato.email ?? '',
      ...c.unidades.map(u => `${u.reserva.empreendimento} ${u.reserva.bloco ?? ''} ${u.reserva.unidade ?? ''}`),
    ].join(' '));
    return termo.split(/\s+/).every(p => texto.includes(p));
  });
}

export function ordenarClientes(lista: ClienteLinha[], ordem: Ordem): ClienteLinha[] {
  const porNome = (a: ClienteLinha, b: ClienteLinha) => a.pessoa.nome.localeCompare(b.pessoa.nome, 'pt-BR');
  const ultimaCompra = (c: ClienteLinha) => c.unidades.map(u => dataCompra(u.reserva) ?? '').sort().pop() ?? '';
  return [...lista].sort((a, b) => {
    if (ordem === 'unidades') return b.unidades.length - a.unidades.length || porNome(a, b);
    if (ordem === 'fase') return ORDEM_FASE[b.fase] - ORDEM_FASE[a.fase] || porNome(a, b);
    if (ordem === 'compra') return ultimaCompra(b).localeCompare(ultimaCompra(a)) || porNome(a, b);
    return porNome(a, b);
  });
}

import type { AbaSc } from './scRota';
// Notificação do Sucesso do Cliente (sino ou Caixa de entrada): o App abre a
// seção e a tela consome o pedido e vai para a aba certa (mesmo esquema do
// resgate). Pendência → aba Pendências; tratativa → aba Tratativas, já aberta.
export interface AberturaSc { aba: AbaSc; tratativa?: string | null; cliente?: number | null }
let aberturaPendente: AberturaSc | null = null;
export const EVENTO_ABRIR_SC = 'orbit:abrir-sucesso-cliente';
export function solicitarAberturaSc(a: AberturaSc) {
  aberturaPendente = a;
  window.dispatchEvent(new CustomEvent(EVENTO_ABRIR_SC));
}
export function consumirAberturaSc(): AberturaSc | null {
  const v = aberturaPendente;
  aberturaPendente = null;
  return v;
}
// Tarefa do Orbit criada a partir do módulo (pendência, tratativa, vistoria). O título e a
// descrição NÃO levam o nome do cliente; o vínculo (cliente, unidade, tratativa) fica em
// sc_tarefa_vinculos. Quem cria a tarefa é o App (ele guarda a lista de tarefas).
export interface NovaTarefaSc {
  titulo: string;
  descricao?: string;
  /** yyyy-mm-dd */
  prazo?: string | null;
  idpessoa?: number | null;
  idreserva?: number | null;
  tratativa?: string | null;
  inspecao?: string | null;
}
export const EVENTO_NOVA_TAREFA_SC = 'orbit:nova-tarefa-sucesso-cliente';
export const solicitarNovaTarefaSc = (d: NovaTarefaSc) =>
  window.dispatchEvent(new CustomEvent<NovaTarefaSc>(EVENTO_NOVA_TAREFA_SC, { detail: d }));

export const solicitarAberturaPendenciasSc = () => solicitarAberturaSc({ aba: 'pendencias' });
export const solicitarAberturaTratativaSc = (id: string | null) => solicitarAberturaSc({ aba: 'tratativas', tratativa: id });

/** Quando a pendência de vistoria e chaves de um empreendimento começa a valer. */
export function inicioPendencias(previsao: string | null): string | null {
  return previsao ? somarDias(previsao, -DIAS_ANTES_PENDENCIA) : null;
}

const PARTICULAS_NOME = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);

/**
 * Nome para exibir na lista: só a primeira letra de cada nome em maiúscula
 * (de, da, do, das, dos e "e" ficam em minúscula) e no máximo 3 nomes. Se o
 * corte terminar numa partícula, ela sai ("Maria da Silva Souza" → "Maria da Silva").
 */
export function nomeCliente(nome: string | null | undefined, maximo = 3): string {
  const partes = (nome ?? '').trim().split(/\s+/).filter(Boolean);
  const cortadas = partes.slice(0, maximo);
  while (cortadas.length > 1 && PARTICULAS_NOME.has(cortadas[cortadas.length - 1].toLowerCase())) cortadas.pop();
  return cortadas
    .map((p, i) => {
      const min = p.toLowerCase();
      if (i > 0 && PARTICULAS_NOME.has(min)) return min;
      return min.replace(/(^|[-'’])(\p{L})/gu, (_m, pre: string, letra: string) => pre + letra.toUpperCase());
    })
    .join(' ');
}

/**
 * Nome curto de empreendimentos sem projeto no Orbit (o nome do CV é longo e a
 * sincronização regrava sc_empreendimentos.nome toda semana, então o apelido fica aqui).
 */
const NOME_CURTO: Record<string, string> = {
  'BOTANIC VIEW CLUB RESIDENCE - ASSOCIAÇÃO': 'Botanic',
  'Edifício Martin Sehner': 'Martin Sehner',
};

/**
 * Nome do empreendimento na lista de clientes: o do Orbit (o mesmo que gera a
 * Tabela de Vendas). Exceção: empreendimento de terceiros mantém o nome do CV.
 * Sem projeto no Orbit, usa o nome curto de NOME_CURTO quando houver.
 */
export function nomeEmpreendimento(
  e: { nome: string; projeto?: string | null; terceiros?: boolean } | null | undefined,
  nomeCv: string,
): string {
  const nome = !e ? nomeCv : e.projeto && !e.terceiros ? e.projeto : (e.nome || nomeCv);
  return NOME_CURTO[nome.trim()] ?? nome;
}

/** Pergunta de confirmação ao ligar/desligar a Jornada (pesquisas) de um cliente. */
export function confirmacaoJornada(nome: string, ligar: boolean, unidades: number): string {
  const un = `${unidades} ${unidades === 1 ? 'unidade' : 'unidades'}`;
  return ligar
    ? `Ativar a Jornada de ${nome}?\n\nEle(a) passa a poder receber as pesquisas de satisfação (${un}), conforme as pesquisas ativas e a aba Envios.`
    : `Desativar a Jornada de ${nome}?\n\nEle(a) deixa de receber as pesquisas de satisfação (${un}). Convites já enviados não são desfeitos.`;
}
