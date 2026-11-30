import React, { useEffect, useState } from 'react';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { nomeProprio } from '../../lib/gamCorretor';
import { usePermissoes } from '../../lib/permissoes';
import ConfirmModal from '../ConfirmModal';
import { Aviso, BOTAO, CAMPO, CARTAO } from './ui';

// Aba Rankings e visibilidade do menu Gamificação (etapa 4a).
// O ranking é calculado no banco (gam_ranking) a partir do extrato, pelas datas
// do próprio ranking; a visibilidade por perfil também é aplicada no banco.

type Tipo = 'autonomos' | 'corretores' | 'imobiliarias';
type Perfil = 'autonomo' | 'corretor' | 'gerente' | 'dono';
type Nivel = 'nenhum' | 'top10' | 'completo';

interface Ranking { id: string; nome: string; tipo: Tipo; inicio: string; fim: string; publicado: boolean }
interface Linha { posicao: number; nome: string; imobiliaria: string | null; pontos: number; vendas: number; propostas: number }
interface Vis { tipo: Tipo; perfil: Perfil; nivel: Nivel }

export const TIPO_LABEL: Record<Tipo, string> = {
  autonomos: 'Corretores autônomos',
  corretores: 'Corretores de imobiliárias',
  imobiliarias: 'Imobiliárias',
};
const PERFIL_LABEL: Record<Perfil, string> = { autonomo: 'Autônomo', corretor: 'Corretor de imobiliária', gerente: 'Gerente', dono: 'Dono' };
const NIVEL_LABEL: Record<Nivel, string> = { nenhum: 'Não vê', top10: 'Top 10 + própria posição', completo: 'Completo' };
const TIPOS: Tipo[] = ['autonomos', 'corretores', 'imobiliarias'];
const PERFIS: Perfil[] = ['autonomo', 'corretor', 'gerente', 'dono'];

const dataBr = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR');
const cartao = CARTAO;
const campo = CAMPO;
const botao = BOTAO;

export default function RankingsAba() {
  const podeEditar = usePermissoes().pode('gamificacao', 'editar');

  const [carregando, setCarregando] = useState(true);
  const [aviso, setAviso] = useState('');
  const [rankings, setRankings] = useState<Ranking[]>([]);
  const [vis, setVis] = useState<Vis[]>([]);
  const [editando, setEditando] = useState<Partial<Ranking> | null>(null);
  const [excluir, setExcluir] = useState<Ranking | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [salvandoVis, setSalvandoVis] = useState(false);

  async function carregar() {
    const [r, v] = await Promise.all([
      supabase.from('gam_rankings').select('id, nome, tipo, inicio, fim, publicado').order('inicio', { ascending: false }),
      supabase.from('gam_visibilidade').select('tipo, perfil, nivel'),
    ]);
    if (r.error || v.error) setAviso((r.error || v.error)!.message);
    setRankings((r.data ?? []) as Ranking[]);
    setVis((v.data ?? []) as Vis[]);
    setCarregando(false);
  }

  useEffect(() => { carregar(); }, []);

  async function abrir(id: string) {
    if (aberto === id) { setAberto(null); return; }
    setAberto(id);
    setLinhas(null);
    const { data, error } = await supabase.rpc('gam_ranking', { p_ranking: id });
    if (error) { setAviso(error.message); setLinhas([]); return; }
    setLinhas((data ?? []) as Linha[]);
  }

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (!editando) return;
    const { id, nome, tipo, inicio, fim, publicado } = editando;
    if (!nome?.trim() || !tipo || !inicio || !fim) { setAviso('Preencha nome, tipo e as datas do ranking.'); return; }
    if (fim < inicio) { setAviso('O fim do ranking não pode ser antes do início.'); return; }
    const dados = { nome: nome.trim(), tipo, inicio, fim, publicado: !!publicado };
    const r = id
      ? await supabase.from('gam_rankings').update(dados).eq('id', id)
      : await supabase.from('gam_rankings').insert(dados);
    if (r.error) { setAviso(r.error.message); return; }
    setEditando(null);
    setAviso('Ranking salvo.');
    if (id && aberto === id) setAberto(null);
    await carregar();
  }

  async function alternarPublicado(rk: Ranking) {
    const { error } = await supabase.from('gam_rankings').update({ publicado: !rk.publicado }).eq('id', rk.id);
    if (error) setAviso(error.message);
    await carregar();
  }

  async function confirmarExclusao() {
    const rk = excluir!;
    setExcluir(null);
    const { error } = await supabase.from('gam_rankings').delete().eq('id', rk.id);
    setAviso(error ? error.message : `"${rk.nome}" excluído. Os pontos não mudam: o ranking é só uma leitura do extrato.`);
    await carregar();
  }

  async function salvarVisibilidade() {
    setSalvandoVis(true);
    let erro = '';
    for (const v of vis) {
      const r = await supabase.from('gam_visibilidade').update({ nivel: v.nivel }).eq('tipo', v.tipo).eq('perfil', v.perfil);
      if (r.error) { erro = r.error.message; break; }
    }
    setAviso(erro ? `Não foi possível salvar: ${erro}` : 'Visibilidade salva.');
    setSalvandoVis(false);
  }

  if (carregando) {
    return <div className="flex items-center gap-2 text-body text-zinc-500"><Loader2 size={16} className="animate-spin" /> Carregando…</div>;
  }

  return (
    <div className="flex flex-col gap-6">
      <Aviso texto={aviso} onFechar={() => setAviso('')} />

      {/* Rankings */}
      <section className={`${cartao} p-4 flex flex-col gap-4`}>
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-heading font-semibold text-zinc-100">Rankings</h2>
            <p className="text-body text-zinc-400">
              Soma os pontos de ranking com data dentro do intervalo, de qualquer período de resgate. Resgates não mudam a posição; retiradas manuais sim, na data em que são feitas.
              Empate: mais vendas, depois mais propostas, depois quem chegou primeiro ao total. Só aparece na área do corretor o ranking publicado.
            </p>
          </div>
          {podeEditar && !editando && (
            <button type="button" className={botao} onClick={() => setEditando({ nome: '', tipo: 'corretores', inicio: '', fim: '', publicado: false })}>
              <Plus size={14} /> Novo ranking
            </button>
          )}
        </header>

        {editando && (
          <form onSubmit={salvar} className="flex flex-wrap items-end gap-3 rounded-xl border border-zinc-900 bg-[#0c0c0e] p-3">
            <label className="flex flex-col gap-1">
              <span className="text-caption text-zinc-500">Nome</span>
              <input className={`${campo} w-56`} value={editando.nome ?? ''} placeholder="Ex.: Temporada 2027" onChange={e => setEditando(r => ({ ...r, nome: e.target.value }))} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-caption text-zinc-500">Tipo</span>
              <select className={campo} value={editando.tipo} onChange={e => setEditando(r => ({ ...r, tipo: e.target.value as Tipo }))}>
                {TIPOS.map(t => <option key={t} value={t}>{TIPO_LABEL[t]}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-caption text-zinc-500">Início</span>
              <input type="date" className={campo} value={editando.inicio ?? ''} onChange={e => setEditando(r => ({ ...r, inicio: e.target.value }))} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-caption text-zinc-500">Fim</span>
              <input type="date" className={campo} value={editando.fim ?? ''} onChange={e => setEditando(r => ({ ...r, fim: e.target.value }))} />
            </label>
            <label className="inline-flex items-center gap-2 h-9 text-body text-zinc-300">
              <input type="checkbox" className="h-4 w-4 accent-blue-600" checked={!!editando.publicado} onChange={e => setEditando(r => ({ ...r, publicado: e.target.checked }))} />
              Publicado
            </label>
            <div className="flex gap-2">
              <button type="submit" className={botao}>Salvar</button>
              <button type="button" className="px-3 py-1.5 text-body text-zinc-400 hover:text-zinc-200" onClick={() => setEditando(null)}>Cancelar</button>
            </div>
          </form>
        )}

        {rankings.length === 0 ? (
          <p className="text-body text-zinc-500">Nenhum ranking cadastrado.</p>
        ) : (
          <div className="flex flex-col">
            {rankings.map(rk => (
              <div key={rk.id} className="border-b border-zinc-900 last:border-0">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                  <button type="button" onClick={() => abrir(rk.id)} className="text-left min-w-0 flex-1">
                    <span className="text-body text-zinc-100 hover:underline">{rk.nome}</span>
                    <span className="block text-caption text-zinc-500">{TIPO_LABEL[rk.tipo]} · {dataBr(rk.inicio)} a {dataBr(rk.fim)}</span>
                  </button>
                  <span className={`text-body ${rk.publicado ? 'text-emerald-400' : 'text-zinc-500'}`}>{rk.publicado ? 'Publicado' : 'Rascunho'}</span>
                  {podeEditar && (
                    <div className="inline-flex items-center gap-3">
                      <button type="button" className="text-zinc-400 hover:text-zinc-100" onClick={() => alternarPublicado(rk)}>{rk.publicado ? 'Despublicar' : 'Publicar'}</button>
                      <button type="button" className="text-zinc-400 hover:text-zinc-100" onClick={() => setEditando(rk)}>Editar</button>
                      <button type="button" className="text-zinc-500 hover:text-red-400" onClick={() => setExcluir(rk)} aria-label={`Excluir ${rk.nome}`}><Trash2 size={14} /></button>
                    </div>
                  )}
                </div>
                {aberto === rk.id && (
                  <div className="pb-3">
                    {linhas == null ? (
                      <div className="flex items-center gap-2 text-body text-zinc-500"><Loader2 size={14} className="animate-spin" /> Calculando…</div>
                    ) : linhas.length === 0 ? (
                      <p className="text-body text-zinc-500">Ninguém pontuou neste intervalo ainda.</p>
                    ) : (
                      <table className="w-full text-body">
                        <thead>
                          <tr className="text-left text-caption font-medium text-zinc-500 border-b border-zinc-900">
                            <th className="py-1.5 pr-4 font-medium w-12">#</th>
                            <th className="py-1.5 pr-4 font-medium">{rk.tipo === 'imobiliarias' ? 'Imobiliária' : 'Corretor'}</th>
                            <th className="py-1.5 pr-4 font-medium text-right">Pontos</th>
                            <th className="py-1.5 pr-4 font-medium text-right">Vendas</th>
                            <th className="py-1.5 font-medium text-right">Propostas</th>
                          </tr>
                        </thead>
                        <tbody>
                          {linhas.map(l => (
                            <tr key={l.posicao} className="border-b border-zinc-900 last:border-0 hover:bg-[#161619] transition-colors">
                              <td className="py-1.5 pr-4 text-zinc-500 tabular-nums">{l.posicao}º</td>
                              <td className="py-1.5 pr-4 text-zinc-200">
                                {rk.tipo === 'imobiliarias' ? nomeProprio(l.nome) : l.nome}
                                {l.imobiliaria && <span className="text-caption text-zinc-500"> · {nomeProprio(l.imobiliaria)}</span>}
                              </td>
                              <td className="py-1.5 pr-4 text-right tabular-nums text-zinc-100">{l.pontos.toLocaleString('pt-BR')}</td>
                              <td className="py-1.5 pr-4 text-right tabular-nums text-zinc-400">{l.vendas}</td>
                              <td className="py-1.5 text-right tabular-nums text-zinc-400">{l.propostas}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Visibilidade */}
      <section className={`${cartao} p-4 flex flex-col gap-4`}>
        <header>
          <h2 className="text-heading font-semibold text-zinc-100">Quem vê cada ranking</h2>
          <p className="text-body text-zinc-400">
            Vale para a área do corretor; o banco só entrega o que estiver liberado aqui. Quem não autorizou o nome no ranking aparece com as iniciais.
          </p>
        </header>
        <div className="overflow-x-auto">
          <table className="w-full text-body">
            <thead>
              <tr className="text-left text-caption font-medium text-zinc-500 border-b border-zinc-900">
                <th className="py-2 pr-4 font-medium">Ranking</th>
                {PERFIS.map(p => <th key={p} className="py-2 pr-4 font-medium">{PERFIL_LABEL[p]}</th>)}
              </tr>
            </thead>
            <tbody>
              {TIPOS.map(t => (
                <tr key={t} className="border-b border-zinc-900 last:border-0 hover:bg-[#161619] transition-colors">
                  <td className="py-2 pr-4 text-zinc-200">{TIPO_LABEL[t]}</td>
                  {PERFIS.map(p => {
                    const v = vis.find(x => x.tipo === t && x.perfil === p);
                    return (
                      <td key={p} className="py-2 pr-4">
                        <select
                          className={campo}
                          disabled={!podeEditar || !v}
                          value={v?.nivel ?? 'nenhum'}
                          aria-label={`${TIPO_LABEL[t]}: ${PERFIL_LABEL[p]}`}
                          onChange={e => setVis(ls => ls.map(x => (x.tipo === t && x.perfil === p ? { ...x, nivel: e.target.value as Nivel } : x)))}
                        >
                          {(Object.keys(NIVEL_LABEL) as Nivel[]).map(n => <option key={n} value={n}>{NIVEL_LABEL[n]}</option>)}
                        </select>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {podeEditar && (
          <div>
            <button type="button" className={botao} onClick={salvarVisibilidade} disabled={salvandoVis}>
              {salvandoVis && <Loader2 size={14} className="animate-spin" />} Salvar visibilidade
            </button>
          </div>
        )}
      </section>

      <ConfirmModal
        isOpen={!!excluir}
        title="Excluir ranking"
        message={excluir ? `Excluir "${excluir.nome}"? Os pontos dos corretores não mudam.` : ''}
        confirmText="Excluir"
        onConfirm={confirmarExclusao}
        onCancel={() => setExcluir(null)}
      />
    </div>
  );
}
