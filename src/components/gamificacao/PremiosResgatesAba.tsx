import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Coins, Gift, HandCoins, ImagePlus, Loader2, MessageCircle, Plus, Trash2, Wallet, X } from 'lucide-react';
import ControleSegmentado from '../ControleSegmentado';
import { supabase } from '../../lib/supabase';
import { usePermissoes } from '../../lib/permissoes';
import { useAuth } from '../../context/AuthContext';
import ConfirmModal from '../ConfirmModal';
import { consumirAberturaResgate, EVENTO_ABRIR_RESGATE, reduzirImagem } from '../../lib/gamificacao';
import { RESGATE_ABERTO, SITUACAO_RESGATE, type SituacaoResgate } from '../../lib/gamResgate';
import ResgateDetalhe, { type ResgateEquipe } from './ResgateDetalhe';
import { Aviso, BOTAO, CAMPO, CARTAO, Indicador, Lista, Vazio } from './ui';

// Aba Prêmios e resgates do menu Gamificação (etapa 4a).
// O valor em reais só existe aqui: o corretor recebe os prêmios pela função
// gam_loja, sem o valor. Resgates mudam de situação só pela função
// gam_resgate_atualizar. Retirada sempre na sede: cada resgate abre um detalhe
// com o andamento, as ações e a conversa com o corretor (ResgateDetalhe).
// Desenho em docs/gamificacao-etapa4.md.

type Forma = 'troca' | 'campanha' | 'ambos';
type Situacao = SituacaoResgate;

interface Premio {
  id: string;
  nome: string;
  descricao: string | null;
  foto_url: string;
  valor_reais: number;
  pontos: number | null;
  forma: Forma;
  estoque: number | null;
  ativo: boolean;
  mostrar_valor_lp: boolean;
  ordem: number;
  variacao_rotulo: string | null;
  variacoes: string[] | null;
}
type Resgate = ResgateEquipe;
interface Painel { valor_ponto: number | null; soma_valores: number; soma_pontos: number; pontos_em_aberto: number }

const FORMA_LABEL: Record<Forma, string> = { troca: 'Troca por pontos', campanha: 'Só prêmio (sem troca)', ambos: 'Troca e prêmio' };
const COR_SITUACAO: Record<Situacao, string> = {
  pedido: 'text-amber-400',
  aprovado: 'text-blue-400',
  pronto: 'text-violet-300',
  entregue: 'text-emerald-400',
  confirmado: 'text-emerald-400',
  recusado: 'text-zinc-500',
  cancelado: 'text-zinc-500',
};
const SITUACAO: Record<Situacao, { texto: string; cls: string }> = Object.fromEntries(
  (Object.keys(COR_SITUACAO) as Situacao[]).map(s => [s, { texto: s === 'pedido' ? 'Novo pedido' : SITUACAO_RESGATE[s], cls: COR_SITUACAO[s] }]),
) as Record<Situacao, { texto: string; cls: string }>;
const COLUNAS_RESGATE =
  'id, premio_nome, variacao, pontos, situacao, motivo_recusa, pedido_em, aprovado_em, pronto_em, entregue_em, confirmado_em, ' +
  'recusado_em, cancelado_em, prazo_previsto, retirada_em, responsavel_id, campanha_id, gam_participantes(nome, telefone)';

const reais = (n: number | null | undefined, casas = 2) =>
  n == null ? '—' : n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: casas, maximumFractionDigits: casas });
const dataHoraBr = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const cartao = CARTAO;
const campo = CAMPO;
const botao = BOTAO;

const PREMIO_VAZIO: Omit<Premio, 'id'> = {
  nome: '', descricao: '', foto_url: '', valor_reais: 0, pontos: null, forma: 'troca',
  estoque: null, ativo: true, mostrar_valor_lp: false, ordem: 0, variacao_rotulo: null, variacoes: null,
};

export default function PremiosResgatesAba() {
  const podeEditar = usePermissoes().pode('gamificacao', 'editar');
  const { allUsers, currentUser } = useAuth();

  const [carregando, setCarregando] = useState(true);
  const [aviso, setAviso] = useState('');
  const [premios, setPremios] = useState<Premio[]>([]);
  const [resgates, setResgates] = useState<Resgate[]>([]);
  const [naoLidas, setNaoLidas] = useState<Record<string, number>>({});
  const [painel, setPainel] = useState<Painel | null>(null);
  const [filtro, setFiltro] = useState<'pendentes' | 'meus' | 'entregues' | 'todos'>('pendentes');
  const [abertoId, setAbertoId] = useState<string | null>(null);
  // Visão do catálogo: lista (tabela) ou loja (cards lado a lado). Lembrada no navegador.
  const [visao, setVisao] = useState<'lista' | 'loja'>(() => (localStorage.getItem('gam_premios_visao') === 'loja' ? 'loja' : 'lista'));
  const mudarVisao = (v: 'lista' | 'loja') => { setVisao(v); localStorage.setItem('gam_premios_visao', v); };
  const [editando, setEditando] = useState<(Omit<Premio, 'id'> & { id?: string }) | null>(null);
  const [excluir, setExcluir] = useState<Premio | null>(null);

  const carregar = useCallback(async () => {
    const [p, r, pn, msgs, vistos] = await Promise.all([
      supabase.from('gam_premios').select('*').order('ordem').order('pontos'),
      supabase.from('gam_resgates').select(COLUNAS_RESGATE).order('pedido_em', { ascending: false }).limit(300),
      supabase.rpc('gam_painel_premios'),
      // Mensagens do corretor ainda não lidas pela equipe (selo na lista).
      supabase.from('gam_resgate_mensagens').select('resgate_id, criado_em').eq('autor', 'corretor')
        .order('criado_em', { ascending: false }).limit(1000),
      supabase.from('gam_resgate_vistos').select('resgate_id, visto_em').eq('lado', 'equipe'),
    ]);
    const erro = p.error || r.error || pn.error;
    if (erro) setAviso(erro.message);
    setPremios((p.data ?? []) as Premio[]);
    setResgates((r.data ?? []) as unknown as Resgate[]);
    setPainel(((pn.data ?? []) as Painel[])[0] ?? null);
    const visto = new Map(((vistos.data ?? []) as { resgate_id: string; visto_em: string }[]).map(v => [v.resgate_id, v.visto_em]));
    const contagem: Record<string, number> = {};
    for (const m of (msgs.data ?? []) as { resgate_id: string; criado_em: string }[]) {
      const v = visto.get(m.resgate_id);
      if (!v || m.criado_em > v) contagem[m.resgate_id] = (contagem[m.resgate_id] ?? 0) + 1;
    }
    setNaoLidas(contagem);
    setCarregando(false);
  }, []);

  useEffect(() => { carregar(); }, [carregar]);

  // Aberto por uma notificação (caixa de entrada ou sino).
  useEffect(() => {
    const abrir = () => { const id = consumirAberturaResgate(); if (id) { setAbertoId(id); carregar(); } };
    abrir();
    window.addEventListener(EVENTO_ABRIR_RESGATE, abrir);
    return () => window.removeEventListener(EVENTO_ABRIR_RESGATE, abrir);
  }, [carregar]);

  async function confirmarExclusao() {
    const p = excluir!;
    setExcluir(null);
    const { error } = await supabase.from('gam_premios').delete().eq('id', p.id);
    if (error) {
      setAviso(/foreign key/i.test(error.message)
        ? `"${p.nome}" já tem resgates e não pode ser excluído. Desative o prêmio para tirá-lo da loja.`
        : error.message);
    } else {
      await apagarFotoSeEnviada(p.foto_url);
      setAviso(`"${p.nome}" excluído.`);
    }
    await carregar();
  }

  if (carregando) {
    return <div className="flex items-center gap-2 text-body text-zinc-500"><Loader2 size={16} className="animate-spin" /> Carregando…</div>;
  }

  const pendentes = resgates.filter(r => RESGATE_ABERTO.includes(r.situacao));
  const meus = pendentes.filter(r => r.responsavel_id && r.responsavel_id === currentUser?.id);
  const listaResgates =
    filtro === 'pendentes' ? pendentes
      : filtro === 'meus' ? meus
        : filtro === 'entregues' ? resgates.filter(r => r.situacao === 'entregue' || r.situacao === 'confirmado')
          : resgates;
  const vp = painel?.valor_ponto ?? null;
  const nomeUsuario = (id: string | null) => {
    const u = id ? allUsers.find(x => x.id === id) : null;
    return u ? (u.name || u.email).split(/\s+/)[0] : '—';
  };
  const aberto = abertoId ? resgates.find(r => r.id === abertoId) ?? null : null;

  return (
    <div className="flex flex-col gap-6">
      <Aviso texto={aviso} onFechar={() => setAviso('')} />

      {/* Valores (só a equipe vê), no padrão dos indicadores do Início */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 view-gap-sm">
        <Indicador icone={Coins} titulo="Valor do ponto" valor={vp == null ? '—' : reais(vp)}
          nota="Igual para todos os empreendimentos. Ajuste em Configurações › Valor do ponto; os pontos dos prêmios seguem esse valor." />
        <Indicador icone={Gift} titulo="Prêmios na loja" valor={premios.filter(p => p.ativo && p.forma !== 'campanha').length}
          nota={`${premios.filter(p => p.ativo && p.forma !== 'troca').length} disponível(is) para prêmios de campanha.`} />
        <Indicador icone={Wallet} titulo="Pontos de troca em aberto" valor={(painel?.pontos_em_aberto ?? 0).toLocaleString('pt-BR')}
          nota={vp == null ? undefined : <>Custo estimado: <span className="text-zinc-200">{reais((painel?.pontos_em_aberto ?? 0) * vp)}</span></>} />
        <Indicador icone={HandCoins} titulo="Resgates em andamento" valor={pendentes.length} destaque={pendentes.length > 0}
          nota="Aguardando aprovação, separação ou retirada na sede." />
      </div>

      {/* Catálogo */}
      <section className={`${cartao} p-4 flex flex-col gap-4`}>
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-heading font-semibold text-zinc-100">Catálogo</h2>
            <p className="text-body text-zinc-400">Só prêmios ativos de troca aparecem na loja do corretor. Os de exemplo começam inativos: revise, troque a foto e ative.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ControleSegmentado<'lista' | 'loja'> ariaLabel="Visualização do catálogo" valor={visao} onChange={mudarVisao}
              opcoes={[{ id: 'lista', label: 'Lista' }, { id: 'loja', label: 'Loja' }]} />
            {podeEditar && (
              <button type="button" className={botao} onClick={() => setEditando({ ...PREMIO_VAZIO, ordem: premios.length + 1 })}>
                <Plus size={14} /> Novo prêmio
              </button>
            )}
          </div>
        </header>

        {premios.length === 0 ? (
          <p className="text-body text-zinc-500">Nenhum prêmio cadastrado.</p>
        ) : visao === 'loja' ? (
          <ul className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3">
            {premios.map(p => (
              <li key={p.id} className={`group rounded-xl border border-zinc-900 bg-[#0c0c0e] overflow-hidden flex flex-col transition-colors hover:border-zinc-800 ${p.ativo ? '' : 'opacity-60 hover:opacity-100'}`}>
                <div className="relative aspect-square bg-zinc-900 overflow-hidden">
                  <img src={p.foto_url} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
                  <span className={`absolute top-2 left-2 h-6 inline-flex items-center px-2 rounded-md bg-[#08080a]/70 backdrop-blur text-caption font-medium ${p.ativo ? 'text-emerald-400' : 'text-zinc-400'}`}>
                    {p.ativo ? 'Ativo' : 'Inativo'}
                  </span>
                  {p.estoque != null && (
                    <span className="absolute top-2 right-2 h-6 inline-flex items-center px-2 rounded-md bg-[#08080a]/70 backdrop-blur text-caption font-medium text-zinc-200 tabular-nums">
                      {p.estoque} em estoque
                    </span>
                  )}
                </div>
                <div className="p-3 flex-1 flex flex-col gap-1">
                  <p className="text-body font-medium text-zinc-100">{p.nome}</p>
                  <p className="text-caption text-zinc-500">{FORMA_LABEL[p.forma]}{p.mostrar_valor_lp ? ' · valor estimado na LP' : ''}</p>
                  <p className="mt-2 text-heading font-semibold text-blue-300 tabular-nums">
                    {p.pontos != null ? `${p.pontos.toLocaleString('pt-BR')} pts` : 'Só prêmio'}
                  </p>
                  <p className="text-caption text-zinc-400 tabular-nums">{reais(p.valor_reais)}{p.pontos ? ` · ${reais(p.valor_reais / p.pontos, 4)} por ponto` : ''}</p>
                  {podeEditar && (
                    <div className="mt-auto pt-3 flex items-center gap-2">
                      <button type="button" className={`${botao} flex-1 justify-center`} onClick={() => setEditando({ ...p })}>Editar</button>
                      <button type="button" className={`${botao} px-2.5 text-zinc-500 hover:text-red-400`} onClick={() => setExcluir(p)} aria-label={`Excluir ${p.nome}`}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-body">
              <thead>
                <tr className="text-left text-caption font-medium text-zinc-500 border-b border-zinc-900">
                  <th className="py-2 pr-4 font-medium">Prêmio</th>
                  <th className="py-2 pr-4 font-medium text-right">Pontos</th>
                  <th className="py-2 pr-4 font-medium text-right">Valor</th>
                  <th className="py-2 pr-4 font-medium text-right">R$ por ponto</th>
                  <th className="py-2 pr-4 font-medium text-right">Estoque</th>
                  <th className="py-2 pr-4 font-medium">Situação</th>
                  <th className="py-2 font-medium sr-only">Ações</th>
                </tr>
              </thead>
              <tbody>
                {premios.map(p => (
                  <tr key={p.id} className="border-b border-zinc-900 last:border-0 hover:bg-[#161619] transition-colors">
                    <td className="py-2 pr-4">
                      <div className="flex items-center gap-3">
                        <img src={p.foto_url} alt="" className="h-10 w-14 rounded-md object-cover bg-zinc-900 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-zinc-100">{p.nome}</p>
                          <p className="text-caption text-zinc-500">{FORMA_LABEL[p.forma]}{p.mostrar_valor_lp ? ' · valor estimado na LP' : ''}</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-2 pr-4 text-right tabular-nums text-zinc-300">{p.pontos?.toLocaleString('pt-BR') ?? '—'}</td>
                    <td className="py-2 pr-4 text-right tabular-nums text-zinc-300">{reais(p.valor_reais)}</td>
                    <td className="py-2 pr-4 text-right tabular-nums text-zinc-400">{p.pontos ? reais(p.valor_reais / p.pontos, 4) : '—'}</td>
                    <td className="py-2 pr-4 text-right tabular-nums text-zinc-300">{p.estoque ?? 'Sem controle'}</td>
                    <td className="py-2 pr-4">{p.ativo ? <span className="text-emerald-400">Ativo</span> : <span className="text-zinc-500">Inativo</span>}</td>
                    <td className="py-2 text-right whitespace-nowrap">
                      {podeEditar && (
                        <div className="inline-flex items-center gap-3">
                          <button type="button" className="text-zinc-400 hover:text-zinc-100" onClick={() => setEditando({ ...p })}>Editar</button>
                          <button type="button" className="text-zinc-500 hover:text-red-400" onClick={() => setExcluir(p)} aria-label={`Excluir ${p.nome}`}>
                            <Trash2 size={14} />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Resgates */}
      <section className={`${cartao} p-4 flex flex-col gap-4`}>
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-heading font-semibold text-zinc-100">Resgates</h2>
            <p className="text-body text-zinc-400">
              Pedido → aprovado → pronto para retirada → retirado na sede com o código do corretor. Recusado ou cancelado, os
              pontos e o estoque voltam. Clique num resgate para ver o andamento e conversar com o corretor.
              {pendentes.length > 0 && <> <span className="text-amber-400">{pendentes.length} em andamento.</span></>}
            </p>
          </div>
          <ControleSegmentado<'pendentes' | 'meus' | 'entregues' | 'todos'>
            ariaLabel="Filtrar resgates"
            opcoes={[
              { id: 'pendentes', label: 'Em andamento', contagem: pendentes.length },
              { id: 'meus', label: 'Comigo', contagem: meus.length },
              { id: 'entregues', label: 'Retirados' },
              { id: 'todos', label: 'Todos' },
            ]}
            valor={filtro}
            onChange={setFiltro}
          />
        </header>

        {listaResgates.length === 0 ? (
          <Vazio icone={Gift} titulo={filtro === 'pendentes' ? 'Nenhum resgate em andamento' : 'Nenhum resgate aqui'} texto="Os pedidos feitos pelos corretores na loja aparecem aqui." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-body">
              <thead>
                <tr className="text-left text-caption font-medium text-zinc-500 border-b border-zinc-900">
                  <th className="py-2 pr-4 font-medium">Pedido em</th>
                  <th className="py-2 pr-4 font-medium">Corretor</th>
                  <th className="py-2 pr-4 font-medium">Prêmio</th>
                  <th className="py-2 pr-4 font-medium text-right">Pontos</th>
                  <th className="py-2 pr-4 font-medium">Situação</th>
                  <th className="py-2 pr-4 font-medium">Previsão / retirada</th>
                  <th className="py-2 pr-4 font-medium">Responsável</th>
                  <th className="py-2 font-medium sr-only">Conversa</th>
                </tr>
              </thead>
              <tbody>
                {listaResgates.map(r => {
                  const part = Array.isArray(r.gam_participantes) ? r.gam_participantes[0] : r.gam_participantes;
                  const novas = naoLidas[r.id] ?? 0;
                  const quando = r.situacao === 'pronto' && r.retirada_em ? dataHoraBr(r.retirada_em)
                    : RESGATE_ABERTO.includes(r.situacao) && r.prazo_previsto ? new Date(`${r.prazo_previsto}T12:00:00`).toLocaleDateString('pt-BR')
                      : r.confirmado_em ? dataHoraBr(r.confirmado_em) : '—';
                  return (
                    <tr key={r.id} tabIndex={0} onClick={() => setAbertoId(r.id)}
                      onKeyDown={e => { if (e.key === 'Enter') setAbertoId(r.id); }}
                      className="border-b border-zinc-900 last:border-0 hover:bg-[#161619] transition-colors align-top cursor-pointer focus-visible:outline-none focus-visible:bg-[#161619]">
                      <td className="py-2 pr-4 text-zinc-400 tabular-nums whitespace-nowrap">{dataHoraBr(r.pedido_em)}</td>
                      <td className="py-2 pr-4 text-zinc-200">{part?.nome ?? '—'}</td>
                      <td className="py-2 pr-4 text-zinc-200">{r.premio_nome}{r.variacao && <span className="text-zinc-500"> · {r.variacao}</span>}</td>
                      <td className="py-2 pr-4 text-right tabular-nums text-zinc-300">{r.pontos > 0 ? r.pontos.toLocaleString('pt-BR') : <span className="text-zinc-500">Campanha</span>}</td>
                      <td className="py-2 pr-4">
                        <span className={SITUACAO[r.situacao].cls}>{SITUACAO[r.situacao].texto}</span>
                        {r.motivo_recusa && <span className="block text-caption text-zinc-500">{r.motivo_recusa}</span>}
                      </td>
                      <td className="py-2 pr-4 text-zinc-400 tabular-nums whitespace-nowrap">{quando}</td>
                      <td className="py-2 pr-4 text-zinc-400">{nomeUsuario(r.responsavel_id)}</td>
                      <td className="py-2 text-right whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1.5 ${novas ? 'text-blue-300' : 'text-zinc-500'}`}>
                          <MessageCircle size={14} aria-hidden />
                          {novas > 0 ? <span className="text-caption font-semibold">{novas} nova{novas > 1 ? 's' : ''}</span> : <span className="sr-only">Abrir</span>}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editando && (
        <PremioModal
          premio={editando}
          valorPonto={vp}
          onFechar={() => setEditando(null)}
          onSalvo={async (msg) => { setEditando(null); setAviso(msg); await carregar(); }}
        />
      )}

      {aberto && (
        <ResgateDetalhe resgate={aberto} podeEditar={podeEditar} onFechar={() => { setAbertoId(null); carregar(); }} onMudou={carregar} />
      )}

      <ConfirmModal
        isOpen={!!excluir}
        title="Excluir prêmio"
        message={excluir ? `Excluir "${excluir.nome}"? Só é possível se ninguém tiver resgatado. Se já houver resgates, desative o prêmio.` : ''}
        confirmText="Excluir"
        onConfirm={confirmarExclusao}
        onCancel={() => setExcluir(null)}
      />
    </div>
  );
}


const PREFIXO_STORAGE = '/storage/v1/object/public/gam-premios/';

/** Apaga do bucket a foto enviada pelo Orbit (as de exemplo ficam no app). */
async function apagarFotoSeEnviada(url: string) {
  const i = url.indexOf(PREFIXO_STORAGE);
  if (i < 0) return;
  await supabase.storage.from('gam-premios').remove([decodeURIComponent(url.slice(i + PREFIXO_STORAGE.length))]);
}

function Modal({ titulo, onFechar, children }: { titulo: string; onFechar: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onFechar(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onFechar]);
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm animate-fade-in" onClick={onFechar}>
      <div
        role="dialog" aria-modal="true" aria-label={titulo}
        className="bg-[#18181b] border border-zinc-800/80 rounded-xl w-full max-w-xl max-h-[90vh] flex flex-col shadow-2xl animate-slide-up"
        onClick={e => e.stopPropagation()}
      >
        <header className="flex items-center justify-between gap-3 px-5 py-4 border-b border-zinc-900">
          <h3 className="text-heading font-semibold text-zinc-100">{titulo}</h3>
          <button type="button" onClick={onFechar} className="text-zinc-500 hover:text-zinc-200" aria-label="Fechar"><X size={18} /></button>
        </header>
        {children}
      </div>
    </div>
  );
}

function PremioModal({ premio, valorPonto, onFechar, onSalvo }: {
  premio: Omit<Premio, 'id'> & { id?: string };
  /** R$ por ponto da configuração: os pontos do prêmio = custo ÷ valor do ponto (o banco calcula). */
  valorPonto: number | null;
  onFechar: () => void;
  onSalvo: (msg: string) => void;
}) {
  const [p, setP] = useState(premio);
  const [arquivo, setArquivo] = useState<Blob | null>(null);
  const [previa, setPrevia] = useState(premio.foto_url);
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [rotuloVariacao, setRotuloVariacao] = useState(premio.variacao_rotulo ?? '');
  const [textoVariacoes, setTextoVariacoes] = useState((premio.variacoes ?? []).join(', '));
  const variacoes = [...new Set(textoVariacoes.split(',').map(v => v.trim()).filter(Boolean))];
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => { if (previa.startsWith('blob:')) URL.revokeObjectURL(previa); }, [previa]);

  async function escolherFoto(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (!f.type.startsWith('image/')) { setErro('Escolha um arquivo de imagem.'); return; }
    try {
      const blob = await reduzirImagem(f, 1200);
      setArquivo(blob);
      setPrevia(URL.createObjectURL(blob));
      setErro('');
    } catch {
      setErro('Não foi possível ler esta imagem.');
    }
  }

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setErro('');
    if (!p.nome.trim()) { setErro('Informe o nome do prêmio.'); return; }
    if (!arquivo && !p.foto_url) { setErro('A foto do prêmio é obrigatória.'); return; }
    if (!(p.valor_reais >= 0)) { setErro('Informe o valor em reais.'); return; }

    setSalvando(true);
    let foto_url = p.foto_url;
    if (arquivo) {
      const caminho = `${crypto.randomUUID()}.${arquivo.type === 'image/webp' ? 'webp' : 'jpg'}`;
      const up = await supabase.storage.from('gam-premios').upload(caminho, arquivo, { contentType: arquivo.type, cacheControl: '31536000' });
      if (up.error) { setErro(`Não foi possível enviar a foto: ${up.error.message}`); setSalvando(false); return; }
      foto_url = supabase.storage.from('gam-premios').getPublicUrl(caminho).data.publicUrl;
    }

    const dados = {
      nome: p.nome.trim(),
      descricao: p.descricao?.trim() || null,
      foto_url,
      valor_reais: Number(p.valor_reais),
      // Pontos: o banco calcula pelo custo e pelo valor do ponto (gatilho gam_premio_pontos).
      forma: p.forma,
      estoque: p.estoque,
      ativo: p.ativo,
      mostrar_valor_lp: p.mostrar_valor_lp,
      ordem: Number(p.ordem) || 0,
      variacao_rotulo: variacoes.length ? (rotuloVariacao.trim() || 'Opção') : null,
      variacoes: variacoes.length ? variacoes : null,
    };
    const r = p.id
      ? await supabase.from('gam_premios').update(dados).eq('id', p.id)
      : await supabase.from('gam_premios').insert(dados);
    if (r.error) { setErro(r.error.message); setSalvando(false); return; }
    if (arquivo && premio.foto_url && premio.foto_url !== foto_url) await apagarFotoSeEnviada(premio.foto_url);
    onSalvo(`"${dados.nome}" salvo.`);
  }

  const numero = (v: string) => (v === '' ? null : Math.max(0, Math.floor(Number(v) || 0)));

  return (
    <Modal titulo={p.id ? 'Editar prêmio' : 'Novo prêmio'} onFechar={onFechar}>
      <form onSubmit={salvar} className="flex-1 overflow-auto px-5 py-4 flex flex-col gap-4 scrollbar-minimal">
        <div className="flex items-start gap-4">
          <button
            type="button" onClick={() => inputRef.current?.click()}
            className="relative h-28 w-40 shrink-0 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950 flex items-center justify-center text-zinc-500 hover:border-zinc-600"
            aria-label="Escolher foto"
          >
            {previa ? <img src={previa} alt="" className="h-full w-full object-cover" /> : <ImagePlus size={22} />}
          </button>
          <div className="flex flex-col gap-1 text-body text-zinc-400">
            <span>Foto obrigatória. É reduzida antes do envio.</span>
            <button type="button" className="self-start text-blue-400 hover:text-blue-300" onClick={() => inputRef.current?.click()}>
              {previa ? 'Trocar foto' : 'Escolher foto'}
            </button>
          </div>
          <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={escolherFoto} />
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-caption text-zinc-500">Nome</span>
          <input className={campo} value={p.nome} onChange={e => setP({ ...p, nome: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-caption text-zinc-500">Descrição (aparece para o corretor)</span>
          <textarea
            className="min-h-[72px] rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-body text-zinc-200 outline-none focus:border-zinc-600"
            value={p.descricao ?? ''} onChange={e => setP({ ...p, descricao: e.target.value })}
          />
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="text-caption text-zinc-500">Forma</span>
            <Lista<Forma> className="w-full" valor={p.forma} onChange={forma => setP({ ...p, forma })}
              opcoes={(Object.keys(FORMA_LABEL) as Forma[]).map(f => ({ value: f, label: FORMA_LABEL[f] }))} />
          </label>
          <div className="flex flex-col gap-1">
            <span className="text-caption text-zinc-500">Pontos para resgatar</span>
            <span className={`${campo} flex items-center tabular-nums text-zinc-300`} aria-live="polite">
              {p.forma === 'campanha' ? 'Sem troca: só prêmio de campanha'
                : valorPonto ? Math.max(1, Math.ceil(Number(p.valor_reais) / valorPonto - 0.000001)).toLocaleString('pt-BR') : '—'}
            </span>
            <span className="text-caption text-zinc-500">
              {p.forma === 'troca' ? 'Calculado' : p.forma === 'campanha' ? 'Fica disponível para premiar posições do ranking das campanhas. Calculado' : 'Também premia posições do ranking das campanhas. Calculado'}: valor ÷ {valorPonto ? reais(valorPonto) : 'valor do ponto'} por ponto.
            </span>
          </div>
          <label className="flex flex-col gap-1">
            <span className="text-caption text-zinc-500">Valor em reais (só a equipe vê)</span>
            <input type="number" min={0} step="0.01" className={`${campo} tabular-nums`} value={p.valor_reais} onChange={e => setP({ ...p, valor_reais: Number(e.target.value) })} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-caption text-zinc-500">Estoque (vazio = sem controle)</span>
            <input type="number" min={0} className={`${campo} tabular-nums`} value={p.estoque ?? ''} onChange={e => setP({ ...p, estoque: numero(e.target.value) })} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-caption text-zinc-500">Ordem na loja</span>
            <input type="number" className={`${campo} tabular-nums`} value={p.ordem} onChange={e => setP({ ...p, ordem: Number(e.target.value) || 0 })} />
          </label>
        </div>

        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <label className="flex flex-col gap-1">
            <span className="text-caption text-zinc-500">Variação (opcional)</span>
            <input className={campo} placeholder="Ex.: Tamanho, Voltagem, Cor" value={rotuloVariacao} maxLength={40}
              onChange={e => setRotuloVariacao(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-caption text-zinc-500">Opções, separadas por vírgula</span>
            <input className={campo} placeholder="Ex.: P, M, G, GG" value={textoVariacoes}
              onChange={e => setTextoVariacoes(e.target.value)} />
            <span className="text-caption text-zinc-500">
              {variacoes.length ? `O corretor escolhe entre: ${variacoes.join(' · ')}.` : 'Sem opções, o corretor resgata direto.'}
            </span>
          </label>
        </div>

        <label className="flex items-start gap-2 text-body text-zinc-300">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-blue-600" checked={p.ativo} onChange={e => setP({ ...p, ativo: e.target.checked })} />
          Ativo (aparece na loja, se for de troca)
        </label>
        <label className="flex items-start gap-2 text-body text-zinc-300">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-blue-600" checked={p.mostrar_valor_lp} onChange={e => setP({ ...p, mostrar_valor_lp: e.target.checked })} />
          Exibir valor estimado na página pública (LP). A área do corretor nunca mostra valores.
        </label>

        {erro && <p role="alert" className="text-body text-red-400">{erro}</p>}

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="px-3 py-1.5 text-body text-zinc-400 hover:text-zinc-200" onClick={onFechar}>Cancelar</button>
          <button type="submit" className={botao} disabled={salvando}>
            {salvando && <Loader2 size={14} className="animate-spin" />} Salvar
          </button>
        </div>
      </form>
    </Modal>
  );
}
