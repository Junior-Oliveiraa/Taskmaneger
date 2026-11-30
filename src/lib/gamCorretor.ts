// Regras do Programa de Parceiros (gamificação) que valem na tela e nas edge
// functions. As edge functions não importam de src/: supabase/functions/
// _shared/gamCorretor.ts é uma cópia deste arquivo — mudou aqui, mude lá.

/** Endereço da página do corretor (LP pública + área logada). */
export const PARCEIROS_BASE_PATH = '/programadeparceiros';

export const somenteDigitos = (v: unknown): string => String(v ?? '').replace(/\D/g, '');

/** CPF com 11 dígitos e dígitos verificadores corretos. */
export function cpfValido(valor: unknown): boolean {
  const c = somenteDigitos(valor);
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  for (const n of [9, 10]) {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += Number(c[i]) * (n + 1 - i);
    if (((soma * 10) % 11) % 10 !== Number(c[n])) return false;
  }
  return true;
}

/** 12345678901 → 123.456.789-01 (digitação parcial também é formatada). */
export function formatarCpf(valor: unknown): string {
  const c = somenteDigitos(valor).slice(0, 11);
  return c
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2');
}

/**
 * O login do corretor é CPF + senha. O Supabase Auth exige e-mail, então a
 * conta usa um endereço interno derivado do CPF, que nunca recebe mensagem
 * (domínio .invalid, reservado). O e-mail real do CV fica no cadastro.
 */
export function emailDeLogin(cpf: string): string {
  return `${somenteDigitos(cpf)}@parceiros.invalid`;
}

/** No CV, autônomo é uma "imobiliária" chamada Autônomo / AUTONOMA. */
export function ehImobiliariaAutonomo(nome: unknown): boolean {
  return /^aut[oô]nom[oa]s?$/i.test(String(nome ?? '').trim());
}

const MINUSCULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'na', 'no', 'nas', 'nos']);

/**
 * Nome de imobiliária com só as iniciais maiúsculas, venha como vier do CV:
 * "ALM IMÓVEIS" → "Alm Imóveis", "RE/MAX PRIME" → "Re/Max Prime".
 * Preposições (de, da, do…) ficam minúsculas fora do início.
 */
export function nomeProprio(nome: unknown): string {
  const palavras = String(nome ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR').split(' ');
  return palavras
    .map((p, i) => (i > 0 && MINUSCULAS.has(p) ? p : p.replace(/(^|[/\-(.'])(\p{L})/gu, (_, a, l) => a + l.toLocaleUpperCase('pt-BR'))))
    .join(' ');
}

export type PapelParticipante = 'corretor' | 'gerente' | 'dono';

/** Papel pelo CV: CPF do diretor da imobiliária = dono; do gerente = gerente. */
export function papelPeloCv(
  cpf: string,
  imobiliaria: { gerente_cpf?: unknown; diretor_cpf?: unknown } | null,
): PapelParticipante {
  if (!imobiliaria) return 'corretor';
  const c = somenteDigitos(cpf);
  if (c && somenteDigitos(imobiliaria.diretor_cpf) === c) return 'dono';
  if (c && somenteDigitos(imobiliaria.gerente_cpf) === c) return 'gerente';
  return 'corretor';
}

export const SENHA_MINIMA = 8;
