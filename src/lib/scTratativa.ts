// Sucesso do Cliente — fase 4: tratativas e perfil completo do cliente.
// Regras puras (testadas em scTratativa.test.ts); o banco aplica as mesmas
// regras em 20261213140000_sucesso_cliente_tratativas.sql.
import type { Escala, Sentimento } from './scPesquisa';

export type StatusTratativa = 'aberta' | 'em_andamento' | 'resolvida';
export const STATUS_TRATATIVA: Record<StatusTratativa, string> = {
  aberta: 'Aberta', em_andamento: 'Em andamento', resolvida: 'Resolvida',
};

/** Fases da jornada que uma regra pode escolher (encerrada não abre tratativa por regra própria). */
export type FaseRegra = 'compra' | 'obra' | 'vistoria' | 'entregue';
export const FASES_REGRA: { id: FaseRegra; label: string }[] = [
  { id: 'compra', label: 'Compra' }, { id: 'obra', label: 'Obra' }, { id: 'vistoria', label: 'Vistoria' }, { id: 'entregue', label: 'Entregue' },
];

export const PRAZO_PADRAO_HORAS = 48;

export type Prioridade = 'baixa' | 'normal' | 'alta' | 'urgente';
export const PRIORIDADES: { id: Prioridade; label: string }[] = [
  { id: 'baixa', label: 'Baixa' }, { id: 'normal', label: 'Normal' }, { id: 'alta', label: 'Alta' }, { id: 'urgente', label: 'Urgente' },
];

export type CanalContato = 'telefone' | 'whatsapp' | 'email' | 'presencial' | 'visita' | 'outro';
export const CANAIS_CONTATO: { id: CanalContato; label: string }[] = [
  { id: 'telefone', label: 'Telefone' }, { id: 'whatsapp', label: 'WhatsApp' }, { id: 'email', label: 'E-mail' },
  { id: 'presencial', label: 'Presencial' }, { id: 'visita', label: 'Visita à obra' }, { id: 'outro', label: 'Outro' },
];

export interface ContatoTratativa {
  id: string;
  tratativa_id: string;
  canal: CanalContato;
  em: string;
  resumo: string;
  combinado: string | null;
  combinado_ate: string | null;
  autor: string | null;
  criado_em: string;
}

export interface AnexoTratativa {
  id: string;
  tratativa_id: string;
  nome: string;
  caminho: string;
  tamanho: number;
  tipo: string;
  autor: string | null;
  criado_em: string;
}

export interface ItemCatalogo {
  id: string;
  tipo: 'categoria' | 'subcategoria' | 'setor';
  nome: string;
  pai_id: string | null;
  ativa: boolean;
  ordem: number;
}

/** Itens do catálogo de um tipo, na ordem de exibição (inativos só se `incluirInativos` ou se forem o atual). */
export function itensCatalogo(catalogo: ItemCatalogo[], tipo: ItemCatalogo['tipo'], opts: { pai?: string | null; manter?: string | null; incluirInativos?: boolean } = {}): ItemCatalogo[] {
  return catalogo
    .filter(i => i.tipo === tipo && (opts.pai === undefined || i.pai_id === opts.pai) && (i.ativa || opts.incluirInativos || i.id === opts.manter))
    .sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome, 'pt-BR'));
}

/** Pede causa e solução para resolver; devolve o aviso ou null quando está completo. */
export function faltaParaResolver(d: { causa?: string | null; solucao?: string | null }): string | null {
  if (!d.causa?.trim()) return 'Informe a causa.';
  if (!d.solucao?.trim()) return 'Informe a solução.';
  return null;
}

export const DIAS_REINCIDENCIA = 90;

/**
 * Reincidência: já houve, para a MESMA unidade e a MESMA categoria, outra tratativa
 * aberta nos 90 dias anteriores à abertura desta. Sem categoria ou sem unidade, não se aplica.
 */
export function reincidente(
  t: Pick<TratativaSc, 'id' | 'idreserva_cv' | 'categoria_id' | 'aberta_em'>,
  todas: Pick<TratativaSc, 'id' | 'idreserva_cv' | 'categoria_id' | 'aberta_em'>[],
): boolean {
  if (!t.categoria_id || t.idreserva_cv == null) return false;
  const fim = new Date(t.aberta_em).getTime();
  const inicio = fim - DIAS_REINCIDENCIA * 86_400_000;
  return todas.some(o => {
    if (o.id === t.id || o.idreserva_cv !== t.idreserva_cv || o.categoria_id !== t.categoria_id) return false;
    const aberta = new Date(o.aberta_em).getTime();
    return aberta < fim && aberta >= inicio;
  });
}

/** Duração em linguagem de gente: "25 min", "3 h", "2 dias e 4 h". */
export function duracaoHumana(ms: number): string {
  const min = Math.max(0, Math.round(ms / 60_000));
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} h`;
  const dias = Math.floor(h / 24);
  const resto = h % 24;
  return resto ? `${dias} dias e ${resto} h` : `${dias} dias`;
}

/** Tempo entre a abertura e o primeiro contato com o cliente; null se ainda não houve. */
export function tempoAtePrimeiroRetorno(t: Pick<TratativaSc, 'aberta_em' | 'primeiro_contato_em'>): number | null {
  if (!t.primeiro_contato_em) return null;
  return Math.max(0, new Date(t.primeiro_contato_em).getTime() - new Date(t.aberta_em).getTime());
}

export interface NotaTratativa {
  id: string;
  tratativa_id: string;
  tipo: 'abertura' | 'nota' | 'status' | 'responsavel' | 'prazo' | 'reabertura' | 'classificacao';
  texto: string;
  autor: string | null;
  criada_em: string;
}

export interface TratativaSc {
  id: string;
  resposta_id: string;
  pesquisa_id: string;
  idpessoa_cv: number | null;
  idreserva_cv: number | null;
  idempreendimento_cv: number | null;
  fase: FaseRegra | null;
  indicador: Escala;
  nota: number;
  sentimento: Sentimento;
  origem: 'automatica' | 'manual';
  status: StatusTratativa;
  responsavel: string | null;
  avisar: string[];
  prazo: string;
  desfecho: string | null;
  aberta_em: string;
  aberta_por: string | null;
  resolvida_em: string | null;
  resolvida_por: string | null;
  sc_tratativa_notas: NotaTratativa[];
  // Ciclo da tratativa (migração 20261213200000). Opcionais: linhas antigas não têm.
  categoria_id?: string | null;
  subcategoria_id?: string | null;
  setor_id?: string | null;
  prioridade?: Prioridade;
  causa?: string | null;
  solucao?: string | null;
  reaberturas?: number;
  reaberta_em?: string | null;
  primeiro_contato_em?: string | null;
  /** Comentário do cliente na resposta que originou a tratativa (sc_respostas.motivo). */
  comentario?: string | null;
}

export interface RegraTratativa {
  id: string;
  idempreendimento_cv: number | null;
  fase: FaseRegra | null;
  responsavel: string | null;
  avisar: string[];
  prazo_horas: number;
}

export const ehRegraPadrao = (r: Pick<RegraTratativa, 'idempreendimento_cv' | 'fase'>) =>
  r.idempreendimento_cv == null && r.fase == null;

/** Regra que vale: empreendimento + fase > empreendimento > fase > padrão (igual a sc_regra_tratativa). */
export function regraAplicavel(regras: RegraTratativa[], emp: number | null, fase: FaseRegra | null): RegraTratativa | undefined {
  const peso = (r: RegraTratativa) => (r.idempreendimento_cv != null ? 2 : 0) + (r.fase != null ? 1 : 0);
  return regras
    .filter(r => (r.idempreendimento_cv == null || r.idempreendimento_cv === emp) && (r.fase == null || r.fase === fase))
    .sort((a, b) => peso(b) - peso(a))[0];
}

/** Ordem de exibição das regras: padrão, depois por empreendimento e fase. */
export function ordenarRegras(regras: RegraTratativa[], nomeEmp: (id: number) => string): RegraTratativa[] {
  const ordemFase = (f: FaseRegra | null) => (f ? FASES_REGRA.findIndex(x => x.id === f) : -1);
  return [...regras].sort((a, b) => {
    if (ehRegraPadrao(a) !== ehRegraPadrao(b)) return ehRegraPadrao(a) ? -1 : 1;
    const ea = a.idempreendimento_cv == null ? '' : nomeEmp(a.idempreendimento_cv);
    const eb = b.idempreendimento_cv == null ? '' : nomeEmp(b.idempreendimento_cv);
    return ea.localeCompare(eb, 'pt-BR') || ordemFase(a.fase) - ordemFase(b.fase);
  });
}

/** Prazo em horas, por extenso: "48 horas", "3 dias", "1 dia e 12 horas". */
export function horasPorExtenso(h: number): string {
  if (h < 72) return `${h} ${h === 1 ? 'hora' : 'horas'}`;
  const dias = Math.floor(h / 24);
  const horas = h % 24;
  return horas ? `${dias} dias e ${horas} ${horas === 1 ? 'hora' : 'horas'}` : `${dias} dias`;
}

export const atrasada = (t: Pick<TratativaSc, 'status' | 'prazo'>, agora: number) =>
  t.status !== 'resolvida' && new Date(t.prazo).getTime() < agora;

/** "vence em 5 h", "vence em 2 dias", "venceu há 3 h"; resolvida: vazio. */
export function prazoRelativo(t: Pick<TratativaSc, 'status' | 'prazo'>, agora: number): string {
  if (t.status === 'resolvida') return '';
  const diff = new Date(t.prazo).getTime() - agora;
  const horas = Math.max(1, Math.round(Math.abs(diff) / 3_600_000));
  const texto = horas < 48 ? `${horas} h` : `${Math.round(horas / 24)} dias`;
  return diff >= 0 ? `vence em ${texto}` : `venceu há ${texto}`;
}

export type FiltroTratativa = 'pendentes' | 'atrasadas' | 'minhas' | 'sem_responsavel' | 'resolvidas' | 'todas';

export function filtrarTratativas<T extends Pick<TratativaSc, 'status' | 'prazo' | 'responsavel' | 'idempreendimento_cv'>>(
  lista: T[], filtro: FiltroTratativa, usuario: string | null, agora: number, empreendimento?: number | null,
): T[] {
  return lista.filter(t => {
    if (empreendimento != null && t.idempreendimento_cv !== empreendimento) return false;
    if (filtro === 'pendentes') return t.status !== 'resolvida';
    if (filtro === 'atrasadas') return atrasada(t, agora);
    if (filtro === 'minhas') return t.status !== 'resolvida' && !!usuario && t.responsavel === usuario;
    if (filtro === 'sem_responsavel') return t.status !== 'resolvida' && !t.responsavel;
    if (filtro === 'resolvidas') return t.status === 'resolvida';
    return true;
  });
}

export function contarTratativas(lista: Pick<TratativaSc, 'status' | 'prazo' | 'responsavel'>[], usuario: string | null, agora: number) {
  return {
    pendentes: lista.filter(t => t.status !== 'resolvida').length,
    atrasadas: lista.filter(t => atrasada(t, agora)).length,
    minhas: lista.filter(t => t.status !== 'resolvida' && !!usuario && t.responsavel === usuario).length,
    sem_responsavel: lista.filter(t => t.status !== 'resolvida' && !t.responsavel).length,
    resolvidas: lista.filter(t => t.status === 'resolvida').length,
    todas: lista.length,
  };
}

/** Pendentes primeiro, pelo prazo mais próximo; resolvidas depois, das mais recentes. */
export function ordenarTratativas<T extends Pick<TratativaSc, 'status' | 'prazo' | 'resolvida_em' | 'aberta_em'>>(lista: T[]): T[] {
  return [...lista].sort((a, b) => {
    const ra = a.status === 'resolvida', rb = b.status === 'resolvida';
    if (ra !== rb) return ra ? 1 : -1;
    if (!ra) return a.prazo.localeCompare(b.prazo);
    return (b.resolvida_em ?? b.aberta_em).localeCompare(a.resolvida_em ?? a.aberta_em);
  });
}

// ── Resumo por cliente (lista de clientes) ───────────────────────────────────

export interface RespostaResumo {
  /** Só vem na consulta da fila de prioridades. */
  id?: string;
  idreserva_cv?: number | null;
  idpessoa_cv: number | null;
  indicador: Escala;
  nota: number;
  sentimento: Sentimento;
  respondido_em: string;
}

export interface ResumoCliente {
  /** Resposta mais recente. */
  ultima: RespostaResumo | null;
  respostas: number;
  tratativasPendentes: number;
}

export function resumirPorCliente(
  respostas: RespostaResumo[], tratativas: Pick<TratativaSc, 'idpessoa_cv' | 'status'>[],
): Map<number, ResumoCliente> {
  const out = new Map<number, ResumoCliente>();
  const de = (id: number) => {
    let r = out.get(id);
    if (!r) { r = { ultima: null, respostas: 0, tratativasPendentes: 0 }; out.set(id, r); }
    return r;
  };
  for (const r of respostas) {
    if (r.idpessoa_cv == null) continue;
    const c = de(r.idpessoa_cv);
    c.respostas += 1;
    if (!c.ultima || r.respondido_em > c.ultima.respondido_em) c.ultima = r;
  }
  for (const t of tratativas) {
    if (t.idpessoa_cv == null || t.status === 'resolvida') continue;
    de(t.idpessoa_cv).tratativasPendentes += 1;
  }
  return out;
}

// ── Indicadores do cliente (perfil) ──────────────────────────────────────────

/**
 * sc_respostas.convite_id é único: o PostgREST devolve a resposta do convite como
 * OBJETO (ou null quando não respondeu), não como lista. Aceitamos os dois
 * formatos para não depender de como a relação é descrita.
 */
export type RelacaoResposta<T> = T | T[] | null | undefined;

export function respostasDoConvite<T>(r: RelacaoResposta<T>): T[] {
  if (r == null) return [];
  return Array.isArray(r) ? r : [r];
}

export interface ConviteParaIndicador {
  respondido_em: string | null;
  sc_respostas: RelacaoResposta<{ indicador: Escala; nota: number; sentimento: Sentimento; respondido_em: string }>;
}

export interface IndicadorCliente {
  indicador: Escala;
  ultima: number;
  ultimaSentimento: Sentimento;
  media: number;
  qtd: number;
}

/** Convites recebidos, respondidos e, por escala, a última nota e a média (escalas nunca se misturam). */
export function indicadoresCliente(convites: ConviteParaIndicador[]) {
  const respostas = convites.flatMap(c => respostasDoConvite(c.sc_respostas));
  const porIndicador: IndicadorCliente[] = [];
  for (const ind of ['nps', 'csat', 'ces'] as Escala[]) {
    const lista = respostas.filter(r => r.indicador === ind).sort((a, b) => b.respondido_em.localeCompare(a.respondido_em));
    if (!lista.length) continue;
    porIndicador.push({
      indicador: ind,
      ultima: lista[0].nota,
      ultimaSentimento: lista[0].sentimento,
      media: Math.round((lista.reduce((s, r) => s + r.nota, 0) / lista.length) * 10) / 10,
      qtd: lista.length,
    });
  }
  const recebidas = convites.length;
  const respondidas = convites.filter(c => c.respondido_em).length;
  return {
    recebidas,
    respondidas,
    taxa: recebidas ? Math.round((respondidas / recebidas) * 100) : null,
    porIndicador,
  };
}

// ── Linha do tempo do cliente ────────────────────────────────────────────────

export type TipoEvento =
  | 'convite' | 'email' | 'abriu' | 'clicou' | 'falha' | 'resposta' | 'indicacao' | 'depoimento'
  | 'tratativa' | 'alteracao' | 'visita' | 'descadastro';

export interface EventoLinha {
  id: string;
  em: string;
  tipo: TipoEvento;
  titulo: string;
  detalhe?: string;
  sentimento?: Sentimento;
  /** Id da resposta (só no evento de resposta): permite abrir uma tratativa a partir dele. */
  respostaId?: string;
  /** Respostas completas (só no evento de resposta). */
  respostas?: { titulo: string; valor: string }[];
  /** Quem fez (só na alteração de cadastro). */
  autor?: string;
  /** Campo alterado, antes e depois (só na alteração de cadastro, quando conhecidos). */
  mudanca?: { campo: string; antes: string; depois: string };
}

export interface ConviteHistorico {
  id: string;
  pesquisa_id: string;
  idreserva_cv: number | null;
  evento: string;
  origem: 'automatico' | 'manual' | 'teste';
  criado_em: string;
  sc_mensagens: {
    tipo: 'convite' | 'lembrete' | string;
    destino?: string;
    erro?: string | null;
    enviada_em: string | null;
    aberta_em?: string | null;
    clicada_em?: string | null;
    falha_em?: string | null;
  }[];
  sc_respostas: RelacaoResposta<{
    id?: string;
    indicador: Escala;
    nota: number;
    sentimento: Sentimento;
    motivo: string | null;
    respondido_em: string;
    respostas?: { id: string; tipo: string; titulo: string; valor: unknown }[];
    sc_indicacoes?: { nome: string; criado_em: string }[];
    sc_depoimentos?: { texto: string; autoriza_publicar: boolean; criado_em: string }[];
  }>;
}

export interface HistoricoCliente {
  convites: ConviteHistorico[];
  tratativas: Pick<TratativaSc, 'id' | 'pesquisa_id' | 'sc_tratativa_notas'>[];
  alteracoes: { id: string; em: string; texto: string; usuario: string | null; campo?: string; antes?: string; depois?: string }[];
  visitas: { id: string; data: string; empreendimento: string }[];
  descadastrado_em: string | null;
}

export interface NomesLinha {
  pesquisa: (id: string) => string;
  unidade: (idreserva: number | null) => string;
  usuario: (id: string | null) => string;
  evento: (evento: string) => string;
}

export const ROTULO_ESCALA: Record<Escala, string> = { nps: 'NPS', csat: 'CSAT', ces: 'CES' };

/** Valor de uma resposta para leitura humana. */
export function valorResposta(tipo: string, v: unknown): string {
  if (v == null || v === '') return '—';
  if (Array.isArray(v)) return v.join(', ');
  if (tipo === 'sim_nao') return v === 'sim' ? 'Sim' : v === 'nao' ? 'Não' : String(v);
  return String(v);
}

const TITULO_NOTA: Record<NotaTratativa['tipo'], string> = {
  abertura: 'Tratativa aberta', nota: 'Anotação na tratativa', status: 'Tratativa atualizada',
  responsavel: 'Tratativa atualizada', prazo: 'Tratativa atualizada',
  reabertura: 'Tratativa reaberta', classificacao: 'Tratativa classificada',
};

/** Tudo o que aconteceu com o cliente, do mais recente para o mais antigo. */
export function montarLinhaDoTempo(h: HistoricoCliente, nomes: NomesLinha): EventoLinha[] {
  const ev: EventoLinha[] = [];
  for (const c of h.convites ?? []) {
    const pesquisa = nomes.pesquisa(c.pesquisa_id);
    const onde = [nomes.evento(c.evento), nomes.unidade(c.idreserva_cv)].filter(Boolean).join(' · ');
    ev.push({
      id: `c-${c.id}`, em: c.criado_em, tipo: 'convite', titulo: `Convite: ${pesquisa}`,
      detalhe: [onde, c.origem === 'manual' ? 'manual' : 'automático'].filter(Boolean).join(' · '),
    });
    (c.sc_mensagens ?? []).forEach((m, i) => {
      const qual = m.tipo === 'lembrete' ? 'Lembrete' : 'E-mail do convite';
      if (m.enviada_em) ev.push({ id: `m-${c.id}-${i}-e`, em: m.enviada_em, tipo: 'email', titulo: `${qual} enviado: ${pesquisa}`, detalhe: m.destino });
      if (m.aberta_em) ev.push({ id: `m-${c.id}-${i}-a`, em: m.aberta_em, tipo: 'abriu', titulo: `Abriu o e-mail: ${pesquisa}` });
      if (m.clicada_em) ev.push({ id: `m-${c.id}-${i}-c`, em: m.clicada_em, tipo: 'clicou', titulo: `Clicou no link do e-mail: ${pesquisa}` });
      if (m.falha_em) ev.push({ id: `m-${c.id}-${i}-f`, em: m.falha_em, tipo: 'falha', titulo: `Falha no e-mail: ${pesquisa}`, detalhe: m.erro ?? undefined });
    });
    for (const r of respostasDoConvite(c.sc_respostas)) {
      ev.push({
        id: `r-${c.id}`, em: r.respondido_em, tipo: 'resposta', sentimento: r.sentimento, respostaId: r.id,
        titulo: `Respondeu ${pesquisa}: nota ${r.nota} (${ROTULO_ESCALA[r.indicador]})`,
        detalhe: r.motivo ? `“${r.motivo}”` : undefined,
        respostas: (r.respostas ?? []).filter(q => q.id !== 'motivo' && !['nps', 'csat', 'ces'].includes(q.tipo))
          .map(q => ({ titulo: q.titulo, valor: valorResposta(q.tipo, q.valor) })),
      });
      const ind = r.sc_indicacoes ?? [];
      if (ind.length) {
        ev.push({
          id: `i-${c.id}`, em: ind.map(i => i.criado_em).sort()[0], tipo: 'indicacao',
          titulo: ind.length === 1 ? 'Indicou 1 pessoa' : `Indicou ${ind.length} pessoas`, detalhe: ind.map(i => i.nome).join(', '),
        });
      }
      for (const [j, d] of (r.sc_depoimentos ?? []).entries()) {
        ev.push({
          id: `d-${c.id}-${j}`, em: d.criado_em, tipo: 'depoimento',
          titulo: d.autoriza_publicar ? 'Deixou um depoimento (autorizou publicar)' : 'Deixou um depoimento (sem autorização para publicar)',
          detalhe: `“${d.texto}”`,
        });
      }
    }
  }
  for (const t of h.tratativas ?? []) {
    for (const n of t.sc_tratativa_notas ?? []) {
      ev.push({
        id: `n-${n.id}`, em: n.criada_em, tipo: 'tratativa',
        titulo: `${TITULO_NOTA[n.tipo]}: ${nomes.pesquisa(t.pesquisa_id)}`,
        detalhe: `${n.texto} · ${n.autor ? nomes.usuario(n.autor) : 'automático'}`,
      });
    }
  }
  for (const a of h.alteracoes ?? []) {
    ev.push({
      id: `a-${a.id}`, em: a.em, tipo: 'alteracao', titulo: 'Cadastro alterado no Orbit', detalhe: `${a.texto} · ${a.usuario ?? 'sistema'}`,
      autor: a.usuario ?? 'sistema',
      ...(a.campo != null ? { mudanca: { campo: a.campo, antes: a.antes ?? 'vazio', depois: a.depois ?? 'vazio' } } : {}),
    });
  }
  for (const v of h.visitas ?? []) {
    // Data sem hora: meio-dia de Brasília, para não cair no dia anterior.
    ev.push({ id: `v-${v.id}`, em: `${v.data}T12:00:00-03:00`, tipo: 'visita', titulo: 'Visitou a obra', detalhe: v.empreendimento });
  }
  if (h.descadastrado_em) {
    ev.push({ id: 'descadastro', em: h.descadastrado_em, tipo: 'descadastro', titulo: 'Pediu para não receber mais pesquisas' });
  }
  return ev.sort((a, b) => new Date(b.em).getTime() - new Date(a.em).getTime());
}
