import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BellRing, CheckCircle2, Loader2 } from 'lucide-react';
import { BOTAO, BOTAO_PRIMARIO, CAB_TABELA, CARD, CARTAO, CAMPO, Carregando, LINHA, Lista, Vazio } from './kit';
import { Filtro, LimparFiltros } from './Filtros';
import { FILTRO_PENDENCIAS_VAZIO, datasDoLote, filtrarPendencias, filtroPendenciasAtivo, type FiltroPendencias, type LinhaPendencia as LinhaFiltravel } from '../../lib/scPendencias';
import { DIAS_ANTES_PENDENCIA, dataBr, diasDesde, hojeBrasilia, nomeUnidade, resumoPendencias, solicitarNovaTarefaSc, type ReservaSc } from '../../lib/sucessoCliente';
import { CHAVE_SC, carregarAvisos, salvarAvisos, salvarDatas, type PendenciaSc } from '../../lib/sucessoClienteApi';
import { useBaseSc, useEmpreendimentosSc, usePendenciasSc, useRecarregarSc } from './dados';

// Datas de vistoria e entrega das chaves que faltam preencher. A pendência abre
// a partir de 30 dias antes da data prevista de entrega do empreendimento e
// some sozinha quando a data é preenchida (aqui ou no perfil do cliente).

const TIPO: Record<PendenciaSc['tipo'], string> = { data_vistoria: 'Vistoria', data_chaves: 'Entrega das chaves' };

export default function PendenciasAba({ podeEditar }: { podeEditar: boolean }) {
  const pend = usePendenciasSc();
  const base = useBaseSc();
  const emps = useEmpreendimentosSc();
  const hoje = hojeBrasilia();

  const [filtro, setFiltro] = useState<FiltroPendencias>(FILTRO_PENDENCIAS_VAZIO);
  const [marcadas, setMarcadas] = useState<Set<number>>(new Set());

  const todas = useMemo(() => {
    if (!pend.data || !base.data) return [] as LinhaDados[];
    const reservaPor = new Map(base.data.reservas.map(r => [r.idreserva_cv, r]));
    const nomePor = new Map(base.data.pessoas.map(p => [p.idpessoa_cv, p.nome]));
    const porReserva = new Map<number, LinhaDados>();
    for (const p of pend.data) {
      const r = reservaPor.get(p.idreserva_cv);
      if (!r) continue;
      let linha = porReserva.get(r.idreserva_cv);
      if (!linha) {
        linha = {
          reserva: r, titular: (r.idcliente_cv && nomePor.get(r.idcliente_cv)) || '—', itens: [],
          idreserva: r.idreserva_cv, idempreendimento: r.idempreendimento_cv, empreendimento: r.empreendimento,
          unidade: nomeUnidade(r), tipos: [], dias: 0,
        };
        porReserva.set(r.idreserva_cv, linha);
      }
      linha.itens.push(p);
      if (!linha.tipos.includes(p.tipo)) linha.tipos.push(p.tipo);
      linha.dias = Math.max(linha.dias, diasDesde(p.aberta_em, hoje));
    }
    return [...porReserva.values()];
  }, [pend.data, base.data, hoje]);

  const filtradas = useMemo(() => {
    const ok = new Set(filtrarPendencias(todas, filtro).map(l => l.idreserva));
    return todas.filter(l => ok.has(l.idreserva));
  }, [todas, filtro]);

  const grupos = useMemo(() => {
    const porEmp = new Map<string, LinhaDados[]>();
    for (const l of filtradas) porEmp.set(l.empreendimento, [...(porEmp.get(l.empreendimento) ?? []), l]);
    return [...porEmp.entries()].sort(([a], [b]) => a.localeCompare(b, 'pt-BR'))
      .map(([nome, linhas]) => ({ nome, linhas: linhas.sort((a, b) => nomeUnidade(a.reserva).localeCompare(nomeUnidade(b.reserva), 'pt-BR', { numeric: true })) }));
  }, [filtradas]);

  const empOpcoes = useMemo(() => {
    const m = new Map<number, string>();
    for (const l of todas) m.set(l.idempreendimento, l.empreendimento);
    return [{ value: '', label: 'Todos os empreendimentos' }, ...[...m.entries()].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR')).map(([id, nome]) => ({ value: String(id), label: nome }))];
  }, [todas]);
  const selecionadas = filtradas.filter(l => marcadas.has(l.idreserva));
  const alternar = (ids: number[], ligar: boolean) => setMarcadas(s => { const n = new Set(s); for (const i of ids) { if (ligar) n.add(i); else n.delete(i); } return n; });

  const semPrevisao = (emps.data ?? []).filter(e => !e.data_prevista_entrega).length;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-body text-zinc-400 max-w-[80ch]">
        A vistoria e a entrega das chaves não vêm do CV: são preenchidas aqui. Cada unidade vendida ganha uma pendência a partir de
        {' '}{DIAS_ANTES_PENDENCIA} dias antes da data prevista de entrega do empreendimento, com lembrete diário até a data ser preenchida.
        {semPrevisao > 0 && <> {semPrevisao} {semPrevisao === 1 ? 'empreendimento ainda não tem' : 'empreendimentos ainda não têm'} data prevista (aba Empreendimentos).</>}
      </p>

      {(pend.data?.length ?? 0) > 0 && (
        <p className="text-body text-zinc-200" role="status">Faltando: {resumoPendencias(pend.data!).texto}</p>
      )}

      <ConfigLembrete podeEditar={podeEditar} />

      {todas.length > 0 && (
        <div className="flex flex-wrap items-end gap-2">
          <Filtro rotulo="Buscar">
            <input type="search" className={`${CAMPO} w-[240px]`} placeholder="Unidade, titular ou empreendimento" aria-label="Buscar pendência"
              value={filtro.busca} onChange={e => setFiltro(f => ({ ...f, busca: e.target.value }))} />
          </Filtro>
          <Filtro rotulo="Empreendimento">
            <Lista ariaLabel="Empreendimento" valor={filtro.empreendimento} onChange={v => setFiltro(f => ({ ...f, empreendimento: v }))} opcoes={empOpcoes} className="min-w-[200px]" />
          </Filtro>
          <Filtro rotulo="Falta">
            <Lista<FiltroPendencias['tipo']> ariaLabel="Data que falta" valor={filtro.tipo} onChange={v => setFiltro(f => ({ ...f, tipo: v }))} className="min-w-[180px]"
              opcoes={[{ value: '', label: 'Qualquer data' }, { value: 'data_vistoria', label: 'Vistoria' }, { value: 'data_chaves', label: 'Entrega das chaves' }]} />
          </Filtro>
          <Filtro rotulo="Pendente há">
            <Lista<FiltroPendencias['atraso']> ariaLabel="Tempo pendente" valor={filtro.atraso} onChange={v => setFiltro(f => ({ ...f, atraso: v }))} className="min-w-[160px]"
              opcoes={[{ value: '', label: 'Qualquer tempo' }, { value: '7', label: '7 dias ou mais' }, { value: '30', label: '30 dias ou mais' }, { value: '60', label: '60 dias ou mais' }]} />
          </Filtro>
          <LimparFiltros ativo={filtroPendenciasAtivo(filtro)} onLimpar={() => setFiltro(FILTRO_PENDENCIAS_VAZIO)} />
          <span role="status" className="self-end h-9 inline-flex items-center text-caption text-zinc-400">
            {filtradas.length} de {todas.length} {todas.length === 1 ? 'unidade' : 'unidades'}
          </span>
        </div>
      )}

      {podeEditar && selecionadas.length > 0 && (
        <PreenchimentoEmLote linhas={selecionadas} hoje={hoje} onFim={() => setMarcadas(new Set())} />
      )}

      {pend.isLoading || base.isLoading ? <Carregando />
        : todas.length > 0 && filtradas.length === 0 ? (
          <div className={CARD}><Vazio icone={CheckCircle2} titulo="Nenhuma unidade com esses filtros" texto="Ajuste a busca ou limpe os filtros." /></div>
        ) : grupos.length === 0 ? (
          <div className={CARD}><Vazio icone={CheckCircle2} titulo="Nenhuma data pendente" texto="Quando um empreendimento estiver a 30 dias da entrega prevista, as unidades sem data aparecem aqui." /></div>
        ) : grupos.map(g => (
          <section key={g.nome} className={`${CARTAO} p-4`}>
            <header className="flex items-center justify-between">
              <h3 className="text-heading font-semibold text-zinc-200">{g.nome}</h3>
              <span className="text-caption text-zinc-500">{resumoPendencias(g.linhas.flatMap(l => l.itens)).texto}</span>
            </header>
            <div className="overflow-x-auto -mx-4">
              <table className="w-full text-body">
                <thead>
                  <tr className={CAB_TABELA}>
                    {podeEditar && (
                      <th className="px-4 py-2 w-0">
                        <input type="checkbox" className="accent-blue-500" aria-label={`Selecionar todas de ${g.nome}`}
                          checked={g.linhas.every(l => marcadas.has(l.idreserva))}
                          onChange={e => alternar(g.linhas.map(l => l.idreserva), e.target.checked)} />
                      </th>
                    )}
                    <th className="px-4 py-2 font-medium">Unidade</th>
                    <th className="px-4 py-2 font-medium">Titular</th>
                    <th className="px-4 py-2 font-medium">Vistoria</th>
                    <th className="px-4 py-2 font-medium">Entrega das chaves</th>
                    <th className="px-4 py-2 font-medium w-0" />
                  </tr>
                </thead>
                <tbody>
                  {g.linhas.map(l => (
                    <LinhaPendencia key={l.reserva.idreserva_cv} reserva={l.reserva} titular={l.titular} itens={l.itens} hoje={hoje} podeEditar={podeEditar}
                      marcada={marcadas.has(l.idreserva)} onMarcar={v => alternar([l.idreserva], v)} />
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}
    </div>
  );
}

interface LinhaDados extends LinhaFiltravel { reserva: ReservaSc; itens: PendenciaSc[] }

function LinhaPendencia({ reserva: r, titular, itens, hoje, podeEditar, marcada, onMarcar }: {
  reserva: ReservaSc; titular: string; itens: PendenciaSc[]; hoje: string; podeEditar: boolean; marcada: boolean; onMarcar: (v: boolean) => void;
}) {
  const recarregar = useRecarregarSc();
  const [vistoria, setVistoria] = useState(r.data_vistoria ?? '');
  const [chaves, setChaves] = useState(r.data_chaves ?? '');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const abertaHa = Math.max(...itens.map(i => diasDesde(i.aberta_em, hoje)));
  const tipos = new Set(itens.map(i => i.tipo));
  const mudou = vistoria !== (r.data_vistoria ?? '') || chaves !== (r.data_chaves ?? '');

  async function salvar() {
    setSalvando(true);
    setErro('');
    try {
      await salvarDatas(r.idreserva_cv, vistoria || null, chaves || null);
      await recarregar();
    } catch (e) {
      setErro((e as Error).message);
    }
    setSalvando(false);
  }

  const campo = (tipo: PendenciaSc['tipo'], valor: string, set: (v: string) => void) => (
    tipos.has(tipo) || valor
      ? <input type="date" aria-label={`${TIPO[tipo]} de ${nomeUnidade(r)}`} className={`${CAMPO} w-[150px]`} max={hoje} value={valor} disabled={!podeEditar} onChange={e => set(e.target.value)} />
      : <span className="text-zinc-500">{dataBr(tipo === 'data_vistoria' ? r.data_vistoria : r.data_chaves) || '—'}</span>
  );

  return (
    <tr className={LINHA}>
      {podeEditar && (
        <td className="px-4 py-2">
          <input type="checkbox" className="accent-blue-500" aria-label={`Selecionar ${nomeUnidade(r)}`} checked={marcada} onChange={e => onMarcar(e.target.checked)} />
        </td>
      )}
      <td className="px-4 py-2 text-zinc-200 whitespace-nowrap">
        {nomeUnidade(r)}
        <div className="text-caption text-zinc-500">{abertaHa === 0 ? 'pendente desde hoje' : `pendente há ${abertaHa} ${abertaHa === 1 ? 'dia' : 'dias'}`}</div>
      </td>
      <td className="px-4 py-2 text-zinc-300">{titular}</td>
      <td className="px-4 py-2">{campo('data_vistoria', vistoria, setVistoria)}</td>
      <td className="px-4 py-2">{campo('data_chaves', chaves, setChaves)}</td>
      <td className="px-4 py-2 whitespace-nowrap">
        {podeEditar && (
          <div className="flex items-center gap-2">
            <button type="button" className={BOTAO} disabled={!mudou || salvando} onClick={salvar}>
              {salvando && <Loader2 size={14} className="animate-spin" aria-hidden />} Salvar
            </button>
            <button type="button" className={BOTAO} onClick={() => solicitarNovaTarefaSc({
              titulo: `Preencher ${[tipos.has('data_vistoria') && 'vistoria', tipos.has('data_chaves') && 'entrega das chaves'].filter(Boolean).join(' e ')}: ${r.empreendimento} · ${nomeUnidade(r)}`,
              descricao: 'Pendência do Sucesso do Cliente: preencha a data na aba Pendências.',
              idreserva: r.idreserva_cv, idpessoa: r.idcliente_cv,
            })}>Criar tarefa</button>
          </div>
        )}
        {erro && <div role="alert" className="mt-1 text-caption text-red-300 max-w-[240px] whitespace-normal">{erro}</div>}
      </td>
    </tr>
  );
}

// Preenche a mesma data em várias unidades de uma vez. Só grava o que está
// pendente em cada unidade; a outra data da unidade é mantida como está.
function PreenchimentoEmLote({ linhas, hoje, onFim }: { linhas: LinhaDados[]; hoje: string; onFim: () => void }) {
  const recarregar = useRecarregarSc();
  const [vistoria, setVistoria] = useState('');
  const [chaves, setChaves] = useState('');
  const [confirmar, setConfirmar] = useState(false);
  const [andamento, setAndamento] = useState(false);
  const [falhas, setFalhas] = useState<string[]>([]);
  const [msg, setMsg] = useState('');

  const alvos = linhas.flatMap(l => {
    const d = datasDoLote(l, { vistoria: l.reserva.data_vistoria, chaves: l.reserva.data_chaves }, { vistoria, chaves });
    return d ? [{ l, d }] : [];
  });

  async function aplicar() {
    setAndamento(true);
    setFalhas([]);
    setMsg('');
    const erros: string[] = [];
    let feitas = 0;
    for (const { l, d } of alvos) {
      try { await salvarDatas(l.idreserva, d.vistoria, d.chaves); feitas++; }
      catch (e) { erros.push(`${l.unidade}: ${(e as Error).message}`); }
    }
    await recarregar();
    setAndamento(false);
    setConfirmar(false);
    setFalhas(erros);
    setMsg(`${feitas} ${feitas === 1 ? 'unidade atualizada' : 'unidades atualizadas'}${erros.length ? `, ${erros.length} com erro` : ''}.`);
    if (!erros.length) { setVistoria(''); setChaves(''); onFim(); }
  }

  return (
    <section aria-label="Preencher em lote" className={`${CARD} p-4 flex flex-col gap-3`}>
      <p className="text-body text-zinc-200">{linhas.length} {linhas.length === 1 ? 'unidade selecionada' : 'unidades selecionadas'}. Informe a data e aplique a todas; só entra onde a data está pendente.</p>
      <div className="flex flex-wrap items-end gap-2">
        <Filtro rotulo="Vistoria">
          <input type="date" className={`${CAMPO} w-[150px]`} max={hoje} value={vistoria} aria-label="Data da vistoria para as selecionadas" onChange={e => { setVistoria(e.target.value); setConfirmar(false); }} />
        </Filtro>
        <Filtro rotulo="Entrega das chaves">
          <input type="date" className={`${CAMPO} w-[150px]`} max={hoje} value={chaves} aria-label="Data da entrega das chaves para as selecionadas" onChange={e => { setChaves(e.target.value); setConfirmar(false); }} />
        </Filtro>
        {!confirmar ? (
          <button type="button" className={BOTAO_PRIMARIO} disabled={!alvos.length || andamento} onClick={() => setConfirmar(true)}>Aplicar às selecionadas</button>
        ) : (
          <>
            <span className="self-end h-9 inline-flex items-center text-body text-amber-200">Gravar em {alvos.length} {alvos.length === 1 ? 'unidade' : 'unidades'}?</span>
            <button type="button" className={BOTAO_PRIMARIO} disabled={andamento} onClick={aplicar}>
              {andamento && <Loader2 size={14} className="animate-spin" aria-hidden />} Confirmar
            </button>
            <button type="button" className={BOTAO} disabled={andamento} onClick={() => setConfirmar(false)}>Cancelar</button>
          </>
        )}
      </div>
      {msg && <p role="status" className="text-caption text-zinc-400">{msg}</p>}
      {falhas.length > 0 && <ul role="alert" className="text-caption text-red-300">{falhas.map(x => <li key={x}>{x}</li>)}</ul>}
    </section>
  );
}

function ConfigLembrete({ podeEditar }: { podeEditar: boolean }) {
  const q = useQuery({ queryKey: [...CHAVE_SC, 'avisos'], queryFn: carregarAvisos });
  const [sel, setSel] = useState<string[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState('');
  const [aberto, setAberto] = useState(false);
  useEffect(() => { if (q.data) setSel(q.data.selecionados); }, [q.data]);

  const nomes = new Map((q.data?.usuarios ?? []).map(u => [u.id, u.nome]));
  const atuais = q.data?.selecionados ?? [];
  const mudou = sel.length !== atuais.length || sel.some(s => !atuais.includes(s));

  async function salvar() {
    setSalvando(true);
    setMsg('');
    try {
      await salvarAvisos(sel);
      await q.refetch();
      setMsg('Salvo.');
      setAberto(false);
    } catch (e) {
      setMsg((e as Error).message);
    }
    setSalvando(false);
  }

  return (
    <section className={`${CARD} p-4 flex flex-col gap-3`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <BellRing size={16} className="mt-0.5 text-zinc-400" aria-hidden />
          <div>
            <p className="text-body font-medium text-zinc-200">Lembrete diário das pendências</p>
            <p className="text-caption text-zinc-400">
              {atuais.length === 0 ? 'Ninguém recebe ainda.' : `No Orbit, às 8h30, para: ${atuais.map(id => nomes.get(id) ?? 'usuário removido').join(', ')}.`}
            </p>
          </div>
        </div>
        {podeEditar && !aberto && <button type="button" className={BOTAO} onClick={() => setAberto(true)}>Escolher pessoas</button>}
      </div>
      {aberto && (
        <>
          <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1 max-h-[240px] overflow-y-auto">
            {(q.data?.usuarios ?? []).map(u => (
              <li key={u.id}>
                <label className="inline-flex items-center gap-2 text-body text-zinc-300 cursor-pointer select-none">
                  <input type="checkbox" className="accent-blue-500" checked={sel.includes(u.id)}
                    onChange={e => setSel(s => (e.target.checked ? [...s, u.id] : s.filter(x => x !== u.id)))} />
                  {u.nome}
                </label>
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-3">
            <button type="button" className={BOTAO_PRIMARIO} disabled={!mudou || salvando} onClick={salvar}>
              {salvando && <Loader2 size={14} className="animate-spin" aria-hidden />} Salvar
            </button>
            <button type="button" className={BOTAO} onClick={() => { setSel(atuais); setAberto(false); }}>Cancelar</button>
          </div>
        </>
      )}
      {msg && <p role="status" className="text-caption text-zinc-400">{msg}</p>}
    </section>
  );
}
