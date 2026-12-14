import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Info, Plus, Route, Trash2, X } from 'lucide-react';
import {
  BOTAO, BOTAO_PRIMARIO, CAIXA, CAMPO, CampoNumero, CARD, Carregando, FOCO, formaChevron, Lista, PONTA_CHEVRON, Vazio,
} from './kit';
import { CHAVE_PESQUISAS, carregarPesquisas, type PesquisaSc } from '../../lib/scPesquisaApi';
import { CHAVE_JORNADAS, ativarJornada, carregarJornadas, excluirJornada, salvarJornada } from '../../lib/scJornadaApi';
import {
  FASES_JORNADA, etapasDaFase, frasePrazo, limitesPrazo, mesmoConteudo, semJornadaAtiva, validarJornada,
  type EtapaJornada, type GatilhoJornada, type Jornada, type RascunhoJornada,
} from '../../lib/scJornada';
import { nomeEmpreendimento } from '../../lib/sucessoCliente';
import { useEmpreendimentosSc } from './dados';
import { SeloAtiva } from './SeloFase';

// Aba Jornada: linha do tempo das pesquisas por empreendimento. Jornada ativa
// comanda os envios dos seus empreendimentos (sc_candidatos_interno); os demais
// seguem o "Quando" de cada pesquisa. Nasce desativada.

/** Cor de cada fase, na mesma família do selo de fase (SeloFase). */
const COR_FASE: Record<GatilhoJornada, { faixa: string; ponto: string; borda: string }> = {
  contrato: { faixa: 'bg-sky-400/15 text-sky-100', ponto: 'bg-sky-400', borda: 'border-sky-400/30!' },
  obra: { faixa: 'bg-blue-600/25 text-blue-100', ponto: 'bg-blue-600', borda: 'border-blue-600/45!' },
  vistoria: { faixa: 'bg-teal-400/15 text-teal-100', ponto: 'bg-teal-400', borda: 'border-teal-400/30!' },
  chaves: { faixa: 'bg-emerald-400/15 text-emerald-100', ponto: 'bg-emerald-400', borda: 'border-emerald-400/30!' },
  pos_entrega: { faixa: 'bg-emerald-300/10 text-emerald-100', ponto: 'bg-emerald-300', borda: 'border-emerald-300/25!' },
  um_ano: { faixa: 'bg-violet-400/15 text-violet-100', ponto: 'bg-violet-400', borda: 'border-violet-400/30!' },
};

const NOVA = '__nova__';
const vazio = (): RascunhoJornada => ({ id: null, nome: '', empreendimentos: [], etapas: [] });
const deJornada = (j: Jornada): RascunhoJornada => ({ id: j.id, nome: j.nome, empreendimentos: [...j.empreendimentos], etapas: j.etapas.map(e => ({ ...e })) });

export default function JornadaAba({ podeEditar }: { podeEditar: boolean }) {
  const qc = useQueryClient();
  const jornadas = useQuery({ queryKey: CHAVE_JORNADAS, queryFn: carregarJornadas, staleTime: 30_000 });
  const pesquisas = useQuery({ queryKey: CHAVE_PESQUISAS, queryFn: carregarPesquisas, staleTime: 30_000 });
  const emps = useEmpreendimentosSc();

  const [selecionada, setSelecionada] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState<RascunhoJornada | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const lista = jornadas.data ?? [];
  const salva = lista.find(j => j.id === selecionada);
  const nomesEmp = useMemo(() => new Map((emps.data ?? []).map(e => [e.idempreendimento_cv, nomeEmpreendimento(e, e.nome)])), [emps.data]);
  const nomeEmp = (id: number) => nomesEmp.get(id) ?? `Empreendimento ${id}`;

  // Abre a primeira jornada ao carregar; mantém o rascunho alinhado com o que foi salvo.
  useEffect(() => {
    if (selecionada === null && lista.length) setSelecionada(lista[0].id);
  }, [lista, selecionada]);
  // Só quando o conteúdo salvo muda (uma nova leitura igual não apaga o rascunho).
  const chaveSalva = salva ? JSON.stringify(salva) : '';
  useEffect(() => {
    if (selecionada === NOVA) return;
    setRascunho(salva ? deJornada(salva) : null);
  }, [chaveSalva, selecionada]); // eslint-disable-line react-hooks/exhaustive-deps

  if (jornadas.isLoading || pesquisas.isLoading) return <Carregando texto="Carregando jornadas…" />;
  if (jornadas.error) return <p className="text-body text-red-300">Não foi possível carregar as jornadas: {(jornadas.error as Error).message}</p>;

  const alterado = !!rascunho && (selecionada === NOVA || !mesmoConteudo(rascunho, salva));
  const recarregar = () => qc.invalidateQueries({ queryKey: CHAVE_JORNADAS });

  function abrir(id: string) {
    if (id === selecionada) return;
    if (alterado && !window.confirm('Há alterações não salvas nesta jornada. Descartar?')) return;
    setErro(null);
    setSelecionada(id);
    if (id === NOVA) setRascunho(vazio());
    else { const j = lista.find(x => x.id === id); setRascunho(j ? deJornada(j) : null); }
  }

  async function executar(acao: () => Promise<void>) {
    setOcupado(true);
    setErro(null);
    try { await acao(); } catch (e) { setErro((e as Error).message); }
    setOcupado(false);
  }

  const salvar = () => executar(async () => {
    if (!rascunho) return;
    const problema = validarJornada(rascunho, lista, nomeEmp);
    if (problema) throw new Error(problema);
    const id = await salvarJornada(rascunho);
    await recarregar();
    setSelecionada(id);
  });

  const alternarAtiva = () => executar(async () => {
    if (!salva) return;
    const texto = salva.ativa
      ? `Desativar a jornada "${salva.nome}"?\n\nOs empreendimentos dela voltam a seguir o "Quando" e os empreendimentos de cada pesquisa.`
      : `Ativar a jornada "${salva.nome}"?\n\nNos ${salva.empreendimentos.length === 1 ? 'empreendimento' : `${salva.empreendimentos.length} empreendimentos`} dela, passam a valer as pesquisas e os prazos desta jornada, e não o "Quando" de cada pesquisa. `
        + 'Conta só o que acontecer a partir de agora. A pesquisa também precisa estar ativa, e nada sai para clientes enquanto a aba Envios estiver em simulação.';
    if (!window.confirm(texto)) return;
    await ativarJornada(salva.id, !salva.ativa);
    await recarregar();
  });

  const excluir = () => executar(async () => {
    if (!salva) return;
    if (!window.confirm(`Excluir a jornada "${salva.nome}"?\n\nOs empreendimentos dela voltam a seguir a configuração de cada pesquisa. Convites e respostas já registrados não mudam.`)) return;
    await excluirJornada(salva.id);
    setSelecionada(null);
    setRascunho(null);
    await recarregar();
  });

  const todos = (emps.data ?? []).map(e => e.idempreendimento_cv);
  const livres = semJornadaAtiva(todos, lista);

  return (
    <div className="flex flex-col gap-4">
      <p className="flex items-start gap-2 text-body text-zinc-400 max-w-[90ch]">
        <Info size={16} className="mt-0.5 shrink-0 text-zinc-500" aria-hidden />
        Monte a linha do tempo das pesquisas de um ou mais empreendimentos. Com a jornada ativa, valem as pesquisas e os prazos dela
        nesses empreendimentos; os demais seguem o "Quando" de cada pesquisa. Toda jornada nasce desativada.
      </p>

      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Jornadas">
        {lista.map(j => (
          <button key={j.id} type="button" role="tab" aria-selected={selecionada === j.id} onClick={() => abrir(j.id)}
            className={`h-8 px-3 rounded-lg border text-body inline-flex items-center gap-2 transition-colors ${FOCO} ${
              selecionada === j.id ? 'border-blue-500/60 bg-blue-500/10 text-zinc-100' : 'border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'}`}>
            <span aria-hidden className={`size-2 rounded-full ${j.ativa ? 'bg-emerald-400' : 'bg-zinc-600'}`} />
            {j.nome}
            <span className="sr-only">{j.ativa ? ' (ativa)' : ' (desativada)'}</span>
          </button>
        ))}
        {podeEditar && (
          <button type="button" className={BOTAO} onClick={() => abrir(NOVA)} disabled={selecionada === NOVA}>
            <Plus size={14} aria-hidden /> Nova jornada
          </button>
        )}
        <span className="ml-auto text-caption text-zinc-500">
          {livres.length === 1 ? '1 empreendimento sem jornada ativa segue' : `${livres.length} empreendimentos sem jornada ativa seguem`} a configuração de cada pesquisa
        </span>
      </div>

      {!rascunho ? (
        <div className={CARD}>
          <Vazio icone={Route} titulo="Nenhuma jornada ainda"
            texto="Crie uma jornada, escolha os empreendimentos e coloque as pesquisas em cada fase da linha do tempo."
            acao={podeEditar ? <button type="button" className={BOTAO_PRIMARIO} onClick={() => abrir(NOVA)}><Plus size={14} aria-hidden /> Criar jornada</button> : undefined} />
        </div>
      ) : (
        <Editor
          rascunho={rascunho} onMudar={setRascunho} salva={salva} podeEditar={podeEditar} alterado={alterado} ocupado={ocupado} erro={erro}
          pesquisas={pesquisas.data ?? []} nomeEmp={nomeEmp}
          disponiveis={todos.filter(id => !lista.some(j => j.id !== rascunho.id && j.empreendimentos.includes(id)) && !rascunho.empreendimentos.includes(id))}
          onSalvar={salvar} onAtivar={alternarAtiva} onExcluir={excluir}
          onDescartar={() => { setErro(null); if (salva) setRascunho(deJornada(salva)); else { setSelecionada(lista[0]?.id ?? null); setRascunho(lista[0] ? deJornada(lista[0]) : null); } }}
        />
      )}
    </div>
  );
}

function Editor({ rascunho, onMudar, salva, podeEditar, alterado, ocupado, erro, pesquisas, nomeEmp, disponiveis, onSalvar, onAtivar, onExcluir, onDescartar }: {
  rascunho: RascunhoJornada;
  onMudar: (r: RascunhoJornada) => void;
  salva: Jornada | undefined;
  podeEditar: boolean;
  alterado: boolean;
  ocupado: boolean;
  erro: string | null;
  pesquisas: PesquisaSc[];
  nomeEmp: (id: number) => string;
  disponiveis: number[];
  onSalvar: () => void;
  onAtivar: () => void;
  onExcluir: () => void;
  onDescartar: () => void;
}) {
  const r = rascunho;
  const travado = !podeEditar || ocupado;
  const mudarEtapas = (etapas: EtapaJornada[]) => onMudar({ ...r, etapas });

  return (
    <div className={`${CARD} p-4 flex flex-col gap-5`}>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 flex-1 min-w-[240px] max-w-[420px]">
          <span className="text-caption text-zinc-400">Nome da jornada</span>
          <input className={CAMPO} value={r.nome} maxLength={80} disabled={travado} placeholder="Ex.: Jornada padrão de loteamentos"
            onChange={e => onMudar({ ...r, nome: e.target.value })} />
        </label>
        {salva && <span className="h-8 inline-flex items-center"><SeloAtiva ativa={salva.ativa} /></span>}
        {podeEditar && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {salva && (
              <button type="button" className={`${BOTAO} text-zinc-400 hover:text-red-300`} onClick={onExcluir} disabled={ocupado}>
                <Trash2 size={14} aria-hidden /> Excluir
              </button>
            )}
            {alterado && <button type="button" className={BOTAO} onClick={onDescartar} disabled={ocupado}>Descartar</button>}
            {salva && (
              <button type="button" className={BOTAO} onClick={onAtivar} disabled={ocupado || alterado}
                title={alterado ? 'Salve as alterações antes' : undefined}>
                {salva.ativa ? 'Desativar' : 'Ativar jornada'}
              </button>
            )}
            <button type="button" className={BOTAO_PRIMARIO} onClick={onSalvar} disabled={ocupado || !alterado}>
              {ocupado ? 'Salvando…' : 'Salvar'}
            </button>
          </div>
        )}
      </div>
      {erro && <p role="alert" className="text-body text-red-300">{erro}</p>}

      <section className="flex flex-col gap-2">
        <h3 className="text-caption text-zinc-400">Empreendimentos</h3>
        <div className="flex flex-wrap items-center gap-2">
          {r.empreendimentos.map(id => (
            <span key={id} className="h-8 pl-3 pr-1 rounded-lg border border-zinc-800 bg-[#0c0c0e] text-body text-zinc-200 inline-flex items-center gap-1.5">
              {nomeEmp(id)}
              {!travado && (
                <button type="button" aria-label={`Tirar ${nomeEmp(id)}`} onClick={() => onMudar({ ...r, empreendimentos: r.empreendimentos.filter(x => x !== id) })}
                  className={`size-6 inline-flex items-center justify-center rounded text-zinc-500 hover:text-zinc-100 hover:bg-[#1f1f23] ${FOCO}`}>
                  <X size={14} aria-hidden />
                </button>
              )}
            </span>
          ))}
          {!r.empreendimentos.length && <span className="text-body text-zinc-500">Nenhum empreendimento escolhido.</span>}
          {!travado && disponiveis.length > 0 && (
            <Lista<string> ariaLabel="Adicionar empreendimento" valor="" placeholder="Adicionar empreendimento" className="min-w-[220px]"
              onChange={v => onMudar({ ...r, empreendimentos: [...r.empreendimentos, Number(v)] })}
              opcoes={disponiveis.map(id => ({ value: String(id), label: nomeEmp(id) })).sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'))} />
          )}
        </div>
      </section>

      <LinhaDoTempo etapas={r.etapas} pesquisas={pesquisas} travado={travado} onMudar={mudarEtapas} />
    </div>
  );
}

function LinhaDoTempo({ etapas, pesquisas, travado, onMudar }: {
  etapas: EtapaJornada[];
  pesquisas: PesquisaSc[];
  travado: boolean;
  onMudar: (e: EtapaJornada[]) => void;
}) {
  const n = FASES_JORNADA.length;
  const igual = (a: EtapaJornada, b: EtapaJornada) => a.pesquisa_id === b.pesquisa_id && a.gatilho === b.gatilho;

  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-caption text-zinc-400">Linha do tempo</h3>
      <div className="overflow-x-auto -mx-4 px-4 pb-1">
        <div className="min-w-[1080px] flex flex-col gap-3">
          <ol aria-label="Fases da jornada" className="flex rounded-md overflow-hidden">
            {FASES_JORNADA.map((f, i) => {
              const qtd = etapas.filter(e => e.gatilho === f.gatilho).length;
              return (
                <li key={f.gatilho} style={{ clipPath: formaChevron(i, n), marginLeft: i === 0 ? 0 : -(PONTA_CHEVRON - 3) }}
                  className={`flex-1 min-w-0 h-10 flex items-center justify-center gap-2 text-body font-medium ${i === 0 ? 'pl-3' : 'pl-5'} ${i === n - 1 ? 'pr-3' : 'pr-5'} ${
                    qtd ? COR_FASE[f.gatilho].faixa : 'bg-[#1a1a1d] text-zinc-500'}`}>
                  <span className="truncate">{f.nome}</span>
                  {qtd > 0 && <span className="text-caption tabular-nums opacity-80">{qtd}</span>}
                </li>
              );
            })}
          </ol>

          <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
            {FASES_JORNADA.map(f => {
              const daFase = etapasDaFase(etapas, f.gatilho);
              const usadas = new Set(daFase.map(e => e.pesquisa_id));
              return (
                <div key={f.gatilho} className="flex flex-col gap-2 min-w-0">
                  {daFase.map(e => {
                    const p = pesquisas.find(x => x.id === e.pesquisa_id);
                    const { min, max } = limitesPrazo(e.gatilho);
                    return (
                      <article key={e.pesquisa_id} className={`${CAIXA} ${COR_FASE[f.gatilho].borda} p-3 flex flex-col gap-2`}>
                        <div className="flex items-start gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="text-body text-zinc-100 font-medium break-words">{p?.nome ?? 'Pesquisa removida'}</div>
                            {p && <div className="text-caption text-zinc-500">{p.escalas.map(x => x.toUpperCase()).join(' + ')}</div>}
                          </div>
                          {!travado && (
                            <button type="button" aria-label={`Tirar ${p?.nome ?? 'pesquisa'} de ${f.nome}`}
                              onClick={() => onMudar(etapas.filter(x => !igual(x, e)))}
                              className={`shrink-0 size-6 inline-flex items-center justify-center rounded text-zinc-500 hover:text-zinc-100 hover:bg-[#1f1f23] ${FOCO}`}>
                              <X size={14} aria-hidden />
                            </button>
                          )}
                        </div>
                        <label className="flex items-center gap-2">
                          <span className="sr-only">{e.gatilho === 'obra' ? 'Ciclo, em dias' : 'Prazo, em dias'}</span>
                          <CampoNumero className="w-20" valor={String(e.prazo_dias)} min={min} max={max} disabled={travado}
                            onValor={v => onMudar(etapas.map(x => (igual(x, e) ? { ...x, prazo_dias: Math.trunc(Number(v) || 0) } : x)))} />
                          <span className="text-caption text-zinc-500">dias</span>
                        </label>
                        <span className="text-caption text-zinc-400">{frasePrazo(e.gatilho, e.prazo_dias)}</span>
                        {p && !p.ativa && <span className="text-caption text-amber-300">Pesquisa desativada: não sai até ser ativada.</span>}
                      </article>
                    );
                  })}
                  {!daFase.length && travado && (
                    <div className="rounded-xl border border-dashed border-zinc-800 p-3 text-caption text-zinc-600 text-center">Sem pesquisa</div>
                  )}
                  {!travado && (
                    <Lista<string> ariaLabel={`Adicionar pesquisa em ${f.nome}`} valor="" placeholder="+ Pesquisa" className="w-full"
                      onChange={id => {
                        const p = pesquisas.find(x => x.id === id);
                        const prazo = p?.gatilho === f.gatilho && p.prazo_dias != null ? p.prazo_dias : f.prazoPadrao;
                        onMudar([...etapas, { pesquisa_id: id, gatilho: f.gatilho, prazo_dias: prazo }]);
                      }}
                      opcoes={pesquisas.filter(p => !usadas.has(p.id)).map(p => ({ value: p.id, label: p.nome }))} />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
