// Busca e filtros da aba Pendências (fase 4, item 21).
export type TipoPendencia = 'data_vistoria' | 'data_chaves';

export interface LinhaPendencia {
  idreserva: number;
  idempreendimento: number;
  empreendimento: string;
  unidade: string;
  titular: string;
  tipos: TipoPendencia[];
  /** Dias desde que a pendência mais antiga abriu. */
  dias: number;
}

export interface FiltroPendencias {
  busca: string;
  /** idempreendimento_cv em texto; vazio = todos. */
  empreendimento: string;
  tipo: '' | TipoPendencia;
  /** Mínimo de dias pendente; vazio = qualquer. */
  atraso: '' | '7' | '30' | '60';
}

export const FILTRO_PENDENCIAS_VAZIO: FiltroPendencias = { busca: '', empreendimento: '', tipo: '', atraso: '' };

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export const filtroPendenciasAtivo = (f: FiltroPendencias) =>
  !!(f.busca.trim() || f.empreendimento || f.tipo || f.atraso);

export function filtrarPendencias(linhas: LinhaPendencia[], f: FiltroPendencias): LinhaPendencia[] {
  const termos = semAcento(f.busca.trim()).split(/\s+/).filter(Boolean);
  return linhas.filter(l => {
    if (f.empreendimento && String(l.idempreendimento) !== f.empreendimento) return false;
    if (f.tipo && !l.tipos.includes(f.tipo)) return false;
    if (f.atraso && l.dias < Number(f.atraso)) return false;
    if (!termos.length) return true;
    const texto = semAcento(`${l.empreendimento} ${l.unidade} ${l.titular}`);
    return termos.every(t => texto.includes(t));
  });
}

/** Datas a gravar para uma linha do preenchimento em lote: só o que está pendente e foi informado. */
export function datasDoLote(
  l: Pick<LinhaPendencia, 'tipos'>, atuais: { vistoria: string | null; chaves: string | null }, lote: { vistoria: string; chaves: string },
): { vistoria: string | null; chaves: string | null } | null {
  const v = lote.vistoria && l.tipos.includes('data_vistoria') ? lote.vistoria : null;
  const c = lote.chaves && l.tipos.includes('data_chaves') ? lote.chaves : null;
  if (!v && !c) return null;
  return { vistoria: v ?? atuais.vistoria, chaves: c ?? atuais.chaves };
}
