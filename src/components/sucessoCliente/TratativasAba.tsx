import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { LifeBuoy, Search } from 'lucide-react';
import ControleSegmentado from '../ControleSegmentado';
import { useAuth } from '../../context/AuthContext';
import { CAB_TABELA, CARD, Carregando, LINHA, Lista, Vazio } from '../gamificacao/ui';
import { nomeUnidade } from '../../lib/sucessoCliente';
import { CHAVE_PESQUISAS, carregarPesquisas } from '../../lib/scPesquisaApi';
import {
  atrasada, contarTratativas, filtrarTratativas, ordenarTratativas, prazoRelativo, type FiltroTratativa,
} from '../../lib/scTratativa';
import { useBaseSc, useEmpreendimentosSc, useResponsaveisSc, useTratativasSc } from './dados';
import { SeloNota, SeloStatusTratativa } from './SeloFase';
import TratativaPainel from './TratativaPainel';
import RegrasTratativas from './RegrasTratativas';

// Tratativas (fase 4): cada nota baixa vira um caso com responsável, prazo,
// status e histórico. A abertura automática nasce desligada (Regras e avisos);
// dá para abrir à mão a partir de uma resposta, no perfil do cliente.

type Visao = 'lista' | 'regras';

const dataHora = (ts: string) =>
  new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });

export default function TratativasAba({ podeEditar, aberta, onAbrir }: {
  podeEditar: boolean;
  aberta: string | null;
  onAbrir: (id: string | null) => void;
}) {
  const [visao, setVisao] = useState<Visao>('lista');
  const { currentUser } = useAuth();
  const eu = currentUser?.id ?? null;
  const tratativas = useTratativasSc();
  const base = useBaseSc();
  const emps = useEmpreendimentosSc();
  const usuarios = useResponsaveisSc();
  const pesquisas = useQuery({ queryKey: CHAVE_PESQUISAS, queryFn: carregarPesquisas, staleTime: 30_000 });

  const [filtro, setFiltro] = useState<FiltroTratativa>('pendentes');
  const [empreendimento, setEmpreendimento] = useState('');

  const agora = Date.now();
  const lista = tratativas.data ?? [];
  const contagem = useMemo(() => contarTratativas(lista, eu, agora), [lista, eu, agora]);
  const filtradas = useMemo(
    () => ordenarTratativas(filtrarTratativas(lista, filtro, eu, agora, empreendimento ? Number(empreendimento) : null)),
    [lista, filtro, eu, agora, empreendimento],
  );

  const nomePessoa = useMemo(() => new Map((base.data?.pessoas ?? []).map(p => [p.idpessoa_cv, p.nome])), [base.data]);
  const reservaPor = useMemo(() => new Map((base.data?.reservas ?? []).map(r => [r.idreserva_cv, r])), [base.data]);
  const nomePesquisa = useMemo(() => new Map((pesquisas.data ?? []).map(p => [p.id, p.nome])), [pesquisas.data]);

  const selecionada = aberta ? lista.find(t => t.id === aberta) ?? null : null;

  return (
    <div className="flex flex-col gap-4">
      <ControleSegmentado<Visao> ariaLabel="Tratativas" valor={visao} onChange={setVisao}
        opcoes={[{ id: 'lista', label: 'Tratativas' }, { id: 'regras', label: 'Regras e avisos' }]} />

      {visao === 'regras' ? <RegrasTratativas podeEditar={podeEditar} /> : tratativas.isLoading ? <Carregando /> : tratativas.error ? (
        <p className="text-body text-red-300">{(tratativas.error as Error).message}</p>
      ) : lista.length === 0 ? (
        <div className={CARD}>
          <Vazio icone={LifeBuoy} titulo="Nenhuma tratativa"
            texto="A abertura automática para notas baixas está desligada até você ligar em Regras e avisos. Também dá para abrir uma tratativa à mão a partir de uma resposta, no perfil do cliente." />
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <ControleSegmentado<FiltroTratativa> ariaLabel="Situação da tratativa" valor={filtro} onChange={setFiltro}
              opcoes={[
                { id: 'pendentes', label: 'Pendentes', contagem: contagem.pendentes },
                { id: 'atrasadas', label: 'Prazo vencido', contagem: contagem.atrasadas, alerta: contagem.atrasadas },
                { id: 'minhas', label: 'Comigo', contagem: contagem.minhas },
                { id: 'resolvidas', label: 'Resolvidas', contagem: contagem.resolvidas },
                { id: 'todas', label: 'Todas', contagem: contagem.todas },
              ]} />
            <Lista<string> ariaLabel="Empreendimento" valor={empreendimento} onChange={setEmpreendimento} className="min-w-[200px]"
              opcoes={[{ value: '', label: 'Todos os empreendimentos' },
                ...(emps.data ?? []).map(e => ({ value: String(e.idempreendimento_cv), label: e.nome }))]} />
          </div>

          <div className={`${CARD} overflow-x-auto`}>
            <table className="w-full min-w-[980px] table-fixed text-body">
              <colgroup>
                <col className="w-[22%]" /><col className="w-[21%]" /><col className="w-[9%]" />
                <col className="w-[16%]" /><col className="w-[18%]" /><col className="w-[14%]" />
              </colgroup>
              <thead>
                <tr className={CAB_TABELA}>
                  <th className="px-5 py-3 font-medium">Cliente</th>
                  <th className="px-5 py-3 font-medium">Pesquisa</th>
                  <th className="px-5 py-3 font-medium">Nota</th>
                  <th className="px-5 py-3 font-medium">Responsável</th>
                  <th className="px-5 py-3 font-medium">Prazo</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {filtradas.map(t => {
                  const r = t.idreserva_cv != null ? reservaPor.get(t.idreserva_cv) : undefined;
                  const vencida = atrasada(t, agora);
                  return (
                    <tr key={t.id} className={`${LINHA} cursor-pointer`} onClick={() => onAbrir(t.id)}>
                      <td className="px-5 py-3 align-middle">
                        <button type="button" className="text-left text-zinc-100 hover:underline focus-visible:outline-none focus-visible:underline"
                          onClick={e => { e.stopPropagation(); onAbrir(t.id); }}>
                          {(t.idpessoa_cv != null && nomePessoa.get(t.idpessoa_cv)) || 'Cliente'}
                        </button>
                        {r && <div className="text-caption text-zinc-500">{r.empreendimento} · {nomeUnidade(r)}</div>}
                      </td>
                      <td className="px-5 py-3 align-middle text-zinc-300">
                        {nomePesquisa.get(t.pesquisa_id) ?? 'Pesquisa'}
                        <div className="text-caption text-zinc-500">{t.origem === 'automatica' ? 'Automática' : 'Aberta à mão'} · {dataHora(t.aberta_em)}</div>
                      </td>
                      <td className="px-5 py-3 align-middle"><SeloNota nota={t.nota} indicador={t.indicador} sentimento={t.sentimento} /></td>
                      <td className={`px-5 py-3 align-middle ${t.responsavel ? 'text-zinc-300' : 'text-amber-300'}`}>{usuarios.nome(t.responsavel)}</td>
                      <td className="px-5 py-3 align-middle tabular-nums">
                        {t.status === 'resolvida'
                          ? <span className="text-zinc-500">Resolvida em {dataHora(t.resolvida_em!)}</span>
                          : (
                            <>
                              <span className={vencida ? 'text-amber-300' : 'text-zinc-300'}>{dataHora(t.prazo)}</span>
                              <div className={`text-caption ${vencida ? 'text-amber-300' : 'text-zinc-500'}`}>{prazoRelativo(t, agora)}</div>
                            </>
                          )}
                      </td>
                      <td className="px-5 py-3 align-middle"><SeloStatusTratativa status={t.status} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filtradas.length === 0 && <Vazio icone={Search} titulo="Nenhuma tratativa com esses filtros" />}
          </div>
        </>
      )}

      {selecionada && (
        <TratativaPainel tratativa={selecionada} podeEditar={podeEditar} onFechar={() => onAbrir(null)} />
      )}
    </div>
  );
}
