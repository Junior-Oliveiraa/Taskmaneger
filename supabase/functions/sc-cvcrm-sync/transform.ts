// Sucesso do Cliente: transformação pura do CVDW (CV CRM) para as tabelas sc_*.
// Sem Deno nem rede: testada em src/lib/sucessoClienteSync.test.ts.
//
// Entra:   /cvdw/reservas, /cvdw/vendas, /cvdw/distratos,
//          /cvdw/reservas/associados, /cvdw/pessoas/contatos.
// Sai:     empreendimentos, pessoas (titulares e associados), reservas vendidas
//          e o vínculo comprador × reserva.
//
// Vistoria, chaves e assistências NÃO vêm do CV (decisão de 2026-12-12): ficam
// em colunas manuais que a sincronização nunca envia.
//
// O documento (CPF/CNPJ) sai daqui só em dígitos, para a edge function gerar o
// HMAC; ele não é gravado.

// deno-lint-ignore no-explicit-any
export type Raw = Record<string, any>;

export interface EmpreendimentoSc {
  idempreendimento_cv: number;
  nome: string;
}

export interface PessoaSc {
  idpessoa_cv: number;
  nome: string;
  tipo_pessoa: 'PF' | 'PJ' | null;
  /** Só dígitos; a edge function troca por documento_hash + documento_final. */
  documento: string | null;
  email_cv: string | null;
  celular_cv: string | null;
  telefone_cv: string | null;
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
}

export interface VinculoSc {
  idreserva_cv: number;
  idpessoa_cv: number;
  papel: 'titular' | 'associado';
  tipo_associacao: string | null;
  ativo_cv: boolean;
}

export interface CargaSc {
  empreendimentos: EmpreendimentoSc[];
  pessoas: PessoaSc[];
  reservas: ReservaSc[];
  vinculos: VinculoSc[];
  estatisticas: {
    reservas: number;
    reservas_ativas: number;
    distratos: number;
    clientes: number;
    associados: number;
    sem_email: number;
    sem_celular: number;
    empreendimentos: number;
  };
}

export const texto = (v: unknown): string | null => {
  const s = typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim();
  return s === '' ? null : s;
};

/** "2026-10-22 09:51:03" (horário local do CV) → "2026-10-22"; datas zeradas viram nulo. */
export const dia = (v: unknown): string | null => {
  const s = texto(v);
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.startsWith('0000') ? null : s.slice(0, 10);
  // Algumas APIs do CV devolvem dd/mm/aaaa.
  const br = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s);
  return br && br[3] !== '0000' ? `${br[3]}-${br[2]}-${br[1]}` : null;
};

const id = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null;
};

/** 'S', 's', 'Sim', true, 1 → true. */
export const sim = (v: unknown): boolean => v === true || v === 1 || /^s/i.test(String(v ?? '').trim());

/** O CVDW marca linha removida com ativo = 'N'; ausente conta como ativo. */
const ativo = (v: unknown): boolean => String(v ?? '').trim().toUpperCase() !== 'N';

export const digitos = (v: unknown): string => String(v ?? '').replace(/\D/g, '');

export function documento(v: unknown): { documento: string | null; tipo: 'PF' | 'PJ' | null } {
  const d = digitos(v);
  if (d.length === 11) return { documento: d, tipo: 'PF' };
  if (d.length === 14) return { documento: d, tipo: 'PJ' };
  return { documento: null, tipo: null };
}

export function email(v: unknown): string | null {
  const s = texto(v)?.toLowerCase() ?? null;
  return s && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s) ? s : null;
}

/**
 * Telefone brasileiro em dígitos com DDI (5582999998888). Sem DDI assume 55.
 * O que não tiver DDD + 8 ou 9 dígitos vira nulo.
 */
export function telefone(v: unknown): string | null {
  let d = digitos(v);
  if (d.length < 10) return null;
  if (!d.startsWith('55') || d.length <= 11) d = `55${d}`;
  return d.length === 12 || d.length === 13 ? d : null;
}

/** Nome com espaços normalizados (o CV às vezes manda duplo espaço). */
const nome = (v: unknown): string | null => texto(v)?.replace(/\s+/g, ' ') ?? null;

/** Contato mais recente e ativo por pessoa. */
export function contatosPorPessoa(contatos: Raw[]): Map<number, { email: string | null; celular: string | null; telefone: string | null }> {
  const melhor = new Map<number, { ref: string; email: string | null; celular: string | null; telefone: string | null }>();
  for (const c of contatos) {
    const idp = id(c.idpessoa);
    if (!idp || !ativo(c.ativo)) continue;
    const novo = {
      ref: String(c.referencia_data ?? ''),
      email: email(c.email),
      celular: telefone(c.celular),
      telefone: telefone(c.telefone),
    };
    const atual = melhor.get(idp);
    if (!atual) { melhor.set(idp, novo); continue; }
    // Mais recente ganha; campo vazio no mais recente mantém o anterior.
    const [rec, ant] = novo.ref >= atual.ref ? [novo, atual] : [atual, novo];
    melhor.set(idp, {
      ref: rec.ref,
      email: rec.email ?? ant.email,
      celular: rec.celular ?? ant.celular,
      telefone: rec.telefone ?? ant.telefone,
    });
  }
  const out = new Map<number, { email: string | null; celular: string | null; telefone: string | null }>();
  // Na base real (1ª sincronização, 2026-12-12) a maioria dos celulares estava no
  // campo "telefone" do CV: sem celular, o telefone com formato de celular vale.
  melhor.forEach((v, k) => out.set(k, { email: v.email, celular: v.celular ?? (ehCelular(v.telefone) ? v.telefone : null), telefone: v.telefone }));
  return out;
}

/** 55 + DDD + 9 + 8 dígitos: formato de celular (fixo não recebe WhatsApp). */
export const ehCelular = (d: string | null): boolean => !!d && /^55\d{2}9\d{8}$/.test(d);

/**
 * Reserva que interessa ao pós-venda: virou venda (está em /vendas, venda = S
 * ou tem data de venda), teve distrato, ou já estava na base (para receber
 * cancelamento e distrato depois).
 */
export function ehDoPosVenda(r: Raw, vendas: Set<string>, distratos: Set<string>, existentes: Set<string>): boolean {
  const k = String(r.idreserva);
  return vendas.has(k) || distratos.has(k) || existentes.has(k) || sim(r.venda) || !!dia(r.data_venda);
}

export function montarCarga(
  reservasRaw: Raw[],
  vendasRaw: Raw[],
  distratosRaw: Raw[],
  associadosRaw: Raw[],
  contatosRaw: Raw[],
  existentes: Set<string> = new Set(),
): CargaSc {
  const vendaPor = new Map(vendasRaw.map(v => [String(v.idreserva), v]));
  const distratoPor = new Map(distratosRaw.filter(d => ativo(d.ativo)).map(d => [String(d.idreserva), d]));
  const vendas = new Set(vendaPor.keys());
  const distratos = new Set(distratoPor.keys());

  const reservas: ReservaSc[] = [];
  const empreendimentos = new Map<number, EmpreendimentoSc>();
  const pessoas = new Map<number, PessoaSc>();
  const vinculos = new Map<string, VinculoSc>();

  const guardarPessoa = (idp: number, nomeP: string | null, doc: unknown, emailReserva?: unknown) => {
    const atual = pessoas.get(idp);
    const { documento: d, tipo } = documento(doc);
    pessoas.set(idp, {
      idpessoa_cv: idp,
      nome: nomeP ?? atual?.nome ?? `Cliente ${idp}`,
      tipo_pessoa: tipo ?? atual?.tipo_pessoa ?? null,
      documento: d ?? atual?.documento ?? null,
      email_cv: atual?.email_cv ?? email(emailReserva),
      celular_cv: null,
      telefone_cv: null,
    });
  };

  for (const r of reservasRaw) {
    const idr = id(r.idreserva);
    const ide = id(r.idempreendimento);
    if (!idr || !ide || !ehDoPosVenda(r, vendas, distratos, existentes)) continue;

    const venda = vendaPor.get(String(idr));
    const distrato = distratoPor.get(String(idr));
    const situacao = texto(r.situacao);
    const ehDistrato = !!distrato || /distrat/i.test(situacao ?? '');
    const idcliente = id(r.idcliente);
    const emp = texto(r.empreendimento) ?? 'Sem empreendimento';

    reservas.push({
      idreserva_cv: idr,
      idempreendimento_cv: ide,
      empreendimento: emp,
      etapa: texto(r.etapa),
      bloco: texto(r.bloco),
      idunidade_cv: id(r.idunidade),
      unidade: texto(r.unidade),
      idcliente_cv: idcliente,
      situacao,
      data_venda: dia(venda?.data_venda ?? r.data_venda),
      data_contrato: dia(r.data_contrato),
      data_cancelamento: dia(r.data_cancelamento),
      distrato: ehDistrato,
      data_distrato: ehDistrato ? dia(distrato?.situacao_data) : null,
      ativo_cv: ativo(r.ativo),
    });
    if (!empreendimentos.has(ide)) empreendimentos.set(ide, { idempreendimento_cv: ide, nome: emp });

    if (idcliente) {
      guardarPessoa(idcliente, nome(r.cliente), r.documento_cliente, r.email);
      vinculos.set(`${idr}/${idcliente}`, { idreserva_cv: idr, idpessoa_cv: idcliente, papel: 'titular', tipo_associacao: null, ativo_cv: true });
    }
  }

  const idsReserva = new Set(reservas.map(r => r.idreserva_cv));
  const titularDe = new Map(reservas.map(r => [r.idreserva_cv, r.idcliente_cv]));
  for (const a of associadosRaw) {
    const idr = id(a.idreserva);
    const idp = id(a.idpessoa);
    if (!idr || !idp || !idsReserva.has(idr) || !ativo(a.ativo)) continue;
    if (titularDe.get(idr) === idp) continue; // o titular às vezes aparece também como associado
    guardarPessoa(idp, nome(a.nome), a.documento);
    vinculos.set(`${idr}/${idp}`, { idreserva_cv: idr, idpessoa_cv: idp, papel: 'associado', tipo_associacao: texto(a.tipo_associacao), ativo_cv: true });
  }

  const contatos = contatosPorPessoa(contatosRaw);
  pessoas.forEach(p => {
    const c = contatos.get(p.idpessoa_cv);
    if (!c) return;
    p.email_cv = c.email ?? p.email_cv;
    p.celular_cv = c.celular;
    p.telefone_cv = c.telefone;
  });

  const listaPessoas = [...pessoas.values()];
  const listaVinculos = [...vinculos.values()];
  return {
    empreendimentos: [...empreendimentos.values()],
    pessoas: listaPessoas,
    reservas,
    vinculos: listaVinculos,
    estatisticas: {
      reservas: reservas.length,
      reservas_ativas: reservas.filter(r => r.ativo_cv && !r.distrato && !r.data_cancelamento).length,
      distratos: reservas.filter(r => r.distrato).length,
      clientes: new Set(listaVinculos.filter(v => v.papel === 'titular').map(v => v.idpessoa_cv)).size,
      associados: listaVinculos.filter(v => v.papel === 'associado').length,
      sem_email: listaPessoas.filter(p => !p.email_cv).length,
      sem_celular: listaPessoas.filter(p => !p.celular_cv).length,
      empreendimentos: empreendimentos.size,
    },
  };
}
