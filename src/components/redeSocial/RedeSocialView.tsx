import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarRange, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import type { Project, Task } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';
import { usePermissoes } from '../../lib/permissoes';
import {
  CANAIS, copyDoPost, ehPost, etapaDoPost, fetchFontesPrevia, idsDasFontes, imagemDoPost,
  inicioSemana, isoDia, nomeMes, rotuloIntervalo, rotuloSemanaMes, somaDias,
} from '../../lib/redeSocial';
import { AcoesPost, Pessoa, PostView } from './shared';
import ProducaoTab from './ProducaoTab';
import SemanasTab from './SemanasTab';
import CalendarioTab, { ModoCalendario } from './CalendarioTab';

type Aba = 'producao' | 'semanas' | 'calendario';

const ABAS: { id: Aba; label: string }[] = [
  { id: 'producao', label: 'Produção' },
  { id: 'semanas', label: 'Semanas' },
  { id: 'calendario', label: 'Calendário' },
];

const CHAVE_ABA = 'orbit.redeSocial.aba';
const CHAVE_MODO = 'orbit.redeSocial.modoCalendario';
const CHAVE_PERIODO = 'orbit.redeSocial.periodoProducao';

type PeriodoProducao = 'semana' | 'mes' | 'todos';
const PERIODOS: { id: PeriodoProducao; label: string }[] = [
  { id: 'semana', label: 'Semana' },
  { id: 'mes', label: 'Mês' },
  { id: 'todos', label: 'Todos' },
];

const lerLocal = <T extends string>(chave: string, validos: readonly T[], padrao: T): T => {
  try {
    const v = localStorage.getItem(chave) as T | null;
    return v && validos.includes(v) ? v : padrao;
  } catch {
    return padrao;
  }
};
const gravarLocal = (chave: string, v: string) => {
  try { localStorage.setItem(chave, v); } catch { /* sem storage: só não lembra */ }
};

// ── Animação ───────────────────────────────────────────────────────────────
const MOLA = { type: 'spring', stiffness: 520, damping: 40, mass: 0.8 } as const;
const SURGIR = {
  initial: { opacity: 0, scale: 0.94 },
  animate: { opacity: 1, scale: 1 },
  exit: { opacity: 0, scale: 0.94 },
  transition: { duration: 0.18, ease: [0.16, 1, 0.3, 1] },
} as const;

/** Rótulo do período: entra pelo lado para onde se andou e sai pelo outro. */
const DESLIZAR = {
  entra: (dir: number) => ({ opacity: 0, x: dir * 14 }),
  fica: { opacity: 1, x: 0 },
  sai: (dir: number) => ({ opacity: 0, x: dir * -14 }),
};

/** Controle segmentado com o destaque azul deslizando até a opção escolhida. */
function Segmentos<T extends string>({ grupo, opcoes, valor, onChange, ariaLabel }: {
  grupo: string;
  opcoes: { id: T; label: string }[];
  valor: T;
  onChange: (v: T) => void;
  ariaLabel: string;
}) {
  return (
    <div className="h-8 flex items-stretch p-0.5 gap-0.5 rounded-md bg-zinc-900/40 border border-zinc-800" role="group" aria-label={ariaLabel}>
      {opcoes.map(o => {
        const ativo = o.id === valor;
        return (
          <button
            key={o.id}
            type="button"
            aria-pressed={ativo}
            onClick={() => onChange(o.id)}
            className={`relative px-3 rounded text-body font-semibold outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 transition-colors duration-200 active:scale-[0.97] ${
              ativo ? 'text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            {ativo && (
              <motion.span
                layoutId={`seg-${grupo}`}
                transition={MOLA}
                className="absolute inset-0 rounded bg-blue-500/15 ring-1 ring-inset ring-blue-500/30"
                aria-hidden="true"
              />
            )}
            <span className="relative">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

interface Props {
  tasks: Task[];
  projects: Project[];
  onSelectTask: (task: Task) => void;
  onUpdateTask: (updates: Partial<Task> & { id: string }) => void;
  onNewPost: (dueDate?: string) => void;
}

export default function RedeSocialView({ tasks, projects, onSelectTask, onUpdateTask, onNewPost }: Props) {
  const { currentUser, allUsers } = useAuth();
  const { addNotification } = useNotifications();
  const { pode } = usePermissoes();
  const podeEditar = pode('tarefas', 'editar');
  const meuId = currentUser?.id;

  const [aba, setAbaState] = useState<Aba>(() => lerLocal(CHAVE_ABA, ['producao', 'semanas', 'calendario'] as const, 'producao'));
  const [modo, setModoState] = useState<ModoCalendario>(() => lerLocal(CHAVE_MODO, ['semana', 'mes'] as const, 'semana'));
  const [semana, setSemana] = useState<Date>(() => inicioSemana(new Date()));
  const [mes, setMes] = useState<Date>(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [periodo, setPeriodoState] = useState<PeriodoProducao>(() => lerLocal(CHAVE_PERIODO, ['semana', 'mes', 'todos'] as const, 'semana'));
  const [filtroProjeto, setFiltroProjeto] = useState('');
  const [filtroCanal, setFiltroCanal] = useState('');

  const setAba = (a: Aba) => { setAbaState(a); gravarLocal(CHAVE_ABA, a); };
  const setModo = (m: ModoCalendario) => {
    setModoState(m);
    gravarLocal(CHAVE_MODO, m);
    if (m === 'mes') {
      const meio = somaDias(semana, 3);
      setMes(new Date(meio.getFullYear(), meio.getMonth(), 1));
    }
  };

  const setPeriodo = (p: PeriodoProducao) => {
    setPeriodoState(p);
    gravarLocal(CHAVE_PERIODO, p);
    if (p === 'mes') {
      const meio = somaDias(semana, 3);
      setMes(new Date(meio.getFullYear(), meio.getMonth(), 1));
    }
  };

  const hoje = isoDia(new Date());
  const semanaAtual = inicioSemana(new Date());
  const semIni = isoDia(semana);
  const semFim = isoDia(somaDias(semana, 6));
  const ehSemanaAtual = semIni === isoDia(semanaAtual);
  const producaoMes = aba === 'producao' && periodo === 'mes';
  const producaoTodos = aba === 'producao' && periodo === 'todos';
  const naVisaoMes = (aba === 'calendario' && modo === 'mes') || producaoMes;
  const ehMesAtual = mes.getMonth() === new Date().getMonth() && mes.getFullYear() === new Date().getFullYear();

  // ── Posts ──────────────────────────────────────────────────────────────
  const porId = useMemo(() => new Map(tasks.map(t => [t.id, t])), [tasks]);
  const todosPosts = useMemo(() => tasks.filter(t => ehPost(t, porId)), [tasks, porId]);
  const filtrados = useMemo(() => todosPosts.filter(t =>
    (!filtroProjeto || t.projectId === filtroProjeto) &&
    (!filtroCanal || (t.socialMediaApproval?.canal || '') === filtroCanal)
  ), [todosPosts, filtroProjeto, filtroCanal]);

  // Intervalo que aparece com prévia: só ele busca as peças no banco.
  const [rIni, rFim] = useMemo(() => {
    // Produção do mês: só os dias do mês, sem as pontas das semanas vizinhas.
    if (producaoMes) {
      return [isoDia(mes), isoDia(new Date(mes.getFullYear(), mes.getMonth() + 1, 0))];
    }
    if (naVisaoMes) {
      const ini = inicioSemana(mes);
      const fim = somaDias(inicioSemana(new Date(mes.getFullYear(), mes.getMonth() + 1, 0)), 6);
      return [isoDia(ini), isoDia(fim)];
    }
    return [semIni, semFim];
  }, [producaoMes, naVisaoMes, mes, semIni, semFim]);

  const periodoAtual = producaoMes ? ehMesAtual : ehSemanaAtual;
  const naTela = useMemo(() => filtrados.filter(t => {
    if (aba === 'semanas') return false;
    if (producaoTodos) return true;
    if (t.dueDate && t.dueDate >= rIni && t.dueDate <= rFim) return true;
    // A produção da semana/mês atual também carrega o que ficou para trás.
    return aba === 'producao' && periodoAtual && etapaDoPost(t) !== 'concluido' && (!t.dueDate || t.dueDate < rIni);
  }), [filtrados, aba, producaoTodos, rIni, rFim, periodoAtual]);

  const idsFontes = useMemo(() => idsDasFontes(naTela), [naTela]);
  const { data: fontes } = useQuery({
    queryKey: ['redeSocialPrevias', idsFontes.join(',')],
    queryFn: () => fetchFontesPrevia(idsFontes),
    enabled: idsFontes.length > 0,
    staleTime: 60_000,
    placeholderData: prev => prev,
  });

  const projetoPorId = useMemo(() => new Map(projects.map(p => [p.id, p])), [projects]);
  const montar = useCallback((t: Task): PostView => {
    const etapa = etapaDoPost(t);
    const a = t.socialMediaApproval;
    return {
      task: t,
      etapa,
      data: t.dueDate || undefined,
      imagem: imagemDoPost(t, fontes),
      copy: copyDoPost(t, fontes),
      canal: a?.canal,
      formato: a?.formato,
      horario: a?.horario,
      projeto: projetoPorId.get(t.projectId),
      atrasado: !!t.dueDate && t.dueDate < hoje && etapa !== 'concluido',
      souAprovador: etapa === 'aprovacao' && a?.status === 'review_requested' && !!meuId && a?.approverId === meuId,
    };
  }, [fontes, projetoPorId, hoje, meuId]);

  const postsNaTela = useMemo(() => naTela.map(montar), [naTela, montar]);

  const semanas = useMemo(() => Array.from({ length: 5 }, (_, i) => {
    const inicio = somaDias(semanaAtual, (i - 1) * 7);
    const a = isoDia(inicio), b = isoDia(somaDias(inicio, 6));
    return { inicio, posts: filtrados.filter(t => t.dueDate && t.dueDate >= a && t.dueDate <= b).map(montar) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [filtrados, montar, isoDia(semanaAtual)]);

  const postsDaSemana = useMemo(
    () => filtrados.filter(t => t.dueDate && t.dueDate >= semIni && t.dueDate <= semFim).map(montar),
    [filtrados, semIni, semFim, montar]
  );
  const aguardandoMinha = useMemo(
    () => todosPosts.map(montar).filter(p => p.souAprovador).sort((a, b) => (a.data || '9').localeCompare(b.data || '9')),
    [todosPosts, montar]
  );

  // ── Ações ──────────────────────────────────────────────────────────────
  const abrirSecaoSocial = () => setTimeout(() => {
    window.dispatchEvent(new CustomEvent('openTaskSection', { detail: { section: 'socialMediaProps', targetId: 'socialMediaProps' } }));
  }, 400);

  const acoes: AcoesPost = {
    podeEditar,
    abrir: (task) => {
      onSelectTask(task);
      if (ehPost(task, porId)) abrirSecaoSocial();
    },
    novoPost: (data) => onNewPost(data),
    // As regras de prazo (limite do projeto, motivo) ficam na gravação central.
    moverParaDia: (post, dia) => {
      if (post.data?.slice(0, 10) === dia) return;
      onUpdateTask({ id: post.task.id, dueDate: dia });
    },
    aprovar: (post) => {
      const a = post.task.socialMediaApproval || {};
      onUpdateTask({ id: post.task.id, status: 'done', socialMediaApproval: { ...a, status: 'approved' } });
      if (a.requesterId) {
        addNotification({
          userId: a.requesterId,
          taskId: post.task.id,
          targetId: 'socialMediaProps',
          type: 'approved',
          actorId: meuId || '',
          message: 'Publicação Aprovada',
          details: `Sua publicação de "${post.task.title}" foi aprovada e a tarefa foi concluída.`,
        });
      }
    },
    pedirRefacao: (post) => {
      const a = post.task.socialMediaApproval || {};
      onUpdateTask({ id: post.task.id, socialMediaApproval: { ...a, status: 'rejected' } });
      if (a.requesterId) {
        addNotification({
          userId: a.requesterId,
          taskId: post.task.id,
          targetId: 'socialMediaProps',
          type: 'rejected',
          actorId: meuId || '',
          message: 'Publicação Reprovada',
          details: `Sua publicação de "${post.task.title}" foi reprovada e precisa de ajustes.`,
        });
      }
      // Abre o post no painel para quem pediu a refação deixar o motivo no chat.
      onSelectTask({ ...post.task, socialMediaApproval: { ...a, status: 'rejected' } });
      abrirSecaoSocial();
    },
  };

  const alternarSubtarefa = (task: Task, subtaskId: string) => {
    const agora = new Date().toISOString();
    onUpdateTask({
      id: task.id,
      subtasks: task.subtasks.map(s => s.id === subtaskId ? { ...s, completed: !s.completed, completedAt: !s.completed ? agora : undefined } : s),
    });
  };

  const pessoa = useCallback((id?: string): Pessoa | undefined => {
    if (!id) return undefined;
    const u = allUsers.find(x => x.id === id);
    return u ? { id: u.id, name: u.name, initials: u.initials, avatarUrl: u.avatarUrl } : undefined;
  }, [allUsers]);

  const filhos = useCallback((postId: string) => tasks.filter(t => t.parentTaskId === postId), [tasks]);

  // ── Navegação de período ───────────────────────────────────────────────
  // Direção da última troca: o rótulo do período entra pelo lado para onde se andou.
  const [direcao, setDirecao] = useState(0);
  const mover = (dir: -1 | 1) => {
    if (producaoTodos) return;
    setDirecao(dir);
    if (naVisaoMes) setMes(m => new Date(m.getFullYear(), m.getMonth() + dir, 1));
    else setSemana(s => somaDias(s, dir * 7));
  };
  const irParaHoje = () => {
    const agora = new Date();
    setDirecao(naVisaoMes
      ? Math.sign((agora.getFullYear() - mes.getFullYear()) * 12 + agora.getMonth() - mes.getMonth())
      : Math.sign(inicioSemana(agora).getTime() - semana.getTime()));
    setSemana(inicioSemana(new Date()));
    setMes(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  };

  // Atalhos ← → para trocar de período, fora de campos de texto.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement;
      if (alvo.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowLeft') mover(-1);
      if (e.key === 'ArrowRight') mover(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const titulo = aba === 'producao'
    ? (periodo === 'semana' ? 'Produção da semana' : periodo === 'mes' ? 'Produção do mês' : 'Produção')
    : aba === 'semanas' ? 'Semanas' : 'Calendário de postagens';
  const nomeDoMes = nomeMes(mes.getMonth()).replace(/^./, c => c.toUpperCase());
  const subtitulo = producaoTodos
    ? ''
    : naVisaoMes
      ? `${nomeDoMes} de ${mes.getFullYear()}`
      : `${rotuloSemanaMes(semana)} · ${rotuloIntervalo(semana)}`;
  const naHoje = naVisaoMes ? ehMesAtual : ehSemanaAtual;
  // O botão do meio mostra o período exibido; clicar volta para o de hoje.
  const rotuloPeriodo = naVisaoMes
    ? (mes.getFullYear() === new Date().getFullYear() ? nomeDoMes : `${nomeDoMes} ${mes.getFullYear()}`)
    : rotuloSemanaMes(semana);
  const vazioProducao = periodo === 'semana' ? 'Nenhum post nesta semana' : periodo === 'mes' ? 'Nenhum post neste mês' : 'Nenhum post ainda';

  const ddmm = (d: Date) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
  const datasPeriodo = `${ddmm(semana)} – ${ddmm(somaDias(semana, 6))}`;
  const campo = 'h-8 rounded-md border border-zinc-800 bg-zinc-900/40 hover:border-zinc-700 text-body text-zinc-200 px-2.5 outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 transition-[colors,transform] active:scale-[0.96]';
  const seta = `${campo} w-8 px-0 flex items-center justify-center hover:bg-zinc-800/60`;
  // Chave da visão do conteúdo: trocar de aba ou de período faz o conteúdo surgir suave.
  const chaveConteudo = aba === 'producao' ? `producao-${periodo}` : aba === 'calendario' ? `calendario-${modo}` : 'semanas';

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* Abas */}
      <div role="tablist" aria-label="Rede Social" className="flex items-center gap-4 xl:gap-6 view-pad-x pt-4 short:pt-2.5 border-b border-zinc-800/60 shrink-0 overflow-x-auto no-scrollbar bg-[#08080a]">
        {ABAS.map(a => (
          <button
            key={a.id}
            role="tab"
            aria-selected={aba === a.id}
            onClick={() => setAba(a.id)}
            className={`pb-3 short:pb-2 text-body short:text-body font-semibold whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              aba === a.id ? 'text-zinc-100 border-blue-500' : 'text-zinc-500 border-transparent hover:text-zinc-300'
            }`}
          >
            {a.label}
          </button>
        ))}
      </div>

      {/* Cabeçalho e filtros */}
      <div className="view-pad-x pt-4 shrink-0 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5 min-w-0">
          <h1 className="text-title font-semibold text-zinc-100">{titulo}</h1>
          {/* Sempre ocupa a linha, mesmo vazio, para o cabeçalho não mudar de altura. */}
          <div className="text-body text-zinc-400">{aba === 'semanas' ? 'O mês em semanas e o que falta fazer na semana escolhida' : (subtitulo || ' ')}</div>
        </div>

        {/* Tudo alinhado à direita; os controles deslizam quando algo entra ou sai. */}
        <MotionConfig reducedMotion="user">
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <AnimatePresence mode="popLayout" initial={false}>
              {aba === 'calendario' && (
                <motion.div key="seg-calendario" layout="position" {...SURGIR}>
                  <Segmentos
                    grupo="calendario"
                    ariaLabel="Visão do calendário"
                    opcoes={[{ id: 'semana', label: 'Semana' }, { id: 'mes', label: 'Mês' }]}
                    valor={modo}
                    onChange={setModo}
                  />
                </motion.div>
              )}

              {aba === 'producao' && (
                <motion.div key="seg-producao" layout="position" {...SURGIR}>
                  <Segmentos grupo="producao" ariaLabel="Período da produção" opcoes={PERIODOS} valor={periodo} onChange={setPeriodo} />
                </motion.div>
              )}

              {aba !== 'semanas' && !producaoTodos && (
                <motion.div key="navegacao" layout="position" {...SURGIR} className="flex items-center gap-1">
                  <button type="button" onClick={() => mover(-1)} aria-label={naVisaoMes ? 'Mês anterior' : 'Semana anterior'} title="Anterior (←)" className={seta}>
                    <ChevronLeft size={14} aria-hidden="true" />
                  </button>
                  <motion.button
                    type="button"
                    onClick={irParaHoje}
                    title={`${naVisaoMes ? '' : `${datasPeriodo} · `}${naHoje ? (naVisaoMes ? 'Mês atual' : 'Semana atual') : 'Voltar para hoje'}`}
                    initial={false}
                    animate={{ width: naVisaoMes ? 156 : 136 }}
                    transition={MOLA}
                    className="relative h-8 overflow-hidden inline-flex items-center justify-center gap-2 px-3 rounded-md border whitespace-nowrap text-body font-normal tabular-nums bg-blue-500/15 border-blue-500/30 text-zinc-400 hover:bg-blue-500/20 outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 transition-colors active:scale-[0.98]"
                  >
                    <CalendarRange size={14} className="shrink-0 text-blue-400" aria-hidden="true" />
                    <span className="relative flex-1 min-w-0 h-full flex items-center overflow-hidden">
                      <AnimatePresence mode="popLayout" initial={false} custom={direcao}>
                        <motion.span
                          key={`${naVisaoMes ? 'm' : 's'}-${rotuloPeriodo}`}
                          custom={direcao}
                          variants={DESLIZAR}
                          initial="entra"
                          animate="fica"
                          exit="sai"
                          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                          className="flex items-center justify-center w-full"
                        >
                          <span className="truncate">{rotuloPeriodo}</span>
                        </motion.span>
                      </AnimatePresence>
                    </span>
                  </motion.button>
                  <button type="button" onClick={() => mover(1)} aria-label={naVisaoMes ? 'Próximo mês' : 'Próxima semana'} title="Próximo (→)" className={seta}>
                    <ChevronRight size={14} aria-hidden="true" />
                  </button>
                </motion.div>
              )}

              <motion.div key="filtros" layout="position" transition={MOLA} className="flex items-center gap-2">
                <label className="sr-only" htmlFor="rs-projeto">Empreendimento</label>
                <select id="rs-projeto" value={filtroProjeto} onChange={e => setFiltroProjeto(e.target.value)} className={`${campo} active:scale-100 max-w-[240px]`}>
                  <option value="">Todos os empreendimentos</option>
                  {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>

                <label className="sr-only" htmlFor="rs-canal">Canal</label>
                <select id="rs-canal" value={filtroCanal} onChange={e => setFiltroCanal(e.target.value)} className={`${campo} active:scale-100`}>
                  <option value="">Todos os canais</option>
                  {CANAIS.map(c => <option key={c} value={c}>{c}</option>)}
                </select>

                {podeEditar && (
                  <button
                    type="button"
                    onClick={() => onNewPost()}
                    className="h-8 px-3 flex items-center gap-1.5 rounded-md bg-zinc-100 hover:bg-white text-zinc-900 text-body font-medium transition-[colors,transform] active:scale-[0.96]"
                  >
                    <Plus size={13} aria-hidden="true" /> Novo post
                  </button>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </MotionConfig>
      </div>

      <motion.div
        key={chaveConteudo}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        className="flex-1 min-h-0 flex flex-col"
      >
      {aba === 'producao' && <ProducaoTab posts={postsNaTela} pessoa={pessoa} acoes={acoes} vazioTitulo={vazioProducao} />}

      {aba === 'semanas' && (
        <SemanasTab
          semanas={semanas}
          semanaSelecionada={semana}
          onSelecionarSemana={setSemana}
          onAbrirProducao={(s) => { setSemana(s); setAba('producao'); }}
          postsDaSemana={postsDaSemana}
          aguardandoMinha={aguardandoMinha}
          filhos={filhos}
          pessoa={pessoa}
          meuId={meuId}
          acoes={acoes}
          onAlternarSubtarefa={alternarSubtarefa}
        />
      )}

      {aba === 'calendario' && (
        <CalendarioTab
          modo={modo}
          inicio={semana}
          mes={mes}
          posts={postsNaTela}
          acoes={acoes}
          onIrParaSemana={(s) => { setSemana(s); setModo('semana'); }}
        />
      )}
      </motion.div>
    </div>
  );
}
