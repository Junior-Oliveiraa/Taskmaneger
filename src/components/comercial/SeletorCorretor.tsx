import { useMemo } from 'react';
import { CorretorCv } from '../../lib/gamificacao';
import { OpcaoLista, SelectLista } from './CampoLista';

// Corretor do card (visita e proposta). Quem cadastra vê e escolhe pelo nome,
// mas o que vai para o banco é o código do cadastro do corretor na base do CV:
// é por ele que a etapa pontua no Programa de Parceiros. Um nome digitado à mão
// continua possível (corretor interno, por exemplo), marcado "Fora do programa".

export interface CorretorEscolhido {
  /** Código do cadastro (gam_participantes.id); nulo quando digitado à mão. */
  id: string | null;
  nome: string;
  /** Imobiliária atual do corretor escolhido da lista. */
  imobiliaria?: string;
}

const chave = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export default function SeletorCorretor({ id, nome, onChange, corretores, imobiliaria, placeholder = 'Selecione o corretor' }: {
  id: string | null;
  nome: string;
  onChange: (c: CorretorEscolhido) => void;
  /** Base do CV (gam_corretores_cv). Enquanto carrega, o valor atual continua visível. */
  corretores: CorretorCv[] | undefined;
  /** Com imobiliária escolhida, mostra só os corretores dela (se houver algum). */
  imobiliaria?: string;
  placeholder?: string;
}) {
  const porId = useMemo(() => new Map((corretores ?? []).map(c => [c.id, c])), [corretores]);

  const opcoes = useMemo(() => {
    const todos = corretores ?? [];
    const daImob = imobiliaria ? todos.filter(c => chave(c.imobiliaria) === chave(imobiliaria)) : [];
    const lista: OpcaoLista[] = (daImob.length ? daImob : todos)
      .map(c => ({ value: c.id, label: c.nome, detalhe: c.imobiliaria }));
    // O valor atual sempre aparece, mesmo fora do recorte ou da base.
    if (id && !lista.some(o => o.value === id)) {
      const c = porId.get(id);
      lista.unshift({ value: id, label: c?.nome ?? nome, detalhe: c?.imobiliaria });
    } else if (!id && nome.trim()) {
      lista.unshift({ value: nome, label: nome, detalhe: 'Fora do programa', tomDetalhe: 'ambar' });
    }
    return lista;
  }, [corretores, imobiliaria, id, nome, porId]);

  const escolher = (v: string) => {
    if (!v) return onChange({ id: null, nome: '' });
    if (v === id) return;
    const c = porId.get(v);
    onChange(c ? { id: c.id, nome: c.nome, imobiliaria: c.imobiliaria } : { id: null, nome: v.trim() });
  };

  return (
    <SelectLista
      value={id ?? nome}
      onChange={escolher}
      opcoes={opcoes}
      placeholder={placeholder}
      criar="Usar fora do programa:"
      textoVazio="Nenhum corretor na base do CV."
    />
  );
}
