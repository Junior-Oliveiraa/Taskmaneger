// Sucesso do Cliente — registros fictícios (dados de teste).
// Os dados de teste usam ids NEGATIVOS no CV (pessoas, reservas, empreendimentos) e o
// nome termina em "(fictício)"; o script supabase/dados-teste/sucesso_cliente_ficticios_reverter.sql
// apaga tudo o que tem id negativo. Por isso o critério aqui é o mesmo: id < 0.
// Nada é apagado: as listas só escondem esses registros, a não ser que o usuário peça para ver.

/** Verdadeiro se algum dos ids é negativo (pessoa, reserva ou empreendimento fictício). */
export const ehFicticio = (...ids: (number | null | undefined)[]): boolean =>
  ids.some(id => id != null && id < 0);

/**
 * O que a tela mostra: só os reais (padrão), reais e fictícios, ou só os fictícios
 * (para testar o módulo sem os clientes que vieram do CV).
 */
export type ModoFicticios = 'reais' | 'todos' | 'so';
/** `true`/`false` continuam valendo: reais e fictícios / só reais. */
const modoDe = (m: boolean | ModoFicticios): ModoFicticios => (m === true ? 'todos' : m === false ? 'reais' : m);

/** Filtra conforme o modo: só reais, tudo, ou só fictícios. */
export function semFicticios<T>(lista: T[], mostrar: boolean | ModoFicticios, ids: (x: T) => (number | null | undefined)[]): T[] {
  const modo = modoDe(mostrar);
  if (modo === 'todos') return lista;
  return lista.filter(x => ehFicticio(...ids(x)) === (modo === 'so'));
}

export interface BaseFiltravel<P, R, V> { pessoas: P[]; reservas: R[]; vinculos: V[] }

/** Base do CV sem os fictícios (pessoas, reservas e vínculos entre eles). */
export function baseSemFicticios<
  P extends { idpessoa_cv: number }, R extends { idreserva_cv: number; idempreendimento_cv: number | null }, V extends { idreserva_cv: number; idpessoa_cv: number },
>(b: BaseFiltravel<P, R, V>, mostrar: boolean | ModoFicticios): BaseFiltravel<P, R, V> {
  const modo = modoDe(mostrar);
  if (modo === 'todos') return b;
  const quer = modo === 'so';
  return {
    pessoas: b.pessoas.filter(p => ehFicticio(p.idpessoa_cv) === quer),
    reservas: b.reservas.filter(r => ehFicticio(r.idreserva_cv, r.idempreendimento_cv) === quer),
    vinculos: b.vinculos.filter(v => ehFicticio(v.idreserva_cv, v.idpessoa_cv) === quer),
  };
}
