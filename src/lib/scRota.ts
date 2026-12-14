// Sucesso do Cliente — endereços (rotas) do módulo.
// O app não tem roteador (a tela aberta fica em estado), então o módulo grava o
// que está aberto na própria URL, em parâmetros de busca, e lê de volta ao
// carregar a página e no botão Voltar:
//   ?secao=sucesso_cliente&aba=tratativas&tratativa=<id>&cliente=<idpessoa_cv>
// Outros parâmetros da URL (ex.: ?tarefa=) são preservados.

export type AbaSc = 'painel' | 'clientes' | 'pendencias' | 'sincronizacao' | 'tratativas' | 'regras'
  | 'jornada' | 'pesquisas' | 'envios' | 'visitas' | 'vistorias' | 'empreendimentos';

/** Itens do menu lateral, cada um com as suas abas (a primeira é a que abre). */
export type SecaoSc = 'indicadores' | 'clientes' | 'tratativas' | 'jornada' | 'obra';

export const SECOES_SC: { id: SecaoSc; label: string; abas: { id: AbaSc; label: string }[] }[] = [
  { id: 'indicadores', label: 'Indicadores', abas: [{ id: 'painel', label: 'Painel' }] },
  { id: 'clientes', label: 'Clientes', abas: [
    { id: 'clientes', label: 'Lista' },
    { id: 'sincronizacao', label: 'Sincronização com o CV' },
  ] },
  { id: 'tratativas', label: 'Tratativas', abas: [
    { id: 'tratativas', label: 'Quadro' },
    { id: 'pendencias', label: 'Pendências' },
    { id: 'regras', label: 'Regras e avisos' },
  ] },
  { id: 'jornada', label: 'Jornada', abas: [
    { id: 'jornada', label: 'Linha do tempo' },
    { id: 'pesquisas', label: 'Pesquisas' },
    { id: 'envios', label: 'Envios' },
  ] },
  { id: 'obra', label: 'Obra e entrega', abas: [
    { id: 'visitas', label: 'Visitas à obra' },
    { id: 'vistorias', label: 'Vistoria e entrega' },
    { id: 'empreendimentos', label: 'Empreendimentos' },
  ] },
];

export const ABAS_SC = SECOES_SC.flatMap(s => s.abas);

export const secaoDaAba = (a: AbaSc) => SECOES_SC.find(s => s.abas.some(x => x.id === a)) ?? SECOES_SC[1];

/** "Tratativas · Pendências"; seção de uma aba só mostra o nome dela. */
export function rotuloAbaSc(a: AbaSc): string {
  const s = secaoDaAba(a);
  return s.abas.length === 1 ? s.label : `${s.label} · ${s.abas.find(x => x.id === a)!.label}`;
}

export interface RotaSc {
  aba: AbaSc;
  /** Tratativa aberta (aba Tratativas). */
  tratativa: string | null;
  /** Ficha aberta: idpessoa_cv (aba Clientes). */
  cliente: number | null;
}

const SECAO = 'sucesso_cliente';
const CHAVES = ['secao', 'aba', 'tratativa', 'cliente'];

/** Lê a rota da URL; null quando a URL não é do módulo. Aba desconhecida cai em "clientes". */
export function lerRotaSc(search: string): RotaSc | null {
  const q = new URLSearchParams(search);
  if (q.get('secao') !== SECAO) return null;
  const aba = ABAS_SC.find(a => a.id === q.get('aba'))?.id ?? 'clientes';
  const cli = Number(q.get('cliente'));
  const tra = q.get('tratativa');
  return {
    aba,
    tratativa: aba === 'tratativas' && tra && /^[0-9a-f-]{8,40}$/i.test(tra) ? tra : null,
    cliente: aba === 'clientes' && Number.isInteger(cli) && q.get('cliente') ? cli : null,
  };
}

/** Query string (com "?", ou vazia) com a rota do módulo e os demais parâmetros preservados. Rota nula remove a do módulo. */
export function buscaComRotaSc(search: string, rota: RotaSc | null): string {
  const q = new URLSearchParams(search);
  for (const c of CHAVES) q.delete(c);
  if (rota) {
    q.set('secao', SECAO);
    q.set('aba', rota.aba);
    if (rota.aba === 'tratativas' && rota.tratativa) q.set('tratativa', rota.tratativa);
    if (rota.aba === 'clientes' && rota.cliente != null) q.set('cliente', String(rota.cliente));
  }
  const s = q.toString();
  return s ? `?${s}` : '';
}
