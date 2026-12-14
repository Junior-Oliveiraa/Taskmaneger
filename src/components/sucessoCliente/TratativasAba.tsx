import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { LifeBuoy, Plus, Search } from 'lucide-react';
import ControleSegmentado from '../ControleSegmentado';
import { useAuth } from '../../context/AuthContext';
import { BOTAO, CAMPO, CARD, Carregando, Lista, Vazio } from './kit';
import { nomeCliente, nomeEmpreendimento, nomeUnidade, rotuloFase } from '../../lib/sucessoCliente';
import { CHAVE_CATALOGO, atualizarTratativa, carregarCatalogo } from '../../lib/scTratativaApi';
import {
  contarTratativas, filtrarTratativas, ordenarTratativas, reincidente, type FiltroTratativa, type TratativaSc,
} from '../../lib/scTratativa';
import { useBaseSc, useEmpreendimentosSc, useRecarregarSc, useResponsaveisSc, useTratativasSc } from './dados';
import TratativasQuadro from './TratativasQuadro';
import TratativaPainel from './TratativaPainel';
import RegrasTratativas from './RegrasTratativas';
import NovaTratativa from './NovaTratativa';
import FilaPrioridades from './FilaPrioridades';
import { Filtro, LimparFiltros } from './Filtros';

// Tratativas (fase 4): cada nota baixa vira um caso com responsável, prazo,
// status e histórico. A abertura automática nasce desligada (Regras e avisos);
// dá para abrir à mão a partir de uma resposta, no perfil do cliente.

const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Marcas do ciclo: reincidente e reaberta (a prioridade tem selo próprio no card). */
function marcas(t: TratativaSc, todas: TratativaSc[]): string[] {
  return [
    reincidente(t, todas) ? 'Reincidente' : '',
    t.reaberturas ? `Reaberta ${t.reaberturas}x` : '',
  ].filter(Boolean);
}

export default function TratativasAba({ podeEditar, regras, aberta, onAbrir }: {
  podeEditar: boolean;
  /** Aba "Regras e avisos" (senão, o quadro). */
  regras: boolean;
  aberta: string | null;
  onAbrir: (id: string | null) => void;
}) {
  const { currentUser } = useAuth();
  const eu = currentUser?.id ?? null;
  const tratativas = useTratativasSc();
  const base = useBaseSc();
  const emps = useEmpreendimentosSc();
  const usuarios = useResponsaveisSc();
  const catalogo = useQuery({ queryKey: CHAVE_CATALOGO, queryFn: carregarCatalogo, staleTime: 5 * 60_000 });
  const recarregar = useRecarregarSc();

  const [filtro, setFiltro] = useState<FiltroTratativa>('todas');
  const [empreendimento, setEmpreendimento] = useState('');
  const [busca, setBusca] = useState('');
  const [novaAberta, setNovaAberta] = useState(false);

  const agora = Date.now();
  const lista = tratativas.data ?? [];

  const nomePessoa = useMemo(() => new Map((base.data?.pessoas ?? []).map(p => [p.idpessoa_cv, p.nome])), [base.data]);
  const reservaPor = useMemo(() => new Map((base.data?.reservas ?? []).map(r => [r.idreserva_cv, r])), [base.data]);
  const nomeCatalogo = useMemo(() => new Map((catalogo.data ?? []).map(c => [c.id, c.nome])), [catalogo.data]);

  const cliente = (t: TratativaSc) => (t.idpessoa_cv != null && nomeCliente(nomePessoa.get(t.idpessoa_cv))) || 'Cliente';
  const unidade = (t: TratativaSc) => {
    const r = t.idreserva_cv != null ? reservaPor.get(t.idreserva_cv) : undefined;
    if (!r) return '';
    const emp = nomeEmpreendimento(emps.data?.find(e => e.idempreendimento_cv === r.idempreendimento_cv), r.empreendimento);
    return `${emp} · ${r.unidade || nomeUnidade(r)}`;
  };

  // Busca e empreendimento valem para as contagens do filtro rápido; o filtro rápido, só para o quadro.
  const baseFiltro = useMemo(() => {
    const termo = semAcento(busca.trim());
    return filtrarTratativas(lista, 'todas', eu, agora, empreendimento ? Number(empreendimento) : null)
      .filter(t => !termo || semAcento([cliente(t), unidade(t), t.comentario ?? ''].join(' ')).includes(termo));
  }, [lista, eu, agora, empreendimento, busca, nomePessoa, reservaPor, emps.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const contagem = useMemo(() => contarTratativas(baseFiltro, eu, agora), [baseFiltro, eu, agora]);
  const filtradas = useMemo(() => ordenarTratativas(filtrarTratativas(baseFiltro, filtro, eu, agora)), [baseFiltro, filtro, eu, agora]);
  const filtrosAtivos = filtro !== 'todas' || !!empreendimento || !!busca;

  async function assumir(id: string) {
    if (!eu) return;
    await atualizarTratativa(id, { responsavel: eu });
    await recarregar();
  }

  const selecionada = aberta ? lista.find(t => t.id === aberta) ?? null : null;

  return (
    <div className="flex flex-col gap-4">
      {podeEditar && !regras && (
        <div className="flex justify-end">
          <button type="button" className={BOTAO} onClick={() => setNovaAberta(v => !v)} aria-expanded={novaAberta}>
            <Plus size={14} aria-hidden /> Abrir tratativa
          </button>
        </div>
      )}
      {novaAberta && !regras && (
        <NovaTratativa onFechar={() => setNovaAberta(false)} onAberta={id => { setNovaAberta(false); onAbrir(id); }} />
      )}

      {!regras && <FilaPrioridades />}

      {regras ? <RegrasTratativas podeEditar={podeEditar} /> : tratativas.isLoading ? <Carregando /> : tratativas.error ? (
        <p className="text-body text-red-300">{(tratativas.error as Error).message}</p>
      ) : lista.length === 0 ? (
        <div className={CARD}>
          <Vazio icone={LifeBuoy} titulo="Nenhuma tratativa"
            texto="A abertura automática para notas baixas está desligada até você ligar em Regras e avisos. Também dá para abrir uma tratativa à mão com o botão “Abrir tratativa”, a partir de uma resposta." />
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 flex-1 min-w-[220px] max-w-[320px]">
              <span className="text-caption text-zinc-400">Buscar</span>
              <span className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" aria-hidden />
                <input type="search" className={`${CAMPO} w-full pl-8`} placeholder="Cliente, unidade ou comentário" value={busca}
                  onChange={e => setBusca(e.target.value)} />
              </span>
            </label>
            <ControleSegmentado<FiltroTratativa> ariaLabel="Filtro das tratativas" valor={filtro} onChange={setFiltro}
              opcoes={[
                { id: 'todas', label: 'Todas', contagem: contagem.todas },
                { id: 'atrasadas', label: 'Vencidas', contagem: contagem.atrasadas, alerta: contagem.atrasadas },
                { id: 'minhas', label: 'Comigo', contagem: contagem.minhas },
                { id: 'sem_responsavel', label: 'Sem responsável', contagem: contagem.sem_responsavel },
              ]} />
            <span className="flex-1 hidden xl:block" />
            <Filtro rotulo="Empreendimento">
            <Lista<string> ariaLabel="Empreendimento" valor={empreendimento} onChange={setEmpreendimento} className="min-w-[200px]" placeholder="Todos os empreendimentos"
              opcoes={[{ value: '', label: 'Todos os empreendimentos' },
                ...(emps.data ?? []).map(e => ({ value: String(e.idempreendimento_cv), label: nomeEmpreendimento(e, e.nome) }))]} />
            </Filtro>
            <LimparFiltros ativo={filtrosAtivos} onLimpar={() => { setFiltro('todas'); setEmpreendimento(''); setBusca(''); }} />
          </div>

          <TratativasQuadro lista={filtradas} podeEditar={podeEditar} agora={agora} onAbrir={onAbrir}
            onAssumir={podeEditar && eu ? assumir : undefined}
            textos={t => ({
              cliente: cliente(t),
              unidade: unidade(t),
              fase: t.fase ? rotuloFase(t.fase) : '',
              categoria: (t.categoria_id && nomeCatalogo.get(t.categoria_id)) || null,
              responsavel: t.responsavel ? usuarios.nome(t.responsavel) : null,
              marcas: marcas(t, lista),
            })} />
        </>
      )}

      {selecionada && (
        <TratativaPainel tratativa={selecionada} podeEditar={podeEditar} onFechar={() => onAbrir(null)} />
      )}
    </div>
  );
}
