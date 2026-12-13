import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BellRing, CheckCircle2, Loader2 } from 'lucide-react';
import { BOTAO, BOTAO_PRIMARIO, CAB_TABELA, CARD, CARTAO, CAMPO, Carregando, LINHA, Vazio } from '../gamificacao/ui';
import { DIAS_ANTES_PENDENCIA, dataBr, diasEntre, hojeBrasilia, nomeUnidade, type ReservaSc } from '../../lib/sucessoCliente';
import { CHAVE_SC, carregarAvisos, carregarPendencias, salvarAvisos, salvarDatas, type PendenciaSc } from '../../lib/sucessoClienteApi';
import { useBaseSc, useEmpreendimentosSc, useRecarregarSc } from './dados';

// Datas de vistoria e entrega das chaves que faltam preencher. A pendência abre
// a partir de 30 dias antes da data prevista de entrega do empreendimento e
// some sozinha quando a data é preenchida (aqui ou no perfil do cliente).

const TIPO: Record<PendenciaSc['tipo'], string> = { data_vistoria: 'Vistoria', data_chaves: 'Entrega das chaves' };

export default function PendenciasAba({ podeEditar }: { podeEditar: boolean }) {
  const pend = useQuery({ queryKey: [...CHAVE_SC, 'pendencias'], queryFn: carregarPendencias, staleTime: 30_000 });
  const base = useBaseSc();
  const emps = useEmpreendimentosSc();
  const hoje = hojeBrasilia();

  const grupos = useMemo(() => {
    if (!pend.data || !base.data) return [];
    const reservaPor = new Map(base.data.reservas.map(r => [r.idreserva_cv, r]));
    const nomePor = new Map(base.data.pessoas.map(p => [p.idpessoa_cv, p.nome]));
    const porEmp = new Map<string, { reserva: ReservaSc; titular: string; itens: PendenciaSc[] }[]>();
    const porReserva = new Map<number, { reserva: ReservaSc; titular: string; itens: PendenciaSc[] }>();
    for (const p of pend.data) {
      const r = reservaPor.get(p.idreserva_cv);
      if (!r) continue;
      let linha = porReserva.get(r.idreserva_cv);
      if (!linha) {
        linha = { reserva: r, titular: (r.idcliente_cv && nomePor.get(r.idcliente_cv)) || '—', itens: [] };
        porReserva.set(r.idreserva_cv, linha);
        const lista = porEmp.get(r.empreendimento) ?? [];
        lista.push(linha);
        porEmp.set(r.empreendimento, lista);
      }
      linha.itens.push(p);
    }
    return [...porEmp.entries()].sort(([a], [b]) => a.localeCompare(b, 'pt-BR'))
      .map(([nome, linhas]) => ({ nome, linhas: linhas.sort((a, b) => nomeUnidade(a.reserva).localeCompare(nomeUnidade(b.reserva), 'pt-BR', { numeric: true })) }));
  }, [pend.data, base.data]);

  const semPrevisao = (emps.data ?? []).filter(e => !e.data_prevista_entrega).length;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-body text-zinc-400 max-w-[80ch]">
        A vistoria e a entrega das chaves não vêm do CV: são preenchidas aqui. Cada unidade vendida ganha uma pendência a partir de
        {' '}{DIAS_ANTES_PENDENCIA} dias antes da data prevista de entrega do empreendimento, com lembrete diário até a data ser preenchida.
        {semPrevisao > 0 && <> {semPrevisao} {semPrevisao === 1 ? 'empreendimento ainda não tem' : 'empreendimentos ainda não têm'} data prevista (aba Empreendimentos).</>}
      </p>

      <ConfigLembrete podeEditar={podeEditar} />

      {pend.isLoading || base.isLoading ? <Carregando />
        : grupos.length === 0 ? (
          <div className={CARD}><Vazio icone={CheckCircle2} titulo="Nenhuma data pendente" texto="Quando um empreendimento estiver a 30 dias da entrega prevista, as unidades sem data aparecem aqui." /></div>
        ) : grupos.map(g => (
          <section key={g.nome} className={`${CARTAO} p-4`}>
            <header className="flex items-center justify-between">
              <h3 className="text-heading font-semibold text-zinc-200">{g.nome}</h3>
              <span className="text-caption text-zinc-500">{g.linhas.length} {g.linhas.length === 1 ? 'unidade' : 'unidades'}</span>
            </header>
            <div className="overflow-x-auto -mx-4">
              <table className="w-full text-body">
                <thead>
                  <tr className={CAB_TABELA}>
                    <th className="px-4 py-2 font-medium">Unidade</th>
                    <th className="px-4 py-2 font-medium">Titular</th>
                    <th className="px-4 py-2 font-medium">Vistoria</th>
                    <th className="px-4 py-2 font-medium">Entrega das chaves</th>
                    <th className="px-4 py-2 font-medium w-0" />
                  </tr>
                </thead>
                <tbody>
                  {g.linhas.map(l => <LinhaPendencia key={l.reserva.idreserva_cv} {...l} hoje={hoje} podeEditar={podeEditar} />)}
                </tbody>
              </table>
            </div>
          </section>
        ))}
    </div>
  );
}

function LinhaPendencia({ reserva: r, titular, itens, hoje, podeEditar }: {
  reserva: ReservaSc; titular: string; itens: PendenciaSc[]; hoje: string; podeEditar: boolean;
}) {
  const recarregar = useRecarregarSc();
  const [vistoria, setVistoria] = useState(r.data_vistoria ?? '');
  const [chaves, setChaves] = useState(r.data_chaves ?? '');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const abertaHa = Math.max(...itens.map(i => diasEntre(i.aberta_em.slice(0, 10), hoje)));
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
      <td className="px-4 py-2 text-zinc-200 whitespace-nowrap">
        {nomeUnidade(r)}
        <div className="text-caption text-zinc-500">pendente há {abertaHa} {abertaHa === 1 ? 'dia' : 'dias'}</div>
      </td>
      <td className="px-4 py-2 text-zinc-300">{titular}</td>
      <td className="px-4 py-2">{campo('data_vistoria', vistoria, setVistoria)}</td>
      <td className="px-4 py-2">{campo('data_chaves', chaves, setChaves)}</td>
      <td className="px-4 py-2 whitespace-nowrap">
        {podeEditar && (
          <button type="button" className={BOTAO} disabled={!mudou || salvando} onClick={salvar}>
            {salvando && <Loader2 size={14} className="animate-spin" aria-hidden />} Salvar
          </button>
        )}
        {erro && <div role="alert" className="mt-1 text-caption text-red-300 max-w-[240px] whitespace-normal">{erro}</div>}
      </td>
    </tr>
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
