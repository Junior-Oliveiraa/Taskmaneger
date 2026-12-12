// Página do aprovador do reajuste INCC-DI (/reajuste/<id>). Aberta pelo link
// do WhatsApp, fora do app interno (sem barra lateral, leve no celular), mas
// com o login do Orbit: quem não está logado vê a tela de entrar.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, BellRing, Check, CheckCircle2, CircleSlash, FlaskConical, Loader2, Moon, Sun, TrendingUp, X } from 'lucide-react';
import { AuthProvider, useAuth } from '../../context/AuthContext';
import Login from '../Login';
import { aplicarTemaLp } from '../../lib/lpCorretor';
import { REAJUSTE_TEMA_STORAGE_KEY, temaReajusteSalvo, type TemaReajuste } from '../../lib/reajusteTema';
import {
  BOTAO, BOTAO_PRIMARIO, CAIXA, CAMPO, CARD, CARTAO, Carregando, EASE, FOCO, Aviso, Vazio,
} from '../gamificacao/ui';
import {
  ROTULO_SITUACAO, ROTULO_STATUS, adiarAviso, carregarSolicitacao, diaBR, somaDias, dataHoraBR, decidirTabelas, moeda, percentualBR,
  rejeitarSolicitacao, type ColunaSimulada, type ItemReajuste, type SolicitacaoReajuste, type StatusItem,
} from '../../lib/reajusteIncc';

export default function ReajustePage({ id }: { id: string }) {
  return (
    <AuthProvider>
      <Porta id={id} />
    </AuthProvider>
  );
}

function Porta({ id }: { id: string }) {
  const { currentUser, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-dvh bg-[#08080a] flex items-center justify-center">
        <Loader2 size={28} className="text-blue-500 animate-spin" aria-hidden />
      </div>
    );
  }
  if (!currentUser) return <Login />;
  return <Aprovacao id={id} nomeUsuario={currentUser.name} />;
}

// Botão de tema: a escolha é de quem abre o link e fica só nesta página.
function BotaoTema() {
  const [tema, setTema] = useState<TemaReajuste>(temaReajusteSalvo);
  useEffect(() => {
    aplicarTemaLp(tema);
    try { localStorage.setItem(REAJUSTE_TEMA_STORAGE_KEY, tema); } catch { /* vale só nesta sessão */ }
  }, [tema]);
  const escuro = tema === 'escuro';
  return (
    <button type="button" onClick={() => setTema(escuro ? 'claro' : 'escuro')}
      aria-label={escuro ? 'Mudar para o tema claro' : 'Mudar para o tema escuro'}
      title={escuro ? 'Tema claro' : 'Tema escuro'}
      className={`size-8 inline-flex items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:text-zinc-100 hover:border-zinc-700 transition-colors ${EASE} ${FOCO}`}>
      {escuro ? <Sun size={14} aria-hidden /> : <Moon size={14} aria-hidden />}
    </button>
  );
}

// Indicador de status: círculo discreto (véu ~15% + contorno ~40% na cor).
// Só tons que o tema claro remapeia (300/500), para continuar legível nos dois.
const COR_STATUS: Record<StatusItem, string> = {
  pendente: 'bg-amber-500/15 border-amber-500/40 text-amber-300',
  aprovada: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300',
  dispensada: 'bg-zinc-500/15 border-zinc-500/40 text-zinc-300',
  rejeitada: 'bg-red-500/15 border-red-500/40 text-red-300',
  expirada: 'bg-zinc-500/15 border-zinc-500/40 text-zinc-400',
};

function Status({ status }: { status: StatusItem }) {
  return (
    <span className={`inline-flex items-center h-6 px-2.5 rounded-full border text-caption font-medium ${COR_STATUS[status]}`}>
      {ROTULO_STATUS[status]}
    </span>
  );
}

function Aprovacao({ id, nomeUsuario }: { id: string; nomeUsuario: string }) {
  const [dados, setDados] = useState<SolicitacaoReajuste | null>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [selecionadas, setSelecionadas] = useState<Set<string>>(new Set());
  const [ocupado, setOcupado] = useState<string | null>(null); // id do item, 'lote' ou 'rejeitar'
  const [confirmar, setConfirmar] = useState<'lote' | 'rejeitar' | null>(null);

  const primeiraCarga = useRef(true);
  const recarregar = useCallback(async () => {
    try {
      const s = await carregarSolicitacao(id);
      setDados(s);
      setErro('');
      // A seleção começa com todas as pendentes; depois, o que foi decidido sai.
      const pend = s.itens.filter(i => i.status === 'pendente').map(i => i.id);
      setSelecionadas(prev => primeiraCarga.current ? new Set(pend) : new Set(pend.filter(x => prev.has(x))));
      primeiraCarga.current = false;
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível carregar a sugestão de reajuste.');
    }
  }, [id]);

  useEffect(() => { void recarregar(); }, [recarregar]);

  const pendentes = useMemo(() => dados?.itens.filter(i => i.status === 'pendente') ?? [], [dados]);
  const podeDecidir = !!dados?.pode_decidir;

  const resultado = (n: number, ja: number, acao: 'aprovar' | 'dispensar') => {
    const tabelas = (k: number) => `${k} tabela${k === 1 ? '' : 's'}`;
    let t = acao === 'aprovar'
      ? (dados?.teste ? `${tabelas(n)} aprovada${n === 1 ? '' : 's'} em teste (nenhum preço foi alterado).` : `${tabelas(n)} reajustada${n === 1 ? '' : 's'}.`)
      : `${tabelas(n)} dispensada${n === 1 ? '' : 's'}.`;
    if (ja > 0) t += ` ${tabelas(ja)} já tinha${ja === 1 ? '' : 'm'} sido decidida${ja === 1 ? '' : 's'} por outra pessoa.`;
    return t;
  };

  const decidir = async (itens: string[], acao: 'aprovar' | 'dispensar', chave: string) => {
    setOcupado(chave);
    setAviso('');
    try {
      const r = await decidirTabelas(id, itens, acao);
      setAviso(resultado(r.decididas, r.ja_decididas, acao));
    } catch (e: any) {
      setAviso(e?.message || 'Não foi possível concluir.');
    } finally {
      setOcupado(null);
      setConfirmar(null);
      await recarregar();
    }
  };

  const rejeitar = async () => {
    setOcupado('rejeitar');
    setAviso('');
    try {
      await rejeitarSolicitacao(id);
      setAviso('Reajuste rejeitado. Os avisos deste mês foram encerrados.');
    } catch (e: any) {
      setAviso(e?.message || 'Não foi possível rejeitar.');
    } finally {
      setOcupado(null);
      setConfirmar(null);
      await recarregar();
    }
  };

  const alternar = (itemId: string) => setSelecionadas(prev => {
    const n = new Set(prev);
    if (n.has(itemId)) n.delete(itemId); else n.add(itemId);
    return n;
  });
  const todasMarcadas = pendentes.length > 0 && pendentes.every(i => selecionadas.has(i.id));

  return (
    <div className="min-h-dvh bg-[#08080a] text-zinc-100 selection:bg-blue-500/30">
      <div className="mx-auto w-full max-w-2xl px-4 pt-6 pb-40 flex flex-col gap-4"
           style={{ paddingTop: 'max(1.5rem, env(safe-area-inset-top))' }}>
        <header className="flex items-center justify-between gap-3">
          <a href="/" className={`inline-flex items-center rounded ${FOCO}`}>
            <img src="/Logo_Primaria.png" alt="Uchôa Empreendimentos" className="h-9 object-contain" />
          </a>
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-caption text-zinc-400 truncate">{nomeUsuario}</span>
            <BotaoTema />
          </div>
        </header>

        {erro ? (
          <div className={CARD}>
            <Vazio icone={AlertTriangle} titulo="Sugestão indisponível" texto={erro} />
          </div>
        ) : !dados ? (
          <div className="py-10 flex justify-center"><Carregando /></div>
        ) : (
          <>
            <div>
              <h1 className="text-title font-semibold text-zinc-50">Reajuste INCC-DI</h1>
              <p className="mt-1 text-body text-zinc-400">
                Tabelas de vendas de {dados.mes_br}. Confirme as tabelas que devem ser reajustadas.
              </p>
            </div>

            {dados.teste && (
              <div className={`${CAIXA} flex items-start gap-3 px-4 py-3 border-violet-500/30 bg-violet-500/10`}>
                <FlaskConical size={16} className="mt-0.5 shrink-0 text-violet-300" aria-hidden />
                <p className="text-body text-zinc-200">
                  Modo teste: os botões funcionam, mas nenhum preço é alterado.
                </p>
              </div>
            )}

            <Aviso texto={aviso} onFechar={() => setAviso('')} />

            <section aria-label="Índice" className={`${CARD} p-4 flex items-end justify-between gap-4`}>
              <div className="flex flex-col gap-1">
                <span className="text-body font-medium text-zinc-300">INCC-DI de {dados.indice_mes_br}</span>
                <span className="text-metric font-semibold tabular-nums text-zinc-50">{percentualBR(dados.percentual)}</span>
                <span className="text-caption text-zinc-400">{dados.fonte || 'Banco Central, série 192'}</span>
              </div>
              <Resumo itens={dados.itens} />
            </section>

            {dados.status === 'aberta' && dados.agenda && pendentes.length > 0 && (
              <ProximoAviso
                agenda={dados.agenda}
                podeAdiar={podeDecidir}
                travado={ocupado !== null}
                onAdiar={async (data) => {
                  setOcupado('adiar');
                  setAviso('');
                  try {
                    await adiarAviso(id, data);
                    setAviso(`Próximo aviso marcado para ${diaBR(data)}, às 08h. Até lá, nenhum lembrete.`);
                    return true;
                  } catch (e: any) {
                    setAviso(e?.message || 'Não foi possível adiar o aviso.');
                    return false;
                  } finally {
                    setOcupado(null);
                    await recarregar();
                  }
                }}
              />
            )}

            {dados.status !== 'aberta' && (
              <div className={`${CAIXA} flex items-start gap-3 px-4 py-3`}>
                {dados.status === 'rejeitada'
                  ? <CircleSlash size={16} className="mt-0.5 shrink-0 text-red-300" aria-hidden />
                  : <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-300" aria-hidden />}
                <p className="text-body text-zinc-300">
                  {dados.status === 'rejeitada'
                    ? `Reajuste rejeitado${dados.rejeitada_por ? ` por ${dados.rejeitada_por}` : ''} em ${dataHoraBR(dados.encerrada_em)}.`
                    : `Sugestão encerrada em ${dataHoraBR(dados.encerrada_em)}.`}
                </p>
              </div>
            )}

            {dados.status === 'aberta' && !podeDecidir && (
              <div className={`${CAIXA} px-4 py-3 text-body text-zinc-400`}>
                Você pode ver esta sugestão, mas não está cadastrado como aprovador.
              </div>
            )}

            {podeDecidir && pendentes.length > 1 && (
              <label className="flex items-center gap-2 px-1 text-body text-zinc-300 cursor-pointer w-fit">
                <Marcador marcado={todasMarcadas}
                  onChange={() => setSelecionadas(todasMarcadas ? new Set() : new Set(pendentes.map(i => i.id)))}
                  rotulo="Marcar todas as pendentes" />
                Marcar todas as pendentes
              </label>
            )}

            <ul className="flex flex-col gap-3">
              {dados.itens.map(item => (
                <li key={item.id}>
                  <CartaoTabela
                    item={item}
                    percentual={dados.percentual}
                    podeDecidir={podeDecidir}
                    marcado={selecionadas.has(item.id)}
                    onMarcar={() => alternar(item.id)}
                    ocupado={ocupado === item.id}
                    travado={ocupado !== null}
                    onConfirmar={() => decidir([item.id], 'aprovar', item.id)}
                    onDispensar={() => decidir([item.id], 'dispensar', item.id)}
                  />
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {dados && podeDecidir && (
        <BarraAcoes
          qtd={selecionadas.size}
          percentual={dados.percentual}
          teste={dados.teste}
          confirmar={confirmar}
          setConfirmar={setConfirmar}
          ocupado={ocupado}
          onConfirmarSelecionadas={() => decidir([...selecionadas], 'aprovar', 'lote')}
          onRejeitar={rejeitar}
        />
      )}
    </div>
  );
}

// Quando chega o próximo aviso e a opção de escolher outro dia (até o último
// dia do mês). Sem próximo aviso: os 7 dias acabaram e só volta se agendar.
function ProximoAviso({ agenda, podeAdiar, travado, onAdiar }: {
  agenda: NonNullable<SolicitacaoReajuste['agenda']>;
  podeAdiar: boolean;
  travado: boolean;
  onAdiar: (data: string) => Promise<boolean>;
}) {
  const amanha = somaDias(agenda.hoje, 1);
  const podeAgendar = amanha <= agenda.limite;
  const [aberto, setAberto] = useState(false);
  const [data, setData] = useState(agenda.avisar_em && agenda.avisar_em > agenda.hoje ? agenda.avisar_em : amanha);
  const valida = data >= amanha && data <= agenda.limite;

  const texto = agenda.avisar_em
    ? `Próximo aviso: ${diaBR(agenda.avisar_em)}, às 08h${agenda.avisar_motivo === 'agendado' && agenda.adiada_por ? ` (agendado por ${agenda.adiada_por})` : ''}.`
    : podeAgendar
      ? 'Os avisos diários terminaram. Escolha um dia se quiser ser lembrado de novo.'
      : 'Os avisos deste mês terminaram.';

  return (
    <section aria-label="Próximo aviso" className={`${CAIXA} px-4 py-3 flex flex-col gap-3`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-start gap-3 text-body text-zinc-200 min-w-0">
          <BellRing size={16} className="mt-0.5 shrink-0 text-blue-400" aria-hidden />
          <span>{texto}</span>
        </p>
        {podeAdiar && podeAgendar && !aberto && (
          <button type="button" className={BOTAO} onClick={() => setAberto(true)} disabled={travado}>
            {agenda.avisar_em ? 'Adiar aviso' : 'Agendar aviso'}
          </button>
        )}
      </div>
      {aberto && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-caption text-zinc-400">
            Receber o aviso em
            <input type="date" value={data} min={amanha} max={agenda.limite}
              onChange={e => setData(e.target.value)}
              className={`${CAMPO} w-auto`} />
          </label>
          <span className="pb-2 text-caption text-zinc-400">até {diaBR(agenda.limite)}</span>
          <div className="ml-auto flex gap-2">
            <button type="button" className={BOTAO} onClick={() => setAberto(false)} disabled={travado}>Cancelar</button>
            <button type="button" className={BOTAO_PRIMARIO} disabled={travado || !valida}
              onClick={async () => { if (await onAdiar(data)) setAberto(false); }}>
              {travado && <Loader2 size={14} className="animate-spin" aria-hidden />} Salvar
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function Resumo({ itens }: { itens: ItemReajuste[] }) {
  const conta = (s: StatusItem) => itens.filter(i => i.status === s).length;
  const pend = conta('pendente');
  const feitas = conta('aprovada');
  return (
    <div className="flex flex-col items-end gap-1 text-right">
      <span className="text-body text-zinc-300 tabular-nums">{pend} pendente{pend === 1 ? '' : 's'}</span>
      <span className="text-caption text-zinc-400 tabular-nums">{feitas} de {itens.length} reajustada{itens.length === 1 ? '' : 's'}</span>
    </div>
  );
}

function Marcador({ marcado, onChange, rotulo, disabled }: { marcado: boolean; onChange: () => void; rotulo: string; disabled?: boolean }) {
  return (
    <button type="button" role="checkbox" aria-checked={marcado} aria-label={rotulo} disabled={disabled}
      onClick={e => { e.preventDefault(); onChange(); }}
      className={`size-5 shrink-0 inline-flex items-center justify-center rounded-md border transition-colors ${EASE} ${FOCO} ${
        marcado ? 'bg-blue-600 border-blue-500 text-white' : 'bg-[#0c0c0e] border-zinc-700 hover:border-zinc-500'
      } disabled:opacity-50`}>
      {marcado && <Check size={13} strokeWidth={2.5} aria-hidden />}
    </button>
  );
}

function CartaoTabela({ item, percentual, podeDecidir, marcado, onMarcar, ocupado, travado, onConfirmar, onDispensar }: {
  item: ItemReajuste;
  percentual: number;
  podeDecidir: boolean;
  marcado: boolean;
  onMarcar: () => void;
  ocupado: boolean;
  travado: boolean;
  onConfirmar: () => void;
  onDispensar: () => void;
}) {
  const pendente = item.status === 'pendente';
  const decidivel = podeDecidir && pendente;
  const [confirmando, setConfirmando] = useState(false);
  // Projeto com uma versão só: o nome da versão ("Versão 1") não ajuda.
  const titulo = item.versoes_do_projeto > 1 ? `${item.projeto} · ${item.versao}` : item.projeto;

  return (
    <article className={`${CARTAO} p-4 ${pendente ? '' : 'opacity-80'}`}>
      <header className="flex items-center gap-3">
        {decidivel && <Marcador marcado={marcado} onChange={onMarcar} rotulo={`Selecionar ${titulo}`} disabled={travado} />}
        <div className="min-w-0 flex-1">
          <h2 className="text-heading font-semibold text-zinc-100 truncate">{titulo}</h2>
          <p className="text-caption text-zinc-400">{item.unidades} unidade{item.unidades === 1 ? '' : 's'} na tabela</p>
        </div>
        <Status status={item.status} />
      </header>

      <div className="pt-3 flex flex-col gap-2">
        {item.exemplo ? (
          <>
            <p className="text-caption text-zinc-400">
              Exemplo: unidade {item.exemplo.unidade} ({ROTULO_SITUACAO[item.exemplo.situacao] ?? item.exemplo.situacao})
            </p>
            <TabelaSimulacao
              reajustadas={item.exemplo.colunas}
              calculadas={item.exemplo.calculadas ?? []}
              percentual={percentual}
            />
          </>
        ) : (
          <p className="text-caption text-zinc-400">Sem unidade com valor para simular.</p>
        )}

        {!pendente && item.decidido_em && (
          <p className="text-caption text-zinc-400">
            {ROTULO_STATUS[item.status]}{item.decidido_por ? ` por ${item.decidido_por}` : ''} em {dataHoraBR(item.decidido_em)}
          </p>
        )}

        {decidivel && (confirmando ? (
          // Segunda confirmação: evita reajustar por um toque acidental.
          <div className="pt-2 flex flex-wrap items-center justify-end gap-2">
            <span className="mr-auto text-body text-zinc-200">
              Reajustar {titulo} em {percentualBR(percentual)}?
            </span>
            <button type="button" className={BOTAO} onClick={() => setConfirmando(false)} disabled={travado}>
              Cancelar
            </button>
            <button type="button" className={BOTAO_PRIMARIO} disabled={travado}
              onClick={() => { setConfirmando(false); onConfirmar(); }}>
              {ocupado ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Check size={14} aria-hidden />}
              Sim, reajustar
            </button>
          </div>
        ) : (
          <div className="pt-2 flex items-center justify-end gap-2">
            <button type="button" className={BOTAO} onClick={onDispensar} disabled={travado}>
              <X size={14} aria-hidden /> Dispensar
            </button>
            <button type="button" className={BOTAO_PRIMARIO} onClick={() => setConfirmando(true)} disabled={travado}>
              {ocupado ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Check size={14} aria-hidden />}
              Confirmar
            </button>
          </div>
        ))}
      </div>
    </article>
  );
}

// Simulação no formato da Tabela de Vendas: as colunas da tabela lado a lado e
// três linhas (sem reajuste, com o índice, diferença). A primeira coluna fica
// fixa e o resto rola na horizontal no celular.
function TabelaSimulacao({ reajustadas, calculadas, percentual }: {
  reajustadas: ColunaSimulada[];
  calculadas: ColunaSimulada[];
  percentual: number;
}) {
  const colunas = [...reajustadas, ...calculadas];
  const dif = (c: ColunaSimulada) => (c.antes != null && c.depois != null ? c.depois - c.antes : null);
  const FIXA = 'sticky left-0 z-[1] bg-[#121214] text-left font-normal whitespace-nowrap pl-3 pr-4';
  const CEL = 'px-3 text-right tabular-nums whitespace-nowrap';
  const inicioCalc = (i: number) => calculadas.length > 0 && i === reajustadas.length;

  return (
    <div className="rounded-lg border border-zinc-800 overflow-x-auto">
      <table className="w-full border-collapse text-body">
        <thead>
          {calculadas.length > 0 && (
            <tr className="text-caption text-zinc-400">
              <th className={`${FIXA} pt-2`} />
              <th colSpan={reajustadas.length} className="px-3 pt-2 text-right font-normal whitespace-nowrap">Recebem o índice</th>
              <th colSpan={calculadas.length} className="px-3 pt-2 text-right font-normal whitespace-nowrap border-l border-zinc-800">
                Calculadas sobre o novo valor
              </th>
            </tr>
          )}
          <tr className="text-caption text-zinc-300 border-b border-zinc-800">
            <th className={`${FIXA} py-2`} />
            {colunas.map((c, i) => (
              <th key={c.key} className={`${CEL} py-2 font-medium ${inicioCalc(i) ? 'border-l border-zinc-800' : ''}`}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-zinc-800/60">
            <th scope="row" className={`${FIXA} py-2 text-zinc-400`}>Sem reajuste</th>
            {colunas.map((c, i) => (
              <td key={c.key} className={`${CEL} py-2 text-zinc-400 ${inicioCalc(i) ? 'border-l border-zinc-800' : ''}`}>{moeda(c.antes)}</td>
            ))}
          </tr>
          <tr className="border-b border-zinc-800/60">
            <th scope="row" className={`${FIXA} py-2 text-zinc-200`}>Com {percentualBR(percentual)}</th>
            {colunas.map((c, i) => (
              <td key={c.key} className={`${CEL} py-2 font-medium text-zinc-50 ${inicioCalc(i) ? 'border-l border-zinc-800' : ''}`}>{moeda(c.depois)}</td>
            ))}
          </tr>
          <tr>
            <th scope="row" className={`${FIXA} py-2 text-zinc-400`}>Diferença</th>
            {colunas.map((c, i) => {
              const d = dif(c);
              return (
                <td key={c.key} className={`${CEL} py-2 text-emerald-300 ${inicioCalc(i) ? 'border-l border-zinc-800' : ''}`}>
                  {d != null && Math.abs(d) >= 0.005 ? `+${moeda(d)}` : '—'}
                </td>
              );
            })}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function BarraAcoes({ qtd, percentual, teste, confirmar, setConfirmar, ocupado, onConfirmarSelecionadas, onRejeitar }: {
  qtd: number;
  percentual: number;
  teste: boolean;
  confirmar: 'lote' | 'rejeitar' | null;
  setConfirmar: (v: 'lote' | 'rejeitar' | null) => void;
  ocupado: string | null;
  onConfirmarSelecionadas: () => void;
  onRejeitar: () => void;
}) {
  const tabelas = `${qtd} tabela${qtd === 1 ? '' : 's'}`;
  return (
    <div className="fixed inset-x-0 bottom-0 z-10 border-t border-zinc-800 bg-[#08080a]/95 backdrop-blur-md"
         style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="mx-auto w-full max-w-2xl px-4 py-3 flex flex-col gap-2">
        {confirmar === 'lote' ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-body text-zinc-200">
              Reajustar {tabelas} em {percentualBR(percentual)}{teste ? ' (teste)' : ''}?
            </span>
            <div className="flex gap-2">
              <button type="button" className={BOTAO} onClick={() => setConfirmar(null)} disabled={!!ocupado}>Cancelar</button>
              <button type="button" className={BOTAO_PRIMARIO} onClick={onConfirmarSelecionadas} disabled={!!ocupado}>
                {ocupado === 'lote' && <Loader2 size={14} className="animate-spin" aria-hidden />} Reajustar
              </button>
            </div>
          </div>
        ) : confirmar === 'rejeitar' ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-body text-zinc-200">Rejeitar o reajuste deste mês? As tabelas pendentes ficam sem reajuste e os avisos param.</span>
            <div className="flex gap-2">
              <button type="button" className={BOTAO} onClick={() => setConfirmar(null)} disabled={!!ocupado}>Cancelar</button>
              <button type="button" onClick={onRejeitar} disabled={!!ocupado}
                className={`${BOTAO} border-red-500/40 bg-red-500/15 text-red-300 hover:bg-red-500/25`}>
                {ocupado === 'rejeitar' && <Loader2 size={14} className="animate-spin" aria-hidden />} Rejeitar
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <button type="button" onClick={() => setConfirmar('rejeitar')} disabled={!!ocupado}
              className={`${BOTAO} text-red-300 hover:bg-red-500/10`}>
              <CircleSlash size={14} aria-hidden /> Rejeitar reajuste
            </button>
            <button type="button" className={BOTAO_PRIMARIO} onClick={() => setConfirmar('lote')} disabled={qtd === 0 || !!ocupado}>
              <TrendingUp size={14} aria-hidden /> Confirmar selecionadas{qtd > 0 ? ` (${qtd})` : ''}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
