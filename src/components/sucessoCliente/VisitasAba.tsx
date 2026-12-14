import React, { useCallback, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { HardHat, ImagePlus, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { AREA_TEXTO, BOTAO, BOTAO_PRIMARIO, CAB_TABELA, CAIXA, CAMPO, CARD, CARTAO, Carregando, LINHA, LINK, Lista, Vazio } from './kit';
import { CHAVE_SC } from '../../lib/sucessoClienteApi';
import {
  carregarFotosVisita, carregarLembreteVisitas, carregarVisitas, enviarFotoVisita, excluirFotoVisita, excluirVisita, linkDaFotoVisita,
  salvarLembreteVisitas, salvarVisita, type VisitaSc,
} from '../../lib/scPesquisaApi';
import { dataBr, hojeBrasilia, nomeUnidade, reservaEncerrada } from '../../lib/sucessoCliente';
import { semFicticios } from '../../lib/scFicticios';
import {
  PRESENCAS, STATUS_VISITA, erroDataVisita, presencaPadrao, resumoPresenca, rotuloStatusVisita, type Presenca, type StatusVisita,
} from '../../lib/scVisita';
import { useBaseSc, useEmpreendimentosSc, useResponsaveisSc } from './dados';
import { useModoFicticios } from './Ficticios';
import { Filtro } from './Filtros';

// Visitas à obra: agendadas ou registradas à mão, com situação, horário,
// responsável, presença por cliente e fotos. Com a pesquisa de Obra ativa, só
// o cliente PRESENTE numa visita REALIZADA recebe a pesquisa (um dia depois),
// respeitando o intervalo de 30 dias e a ativação da pesquisa.

const CHAVE_VISITAS = [...CHAVE_SC, 'visitas'];

interface Rascunho {
  id: string | null; emp: string; data: string; horario: string; status: StatusVisita; responsavel: string; obs: string;
  marcados: Map<string, Presenca>;
}

const chaveDe = (idreserva: number, idpessoa: number) => `${idreserva}:${idpessoa}`;
const hora = (h: string | null) => (h ? h.slice(0, 5) : '');

export default function VisitasAba({ podeEditar }: { podeEditar: boolean }) {
  const mostrarFic = useModoFicticios();
  const selecionar = useCallback((l: VisitaSc[]) => semFicticios(l, mostrarFic, v => [v.idempreendimento_cv]), [mostrarFic]);
  const visitas = useQuery({ queryKey: CHAVE_VISITAS, queryFn: carregarVisitas, select: selecionar });
  const emps = useEmpreendimentosSc();
  const resp = useResponsaveisSc();
  const [rascunho, setRascunho] = useState<Rascunho | null>(null);
  const [filtro, setFiltro] = useState<StatusVisita | ''>('');
  const qc = useQueryClient();
  const nomeEmp = (id: number) => emps.data?.find(e => e.idempreendimento_cv === id)?.nome ?? 'Empreendimento';

  async function excluir(v: VisitaSc) {
    if (!window.confirm(`Excluir a visita de ${dataBr(v.data)}?`)) return;
    try {
      await excluirVisita(v.id);
      await qc.invalidateQueries({ queryKey: CHAVE_VISITAS });
    } catch (e) {
      window.alert((e as Error).message);
    }
  }

  const lista = useMemo(() => (visitas.data ?? []).filter(v => !filtro || v.status === filtro), [visitas.data, filtro]);

  if (visitas.isLoading) return <Carregando />;
  if (visitas.error) return <p className="text-body text-red-300">{(visitas.error as Error).message}</p>;

  if (rascunho) return <FormVisita inicial={rascunho} onFechar={() => setRascunho(null)} />;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-body text-zinc-400 max-w-[80ch]">
          Agende e registre as visitas à obra. Com a pesquisa de Obra ativa, só o cliente presente numa visita realizada recebe a pesquisa,
          um dia depois, se não tiver recebido nenhuma nos últimos 30 dias.
        </p>
        {podeEditar && (
          <button type="button" className={`${BOTAO_PRIMARIO} ml-auto`}
            onClick={() => setRascunho({ id: null, emp: '', data: hojeBrasilia(), horario: '', status: 'agendada', responsavel: '', obs: '', marcados: new Map() })}>
            <Plus size={14} aria-hidden /> Nova visita
          </button>
        )}
      </div>

      <LembreteVisitas podeEditar={podeEditar} />

      {!!visitas.data?.length && (
        <Filtro rotulo="Situação" className="self-start">
          <Lista<StatusVisita | ''> ariaLabel="Situação da visita" valor={filtro} onChange={setFiltro} className="min-w-[180px]"
            opcoes={[{ value: '', label: 'Todas' }, ...STATUS_VISITA.map(s => ({ value: s.id, label: s.label }))]} />
        </Filtro>
      )}

      {!visitas.data?.length
        ? <div className={CARD}><Vazio icone={HardHat} titulo="Nenhuma visita registrada" /></div>
        : !lista.length ? <div className={CARD}><Vazio icone={HardHat} titulo="Nenhuma visita com essa situação" /></div>
        : (
          <div className={`${CARD} overflow-x-auto`}>
            <table className="w-full text-body">
              <thead>
                <tr className={CAB_TABELA}>
                  <th className="px-4 py-2.5 font-medium">Data</th>
                  <th className="px-4 py-2.5 font-medium">Empreendimento</th>
                  <th className="px-4 py-2.5 font-medium">Situação</th>
                  <th className="px-4 py-2.5 font-medium">Responsável</th>
                  <th className="px-4 py-2.5 font-medium text-right">Clientes</th>
                  <th className="px-4 py-2.5 font-medium">Observação</th>
                  {podeEditar && <th className="px-4 py-2.5" />}
                </tr>
              </thead>
              <tbody>
                {lista.map(v => (
                  <tr key={v.id} className={LINHA}>
                    <td className="px-4 py-3 text-zinc-200 tabular-nums whitespace-nowrap">{dataBr(v.data)}{v.horario && <span className="text-zinc-500"> · {hora(v.horario)}</span>}</td>
                    <td className="px-4 py-3 text-zinc-300">{nomeEmp(v.idempreendimento_cv)}</td>
                    <td className="px-4 py-3 text-zinc-300">{rotuloStatusVisita(v.status)}</td>
                    <td className="px-4 py-3 text-zinc-400">{v.responsavel ? resp.nome(v.responsavel) : '—'}</td>
                    <td className="px-4 py-3 text-zinc-300 text-right tabular-nums whitespace-nowrap">{resumoPresenca(v.status, v.sc_visita_pessoas)}</td>
                    <td className="px-4 py-3 text-zinc-400">{v.observacao ?? ''}</td>
                    {podeEditar && (
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button type="button" className={LINK} onClick={() => setRascunho({
                          id: v.id, emp: String(v.idempreendimento_cv), data: v.data, horario: hora(v.horario), status: v.status,
                          responsavel: v.responsavel ?? '', obs: v.observacao ?? '',
                          marcados: new Map(v.sc_visita_pessoas.map(p => [chaveDe(p.idreserva_cv, p.idpessoa_cv), p.presenca])),
                        })}><Pencil size={14} aria-hidden /> Editar</button>
                        <button type="button" className={`${LINK} ml-3`} onClick={() => excluir(v)}><Trash2 size={14} aria-hidden /> Excluir</button>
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

// Lembrete no Orbit para o responsável (no dia anterior e no dia). Nasce desligado.
function LembreteVisitas({ podeEditar }: { podeEditar: boolean }) {
  const q = useQuery({ queryKey: [...CHAVE_SC, 'lembrete-visitas'], queryFn: carregarLembreteVisitas });
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  async function alternar() {
    setSalvando(true);
    setErro('');
    try { await salvarLembreteVisitas(!q.data); await q.refetch(); } catch (e) { setErro((e as Error).message); }
    setSalvando(false);
  }
  return (
    <section className={`${CARD} p-4 flex flex-wrap items-center justify-between gap-3`}>
      <div>
        <p className="text-body font-medium text-zinc-200">Lembrete da visita</p>
        <p className="text-caption text-zinc-400">
          {q.data ? 'Ligado: o responsável recebe um aviso no Orbit, às 8h, no dia anterior ou no dia da visita.' : 'Desligado. Ligado, o responsável recebe um aviso no Orbit, às 8h, no dia anterior ou no dia da visita.'}
        </p>
        {erro && <p role="alert" className="text-caption text-red-300">{erro}</p>}
      </div>
      {podeEditar && (
        <button type="button" role="switch" aria-checked={!!q.data} disabled={q.isLoading || salvando} onClick={alternar} className={BOTAO}>
          {salvando && <Loader2 size={14} className="animate-spin" aria-hidden />} {q.data ? 'Desligar lembrete' : 'Ligar lembrete'}
        </button>
      )}
    </section>
  );
}

function FormVisita({ inicial, onFechar }: { inicial: Rascunho; onFechar: () => void }) {
  const qc = useQueryClient();
  const base = useBaseSc();
  const emps = useEmpreendimentosSc();
  const resp = useResponsaveisSc();
  const [r, setR] = useState(inicial);
  const [busca, setBusca] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');

  // Compradores ativos das unidades (sem distrato) do empreendimento escolhido.
  const linhas = useMemo(() => {
    if (!base.data || !r.emp) return [];
    const pessoas = new Map(base.data.pessoas.map(p => [p.idpessoa_cv, p]));
    const reservas = new Map(base.data.reservas.map(x => [x.idreserva_cv, x]));
    return base.data.vinculos
      .filter(v => v.ativo_cv && v.papel !== 'ex_titular')
      .map(v => ({ v, res: reservas.get(v.idreserva_cv), p: pessoas.get(v.idpessoa_cv) }))
      .filter(x => x.res && x.p && String(x.res.idempreendimento_cv) === r.emp && !reservaEncerrada(x.res))
      .map(x => ({ chave: chaveDe(x.v.idreserva_cv, x.v.idpessoa_cv), nome: x.p!.nome, unidade: nomeUnidade(x.res!), titular: x.v.papel === 'titular' }))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [base.data, r.emp]);

  const termos = busca.toLowerCase().split(/\s+/).filter(Boolean);
  const visiveis = linhas.filter(l => termos.every(t => `${l.nome} ${l.unidade}`.toLowerCase().includes(t)));

  const marcar = (chave: string, sim: boolean) => setR(x => {
    const m = new Map(x.marcados);
    if (sim) m.set(chave, presencaPadrao(x.status)); else m.delete(chave);
    return { ...x, marcados: m };
  });
  const definirPresenca = (chave: string, p: Presenca) => setR(x => ({ ...x, marcados: new Map(x.marcados).set(chave, p) }));

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (!r.emp) { setErro('Escolha o empreendimento.'); return; }
    const eData = erroDataVisita(r.status, r.data, hojeBrasilia());
    if (eData) { setErro(eData); return; }
    const pessoas = [...r.marcados].filter(([k]) => linhas.some(l => l.chave === k)).map(([k, presenca]) => {
      const [idreserva_cv, idpessoa_cv] = k.split(':').map(Number);
      return { idreserva_cv, idpessoa_cv, presenca };
    });
    if (!pessoas.length) { setErro('Marque pelo menos um cliente.'); return; }
    setErro('');
    setSalvando(true);
    try {
      await salvarVisita(r.id, Number(r.emp), { data: r.data, horario: r.horario || null, status: r.status, responsavel: r.responsavel || null, observacao: r.obs.trim(), pessoas });
      await qc.invalidateQueries({ queryKey: CHAVE_VISITAS });
      onFechar();
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form onSubmit={salvar} className={`${CARTAO} p-4 flex flex-col gap-4 max-w-[760px]`}>
      <header><h3 className="text-body font-medium text-zinc-200">{r.id ? 'Editar visita' : 'Nova visita à obra'}</h3></header>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 sm:col-span-2">
          <span className="text-body text-zinc-300">Empreendimento</span>
          <Lista valor={r.emp} onChange={v => setR(x => ({ ...x, emp: v, marcados: new Map() }))} placeholder="Escolha"
            opcoes={(emps.data ?? []).map(e => ({ value: String(e.idempreendimento_cv), label: e.nome }))} ariaLabel="Empreendimento" className="w-full" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-body text-zinc-300">Data</span>
          <input type="date" className={CAMPO} value={r.data} onChange={e => setR(x => ({ ...x, data: e.target.value }))} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-body text-zinc-300">Horário (opcional)</span>
          <input type="time" className={CAMPO} value={r.horario} onChange={e => setR(x => ({ ...x, horario: e.target.value }))} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-body text-zinc-300">Situação</span>
          <Lista<StatusVisita> valor={r.status} onChange={v => setR(x => ({ ...x, status: v }))} ariaLabel="Situação" className="w-full"
            opcoes={STATUS_VISITA.map(s => ({ value: s.id, label: s.label }))} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-body text-zinc-300">Responsável (opcional)</span>
          <Lista valor={r.responsavel} onChange={v => setR(x => ({ ...x, responsavel: v }))} ariaLabel="Responsável" className="w-full"
            opcoes={[{ value: '', label: 'Sem responsável' }, ...(resp.data ?? []).filter(u => u.pode_editar).map(u => ({ value: u.id, label: u.nome }))]} />
        </label>
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-body text-zinc-300">Observação (opcional)</span>
        <textarea className={`${AREA_TEXTO} resize-y`} rows={2} maxLength={500} value={r.obs} onChange={e => setR(x => ({ ...x, obs: e.target.value }))} />
      </label>

      {r.emp && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-body text-zinc-300">Clientes</span>
            <span className="text-caption text-zinc-500">{r.marcados.size} marcados</span>
            <input className={`${CAMPO} ml-auto w-full sm:w-[240px]`} placeholder="Buscar nome ou unidade" aria-label="Buscar cliente" value={busca} onChange={e => setBusca(e.target.value)} />
          </div>
          <div className={`${CAIXA} p-1 max-h-[360px] overflow-y-auto flex flex-col`}>
            {base.isLoading && <Carregando />}
            {visiveis.map(l => {
              const pres = r.marcados.get(l.chave);
              return (
                <div key={l.chave} className="flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-[#161619] text-body text-zinc-300">
                  <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                    <input type="checkbox" className="size-4 accent-blue-500" checked={pres !== undefined} onChange={e => marcar(l.chave, e.target.checked)} />
                    <span className="min-w-0 truncate">{l.nome}</span>
                    <span className="ml-auto text-caption text-zinc-500 shrink-0">{l.unidade}{l.titular ? '' : ' · associado'}</span>
                  </label>
                  {pres !== undefined && (
                    <Lista<Presenca> valor={pres} onChange={p => definirPresenca(l.chave, p)} ariaLabel={`Presença de ${l.nome}`} className="w-[130px] shrink-0"
                      opcoes={PRESENCAS.map(p => ({ value: p.id, label: p.label }))} />
                  )}
                </div>
              );
            })}
            {!base.isLoading && !visiveis.length && <span className="px-2 py-1.5 text-caption text-zinc-500">Ninguém encontrado.</span>}
          </div>
        </div>
      )}

      {r.id ? <FotosVisita visitaId={r.id} /> : <p className="text-caption text-zinc-500">As fotos podem ser enviadas depois de salvar a visita.</p>}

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

function FotosVisita({ visitaId }: { visitaId: string }) {
  const chave = [...CHAVE_SC, 'visita-fotos', visitaId];
  const q = useQuery({ queryKey: chave, queryFn: () => carregarFotosVisita(visitaId) });
  const qc = useQueryClient();
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  async function enviar(arquivos: FileList | null) {
    if (!arquivos?.length) return;
    setEnviando(true);
    setErro('');
    try {
      for (const a of Array.from(arquivos)) await enviarFotoVisita(visitaId, a);
      await qc.invalidateQueries({ queryKey: chave });
    } catch (e) { setErro((e as Error).message); }
    setEnviando(false);
  }
  async function abrir(caminho: string) {
    try { window.open(await linkDaFotoVisita(caminho), '_blank', 'noopener'); } catch (e) { setErro((e as Error).message); }
  }
  async function apagar(id: string) {
    if (!window.confirm('Excluir esta foto?')) return;
    try { await excluirFotoVisita(id); await qc.invalidateQueries({ queryKey: chave }); } catch (e) { setErro((e as Error).message); }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <span className="text-body text-zinc-300">Fotos</span>
        <label className={`${BOTAO} cursor-pointer`}>
          {enviando ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <ImagePlus size={14} aria-hidden />} Enviar fotos
          <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" disabled={enviando} onChange={e => { enviar(e.target.files); e.target.value = ''; }} />
        </label>
      </div>
      {!!q.data?.length && (
        <ul className="flex flex-col gap-1">
          {q.data.map(f => (
            <li key={f.id} className="flex items-center gap-3 text-body text-zinc-300">
              <button type="button" className={`${LINK} min-w-0 truncate`} onClick={() => abrir(f.caminho)}>{f.nome}</button>
              <button type="button" className={`${LINK} ml-auto`} onClick={() => apagar(f.id)}><Trash2 size={14} aria-hidden /> Excluir</button>
            </li>
          ))}
        </ul>
      )}
      {erro && <p role="alert" className="text-caption text-red-300">{erro}</p>}
    </div>
  );
}
