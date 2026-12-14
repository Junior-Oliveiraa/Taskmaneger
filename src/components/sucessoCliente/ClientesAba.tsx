import React, { useMemo, useState } from 'react';
import { Plus, Search, UserRound, Users } from 'lucide-react';
import Copiavel from './Copiavel';
import ControleSegmentado from '../ControleSegmentado';
import { BOTAO, CAB_TABELA, CARD, CAMPO, Carregando, FOCO, LINHA, Lista, Vazio } from './kit';
import {
  FASES, associadosPorTitular, confirmacaoJornada, filtrarClientes, formatarCelular, hojeBrasilia, montarClientes, nomeCliente, nomeEmpreendimento, ordenarClientes, rotuloFase,
  type ClienteLinha, type Fase, type FiltroSituacao, type Ordem,
} from '../../lib/sucessoCliente';
import { useQuery } from '@tanstack/react-query';
import { CHAVE_PLANOS, CHAVE_SC, carregarContatos, carregarPlanos, definirRecebe } from '../../lib/sucessoClienteApi';
import { carregarResumoRespostas } from '../../lib/scTratativaApi';
import {
  FAIXAS_SAUDE, diasDesde, pedePlano, rotuloFaixa, semPlano, ultimoContatoPorPessoa, type FaixaSaude, type SaudeCliente,
} from '../../lib/scSaude';
import { useSaudeClientes } from './saude';
import { COR_FAIXA } from './cores';
import { resumirPorCliente, type ResumoCliente } from '../../lib/scTratativa';
import { useBaseSc, useEmpreendimentosSc, useRecarregarSc, useTratativasSc } from './dados';
import ClientePainel from './ClientePainel';
import ResumoSaude from './ResumoSaude';
import { Filtro, LimparFiltros } from './Filtros';
import { SeloNota } from './SeloFase';

// Lista de clientes do pós-venda (um por pessoa; cada um pode ter várias
// unidades; a coluna Empreendimento usa o nome do Orbit, salvo em terceiros). Fase 4: a última nota de cada cliente na coluna Pesquisas e os
// filtros "Última nota negativa" e "Com tratativa". Os indicadores agregados
// (NPS, CSAT, CES, taxa de resposta) ficam no painel da fase 5.
// 2026-12-13: a Saúde da carteira e a lista viraram um cartão só, no desenho da
// saúde (bolinha da faixa no nome, linhas baixas, ação à direita). A antiga fila
// "Em risco ou Crítico sem plano de ação" é a situação "Em risco sem plano",
// ordenada por mais tempo sem contato registrado nas tratativas.
//  - "Sem contato" vem dos contatos registrados nas tratativas (é o único registro
//    de contato do Orbit).
//  - "Criar plano" abre a ficha do cliente, onde o plano (ação, responsável e
//    prazo) é preenchido: nada é criado sem esses dados.

const POR_PAGINA = 100;
/** A partir daqui o tempo sem contato aparece destacado. */
const DIAS_ALERTA = 21;

/** Situações da lista: as do cadastro (filtrarClientes) + as das pesquisas + sem plano de ação. */
type Situacao = FiltroSituacao | 'nota_negativa' | 'tratativa' | 'sem_plano';
type OrdemLista = Ordem | 'contato';

const ORDENS: { value: OrdemLista; label: string }[] = [
  { value: 'nome', label: 'Ordenar por nome' },
  { value: 'contato', label: 'Mais tempo sem contato' },
  { value: 'compra', label: 'Compra mais recente' },
  { value: 'fase', label: 'Fase mais adiantada' },
  { value: 'unidades', label: 'Mais unidades' },
];

export default function ClientesAba({ podeEditar, aberto, onAbrir }: { podeEditar: boolean; aberto: number | null; onAbrir: (id: number | null) => void }) {
  const base = useBaseSc();
  const emps = useEmpreendimentosSc();

  const [busca, setBusca] = useState('');
  const [empreendimento, setEmpreendimento] = useState<string>('');
  const [fase, setFase] = useState<Fase | ''>('');
  const [situacao, setSituacao] = useState<Situacao>('todos');
  const respostas = useQuery({ queryKey: [...CHAVE_SC, 'resumo-respostas'], queryFn: carregarResumoRespostas, staleTime: 60_000 });
  const tratativas = useTratativasSc();
  const resumo = useMemo(() => resumirPorCliente(respostas.data ?? [], tratativas.data ?? []), [respostas.data, tratativas.data]);
  const saude = useSaudeClientes();
  const planos = useQuery({ queryKey: CHAVE_PLANOS, queryFn: carregarPlanos, staleTime: 60_000 });
  const contatos = useQuery({ queryKey: [...CHAVE_SC, 'contatos'], queryFn: carregarContatos, staleTime: 60_000 });
  const ultimo = useMemo(() => ultimoContatoPorPessoa(contatos.data ?? [], tratativas.data ?? []), [contatos.data, tratativas.data]);
  /** Em risco ou Críticos sem plano de ação aberto. */
  const semPlanoIds = useMemo(() => new Set(saude ? semPlano(saude, planos.data ?? []) : []), [saude, planos.data]);
  const [faixa, setFaixa] = useState<FaixaSaude | ''>('');
  const passaResumo = (c: ClienteLinha) => {
    if (faixa && (saude?.get(c.pessoa.idpessoa_cv)?.faixa ?? 'sem_dados') !== faixa) return false;
    const r = resumo.get(c.pessoa.idpessoa_cv);
    if (situacao === 'nota_negativa') return r?.ultima?.sentimento === 'negativo';
    if (situacao === 'tratativa') return !!r?.tratativasPendentes;
    if (situacao === 'sem_plano') return semPlanoIds.has(c.pessoa.idpessoa_cv);
    return true;
  };
  const [soTitulares, setSoTitulares] = useState(true);
  const [ordem, setOrdem] = useState<OrdemLista>('nome');
  const [limite, setLimite] = useState(POR_PAGINA);

  // Nome de cada empreendimento como no Orbit (o da Tabela de Vendas); terceiros mantém o do CV.
  const nomesEmp = useMemo(() => new Map((emps.data ?? []).map(e => [e.idempreendimento_cv, nomeEmpreendimento(e, e.nome)])), [emps.data]);
  const nomeEmp = (id: number, nomeCv: string) => nomesEmp.get(id) ?? nomeCv;

  const hoje = hojeBrasilia();
  const clientes = useMemo(
    () => (base.data ? montarClientes(base.data.pessoas, base.data.reservas, base.data.vinculos, hoje) : []),
    [base.data, hoje],
  );
  // Com "Só titulares", os associados ficam na ficha do titular (Cadastro › Compradores
  // desta unidade); a busca pelo nome ou contato de um associado acha o titular.
  const associados = useMemo(() => associadosPorTitular(clientes), [clientes]);
  const achadosNaBusca = useMemo(
    () => new Set(busca.trim() ? filtrarClientes(clientes, { busca }).map(c => c.pessoa.idpessoa_cv) : []),
    [clientes, busca],
  );
  const associadoAchado = (c: ClienteLinha) => !!associados.get(c.pessoa.idpessoa_cv)?.some(a => achadosNaBusca.has(a.pessoa.idpessoa_cv));
  const filtrados = useMemo(() => {
    const lista = ordenarClientes(filtrarClientes(clientes, {
      empreendimento: empreendimento ? Number(empreendimento) : null, fase: fase || null,
      situacao: situacao === 'nota_negativa' || situacao === 'tratativa' || situacao === 'sem_plano' ? 'todos' : situacao, soTitulares,
    }).filter(passaResumo)
      // A busca também acha o titular pelo nome ou contato de um associado.
      .filter(c => !busca.trim() || achadosNaBusca.has(c.pessoa.idpessoa_cv) || (soTitulares && associadoAchado(c))),
    ordem === 'contato' ? 'nome' : ordem);
    if (ordem !== 'contato') return lista;
    // Quem nunca teve contato registrado primeiro; depois o contato mais antigo (empate: nome).
    const t = (c: ClienteLinha) => { const u = ultimo.get(c.pessoa.idpessoa_cv); return u ? Date.parse(u) : -Infinity; };
    return [...lista].sort((a, b) => { const d = t(a) - t(b); return Number.isNaN(d) ? 0 : d; });
  }, [clientes, busca, empreendimento, fase, situacao, soTitulares, ordem, resumo, faixa, saude, semPlanoIds, ultimo]); // eslint-disable-line react-hooks/exhaustive-deps

  const contagem = useMemo(() => {
    const lista = soTitulares ? clientes.filter(c => c.titular) : clientes;
    return {
      todos: lista.length,
      bloqueados: lista.filter(c => c.pessoa.bloqueado || c.pessoa.descadastrado_em).length,
      encerrados: lista.filter(c => c.fase === 'encerrada').length,
      nota_negativa: lista.filter(c => resumo.get(c.pessoa.idpessoa_cv)?.ultima?.sentimento === 'negativo').length,
      tratativa: lista.filter(c => !!resumo.get(c.pessoa.idpessoa_cv)?.tratativasPendentes).length,
      sem_plano: lista.filter(c => semPlanoIds.has(c.pessoa.idpessoa_cv)).length,
    };
  }, [clientes, soTitulares, resumo, semPlanoIds]);

  if (base.isLoading) return <Carregando texto="Carregando clientes…" />;
  if (base.error) return <p className="text-body text-red-300">Não foi possível carregar os clientes: {(base.error as Error).message}</p>;
  if (clientes.length === 0) {
    return (
      <div className={CARD}>
        <Vazio icone={Users} titulo="Nenhum cliente ainda"
          texto="Os clientes chegam do CV CRM toda segunda-feira e sempre que uma unidade é vendida na Tabela de Vendas. Abra a aba Sincronização com o CV para buscar agora." />
      </div>
    );
  }

  const selecionado = aberto != null ? clientes.find(c => c.pessoa.idpessoa_cv === aberto) ?? null : null;
  const mudarFiltro = <T,>(set: (v: T) => void) => (v: T) => { set(v); setLimite(POR_PAGINA); };
  // "Em risco sem plano" é a antiga fila da saúde: entra ordenada por mais tempo sem contato.
  const mudarSituacao = (v: Situacao) => { mudarFiltro(setSituacao)(v); if (v === 'sem_plano') setOrdem('contato'); };
  const filtrosAtivos = !!busca || !!empreendimento || !!fase || !!faixa || situacao !== 'todos' || !soTitulares;
  const agora = Date.now();

  return (
    <div className="flex flex-col gap-4">
      <section aria-labelledby="saude-carteira" className={`${CARD} p-5 flex flex-col gap-5`}>
        <ResumoSaude clientes={clientes} saude={saude} faixa={faixa} onFaixa={mudarFiltro(setFaixa)} />

        <div className="flex flex-col gap-4 border-t border-zinc-900 pt-5">
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 flex-1 min-w-[220px] max-w-[360px]">
              <span className="text-caption text-zinc-400">Buscar cliente</span>
              <span className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" aria-hidden />
                <input className={`${CAMPO} w-full pl-8`} placeholder="Nome, e-mail, celular, unidade…" value={busca}
                  onChange={e => mudarFiltro(setBusca)(e.target.value)} />
              </span>
            </label>
            <Filtro rotulo="Empreendimento">
              <Lista<string> ariaLabel="Empreendimento" valor={empreendimento} onChange={mudarFiltro(setEmpreendimento)} className="min-w-[200px]"
                placeholder="Todos os empreendimentos"
                opcoes={[{ value: '', label: 'Todos os empreendimentos' },
                  ...(emps.data ?? []).map(e => ({ value: String(e.idempreendimento_cv), label: nomeEmp(e.idempreendimento_cv, e.nome) }))
                    .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'))]} />
            </Filtro>
            <Filtro rotulo="Fase da jornada">
              <Lista<Fase | ''> ariaLabel="Fase da jornada" valor={fase} onChange={mudarFiltro(setFase)} className="min-w-[160px]" placeholder="Todas as fases"
                opcoes={[{ value: '', label: 'Todas as fases' }, ...FASES.map(f => ({ value: f.id, label: f.label }))]} />
            </Filtro>
            <Filtro rotulo="Saúde">
              <Lista<FaixaSaude | ''> ariaLabel="Saúde do cliente" valor={faixa} onChange={mudarFiltro(setFaixa)} className="min-w-[170px]" placeholder="Qualquer saúde"
                opcoes={[{ value: '', label: 'Qualquer saúde' }, ...FAIXAS_SAUDE.map(f => ({ value: f.id, label: f.label })), { value: 'sem_dados', label: 'Sem dados' }]} />
            </Filtro>
            <Filtro rotulo="Ordenar por">
              <Lista<OrdemLista> ariaLabel="Ordenar" valor={ordem} onChange={setOrdem} className="min-w-[190px]" opcoes={ORDENS} />
            </Filtro>
            <label className="inline-flex items-center gap-2 text-body text-zinc-300 cursor-pointer select-none h-9">
              <input type="checkbox" className="accent-blue-500" checked={soTitulares} onChange={e => mudarFiltro(setSoTitulares)(e.target.checked)} />
              Só titulares
            </label>
            <LimparFiltros ativo={filtrosAtivos}
              onLimpar={() => { setBusca(''); setEmpreendimento(''); setFase(''); setFaixa(''); setSituacao('todos'); setSoTitulares(true); setOrdem('nome'); setLimite(POR_PAGINA); }} />
          </div>

          <ControleSegmentado<Situacao>
            ariaLabel="Situação do cliente"
            valor={situacao}
            onChange={mudarSituacao}
            opcoes={[
              { id: 'todos', label: 'Todos', contagem: contagem.todos },
              { id: 'sem_plano', label: 'Em risco sem plano', contagem: contagem.sem_plano, alerta: contagem.sem_plano },
              { id: 'tratativa', label: 'Com tratativa', contagem: contagem.tratativa, alerta: contagem.tratativa },
              { id: 'nota_negativa', label: 'Última nota negativa', contagem: contagem.nota_negativa },
              { id: 'bloqueados', label: 'Bloqueados', contagem: contagem.bloqueados },
              { id: 'encerrados', label: 'Distrato', contagem: contagem.encerrados },
            ]}
          />
          {planos.error && <p role="alert" className="text-caption text-red-300">Não foi possível ler os planos de ação: {(planos.error as Error).message}</p>}
        </div>

        <div className="-mx-5 -mt-1 overflow-x-auto">
          <table className="w-full min-w-[1360px] table-fixed text-body">
            <colgroup>
              <col className="w-[17%]" /><col className="w-[13%]" /><col className="w-[7%]" /><col className="w-[15%]" />
              <col className="w-[10%]" /><col className="w-[13%]" /><col className="w-[8%]" /><col className="w-[7%]" /><col className="w-[10%]" />
            </colgroup>
            <thead>
              <tr className={CAB_TABELA}>
                <th scope="col" className="px-5 py-2 font-medium">Cliente</th>
                <th scope="col" className="px-3 py-2 font-medium">Empreendimento</th>
                <th scope="col" className="px-3 py-2 font-medium">Fase</th>
                <th scope="col" className="px-3 py-2 font-medium">E-mail</th>
                <th scope="col" className="px-3 py-2 font-medium">Celular</th>
                <th scope="col" className="px-3 py-2 font-medium">Jornada</th>
                <th scope="col" className="px-3 py-2 font-medium">Saúde</th>
                <th scope="col" className="px-3 py-2 font-medium">Sem contato</th>
                <th scope="col" className="px-5 py-2"><span className="sr-only">Ação</span></th>
              </tr>
            </thead>
            <tbody>
              {filtrados.slice(0, limite).map(p => {
                  const pid = p.pessoa.idpessoa_cv;
                  const s: Pick<SaudeCliente, 'faixa' | 'nota'> | null = saude ? saude.get(pid) ?? { faixa: 'sem_dados', nota: null } : null;
                  const nome = nomeCliente(p.pessoa.nome) || 'Cliente';
                  const u = ultimo.get(pid);
                  const dias = u ? diasDesde(u, agora) : null;
                  const precisaPlano = semPlanoIds.has(pid);
                  const comPlano = !!s && pedePlano(s.faixa) && !precisaPlano;
                  const semNota = !s || s.faixa === 'sem_dados';
                  return (
                    <tr key={pid} className={`${LINHA} cursor-pointer`} onClick={() => onAbrir(pid)}>
                      <td className="px-5 py-2.5 h-[52px] align-middle">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span role="img" aria-label={!s ? 'Calculando a saúde' : semNota ? 'Sem dados de saúde' : rotuloFaixa(s.faixa)}
                            className={`size-2 shrink-0 rounded-full ${semNota ? 'border border-zinc-600' : ''}`}
                            style={!semNota ? { background: COR_FAIXA[s!.faixa] } : undefined} />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 min-w-0">
                              <button type="button" title={nome} onClick={e => { e.stopPropagation(); onAbrir(pid); }}
                                className={`truncate rounded text-left text-zinc-100 hover:underline underline-offset-4 decoration-zinc-600 ${FOCO}`}>
                                {nome}
                              </button>
                            </div>
                            {!p.titular && <div className="text-caption text-zinc-500">Comprador associado</div>}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 align-middle text-zinc-400">
                        {empreendimentosDe(p, nomeEmp).map(e => (
                          <div key={e.id} title={e.nome} className={`truncate ${e.encerrado ? 'text-zinc-500 line-through decoration-zinc-600' : ''}`}>{e.nome}</div>
                        ))}
                      </td>
                      <td className="px-3 py-2.5 align-middle truncate text-zinc-400">{rotuloFase(p.fase)}</td>
                      <td className="px-3 py-2.5 align-middle text-zinc-400"><ContatoEmail c={p} /></td>
                      <td className="px-3 py-2.5 align-middle text-zinc-400"><ContatoCelular c={p} /></td>
                      <td className="px-3 py-2.5 align-middle text-zinc-300"><StatusJornada c={p} resumo={resumo.get(pid)} podeEditar={podeEditar} /></td>
                      <td className="px-3 py-2.5 align-middle whitespace-nowrap">
                        {!s ? <span className="text-zinc-600">…</span>
                          : semNota ? <span className="text-zinc-500">Sem dados</span>
                          : <span className="text-zinc-300">{rotuloFaixa(s.faixa)}{s.nota != null && <span className="ml-1.5 tabular-nums text-zinc-500">{s.nota}</span>}</span>}
                      </td>
                      <td className="px-3 py-2.5 align-middle tabular-nums whitespace-nowrap">
                        {dias != null ? <span className={dias >= DIAS_ALERTA ? 'text-orange-300' : 'text-zinc-200'}>{dias} {dias === 1 ? 'dia' : 'dias'}</span>
                          : precisaPlano ? <span className="text-zinc-400">Sem registro</span>
                          : <span className="text-zinc-600">—</span>}
                      </td>
                      <td className="px-5 py-2.5 align-middle text-right">
                        {precisaPlano ? (
                          <button type="button" className={BOTAO} onClick={e => { e.stopPropagation(); onAbrir(pid); }}
                            aria-label={podeEditar ? `Criar plano de ação para ${nome}` : `Abrir a ficha de ${nome}`}>
                            {podeEditar ? <><Plus size={14} aria-hidden /> Criar plano</> : <><UserRound size={14} aria-hidden /> Abrir ficha</>}
                          </button>
                        ) : comPlano ? <span className="text-caption text-zinc-500">Plano aberto</span> : null}
                      </td>
                    </tr>
                  );
              })}
            </tbody>
          </table>
          {filtrados.length === 0 && <Vazio icone={Search} titulo="Nenhum cliente com esses filtros" />}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-zinc-900 pt-4 -mt-1 text-caption text-zinc-500">
          <span className="tabular-nums">Mostrando {Math.min(limite, filtrados.length)} de {filtrados.length} clientes</span>
          {filtrados.length > limite && (
            <button type="button" className={BOTAO} onClick={() => setLimite(l => l + POR_PAGINA)}>Mostrar mais</button>
          )}
        </div>
      </section>

      {selecionado && (
        <ClientePainel cliente={selecionado} base={base.data!} podeEditar={podeEditar} onFechar={() => onAbrir(null)} />
      )}
    </div>
  );
}

/** Empreendimentos do cliente (um por linha, sem repetir); riscado se todas as unidades dele foram encerradas. */
function empreendimentosDe(c: ClienteLinha, nomeEmp: (id: number, nomeCv: string) => string) {
  const por = new Map<number, { id: number; nome: string; encerrado: boolean }>();
  for (const u of c.unidades) {
    const id = u.reserva.idempreendimento_cv;
    const atual = por.get(id);
    if (atual) atual.encerrado = atual.encerrado && u.fase === 'encerrada';
    else por.set(id, { id, nome: nomeEmp(id, u.reserva.empreendimento), encerrado: u.fase === 'encerrada' });
  }
  return [...por.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

const SEM_DADO = <span className="text-zinc-600">—</span>;

function ContatoEmail({ c }: { c: ClienteLinha }) {
  if (c.semContato) {
    return <span className="text-orange-300">Sem contato</span>;
  }
  if (!c.contato.email) return SEM_DADO;
  return (
    <Copiavel texto={c.contato.email} rotulo="e-mail">
      <span className="truncate">{c.contato.email}</span>
    </Copiavel>
  );
}

function ContatoCelular({ c }: { c: ClienteLinha }) {
  if (!c.contato.celular) return SEM_DADO;
  return (
    <Copiavel texto={formatarCelular(c.contato.celular)} rotulo="celular">
      {formatarCelular(c.contato.celular)}
    </Copiavel>
  );
}

function StatusJornada({ c, resumo, podeEditar }: { c: ClienteLinha; resumo?: ResumoCliente; podeEditar: boolean }) {
  return (
    <div className="flex flex-col gap-1">
      <ChaveJornada c={c} podeEditar={podeEditar} />
      {resumo?.ultima && (
        <span className="inline-flex items-center gap-1.5 text-caption text-zinc-500">
          Última nota <SeloNota nota={resumo.ultima.nota} indicador={resumo.ultima.indicador} sentimento={resumo.ultima.sentimento} />
        </span>
      )}
      {!!resumo?.tratativasPendentes && (
        <span className="text-caption text-orange-300">
          {resumo.tratativasPendentes === 1 ? '1 tratativa pendente' : `${resumo.tratativasPendentes} tratativas pendentes`}
        </span>
      )}
    </div>
  );
}

/**
 * Ativo = o cliente recebe as pesquisas da jornada. Liga/desliga todas as
 * unidades dele que seguem ativas (a escolha de cada unidade continua no perfil).
 * Bloqueado, descadastrado ou só com distrato: fica desativado e não dá para ligar aqui.
 */
function ChaveJornada({ c, podeEditar }: { c: ClienteLinha; podeEditar: boolean }) {
  const recarregar = useRecarregarSc();
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const motivo = c.pessoa.descadastrado_em ? 'Descadastrado: pediu para não receber'
    : c.pessoa.bloqueado ? 'Bloqueado no cadastro'
    : c.fase === 'encerrada' ? 'Só tem unidades com distrato ou canceladas'
    : null;
  const ligado = c.recebe;
  const travado = !podeEditar || !!motivo || salvando;

  async function alternar(e: React.MouseEvent) {
    e.stopPropagation();
    const alvo = !ligado;
    const afetadas = c.unidades.filter(u => u.fase !== 'encerrada');
    if (!window.confirm(confirmacaoJornada(c.pessoa.nome, alvo, afetadas.length))) return;
    setSalvando(true);
    setErro(null);
    try {
      await Promise.all(afetadas
        .map(u => definirRecebe(u.reserva.idreserva_cv, c.pessoa.idpessoa_cv, alvo)));
      await recarregar();
    } catch (err) {
      setErro((err as Error).message);
    }
    setSalvando(false);
  }

  return (
    <div className="flex flex-col gap-0.5">
      <span className="inline-flex items-center gap-2">
        <button type="button" role="switch" aria-checked={ligado} aria-label={`Jornada de ${nomeCliente(c.pessoa.nome)}: ${ligado ? 'ativa' : 'desativada'}`}
          title={motivo ?? (podeEditar ? (ligado ? 'Desativar: não recebe mais as pesquisas' : 'Ativar: passa a receber as pesquisas') : 'Sem permissão para editar')}
          disabled={travado} onClick={alternar}
          className={`w-10 h-6 rounded-full border border-zinc-800 bg-zinc-900 flex items-center p-0.5 transition-colors enabled:hover:border-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed ${FOCO}`}>
          <span className={`size-4 rounded-full shadow-md transition-transform duration-200 ${ligado ? 'translate-x-4 bg-blue-400' : 'translate-x-0 bg-zinc-500'}`} />
        </button>
        <span className={ligado ? 'text-zinc-200' : 'text-zinc-500'}>{ligado ? 'Ativo' : 'Desativado'}</span>
        {c.pessoa.canal_preferido && ligado && <span className="text-caption text-zinc-500">prefere {c.pessoa.canal_preferido === 'email' ? 'e-mail' : 'WhatsApp'}</span>}
      </span>
      {motivo && <span className="text-caption text-zinc-500">{motivo}</span>}
      {erro && <span className="text-caption text-red-300">{erro}</span>}
    </div>
  );
}
