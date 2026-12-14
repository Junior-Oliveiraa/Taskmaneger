import React, { useCallback, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardCheck, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { AREA_TEXTO, BOTAO, BOTAO_PRIMARIO, CAB_TABELA, CAMPO, CARD, CARTAO, Carregando, LINHA, LINK, Lista, Vazio } from './kit';
import { CHAVE_INSPECOES, carregarInspecoes, excluirInspecao, salvarDatas, salvarInspecao } from '../../lib/sucessoClienteApi';
import { dataBr, hojeBrasilia, nomeUnidade, reservaEncerrada, solicitarNovaTarefaSc, type ReservaSc } from '../../lib/sucessoCliente';
import { semFicticios } from '../../lib/scFicticios';
import {
  SITUACOES_ITEM, STATUS_INSPECAO, TIPOS_INSPECAO, erroInspecao, itensPadrao, prazoDoItem, reprovadoEmAberto, resumoChecklist,
  type InspecaoSc, type ItemInspecao, type SituacaoItem, type StatusInspecao, type TipoInspecao,
} from '../../lib/scInspecao';
import { useBaseSc, useRecarregarSc, useResponsaveisSc } from './dados';
import { useModoFicticios } from './Ficticios';
import { Filtro, LimparFiltros } from './Filtros';

// Vistoria e entrega das chaves: agendamento, checklist e itens reprovados com
// prazo de correção. NADA aqui muda a data da vistoria ou das chaves da unidade
// sozinho: a data só vai para a unidade pelo botão "Usar como data…".

const rotuloTipo = (t: TipoInspecao) => TIPOS_INSPECAO.find(x => x.id === t)?.label ?? t;
const rotuloStatus = (s: StatusInspecao) => STATUS_INSPECAO.find(x => x.id === s)?.label ?? s;
const hora = (h: string | null) => (h ? h.slice(0, 5) : '');

interface Rascunho {
  id: string | null; idreserva: string; tipo: TipoInspecao; status: StatusInspecao; data: string; horario: string;
  responsavel: string; obs: string; itens: ItemInspecao[];
}

export default function VistoriasAba({ podeEditar }: { podeEditar: boolean }) {
  const mostrarFic = useModoFicticios();
  const selecionar = useCallback((l: InspecaoSc[]) => semFicticios(l, mostrarFic, i => [i.idreserva_cv]), [mostrarFic]);
  const q = useQuery({ queryKey: CHAVE_INSPECOES, queryFn: carregarInspecoes, select: selecionar });
  const base = useBaseSc();
  const resp = useResponsaveisSc();
  const qc = useQueryClient();
  const hoje = hojeBrasilia();
  const [rascunho, setRascunho] = useState<Rascunho | null>(null);
  const [tipo, setTipo] = useState<TipoInspecao | ''>('');
  const [status, setStatus] = useState<StatusInspecao | ''>('');

  const reservas = useMemo(() => new Map((base.data?.reservas ?? []).map(r => [r.idreserva_cv, r])), [base.data]);
  const rotuloUnidade = (id: number) => { const r = reservas.get(id); return r ? `${r.empreendimento} · ${nomeUnidade(r)}` : 'Unidade'; };

  const lista = useMemo(() => (q.data ?? []).filter(i => (!tipo || i.tipo === tipo) && (!status || i.status === status)), [q.data, tipo, status]);
  const abertos = useMemo(() => (q.data ?? []).filter(i => i.status !== 'cancelada').flatMap(i =>
    i.sc_inspecao_itens.filter(reprovadoEmAberto).map(it => ({ i, it })))
    .sort((a, b) => (a.it.prazo_correcao ?? '9999').localeCompare(b.it.prazo_correcao ?? '9999')), [q.data]);

  async function excluir(i: InspecaoSc) {
    if (!window.confirm(`Excluir o agendamento de ${dataBr(i.data)}?`)) return;
    try { await excluirInspecao(i.id); await qc.invalidateQueries({ queryKey: CHAVE_INSPECOES }); } catch (e) { window.alert((e as Error).message); }
  }

  if (q.isLoading || base.isLoading) return <Carregando />;
  if (q.error) return <p className="text-body text-red-300">{(q.error as Error).message}</p>;
  if (rascunho) return <FormInspecao inicial={rascunho} reservas={base.data?.reservas ?? []} onFechar={() => setRascunho(null)} />;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-body text-zinc-400 max-w-[80ch]">
          Agende a vistoria e a entrega das chaves, confira o checklist e acompanhe os itens reprovados até a correção. A data da unidade
          só muda quando você usa o botão &quot;Usar como data…&quot; num agendamento realizado.
        </p>
        {podeEditar && (
          <button type="button" className={`${BOTAO_PRIMARIO} ml-auto`}
            onClick={() => setRascunho({ id: null, idreserva: '', tipo: 'vistoria', status: 'agendada', data: hoje, horario: '', responsavel: '', obs: '', itens: itensPadrao('vistoria') })}>
            <Plus size={14} aria-hidden /> Novo agendamento
          </button>
        )}
      </div>

      {abertos.length > 0 && (
        <section aria-label="Itens reprovados em aberto" className={`${CARD} p-4 flex flex-col gap-2`}>
          <h3 className="text-body font-medium text-zinc-300">Itens reprovados em aberto · {abertos.length}</h3>
          <ul className="flex flex-col gap-1">
            {abertos.map(({ i, it }, n) => {
              const prazo = prazoDoItem(it, hoje);
              return (
                <li key={`${i.id}-${it.id ?? n}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body text-zinc-300">
                  <span className="min-w-0 truncate">{rotuloUnidade(i.idreserva_cv)} · {it.descricao}</span>
                  <span className={`text-caption ${prazo === 'vencido' ? 'text-amber-300' : 'text-zinc-400'}`}>
                    {prazo === 'vencido' ? 'prazo vencido em ' : 'corrigir até '}{dataBr(it.prazo_correcao)}
                  </span>
                  {podeEditar && (
                    <button type="button" className={`${LINK} ml-auto`} onClick={() => solicitarNovaTarefaSc({
                      titulo: `Corrigir ${it.descricao.toLowerCase()}: ${rotuloUnidade(i.idreserva_cv)}`,
                      descricao: `Item reprovado na ${rotuloTipo(i.tipo).toLowerCase()}. Registre a correção no agendamento, no Sucesso do Cliente.`,
                      prazo: it.prazo_correcao, idreserva: i.idreserva_cv, inspecao: i.id,
                    })}>Criar tarefa</button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {!!q.data?.length && (
        <div className="flex flex-wrap items-end gap-2">
          <Filtro rotulo="Tipo">
            <Lista<TipoInspecao | ''> ariaLabel="Tipo" valor={tipo} onChange={setTipo} className="min-w-[180px]"
              opcoes={[{ value: '', label: 'Todos' }, ...TIPOS_INSPECAO.map(t => ({ value: t.id, label: t.label }))]} />
          </Filtro>
          <Filtro rotulo="Situação">
            <Lista<StatusInspecao | ''> ariaLabel="Situação" valor={status} onChange={setStatus} className="min-w-[160px]"
              opcoes={[{ value: '', label: 'Todas' }, ...STATUS_INSPECAO.map(s => ({ value: s.id, label: s.label }))]} />
          </Filtro>
          <LimparFiltros ativo={!!(tipo || status)} onLimpar={() => { setTipo(''); setStatus(''); }} />
        </div>
      )}

      {!q.data?.length ? <div className={CARD}><Vazio icone={ClipboardCheck} titulo="Nenhum agendamento ainda" texto="Crie um agendamento de vistoria ou de entrega das chaves." /></div>
        : !lista.length ? <div className={CARD}><Vazio icone={ClipboardCheck} titulo="Nenhum agendamento com esses filtros" /></div>
        : (
          <div className={`${CARD} overflow-x-auto`}>
            <table className="w-full text-body">
              <thead><tr className={CAB_TABELA}>
                <th className="px-4 py-2.5 font-medium">Data</th><th className="px-4 py-2.5 font-medium">Unidade</th>
                <th className="px-4 py-2.5 font-medium">Tipo</th><th className="px-4 py-2.5 font-medium">Situação</th>
                <th className="px-4 py-2.5 font-medium">Checklist</th><th className="px-4 py-2.5 font-medium">Responsável</th>
                {podeEditar && <th className="px-4 py-2.5" />}
              </tr></thead>
              <tbody>
                {lista.map(i => (
                  <tr key={i.id} className={LINHA}>
                    <td className="px-4 py-3 text-zinc-200 tabular-nums whitespace-nowrap">{dataBr(i.data)}{i.horario && <span className="text-zinc-500"> · {hora(i.horario)}</span>}</td>
                    <td className="px-4 py-3 text-zinc-300">{rotuloUnidade(i.idreserva_cv)}</td>
                    <td className="px-4 py-3 text-zinc-300">{rotuloTipo(i.tipo)}</td>
                    <td className="px-4 py-3 text-zinc-300">{rotuloStatus(i.status)}</td>
                    <td className="px-4 py-3 text-zinc-400">{resumoChecklist(i.sc_inspecao_itens)}</td>
                    <td className="px-4 py-3 text-zinc-400">{i.responsavel ? resp.nome(i.responsavel) : '—'}</td>
                    {podeEditar && (
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button type="button" className={LINK} onClick={() => setRascunho({
                          id: i.id, idreserva: String(i.idreserva_cv), tipo: i.tipo, status: i.status, data: i.data, horario: hora(i.horario),
                          responsavel: i.responsavel ?? '', obs: i.observacao ?? '',
                          itens: i.sc_inspecao_itens.map(it => ({ id: it.id, descricao: it.descricao, situacao: it.situacao, observacao: it.observacao, prazo_correcao: it.prazo_correcao, corrigido_em: it.corrigido_em })),
                        })}><Pencil size={14} aria-hidden /> Editar</button>
                        <button type="button" className={`${LINK} ml-3`} onClick={() => excluir(i)}><Trash2 size={14} aria-hidden /> Excluir</button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </div>
  );
}

function FormInspecao({ inicial, reservas, onFechar }: { inicial: Rascunho; reservas: ReservaSc[]; onFechar: () => void }) {
  const qc = useQueryClient();
  const recarregar = useRecarregarSc();
  const resp = useResponsaveisSc();
  const hoje = hojeBrasilia();
  const [r, setR] = useState(inicial);
  const [busca, setBusca] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [usando, setUsando] = useState(false);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');

  const reserva = reservas.find(x => String(x.idreserva_cv) === r.idreserva);
  const termos = busca.toLowerCase().split(/\s+/).filter(Boolean);
  const opcoes = useMemo(() => reservas.filter(x => !reservaEncerrada(x) || String(x.idreserva_cv) === r.idreserva)
    .map(x => ({ value: String(x.idreserva_cv), label: `${x.empreendimento} · ${nomeUnidade(x)}` }))
    .filter(o => termos.every(t => o.label.toLowerCase().includes(t)))
    .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR', { numeric: true })).slice(0, 80), [reservas, busca, r.idreserva]); // eslint-disable-line react-hooks/exhaustive-deps

  const mudarItem = (n: number, p: Partial<ItemInspecao>) => setR(x => ({ ...x, itens: x.itens.map((it, k) => (k === n ? { ...it, ...p } : it)) }));

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (!r.idreserva) { setErro('Escolha a unidade.'); return; }
    const m = erroInspecao({ status: r.status, data: r.data, itens: r.itens }, hoje);
    if (m) { setErro(m); return; }
    setErro('');
    setSalvando(true);
    try {
      await salvarInspecao(r.id, { idreserva: Number(r.idreserva), tipo: r.tipo, data: r.data, horario: r.horario || null, responsavel: r.responsavel || null, status: r.status, observacao: r.obs.trim(), itens: r.itens });
      await qc.invalidateQueries({ queryKey: CHAVE_INSPECOES });
      onFechar();
    } catch (err) { setErro((err as Error).message); } finally { setSalvando(false); }
  }

  // Passa a data do agendamento realizado para a unidade (a outra data é mantida).
  async function usarComoData() {
    if (!reserva) return;
    const campo = r.tipo === 'vistoria' ? 'a data da vistoria' : 'a data da entrega das chaves';
    if (!window.confirm(`Gravar ${dataBr(r.data)} como ${campo} da unidade ${nomeUnidade(reserva)}?`)) return;
    setUsando(true);
    setErro('');
    try {
      await salvarDatas(reserva.idreserva_cv, r.tipo === 'vistoria' ? r.data : reserva.data_vistoria, r.tipo === 'entrega' ? r.data : reserva.data_chaves);
      await recarregar();
      setAviso(`Data gravada na unidade (${dataBr(r.data)}).`);
    } catch (err) { setErro((err as Error).message); }
    setUsando(false);
  }

  return (
    <form onSubmit={salvar} className={`${CARTAO} p-4 flex flex-col gap-4 max-w-[860px]`}>
      <header><h3 className="text-body font-medium text-zinc-200">{r.id ? 'Editar agendamento' : 'Novo agendamento'}</h3></header>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1 sm:col-span-2">
          <span className="text-body text-zinc-300">Unidade</span>
          <input className={CAMPO} placeholder="Buscar empreendimento ou unidade" aria-label="Buscar unidade" value={busca} onChange={e => setBusca(e.target.value)} />
          <Lista valor={r.idreserva} onChange={v => setR(x => ({ ...x, idreserva: v }))} placeholder="Escolha a unidade" opcoes={opcoes} ariaLabel="Unidade" className="w-full" disabled={!!r.id} />
        </div>
        <label className="flex flex-col gap-1">
          <span className="text-body text-zinc-300">Tipo</span>
          <Lista<TipoInspecao> valor={r.tipo} ariaLabel="Tipo" className="w-full" disabled={!!r.id}
            onChange={v => setR(x => ({ ...x, tipo: v, itens: x.id ? x.itens : itensPadrao(v) }))}
            opcoes={TIPOS_INSPECAO.map(t => ({ value: t.id, label: t.label }))} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-body text-zinc-300">Situação</span>
          <Lista<StatusInspecao> valor={r.status} ariaLabel="Situação" className="w-full" onChange={v => setR(x => ({ ...x, status: v }))}
            opcoes={STATUS_INSPECAO.map(s => ({ value: s.id, label: s.label }))} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-body text-zinc-300">Data</span>
          <input type="date" className={CAMPO} value={r.data} onChange={e => setR(x => ({ ...x, data: e.target.value }))} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-body text-zinc-300">Horário (opcional)</span>
          <input type="time" className={CAMPO} value={r.horario} onChange={e => setR(x => ({ ...x, horario: e.target.value }))} />
        </label>
        <label className="flex flex-col gap-1 sm:col-span-2">
          <span className="text-body text-zinc-300">Responsável (opcional)</span>
          <Lista valor={r.responsavel} onChange={v => setR(x => ({ ...x, responsavel: v }))} ariaLabel="Responsável" className="w-full"
            opcoes={[{ value: '', label: 'Sem responsável' }, ...(resp.data ?? []).filter(u => u.pode_editar).map(u => ({ value: u.id, label: u.nome }))]} />
        </label>
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-body text-zinc-300">Observação (opcional)</span>
        <textarea className={`${AREA_TEXTO} resize-y`} rows={2} maxLength={1000} value={r.obs} onChange={e => setR(x => ({ ...x, obs: e.target.value }))} />
      </label>

      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <span className="text-body text-zinc-300">Checklist</span>
          <span className="text-caption text-zinc-500">{resumoChecklist(r.itens)}</span>
          <button type="button" className={`${LINK} ml-auto`} onClick={() => setR(x => ({ ...x, itens: [...x.itens, { descricao: '', situacao: 'pendente', observacao: null, prazo_correcao: null, corrigido_em: null }] }))}>
            <Plus size={14} aria-hidden /> Adicionar item
          </button>
        </div>
        <ul className="flex flex-col gap-2">
          {r.itens.map((it, n) => (
            <li key={n} className="rounded-xl border border-zinc-900 bg-[#0c0c0e] p-3 flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <input className={`${CAMPO} flex-1 min-w-[160px]`} aria-label={`Descrição do item ${n + 1}`} maxLength={200} value={it.descricao} onChange={e => mudarItem(n, { descricao: e.target.value })} />
                <Lista<SituacaoItem> valor={it.situacao} ariaLabel={`Situação do item ${n + 1}`} className="w-[150px]"
                  onChange={v => mudarItem(n, { situacao: v, ...(v !== 'reprovado' ? { prazo_correcao: null, corrigido_em: null } : {}) })}
                  opcoes={SITUACOES_ITEM.map(s => ({ value: s.id, label: s.label }))} />
                <button type="button" className={LINK} aria-label={`Remover item ${n + 1}`} onClick={() => setR(x => ({ ...x, itens: x.itens.filter((_, k) => k !== n) }))}><Trash2 size={14} aria-hidden /></button>
              </div>
              {it.situacao === 'reprovado' && (
                <div className="flex flex-wrap items-end gap-2">
                  <Filtro rotulo="Corrigir até">
                    <input type="date" className={`${CAMPO} w-[160px]`} value={it.prazo_correcao ?? ''} onChange={e => mudarItem(n, { prazo_correcao: e.target.value || null })} />
                  </Filtro>
                  <Filtro rotulo="Corrigido em">
                    <input type="date" className={`${CAMPO} w-[160px]`} max={hoje} value={it.corrigido_em ?? ''} onChange={e => mudarItem(n, { corrigido_em: e.target.value || null })} />
                  </Filtro>
                  {it.prazo_correcao && !it.corrigido_em && prazoDoItem(it, hoje) === 'vencido' && <span className="self-end h-9 inline-flex items-center text-caption text-amber-300">prazo vencido</span>}
                </div>
              )}
              {(it.situacao === 'reprovado' || it.observacao) && (
                <input className={CAMPO} placeholder="Observação do item (opcional)" aria-label={`Observação do item ${n + 1}`} maxLength={1000}
                  value={it.observacao ?? ''} onChange={e => mudarItem(n, { observacao: e.target.value || null })} />
              )}
            </li>
          ))}
        </ul>
      </div>

      {r.id && r.status === 'realizada' && reserva && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={BOTAO} disabled={usando} onClick={usarComoData}>
            {usando && <Loader2 size={14} className="animate-spin" aria-hidden />} Usar como data {r.tipo === 'vistoria' ? 'da vistoria' : 'da entrega das chaves'}
          </button>
          <span className="text-caption text-zinc-400">Grava {dataBr(r.data)} na unidade. Salve o agendamento antes, se mudou a data.</span>
        </div>
      )}
      {aviso && <p role="status" className="text-caption text-zinc-300">{aviso}</p>}
      {erro && <p className="text-body text-red-300" role="alert">{erro}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={salvando} className={BOTAO_PRIMARIO}>
          {salvando && <Loader2 size={14} className="animate-spin" aria-hidden />} Salvar
        </button>
        <button type="button" onClick={onFechar} className={BOTAO}>Cancelar</button>
      </div>
    </form>
  );
}
