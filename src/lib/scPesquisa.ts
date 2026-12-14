// Sucesso do Cliente — regras puras das pesquisas (fase 2), usadas pelo editor
// no Orbit e pela página pública /pesquisa/<token>. Sem import do Supabase, para
// a página pública não carregar o resto do app. As mesmas regras valem no banco
// (sc_normalizar_conteudo, sc_responder_pesquisa, sc_sentimento em
// supabase/migrations/20261213100000_sucesso_cliente_pesquisas.sql).

export type Escala = 'nps' | 'csat' | 'ces';
export type TipoPergunta = Escala | 'texto' | 'escolha' | 'multipla' | 'sim_nao';
export type Gatilho = 'contrato' | 'obra' | 'vistoria' | 'chaves' | 'pos_entrega' | 'um_ano' | 'manual';
export type Canal = 'email' | 'whatsapp' | 'whatsapp_email';
export type Sentimento = 'positivo' | 'neutro' | 'negativo';
export type TipoAcao = 'nenhuma' | 'indicacao' | 'depoimento' | 'link';

export interface Pergunta {
  id: string;
  tipo: TipoPergunta;
  titulo: string;
  obrigatoria?: boolean;
  /** Pergunta de nota ou do motivo: não sai nem muda de tipo. */
  fixa?: boolean;
  opcoes?: string[];
  rotulo_min?: string;
  rotulo_max?: string;
}

export interface VisualPesquisa {
  titulo?: string;
  introducao?: string;
  agradecimento?: string;
  /** #RRGGBB; padrão azul da LP. */
  cor?: string;
  capa_url?: string;
}

export interface AcaoPromotor {
  tipo: TipoAcao;
  titulo?: string;
  texto?: string;
  botao?: string;
  link?: string;
}

/** Textos do e-mail do convite e do lembrete (o link entra como botão). */
export interface MensagensEmail {
  assunto?: string;
  texto?: string;
  lembrete_assunto?: string;
  lembrete_texto?: string;
  botao?: string;
}

export interface ConteudoPesquisa {
  perguntas: Pergunta[];
  visual: VisualPesquisa;
  acao_promotor: AcaoPromotor;
  mensagens: MensagensEmail;
}

/** Respostas da página: id da pergunta → valor. */
export type Respostas = Record<string, number | string | string[] | undefined>;

export const COR_PADRAO = '#0056B3';
export const LIMITE_PERGUNTAS = 20;
export const DIAS_VALIDADE = 15;
export const DIAS_LEMBRETE = 3;

/** Pesquisa ativa precisa do assunto e do texto do e-mail (igual ao banco). */
export const emailCompleto = (m: MensagensEmail | undefined) => !!m?.assunto?.trim() && !!m?.texto?.trim();

export const ESCALAS: Record<Escala, { min: number; max: number; nome: string; rotuloMin: string; rotuloMax: string }> = {
  nps: { min: 0, max: 10, nome: 'NPS (0 a 10)', rotuloMin: 'Nada provável', rotuloMax: 'Muito provável' },
  csat: { min: 1, max: 5, nome: 'CSAT (1 a 5)', rotuloMin: 'Muito insatisfeito', rotuloMax: 'Muito satisfeito' },
  ces: { min: 1, max: 7, nome: 'CES (1 a 7)', rotuloMin: 'Discordo totalmente', rotuloMax: 'Concordo totalmente' },
};

export const ehEscala = (t: TipoPergunta): t is Escala => t === 'nps' || t === 'csat' || t === 'ces';

export const TIPOS_PERGUNTA: Record<TipoPergunta, string> = {
  nps: 'Nota NPS (0 a 10)',
  csat: 'Satisfação CSAT (1 a 5)',
  ces: 'Esforço CES (1 a 7)',
  texto: 'Resposta escrita',
  escolha: 'Uma opção',
  multipla: 'Várias opções',
  sim_nao: 'Sim ou não',
};

/** Tipos que o editor deixa acrescentar (as escalas vêm da pesquisa pronta). */
export const TIPOS_NOVOS: TipoPergunta[] = ['texto', 'escolha', 'multipla', 'sim_nao'];

export const GATILHOS: Record<Gatilho, string> = {
  contrato: 'Compra',
  obra: 'Obra',
  vistoria: 'Vistoria',
  chaves: 'Entrega das chaves',
  pos_entrega: 'Pós-entrega',
  um_ano: 'Um ano de entrega',
  manual: 'Manual',
};

export const CANAIS: Record<Canal, string> = {
  email: 'E-mail',
  whatsapp: 'WhatsApp',
  whatsapp_email: 'WhatsApp e, sem resposta, e-mail',
};

/** Frase do quando: "7 dias após o contrato ou a venda na Tabela de Vendas". */
export function descricaoGatilho(g: Gatilho, prazo: number | null): string {
  const d = (n: number | null) => (n === 1 ? '1 dia' : `${n ?? 0} dias`);
  switch (g) {
    case 'contrato': return `${d(prazo)} após o contrato ou a venda na Tabela de Vendas`;
    case 'obra': return `A cada ${d(prazo)} durante a obra e após visita à obra`;
    case 'vistoria': return `${d(prazo)} após a vistoria`;
    case 'chaves': return `${d(prazo)} após a entrega das chaves`;
    case 'pos_entrega': return `${d(prazo)} após a entrega das chaves`;
    case 'um_ano': return `${d(prazo)} após a entrega das chaves`;
    case 'manual': return 'Envio manual, por cliente e unidade';
  }
}

/** Leitura da nota: NPS 9–10 / 7–8 / 0–6; CSAT 4–5 / 3 / 1–2; CES 5–7 / 4 / 1–3. */
export function sentimento(indicador: Escala, nota: number): Sentimento {
  if (indicador === 'nps') return nota >= 9 ? 'positivo' : nota >= 7 ? 'neutro' : 'negativo';
  if (indicador === 'csat') return nota >= 4 ? 'positivo' : nota === 3 ? 'neutro' : 'negativo';
  return nota >= 5 ? 'positivo' : nota === 4 ? 'neutro' : 'negativo';
}

export interface Variaveis { nome?: string | null; empreendimento?: string | null; unidade?: string | null }

/** Troca {nome}, {empreendimento} e {unidade}; sem valor, some com o espaço que sobrar. */
export function aplicarVariaveis(texto: string | undefined, v: Variaveis): string {
  if (!texto) return '';
  return texto
    .replace(/\{(nome|empreendimento|unidade)\}/g, (_, k: keyof Variaveis) => (v[k] ?? '').trim())
    .replace(/ +([,.!?])/g, '$1')
    .replace(/,([.!?])/g, '$1')
    .replace(/ {2,}/g, ' ')
    .trim();
}

/** Identificador novo, curto e sem repetir os existentes. */
export function novoIdPergunta(existentes: string[]): string {
  let n = existentes.length + 1;
  while (existentes.includes(`p${n}`)) n++;
  return `p${n}`;
}

export function novaPergunta(tipo: TipoPergunta, existentes: string[]): Pergunta {
  const p: Pergunta = { id: novoIdPergunta(existentes), tipo, titulo: '', obrigatoria: false };
  if (tipo === 'escolha' || tipo === 'multipla') p.opcoes = ['Opção 1', 'Opção 2'];
  return p;
}

/** Acrescenta a pergunta antes do motivo (que é sempre a última). */
export function inserirAntesDoMotivo(perguntas: Pergunta[], nova: Pergunta): Pergunta[] {
  const i = perguntas.findIndex(p => p.id === 'motivo');
  if (i < 0) return [...perguntas, nova];
  return [...perguntas.slice(0, i), nova, ...perguntas.slice(i)];
}

/** Move a pergunta uma posição; a do motivo não sai do fim e nada passa dela. */
export function moverPergunta(perguntas: Pergunta[], id: string, delta: -1 | 1): Pergunta[] {
  const i = perguntas.findIndex(p => p.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= perguntas.length) return perguntas;
  if (perguntas[i].id === 'motivo' || perguntas[j].id === 'motivo') return perguntas;
  const out = [...perguntas];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

const HTTPS = /^https:\/\/\S+$/;
const COR = /^#[0-9a-fA-F]{6}$/;

/** Primeiro problema do conteúdo (mesmas regras do banco), ou null. */
export function validarConteudo(c: ConteudoPesquisa, escalas: Escala[]): string | null {
  const ps = c.perguntas;
  if (!ps.length) return 'A pesquisa precisa de pelo menos uma pergunta.';
  if (ps.length > LIMITE_PERGUNTAS) return `Use no máximo ${LIMITE_PERGUNTAS} perguntas.`;
  const vistas = new Set<string>();
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    const n = i + 1;
    if (!/^[a-z0-9_]{1,40}$/.test(p.id) || vistas.has(p.id)) return `Pergunta ${n}: identificador inválido ou repetido.`;
    vistas.add(p.id);
    if (!p.titulo.trim()) return `A pergunta ${n} está sem texto.`;
    if (p.titulo.length > 300) return `Pergunta ${n}: texto longo demais (máximo de 300 caracteres).`;
    if (p.tipo === 'escolha' || p.tipo === 'multipla') {
      const ops = p.opcoes ?? [];
      if (ops.length < 2 || ops.length > 12) return `Pergunta ${n}: informe de 2 a 12 opções.`;
      if (ops.some(o => !o.trim() || o.length > 120)) return `Pergunta ${n}: há opção vazia ou longa demais (máximo de 120 caracteres).`;
      if (new Set(ops.map(o => o.trim())).size !== ops.length) return `Pergunta ${n}: há opções repetidas.`;
    }
  }
  const usadas = ps.filter(p => ehEscala(p.tipo)).map(p => p.tipo).sort();
  if (usadas.join() !== [...escalas].sort().join()) return 'As perguntas de nota desta pesquisa não podem ser removidas nem trocadas.';
  const ultima = ps[ps.length - 1];
  if (ultima.id !== 'motivo' || ultima.tipo !== 'texto') return 'A última pergunta é sempre a do motivo da nota.';

  const v = c.visual;
  if (v.cor && !COR.test(v.cor)) return 'Cor inválida: use o formato #RRGGBB.';
  if (v.capa_url && !HTTPS.test(v.capa_url)) return 'A imagem de capa precisa de um endereço começando com https://.';
  if ((v.titulo ?? '').length > 120 || (v.introducao ?? '').length > 600 || (v.agradecimento ?? '').length > 600) {
    return 'Título até 120 caracteres; abertura e agradecimento até 600.';
  }
  const a = c.acao_promotor;
  if (a.tipo === 'link' && !HTTPS.test(a.link ?? '')) return 'Informe o endereço (https://) do botão para quem deu nota alta.';
  if ((a.titulo ?? '').length > 120 || (a.texto ?? '').length > 600 || (a.botao ?? '').length > 40) {
    return 'Ação para promotores: título até 120, texto até 600 e botão até 40 caracteres.';
  }
  const m = c.mensagens ?? {};
  if ((m.assunto ?? '').length > 120 || (m.lembrete_assunto ?? '').length > 120
    || (m.texto ?? '').length > 2000 || (m.lembrete_texto ?? '').length > 2000 || (m.botao ?? '').length > 40) {
    return 'E-mail: assuntos até 120 caracteres, textos até 2.000 e botão até 40.';
  }
  return null;
}

const vazia = (v: Respostas[string]) =>
  v === undefined || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && v.length === 0);

/** Primeira pergunta obrigatória sem resposta (para levar o cliente até ela), ou null. */
export function primeiraPendente(perguntas: Pergunta[], r: Respostas): Pergunta | null {
  return perguntas.find(p => (p.obrigatoria || ehEscala(p.tipo)) && vazia(r[p.id])) ?? null;
}

/** Só as respostas preenchidas, no formato da RPC (texto aparado). */
export function respostasParaEnvio(perguntas: Pergunta[], r: Respostas): Record<string, number | string | string[]> {
  const out: Record<string, number | string | string[]> = {};
  for (const p of perguntas) {
    const v = r[p.id];
    if (vazia(v)) continue;
    out[p.id] = typeof v === 'string' ? v.trim() : (v as number | string[]);
  }
  return out;
}

/** Celular de indicação: só dígitos, com 55 na frente quando vier com DDD. Null se inválido. */
export function normalizarCelular(v: string): string | null {
  let d = v.replace(/\D/g, '');
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  return d.length === 12 || d.length === 13 ? d : null;
}

/** "(82) 99999-1234" enquanto digita; até 11 dígitos (DDD + número). */
export function mascaraCelular(v: string): string {
  const d = v.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2) return d ? `(${d}` : '';
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  const corte = d.length === 11 ? 7 : 6;
  return `(${d.slice(0, 2)}) ${d.slice(2, corte)}-${d.slice(corte)}`;
}

export const emailValido =(v: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.trim());

export interface IndicacaoForm { nome: string; celular: string; email: string }

/** Problema da lista de indicações (mesmas regras do banco), ou null. Linhas vazias são ignoradas. */
export function validarIndicacoes(lista: IndicacaoForm[]): string | null {
  const preenchidas = lista.filter(i => i.nome.trim() || i.celular.trim() || i.email.trim());
  if (!preenchidas.length) return 'Indique pelo menos uma pessoa.';
  if (preenchidas.length > 3) return 'Indique no máximo 3 pessoas.';
  for (const i of preenchidas) {
    const nome = i.nome.trim();
    if (!nome) return 'Informe o nome de quem você indica.';
    if (i.celular.trim() && !normalizarCelular(i.celular)) return `Celular de ${nome} inválido: informe DDD e número.`;
    if (i.email.trim() && !emailValido(i.email)) return `E-mail de ${nome} inválido.`;
    if (!i.celular.trim() && !i.email.trim()) return `Informe o celular ou o e-mail de ${nome}.`;
  }
  return null;
}

/** "compra" → "Compra"; "obra:2" → "Obra, ciclo 2"; "manual:CH-1" → "Manual · CH-1". */
export function rotuloEvento(evento: string): string {
  const [tipo, resto] = [evento.split(':')[0], evento.slice(evento.indexOf(':') + 1)];
  switch (tipo) {
    case 'compra': return 'Compra';
    case 'vistoria': return 'Vistoria';
    case 'chaves': return 'Entrega das chaves';
    case 'pos_entrega': return 'Pós-entrega';
    case 'um_ano': return 'Um ano de entrega';
    case 'obra': return `Obra, ciclo ${resto}`;
    case 'visita': return 'Visita à obra';
    case 'teste': return 'Teste';
    case 'manual': return /^\d{8}-\d{6}$/.test(resto) ? 'Manual' : `Manual · ${resto}`;
    default: return evento;
  }
}

export const STATUS_MENSAGEM: Record<string, string> = {
  pendente: 'Na fila',
  enviada: 'Enviado',
  entregue: 'Entregue',
  aberta: 'Aberto',
  clicada: 'Clicado',
  falhou: 'Falhou',
  cancelada: 'Cancelado',
};

export const SITUACAO_CANDIDATO: Record<string, string> = {
  enviar: 'Sai hoje',
  adiado: 'Adiado (recebeu pesquisa há menos de 30 dias)',
  sem_email: 'Sem e-mail',
  bloqueado: 'Contato bloqueado',
  descadastrado: 'Pediu para não receber',
};

/** Fase da jornada em que a pesquisa sai, pelo gatilho. Manual pode sair em qualquer fase. */
const FASE_DO_GATILHO: Record<Gatilho, string> = {
  contrato: 'Compra', obra: 'Obra', vistoria: 'Vistoria', chaves: 'Entregue', pos_entrega: 'Entregue', um_ano: 'Entregue', manual: 'Qualquer fase',
};
export const faseDoGatilho = (g: Gatilho) => FASE_DO_GATILHO[g];
