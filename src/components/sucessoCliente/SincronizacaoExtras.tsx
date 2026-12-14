import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2, RotateCw } from 'lucide-react';
import { BOTAO, CAB_TABELA, CARD, Carregando, LINHA, LINK } from './kit';
import { CHAVE_SC, carregarDuplicados, carregarHistoricoSync, reprocessarSync } from '../../lib/sucessoClienteApi';
import { nomeCliente, solicitarAberturaSc } from '../../lib/sucessoCliente';
import { ROTULO_ORIGEM, ROTULO_STATUS_SYNC, agruparDuplicados, duracaoSync, semContato } from '../../lib/scSync';
import { useBaseSc, useRecarregarSc } from './dados';
import { useModoFicticios, useMostrarFicticios } from './Ficticios';
import { semFicticios } from '../../lib/scFicticios';

// Histórico das execuções, clientes sem contato, cadastros repetidos (só lista,
// nada é unido) e reprocessamento das pendências (não chama o CV).

const dataHora = (s: string | null) => (s ? new Date(s).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const MOSTRAR = 15;

export default function SincronizacaoExtras({ podeEditar }: { podeEditar: boolean }) {
  const ficticios = useMostrarFicticios();
  const recarregar = useRecarregarSc();
  const base = useBaseSc();
  const hist = useQuery({ queryKey: [...CHAVE_SC, 'sync-historico'], queryFn: carregarHistoricoSync, refetchInterval: 30_000 });
  const dup = useQuery({ queryKey: [...CHAVE_SC, 'duplicados', ficticios], queryFn: () => carregarDuplicados(ficticios), staleTime: 60_000 });
  const [todos, setTodos] = useState(false);
  const [rodando, setRodando] = useState(false);
  const [msg, setMsg] = useState('');

  const nome = useMemo(() => new Map((base.data?.pessoas ?? []).map(p => [p.idpessoa_cv, p.nome])), [base.data]);
  const sem = useMemo(() => {
    const comReserva = new Set((base.data?.vinculos ?? []).filter(v => v.ativo_cv && v.papel !== 'ex_titular').map(v => v.idpessoa_cv));
    return (base.data?.pessoas ?? []).filter(p => comReserva.has(p.idpessoa_cv) && semContato(p)).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [base.data]);
  const modo = useModoFicticios();
  // Mesmos dados do módulo: no modo "só fictícios", só grupos de fictícios.
  const grupos = useMemo(() => agruparDuplicados(semFicticios(dup.data ?? [], modo, g => (modo === 'so' ? g.idpessoas.filter(id => id < 0) : g.idpessoas))), [dup.data, modo]);

  async function reprocessar() {
    setRodando(true);
    setMsg('');
    try { await reprocessarSync(); await recarregar(); setMsg('Pendências refeitas a partir dos dados que já estão no Orbit.'); }
    catch (e) { setMsg((e as Error).message); }
    setRodando(false);
  }

  return (
    <>
      <section className={`${CARD} p-4 flex flex-col gap-3`}>
        <h3 className="text-body font-medium text-zinc-300">Histórico das sincronizações</h3>
        {hist.isLoading ? <Carregando /> : !hist.data?.length ? <p className="text-caption text-zinc-500">Nenhuma execução registrada ainda.</p> : (
          <div className="overflow-x-auto -mx-4">
            <table className="w-full text-body">
              <thead><tr className={CAB_TABELA}>
                <th className="px-4 py-2 font-medium">Início</th><th className="px-4 py-2 font-medium">Origem</th>
                <th className="px-4 py-2 font-medium">Situação</th><th className="px-4 py-2 font-medium">Duração</th>
                <th className="px-4 py-2 font-medium text-right">Reservas</th><th className="px-4 py-2 font-medium">Erro</th>
              </tr></thead>
              <tbody>
                {hist.data.map(e => (
                  <tr key={e.id} className={LINHA}>
                    <td className="px-4 py-2 text-zinc-200 whitespace-nowrap tabular-nums">{dataHora(e.iniciado_em)}</td>
                    <td className="px-4 py-2 text-zinc-300">{e.origem ? ROTULO_ORIGEM[e.origem] : '—'}</td>
                    <td className={`px-4 py-2 ${e.status === 'erro' ? 'text-red-300' : 'text-zinc-300'}`}>{e.status ? ROTULO_STATUS_SYNC[e.status] : '—'}</td>
                    <td className="px-4 py-2 text-zinc-400 tabular-nums">{duracaoSync(e) || '—'}</td>
                    <td className="px-4 py-2 text-right text-zinc-300 tabular-nums">{e.estatisticas?.reservas ?? '—'}</td>
                    <td className="px-4 py-2 text-red-300 max-w-[360px]">{e.erro ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {podeEditar && (
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={BOTAO} disabled={rodando} onClick={reprocessar}>
              {rodando ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <RotateCw size={14} aria-hidden />} Reprocessar pendências
            </button>
            <span className="text-caption text-zinc-400">Refaz as pendências de vistoria e chaves com o que já está no Orbit. Não consulta o CV.</span>
          </div>
        )}
        {msg && <p role="status" className="text-caption text-zinc-300">{msg}</p>}
      </section>

      <section className={`${CARD} p-4 flex flex-col gap-2`}>
        <h3 className="text-body font-medium text-zinc-300">Clientes sem contato · {sem.length}</h3>
        <p className="text-caption text-zinc-400">Sem e-mail, celular nem telefone (contando o que foi corrigido no Orbit). Não recebem pesquisa.</p>
        {!sem.length ? <p className="text-caption text-zinc-500">Todos os clientes têm algum contato.</p> : (
          <ul className="flex flex-col gap-1">
            {(todos ? sem : sem.slice(0, MOSTRAR)).map(p => (
              <li key={p.idpessoa_cv} className="flex items-center justify-between gap-3 text-body text-zinc-300">
                <span className="truncate">{nomeCliente(p.nome)}</span>
                <button type="button" className={LINK} onClick={() => solicitarAberturaSc({ aba: 'clientes', cliente: p.idpessoa_cv })}>Abrir ficha</button>
              </li>
            ))}
          </ul>
        )}
        {sem.length > MOSTRAR && <button type="button" className={`${LINK} self-start`} onClick={() => setTodos(t => !t)}>{todos ? 'Mostrar menos' : `Ver todos (${sem.length})`}</button>}
      </section>

      <section className={`${CARD} p-4 flex flex-col gap-2`}>
        <h3 className="text-body font-medium text-zinc-300">Cadastros que parecem repetidos · {grupos.length}</h3>
        <p className="text-caption text-zinc-400">Mesmo e-mail, celular ou nome. Só a lista: nada é unido nem apagado. Confira na ficha e corrija no CV.</p>
        {dup.error ? <p role="alert" className="text-caption text-red-300">{(dup.error as Error).message}</p>
          : !grupos.length ? <p className="text-caption text-zinc-500">Nenhum cadastro repetido encontrado.</p> : (
            <ul className="flex flex-col gap-2">
              {grupos.map(g => (
                <li key={g.idpessoas.join(',')} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-body text-zinc-300">
                  <span className="text-caption text-zinc-500">{g.motivo}</span>
                  {g.idpessoas.map(id => (
                    <button key={id} type="button" className={LINK} onClick={() => solicitarAberturaSc({ aba: 'clientes', cliente: id })}>
                      {nomeCliente(nome.get(id)) || `Cliente ${id}`}
                    </button>
                  ))}
                </li>
              ))}
            </ul>
          )}
      </section>
    </>
  );
}
