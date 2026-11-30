import React, { useEffect, useMemo, useState } from 'react';
import { Building2, CloudDownload, KeyRound, Loader2, RefreshCw, Search, UserX, Users } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { usePermissoes } from '../../lib/permissoes';
import { formatarCpf, nomeProprio, somenteDigitos, PARCEIROS_BASE_PATH } from '../../lib/gamCorretor';
import ConfirmModal from '../ConfirmModal';
import ExtratoModal from './ExtratoModal';
import ControleSegmentado from '../ControleSegmentado';
import FiltroLista from '../comercial/FiltroLista';
import { Aviso, BOTAO, CARD, Carregando, Indicador, Vazio } from './ui';

// Aba Participantes do menu Gamificação (etapa 2).
// Base vinda do CV (edge function gam-cvcrm-sync, uma vez por dia). Aqui:
// ver quem ativou, ajustar o papel (master/administrador), bloquear e
// desbloquear (módulo gamificação = editar) e redefinir o acesso de quem
// esqueceu a senha (master/administrador).

type Papel = 'corretor' | 'gerente' | 'dono';
type Situacao = 'pendente' | 'ativo' | 'bloqueado';

interface Linha {
  id: string;
  nome: string;
  cpf: string;
  situacao: Situacao;
  no_cv: boolean;
  ativado_em: string | null;
  auth_user_id: string | null;
  papel_manual: boolean;
  bloqueio_motivo: string | null;
  papel: Papel;
  imobiliaria: string | null;
  autonomo: boolean;
}

interface Sync {
  iniciado_em: string | null;
  concluido_em: string | null;
  status: 'ok' | 'erro' | null;
  erro: string | null;
  corretores_cv: number | null;
  sem_cpf: number | null;
  participantes: number | null;
}

type Filtro = 'todos' | 'nao_ativou' | 'ativo' | 'bloqueado' | 'fora_cv';

const FILTROS: { id: Filtro; label: string }[] = [
  { id: 'todos', label: 'Todos' },
  { id: 'nao_ativou', label: 'Não ativaram' },
  { id: 'ativo', label: 'Ativos' },
  { id: 'bloqueado', label: 'Bloqueados' },
  { id: 'fora_cv', label: 'Fora do CV' },
];

/** Liga = gerente da imobiliária; desliga = corretor. */
function ChaveGerente({ ligado, desabilitado, titulo, onAlternar, nome }: {
  ligado: boolean; desabilitado: boolean; titulo: string; onAlternar: () => void; nome: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={ligado}
      aria-label={`${nome} é gerente`}
      title={titulo}
      disabled={desabilitado}
      onClick={onAlternar}
      className="w-10 h-6 rounded-full border border-zinc-800 bg-zinc-900 flex items-center p-0.5 transition-colors enabled:hover:border-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed"
    >
      <span className={`size-4 rounded-full shadow-md transition-transform duration-200 ${ligado ? 'translate-x-4 bg-blue-400' : 'translate-x-0 bg-zinc-500'}`} />
    </button>
  );
}

const POR_PAGINA = 100;
const AUTONOMO = '__autonomo';

const dataHora = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const data = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '');

async function carregarParticipantes(): Promise<Linha[]> {
  const linhas: any[] = [];
  // PostgREST devolve no máximo 1000 linhas por chamada.
  for (let de = 0; ; de += 1000) {
    const { data: lote, error } = await supabase
      .from('gam_participantes')
      .select('id, nome, cpf, situacao, no_cv, ativado_em, auth_user_id, papel_manual, bloqueio_motivo, gam_vinculos(papel, fim, imobiliaria_id, gam_imobiliarias(nome))')
      .order('nome')
      .range(de, de + 999);
    if (error) throw error;
    linhas.push(...(lote ?? []));
    if (!lote || lote.length < 1000) break;
  }
  return linhas.map(p => {
    const aberto = (p.gam_vinculos ?? []).find((v: any) => v.fim === null);
    const imob = aberto?.gam_imobiliarias;
    return {
      id: p.id, nome: p.nome, cpf: p.cpf, situacao: p.situacao, no_cv: p.no_cv,
      ativado_em: p.ativado_em, auth_user_id: p.auth_user_id, papel_manual: p.papel_manual,
      bloqueio_motivo: p.bloqueio_motivo,
      papel: (aberto?.papel ?? 'corretor') as Papel,
      imobiliaria: ((n: string | undefined) => (n ? nomeProprio(n) : null))(Array.isArray(imob) ? imob[0]?.nome : imob?.nome),
      autonomo: !!aberto && !aberto.imobiliaria_id,
    };
  });
}

async function chamarGamCorretor(action: string, payload: unknown) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Sessão expirada. Faça login novamente.');
  const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/gam-corretor`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({ action, payload }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error || `Erro ${res.status}`);
}

function Acesso({ p }: { p: Linha }) {
  if (!p.no_cv) return <span className="text-zinc-500">Fora do CV</span>;
  if (p.situacao === 'bloqueado') return <span className="text-red-400" title={p.bloqueio_motivo ?? ''}>Bloqueado</span>;
  if (p.situacao === 'ativo') return <span className="text-emerald-400">Ativo desde {data(p.ativado_em)}</span>;
  return <span className="text-zinc-500">Não ativou</span>;
}

export default function ParticipantesAba() {
  const permissoes = usePermissoes();
  const podeEditar = permissoes.pode('gamificacao', 'editar');
  const podeAdministrar = permissoes.isMaster; // papel e redefinição: master ou administrador

  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [sync, setSync] = useState<Sync | null>(null);
  const [erro, setErro] = useState('');
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [imob, setImob] = useState<string | null>(null);
  const [limite, setLimite] = useState(POR_PAGINA);
  const [sincronizando, setSincronizando] = useState(false);
  const [aviso, setAviso] = useState('');
  const [salvandoId, setSalvandoId] = useState<string | null>(null);
  const [bloquear, setBloquear] = useState<Linha | null>(null);
  const [redefinir, setRedefinir] = useState<Linha | null>(null);
  const [extrato, setExtrato] = useState<Linha | null>(null);

  async function recarregar() {
    setErro('');
    try {
      const [ps, s] = await Promise.all([
        carregarParticipantes(),
        supabase.from('gam_sync').select('*').eq('id', 'default').maybeSingle(),
      ]);
      setLinhas(ps);
      setSync((s.data as Sync) ?? null);
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível carregar os participantes.');
      setLinhas([]);
    }
  }

  useEffect(() => { recarregar(); }, []);

  const filtradas = useMemo(() => {
    if (!linhas) return [];
    const termo = busca.trim().toLowerCase();
    const termoCpf = somenteDigitos(busca);
    return linhas.filter(p => {
      if (filtro === 'nao_ativou' && !(p.no_cv && p.situacao === 'pendente')) return false;
      if (filtro === 'ativo' && !(p.no_cv && p.situacao === 'ativo')) return false;
      if (filtro === 'bloqueado' && p.situacao !== 'bloqueado') return false;
      if (filtro === 'fora_cv' && p.no_cv) return false;
      if (imob && (imob === AUTONOMO ? !p.autonomo : p.autonomo || p.imobiliaria !== imob)) return false;
      if (!termo) return true;
      return p.nome.toLowerCase().includes(termo)
        || (termoCpf.length >= 3 && p.cpf.includes(termoCpf))
        || (p.imobiliaria ?? 'autônomo').toLowerCase().includes(termo);
    });
  }, [linhas, busca, filtro, imob]);

  const opcoesImob = useMemo(() => {
    const nomes = [...new Set((linhas ?? []).filter(p => !p.autonomo && p.imobiliaria).map(p => p.imobiliaria!))]
      .sort((a, b) => a.localeCompare(b, 'pt-BR'));
    return [{ id: AUTONOMO, label: 'Autônomos' }, ...nomes.map(n => ({ id: n, label: n }))];
  }, [linhas]);

  const ativos = linhas?.filter(p => p.no_cv && p.situacao === 'ativo').length ?? 0;

  async function sincronizar() {
    setSincronizando(true);
    setAviso('');
    try {
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/gam-cvcrm-sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: import.meta.env.VITE_SUPABASE_ANON_KEY },
      });
      const body = await res.json().catch(() => ({}));
      if (body?.ignorado) setAviso(body.motivo);
      else if (!res.ok) setAviso(`A sincronização falhou: ${body?.erro || `erro ${res.status}`}`);
      await recarregar();
    } catch {
      setAviso('Sem conexão com o servidor.');
    }
    setSincronizando(false);
  }

  async function mudarPapel(p: Linha, papel: Papel) {
    setSalvandoId(p.id);
    const { error } = await supabase.rpc('gam_definir_papel', { p_participante: p.id, p_papel: papel });
    if (error) setAviso(error.message);
    else setLinhas(ls => ls?.map(l => (l.id === p.id ? { ...l, papel, papel_manual: true } : l)) ?? null);
    setSalvandoId(null);
  }

  async function desbloquear(p: Linha) {
    setSalvandoId(p.id);
    const situacao: Situacao = p.auth_user_id ? 'ativo' : 'pendente';
    const { error } = await supabase.from('gam_participantes').update({ situacao, bloqueio_motivo: null }).eq('id', p.id);
    if (error) setAviso(error.message);
    else setLinhas(ls => ls?.map(l => (l.id === p.id ? { ...l, situacao, bloqueio_motivo: null } : l)) ?? null);
    setSalvandoId(null);
  }

  async function confirmarBloqueio(motivo: string) {
    const p = bloquear!;
    setBloquear(null);
    setSalvandoId(p.id);
    const { error } = await supabase.from('gam_participantes').update({ situacao: 'bloqueado', bloqueio_motivo: motivo }).eq('id', p.id);
    if (error) setAviso(error.message);
    else setLinhas(ls => ls?.map(l => (l.id === p.id ? { ...l, situacao: 'bloqueado', bloqueio_motivo: motivo } : l)) ?? null);
    setSalvandoId(null);
  }

  async function confirmarRedefinicao() {
    const p = redefinir!;
    setRedefinir(null);
    setSalvandoId(p.id);
    try {
      await chamarGamCorretor('redefinir', { participanteId: p.id });
      setLinhas(ls => ls?.map(l => (l.id === p.id
        ? { ...l, auth_user_id: null, ativado_em: null, situacao: l.situacao === 'bloqueado' ? 'bloqueado' : 'pendente' }
        : l)) ?? null);
      setAviso(`Acesso de ${p.nome} redefinido. Peça ao corretor para entrar em ${window.location.origin}${PARCEIROS_BASE_PATH}, tocar em "Primeiro acesso" e criar uma nova senha.`);
    } catch (e: any) {
      setAviso(e?.message || 'Não foi possível redefinir o acesso.');
    }
    setSalvandoId(null);
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Indicadores da base, no padrão do Início */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 view-gap-sm">
        <Indicador icone={Users} titulo="Corretores com CPF" valor={(sync?.participantes ?? linhas?.length ?? 0).toLocaleString('pt-BR')}
          nota={sync?.corretores_cv ? `${sync.corretores_cv} no CV` : undefined} />
        <Indicador icone={KeyRound} titulo="Ativaram o acesso" valor={ativos.toLocaleString('pt-BR')} destaque={ativos > 0}
          nota={linhas && linhas.length ? `${Math.round((ativos / linhas.length) * 100)}% da base` : undefined} />
        <Indicador icone={UserX} titulo="Sem CPF no CV" valor={(sync?.sem_cpf ?? 0).toLocaleString('pt-BR')}
          nota="Não entram até atualizarem o cadastro no CV." />
        <section aria-label="Sincronização com o CV" className={`h-full flex flex-col gap-3 p-4 ${CARD}`}>
          <header className="flex items-center gap-2.5 h-8">
            <span className="size-8 shrink-0 inline-flex items-center justify-center rounded-lg border bg-[#1f1f23] border-white/10 text-zinc-300">
              <CloudDownload size={16} aria-hidden />
            </span>
            <h2 className="text-body font-medium text-zinc-300 truncate">Sincronização com o CV</h2>
          </header>
          <p className="text-body text-zinc-400">
            {!sync?.concluido_em && !sync?.erro ? 'Ainda não sincronizado.'
              : sync?.status === 'erro' ? <span className="text-red-400">Falhou em {dataHora(sync.iniciado_em)}: {sync.erro}</span>
                : <>Última em <span className="text-zinc-200">{dataHora(sync!.concluido_em)}</span>. Roda todo dia às 05:10.</>}
          </p>
          {podeEditar && (
            <div className="mt-auto">
              <button type="button" onClick={sincronizar} disabled={sincronizando} className={BOTAO}>
                <RefreshCw size={14} className={sincronizando ? 'animate-spin' : ''} aria-hidden />
                {sincronizando ? 'Sincronizando…' : 'Sincronizar agora'}
              </button>
            </div>
          )}
        </section>
      </div>

      <Aviso texto={aviso} onFechar={() => setAviso('')} />

      {erro && <p className="text-body text-red-400">{erro}</p>}

      <section aria-labelledby="participantes-titulo" className={`flex flex-col ${CARD}`}>
        <header className="flex items-center justify-between gap-3 px-4 py-3 border-b border-zinc-900 flex-wrap">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <h2 id="participantes-titulo" className="text-heading font-semibold text-zinc-100">Participantes</h2>
            <label className="relative flex-1 min-w-[200px] max-w-sm">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" aria-hidden />
              <input
                value={busca}
                onChange={e => { setBusca(e.target.value); setLimite(POR_PAGINA); }}
                placeholder="Buscar por nome, CPF ou imobiliária"
                className="w-full h-8 pl-8 pr-3 rounded-lg bg-[#0c0c0e] border border-zinc-800 text-body text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-zinc-600"
              />
            </label>
            <FiltroLista<string>
              icone={<Building2 size={14} aria-hidden />}
              rotuloGrupo="Imobiliária"
              resumo={imob === null ? 'Todas as imobiliárias' : opcoesImob.find(o => o.id === imob)?.label ?? ''}
              todos="Todas as imobiliárias"
              opcoes={opcoesImob}
              selecionados={imob === null ? null : [imob]}
              onTodos={() => { setImob(null); setLimite(POR_PAGINA); }}
              onAlternar={id => { setImob(id); setLimite(POR_PAGINA); }}
              largura="w-72"
            />
          </div>
          <ControleSegmentado<Filtro> ariaLabel="Filtrar por acesso" opcoes={FILTROS} valor={filtro} onChange={id => { setFiltro(id); setLimite(POR_PAGINA); }} />
        </header>
      {linhas === null ? (
        <div className="p-4"><Carregando /></div>
      ) : linhas.length === 0 && !erro ? (
        <Vazio icone={Users} titulo="Nenhum participante ainda" texto={podeEditar ? 'Use "Sincronizar agora" para trazer os corretores do CV.' : undefined} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-body">
            <thead>
              <tr className="text-left text-caption font-medium text-zinc-500 border-b border-zinc-900">
                <th className="px-4 py-2.5 font-medium">Nome</th>
                <th className="px-4 py-2.5 font-medium">CPF</th>
                <th className="px-4 py-2.5 font-medium">Imobiliária</th>
                <th className="px-4 py-2.5 font-medium">Gerente</th>
                <th className="px-4 py-2.5 font-medium">Acesso</th>
                <th className="px-4 py-2.5 font-medium sr-only">Ações</th>
              </tr>
            </thead>
            <tbody>
              {filtradas.slice(0, limite).map(p => (
                <tr key={p.id} className="border-b border-zinc-900 last:border-0 hover:bg-[#161619] transition-colors">
                  <td className="px-4 py-2.5">
                    <button type="button" onClick={() => setExtrato(p)} className="text-left text-zinc-100 hover:text-blue-300" title="Ver extrato">{p.nome}</button>
                  </td>
                  <td className="px-4 py-2.5 text-zinc-400 tabular-nums whitespace-nowrap">{formatarCpf(p.cpf)}</td>
                  <td className="px-4 py-2.5 text-zinc-400">{p.autonomo ? 'Autônomo' : (p.imobiliaria ?? '')}</td>
                  <td className="px-4 py-2.5">
                    <ChaveGerente
                      ligado={p.papel !== 'corretor'}
                      desabilitado={!podeAdministrar || p.autonomo || p.papel === 'dono' || salvandoId === p.id}
                      titulo={p.autonomo ? 'Autônomo não tem equipe'
                        : p.papel === 'dono' ? 'Dono da imobiliária (vindo do CV)'
                          : p.papel_manual ? 'Ajustado manualmente (a sincronização não altera)' : 'Vindo do CV'}
                      onAlternar={() => mudarPapel(p, p.papel === 'gerente' ? 'corretor' : 'gerente')}
                      nome={p.nome}
                    />
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap"><Acesso p={p} /></td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-3">
                      {salvandoId === p.id && <Loader2 size={14} className="animate-spin text-zinc-500" />}
                      {podeAdministrar && p.auth_user_id && (
                        <button type="button" onClick={() => setRedefinir(p)} className="text-zinc-400 hover:text-zinc-100">Redefinir acesso</button>
                      )}
                      {podeEditar && (p.situacao === 'bloqueado' ? (
                        <button type="button" onClick={() => desbloquear(p)} className="text-zinc-400 hover:text-zinc-100">Desbloquear</button>
                      ) : (
                        <button type="button" onClick={() => setBloquear(p)} className="text-zinc-400 hover:text-red-400">Bloquear</button>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex items-center justify-between gap-3 px-4 py-2.5 text-caption text-zinc-500 border-t border-zinc-900">
            <span>{Math.min(limite, filtradas.length)} de {filtradas.length}</span>
            {filtradas.length > limite && (
              <button type="button" onClick={() => setLimite(l => l + POR_PAGINA)} className="text-zinc-300 hover:text-zinc-100">Mostrar mais</button>
            )}
          </div>
        </div>
      )}
      </section>

      {extrato && <ExtratoModal participanteId={extrato.id} nome={extrato.nome} onFechar={() => setExtrato(null)} />}
      {bloquear && <MotivoBloqueio nome={bloquear.nome} onCancelar={() => setBloquear(null)} onConfirmar={confirmarBloqueio} />}
      <ConfirmModal
        isOpen={!!redefinir}
        title="Redefinir acesso"
        message={redefinir ? `O login de ${redefinir.nome} será apagado. O corretor entra de novo pelo "Primeiro acesso", com o CPF, e cria uma nova senha. Os pontos não são afetados.` : ''}
        confirmText="Redefinir"
        onConfirm={confirmarRedefinicao}
        onCancel={() => setRedefinir(null)}
      />
    </div>
  );
}

function MotivoBloqueio({ nome, onCancelar, onConfirmar }: { nome: string; onCancelar: () => void; onConfirmar: (motivo: string) => void }) {
  const [motivo, setMotivo] = useState('');
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm animate-fade-in">
      <form
        onSubmit={e => { e.preventDefault(); if (motivo.trim()) onConfirmar(motivo.trim()); }}
        className="bg-[#18181b] border border-zinc-800/80 rounded-xl p-5 flex flex-col gap-3 w-full max-w-[400px] shadow-2xl animate-slide-up"
      >
        <h3 className="text-body font-semibold text-zinc-100">Bloquear {nome}</h3>
        <p className="text-body text-zinc-400">Enquanto estiver bloqueado, o corretor não entra na área do Programa de Parceiros. O motivo fica registrado na auditoria.</p>
        <textarea
          autoFocus
          value={motivo}
          onChange={e => setMotivo(e.target.value)}
          rows={3}
          placeholder="Motivo do bloqueio"
          className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-body text-zinc-200 placeholder:text-zinc-600 outline-none focus:border-zinc-600 resize-none"
        />
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onCancelar} className="px-3 py-1.5 text-body font-medium text-zinc-300 hover:text-zinc-100 bg-zinc-800/50 hover:bg-zinc-700/50 border border-zinc-700/50 rounded-lg">
            Cancelar
          </button>
          <button type="submit" disabled={!motivo.trim()} className="px-3 py-1.5 text-body font-medium text-red-400 hover:text-red-300 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 rounded-lg disabled:opacity-50">
            Bloquear
          </button>
        </div>
      </form>
    </div>
  );
}
