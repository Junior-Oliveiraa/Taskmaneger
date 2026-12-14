import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarX, CheckCircle2, ChevronDown, ChevronRight, ClipboardList, Clock, KeyRound, ThumbsDown, type LucideIcon } from 'lucide-react';
import { CARD, FOCO } from './kit';
import { CHAVE_PLANOS, CHAVE_SC, carregarPlanos } from '../../lib/sucessoClienteApi';
import { hojeBrasilia, nomeCliente, reservaEncerrada, solicitarAberturaSc } from '../../lib/sucessoCliente';
import { semFicticios } from '../../lib/scFicticios';
import { ORDEM_FILA, ROTULO_FILA, contarFila, montarFila, type ItemFila, type TipoFila } from '../../lib/scFila';
import { duracaoHumana } from '../../lib/scTratativa';
import { carregarResumoRespostas } from '../../lib/scTratativaApi';
import { useBaseSc, useEmpreendimentosSc, useTratativasSc } from './dados';
import { useModoFicticios } from './Ficticios';
import { AURORA, COR_SENTIMENTO } from './cores';

// Fila de prioridades (fase 4): o que precisa de ação hoje, no topo da aba
// Tratativas (saiu do Painel, que começa pela satisfação do período).
// Só aparece para quem tem a permissão da seção (tem nome de cliente).
// Não segue os filtros da aba: é a situação de hoje. Um card por grupo (número
// e o caso mais urgente); clicar no card lista quem compõe o número.

const MOSTRAR = 5;

/** Ícone e cor de cada card: bordô = perigo (vencida, detrator); bordô suave = prazo de plano; o resto, aurora. */
const VISUAL: Record<TipoFila, { icone: LucideIcon; cor: string }> = {
  vencida: { icone: Clock, cor: AURORA.urgente },
  plano: { icone: ClipboardList, cor: AURORA.prazo },
  detrator: { icone: ThumbsDown, cor: COR_SENTIMENTO.negativo },
  entrega: { icone: KeyRound, cor: AURORA.azulClaro },
  sem_previsao: { icone: CalendarX, cor: AURORA.ardosia },
};

const LINHA_ITEM = `flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-body text-zinc-200 bg-zinc-900/40 hover:bg-zinc-900 transition-colors ${FOCO}`;

export default function FilaPrioridades() {
  const ficticios = useModoFicticios();
  const tratativas = useTratativasSc();
  const emps = useEmpreendimentosSc();
  const base = useBaseSc();
  const respostas = useQuery({ queryKey: [...CHAVE_SC, 'resumo-respostas'], queryFn: carregarResumoRespostas, staleTime: 60_000 });
  const planos = useQuery({ queryKey: CHAVE_PLANOS, queryFn: carregarPlanos, staleTime: 60_000 });
  // Nenhum card aberto por padrão; clicar num card lista quem compõe o número.
  const [tipo, setTipo] = useState<TipoFila | null>(null);
  const [todos, setTodos] = useState(false);

  const nomes = useMemo(() => new Map((base.data?.pessoas ?? []).map(p => [p.idpessoa_cv, p.nome])), [base.data]);
  const itens = useMemo(() => {
    if (!tratativas.data || !emps.data || !base.data || !respostas.data) return null;
    const resp = semFicticios(respostas.data, ficticios, r => [r.idpessoa_cv, r.idreserva_cv])
      .filter(r => r.id).map(r => ({ ...r, id: r.id as string }));
    return montarFila({
      planos: semFicticios(planos.data ?? [], ficticios, p => [p.idpessoa_cv]),
      tratativas: tratativas.data, respostas: resp, empreendimentos: emps.data,
      reservas: base.data.reservas.map(r => ({ idempreendimento_cv: r.idempreendimento_cv, ativa: !reservaEncerrada(r), data_chaves: r.data_chaves })),
      hoje: hojeBrasilia(), agora: Date.now(),
    });
  }, [tratativas.data, emps.data, base.data, respostas.data, planos.data, ficticios]);

  if (!itens) return null; // carregando ou sem acesso: o Painel não espera por ela
  const total = contarFila(itens);

  const cliente = (i: ItemFila) => (i.idpessoa != null ? nomeCliente(nomes.get(i.idpessoa)) || 'Cliente' : 'Cliente');
  const unidades = (n?: number) => `${n} ${n === 1 ? 'unidade' : 'unidades'} sem chaves`;
  const texto = (i: ItemFila): { titulo: string; detalhe: string } => {
    switch (i.tipo) {
      case 'plano': return { titulo: cliente(i), detalhe: `plano vencido há ${i.valor} ${i.valor === 1 ? 'dia' : 'dias'}` };
      case 'vencida': return { titulo: cliente(i), detalhe: `vencida há ${duracaoHumana(i.valor * 3_600_000)}` };
      case 'detrator': return { titulo: cliente(i), detalhe: `${i.indicador?.toUpperCase()} ${i.nota} · respondeu ${i.valor === 0 ? 'hoje' : `há ${i.valor} ${i.valor === 1 ? 'dia' : 'dias'}`}` };
      case 'entrega': return {
        titulo: i.nome ?? 'Empreendimento',
        detalhe: `${i.valor < 0 ? `entrega atrasada há ${-i.valor} ${i.valor === -1 ? 'dia' : 'dias'}` : i.valor === 0 ? 'entrega hoje' : `entrega em ${i.valor} ${i.valor === 1 ? 'dia' : 'dias'}`} · ${unidades(i.unidades)}`,
      };
      default: return { titulo: i.nome ?? 'Empreendimento', detalhe: `${i.unidades} ${i.unidades === 1 ? 'unidade vendida' : 'unidades vendidas'} e sem data prevista de entrega` };
    }
  };
  const abrir = (i: ItemFila) => {
    if (i.tipo === 'vencida') solicitarAberturaSc({ aba: 'tratativas', tratativa: i.tratativa });
    else if (i.tipo === 'detrator' || i.tipo === 'plano') solicitarAberturaSc({ aba: 'clientes', cliente: i.idpessoa });
    else solicitarAberturaSc({ aba: 'empreendimentos' });
  };

  const acao = (i: ItemFila) => (i.tipo === 'vencida' ? 'Abrir tratativa' : i.tipo === 'detrator' || i.tipo === 'plano' ? 'Ver cliente' : 'Ver empreendimentos');
  const tipoAtivo = tipo && total[tipo] > 0 ? tipo : null;
  const lista = tipoAtivo ? itens.filter(i => i.tipo === tipoAtivo) : [];
  const visiveis = todos ? lista : lista.slice(0, MOSTRAR);

  if (!itens.length) {
    return (
      <p className={`${CARD} px-4 py-3 inline-flex items-center gap-2 text-body text-zinc-400`}>
        <CheckCircle2 className="size-4 text-emerald-400" aria-hidden />
        Nada pede ação hoje: nenhuma tratativa ou plano vencido, detrator sem tratativa ou entrega próxima.
      </p>
    );
  }

  const tipos = ORDEM_FILA.filter(t => total[t] > 0);
  const escolher = (t: TipoFila) => { setTipo(tipo === t ? null : t); setTodos(false); };

  return (
    <section aria-label="Itens que pedem ação" className={`${CARD} p-4 flex flex-col gap-3`}>
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="text-body font-medium text-zinc-100">{itens.length} {itens.length === 1 ? 'item pede' : 'itens pedem'} ação</h3>
        <span className="ml-auto text-caption text-zinc-500">Situação de hoje · não segue os filtros</span>
      </header>

      <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
        {tipos.map(t => {
          const { icone: Icone, cor } = VISUAL[t];
          const ativo = tipo === t;
          const primeiro = itens.find(i => i.tipo === t);
          return (
            <button key={t} type="button" aria-pressed={ativo} aria-controls="fila-prioridades" onClick={() => escolher(t)}
              className={`group flex flex-col gap-2 rounded-xl border p-3 text-left transition-colors ${ativo ? 'border-zinc-600' : 'border-zinc-900 hover:border-zinc-700'} ${FOCO}`}
              style={{ background: `linear-gradient(135deg, color-mix(in srgb, ${cor} ${ativo ? 16 : 9}%, transparent), transparent 70%)` }}>
              <span className="flex items-center gap-2 text-caption text-zinc-400">
                <span aria-hidden className="size-6 inline-flex items-center justify-center rounded-md" style={{ background: `color-mix(in srgb, ${cor} 18%, transparent)`, color: cor }}>
                  <Icone size={14} />
                </span>
                {ROTULO_FILA[t]}
                <ChevronDown className={`ml-auto size-4 text-zinc-500 transition-transform duration-200 ${ativo ? 'rotate-180 text-zinc-300' : 'group-hover:text-zinc-300'}`} aria-hidden />
              </span>
              <span className="text-title font-semibold tabular-nums text-zinc-50">{total[t]}</span>
              {primeiro && (
                <span className="text-caption text-zinc-500 truncate" title={`${texto(primeiro).titulo} · ${texto(primeiro).detalhe}`}>
                  Mais urgente: {texto(primeiro).detalhe}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {tipoAtivo && (
        <div id="fila-prioridades" className="flex flex-col gap-2 border-t border-zinc-900 pt-3">
          <h4 className="text-caption text-zinc-400">{ROTULO_FILA[tipoAtivo]} · <span className="tabular-nums">{lista.length}</span></h4>
          <ul className="flex flex-col gap-1">
            {visiveis.map(i => {
              const x = texto(i);
              return (
                <li key={i.chave}>
                  <button type="button" className={LINHA_ITEM} onClick={() => abrir(i)}>
                    <span className="truncate min-w-0 flex-1">{x.titulo}</span>
                    <span className="shrink-0 text-caption text-zinc-400">{x.detalhe}</span>
                    <span className="shrink-0 hidden sm:inline-flex items-center gap-1 text-caption text-zinc-300 w-36 justify-end">{acao(i)} <ChevronRight className="size-3.5" aria-hidden /></span>
                  </button>
                </li>
              );
            })}
          </ul>
          {lista.length > MOSTRAR && (
            <div className="flex items-center justify-between pt-1 text-caption text-zinc-500">
              <span className="tabular-nums">Mostrando {visiveis.length} de {lista.length}</span>
              <button type="button" className={`text-zinc-300 hover:text-zinc-100 rounded ${FOCO}`} onClick={() => setTodos(v => !v)}>
                {todos ? 'Mostrar menos' : 'Ver todos'}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
