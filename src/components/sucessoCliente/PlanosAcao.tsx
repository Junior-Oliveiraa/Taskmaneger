import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Plus } from 'lucide-react';
import { AREA_TEXTO, BOTAO, BOTAO_PRIMARIO, CAIXA, CAMPO, LINK, Lista } from './kit';
import { CHAVE_PLANOS, carregarPlanos, salvarPlano } from '../../lib/sucessoClienteApi';
import { dataBr, hojeBrasilia } from '../../lib/sucessoCliente';
import { pedePlano, planoVencido, type FaixaSaude, type PlanoAcao } from '../../lib/scSaude';
import { useResponsaveisSc } from './dados';
import { Filtro } from './Filtros';

// Plano de ação do cliente (Em risco / Crítico): ação, responsável e prazo.
// Os planos já registrados continuam visíveis se o cliente melhorar.

const SITUACAO = { aberta: 'Aberto', concluida: 'Concluído', cancelada: 'Cancelado' };

export default function PlanosAcao({ idpessoa, faixa, podeEditar }: { idpessoa: number; faixa: FaixaSaude; podeEditar: boolean }) {
  const q = useQuery({ queryKey: CHAVE_PLANOS, queryFn: carregarPlanos, staleTime: 60_000 });
  const qc = useQueryClient();
  const resp = useResponsaveisSc();
  const hoje = hojeBrasilia();
  const [novo, setNovo] = useState(false);
  const [acao, setAcao] = useState('');
  const [responsavel, setResponsavel] = useState('');
  const [prazo, setPrazo] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');

  const planos = (q.data ?? []).filter(p => p.idpessoa_cv === idpessoa);
  if (!pedePlano(faixa) && !planos.length) return null;
  const temAberto = planos.some(p => p.status === 'aberta');

  async function gravar(id: string | null, p: Omit<PlanoAcao, 'id' | 'concluida_em'>) {
    setSalvando(true);
    setErro('');
    try {
      await salvarPlano(id, p);
      await qc.invalidateQueries({ queryKey: CHAVE_PLANOS });
      setNovo(false); setAcao(''); setResponsavel(''); setPrazo('');
    } catch (e) { setErro((e as Error).message); }
    setSalvando(false);
  }

  return (
    <section aria-label="Plano de ação" className={`${CAIXA} p-3 flex flex-col gap-2`}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-body font-medium text-zinc-300">Plano de ação</h3>
        {podeEditar && !novo && <button type="button" className={LINK} onClick={() => setNovo(true)}><Plus size={14} aria-hidden /> Nova ação</button>}
      </div>
      {q.error && <p role="alert" className="text-caption text-red-300">{(q.error as Error).message}</p>}
      {pedePlano(faixa) && !temAberto && <p className="text-caption text-orange-300">Este cliente pede um plano de ação.</p>}
      <ul className="flex flex-col gap-2">
        {planos.map(p => (
          <li key={p.id} className="flex flex-col gap-0.5">
            <span className={`text-body ${p.status === 'aberta' ? 'text-zinc-200' : 'text-zinc-500'}`}>{p.acao}</span>
            <span className="flex flex-wrap items-center gap-x-3 text-caption text-zinc-500">
              <span>{resp.nome(p.responsavel)}</span>
              <span className={planoVencido(p, hoje) ? 'text-orange-300' : ''}>{planoVencido(p, hoje) ? 'venceu em ' : 'até '}{dataBr(p.prazo)}</span>
              <span>{SITUACAO[p.status]}</span>
              {podeEditar && p.status === 'aberta' && (
                <>
                  <button type="button" className={LINK} disabled={salvando} onClick={() => gravar(p.id, { ...p, status: 'concluida' })}>Concluir</button>
                  <button type="button" className={LINK} disabled={salvando} onClick={() => gravar(p.id, { ...p, status: 'cancelada' })}>Cancelar</button>
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
      {novo && (
        <div className="flex flex-col gap-2">
          <textarea className={`${AREA_TEXTO} resize-y`} rows={2} maxLength={1000} placeholder="O que será feito" aria-label="Ação" value={acao} onChange={e => setAcao(e.target.value)} />
          <div className="flex flex-wrap items-end gap-2">
            <Filtro rotulo="Responsável">
              <Lista ariaLabel="Responsável" valor={responsavel} onChange={setResponsavel} placeholder="Escolha" className="min-w-[200px]"
                opcoes={(resp.data ?? []).filter(u => u.pode_editar).map(u => ({ value: u.id, label: u.nome }))} />
            </Filtro>
            <Filtro rotulo="Prazo">
              <input type="date" className={`${CAMPO} w-[160px]`} aria-label="Prazo" value={prazo} onChange={e => setPrazo(e.target.value)} />
            </Filtro>
            <button type="button" className={BOTAO_PRIMARIO} disabled={!acao.trim() || !responsavel || !prazo || salvando}
              onClick={() => gravar(null, { idpessoa_cv: idpessoa, acao: acao.trim(), responsavel, prazo, status: 'aberta' })}>
              {salvando && <Loader2 size={14} className="animate-spin" aria-hidden />} Salvar
            </button>
            <button type="button" className={BOTAO} onClick={() => setNovo(false)}>Fechar</button>
          </div>
        </div>
      )}
      {erro && <p role="alert" className="text-caption text-red-300">{erro}</p>}
    </section>
  );
}
