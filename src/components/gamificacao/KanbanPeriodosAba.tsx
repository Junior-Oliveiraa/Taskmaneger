import React, { useEffect, useState } from 'react';
import { Loader2, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { usePermissoes } from '../../lib/permissoes';
import ConfirmModal from '../ConfirmModal';
import { Aviso, BOTAO, CAMPO, CARTAO } from './ui';

// Aba Kanban e períodos do menu Gamificação (etapa 3).
// A pontuação é feita no banco (gatilho gam_kanban_pontuar em
// comercial_propostas); aqui só se configura e se acompanha. Desenho em
// docs/gamificacao-etapa3.md.

type EtapaId = 'visita' | 'em_analise' | 'venda';

interface Etapa { etapa: EtapaId; pontos: number; ativa: boolean }
interface Periodo { id: string; nome: string; inicio: string; fim_acumulo: string; limite_resgate: string }
interface Evento {
  id: number;
  proposta_id: string;
  etapa: EtapaId;
  alcancada_em: string;
  corretor_texto: string | null;
  situacao: 'pendente' | 'pontuado' | 'nao_pontua';
  motivo: string | null;
  card?: { numero: number | null; cliente: string | null } | null;
}

export const ETAPA_LABEL: Record<EtapaId, string> = {
  visita: 'Visita cadastrada',
  em_analise: 'Proposta em análise',
  venda: 'Venda',
};

const SITUACAO_LABEL: Record<Evento['situacao'], { texto: string; cls: string }> = {
  pendente: { texto: 'Pendente', cls: 'text-amber-400' },
  pontuado: { texto: 'Pontuou', cls: 'text-emerald-400' },
  nao_pontua: { texto: 'Não pontua', cls: 'text-zinc-500' },
};

const dataBr = (d: string | null) => (d ? new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR') : '');
const dataHoraBr = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const somaDias = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00`);
  x.setDate(x.getDate() + n);
  return x.toISOString().slice(0, 10);
};

const cartao = CARTAO;
const campo = CAMPO;
const botao = BOTAO;

function traduzErro(msg: string): string {
  if (/gam_periodos_sem_sobreposicao|conflicting key value violates exclusion/i.test(msg)) return 'As datas deste período se sobrepõem a outro período.';
  if (/violates foreign key/i.test(msg)) return 'Este período já tem pontos lançados e não pode ser excluído.';
  if (/limite_resgate/i.test(msg) || /check constraint/i.test(msg)) return 'Confira as datas: o fim do acúmulo não pode ser antes do início, e o limite de resgate não pode ser antes do fim.';
  return msg;
}

export default function KanbanPeriodosAba() {
  const podeEditar = usePermissoes().pode('gamificacao', 'editar');

  const [carregando, setCarregando] = useState(true);
  const [aviso, setAviso] = useState('');
  const [lancamento, setLancamento] = useState('');
  const [diasResgate, setDiasResgate] = useState(15);
  // R$ por ponto, igual para todos os empreendimentos. Mudar recalcula os
  // pontos de todos os prêmios (gatilho gam_config_valor_ponto).
  const [valorPonto, setValorPonto] = useState('0.25');
  const [valorPontoSalvo, setValorPontoSalvo] = useState(0.25);
  const [etapas, setEtapas] = useState<Etapa[]>([]);
  const [periodos, setPeriodos] = useState<Periodo[]>([]);
  const [eventos, setEventos] = useState<Evento[]>([]);
  const [salvandoConfig, setSalvandoConfig] = useState(false);
  const [reprocessando, setReprocessando] = useState(false);
  const [editando, setEditando] = useState<Partial<Periodo> | null>(null);
  const [excluir, setExcluir] = useState<Periodo | null>(null);

  async function carregar() {
    const [cfg, ets, pers, evs] = await Promise.all([
      supabase.from('gam_config').select('lancamento_em, dias_resgate_apos_fim, valor_ponto').eq('id', 'default').maybeSingle(),
      supabase.from('gam_etapas_pontuacao').select('etapa, pontos, ativa'),
      supabase.from('gam_periodos').select('id, nome, inicio, fim_acumulo, limite_resgate').order('inicio', { ascending: false }),
      supabase.from('gam_eventos').select('id, proposta_id, etapa, alcancada_em, corretor_texto, situacao, motivo')
        .order('alcancada_em', { ascending: false }).limit(200),
    ]);
    const erro = cfg.error || ets.error || pers.error || evs.error;
    if (erro) setAviso(erro.message);
    setLancamento(cfg.data?.lancamento_em ?? '');
    setDiasResgate(cfg.data?.dias_resgate_apos_fim ?? 15);
    const vp = Number(cfg.data?.valor_ponto) || 0.25;
    setValorPonto(String(vp));
    setValorPontoSalvo(vp);
    const ordem: EtapaId[] = ['visita', 'em_analise', 'venda'];
    setEtapas(((ets.data ?? []) as Etapa[]).sort((a, b) => ordem.indexOf(a.etapa) - ordem.indexOf(b.etapa)));
    setPeriodos((pers.data ?? []) as Periodo[]);

    // Número e cliente do card (quem não tem acesso ao Comercial vê só o evento).
    const lista = (evs.data ?? []) as Evento[];
    const ids = [...new Set(lista.map(e => e.proposta_id))];
    if (ids.length) {
      const { data: cards } = await supabase.from('comercial_propostas').select('id, numero, cliente').in('id', ids);
      const porId = new Map((cards ?? []).map((c: any) => [c.id, c]));
      lista.forEach(e => { e.card = porId.get(e.proposta_id) ?? null; });
    }
    setEventos(lista);
    setCarregando(false);
  }

  useEffect(() => { carregar(); }, []);

  async function salvarConfig() {
    setSalvandoConfig(true);
    setAviso('');
    const vp = Number(String(valorPonto).replace(',', '.'));
    if (!(vp > 0)) { setAviso('Informe um valor do ponto acima de zero.'); setSalvandoConfig(false); return; }
    const r1 = await supabase.from('gam_config').update({ lancamento_em: lancamento || null, valor_ponto: vp }).eq('id', 'default');
    let erro = r1.error?.message ?? '';
    const mudouPonto = !erro && Math.abs(vp - valorPontoSalvo) > 0.00001;
    if (!erro) setValorPontoSalvo(vp);
    for (const e of etapas) {
      if (erro) break;
      const r = await supabase.from('gam_etapas_pontuacao').update({ pontos: e.pontos, ativa: e.ativa }).eq('etapa', e.etapa);
      if (r.error) erro = r.error.message;
    }
    setAviso(erro ? `Não foi possível salvar: ${erro}`
      : 'Configuração salva. Vale para as próximas etapas alcançadas; o que já pontuou não muda.'
        + (mudouPonto ? ' Os pontos de todos os prêmios foram recalculados pelo novo valor do ponto.' : ''));
    setSalvandoConfig(false);
  }

  async function salvarPeriodo(e: React.FormEvent) {
    e.preventDefault();
    if (!editando) return;
    const { id, nome, inicio, fim_acumulo, limite_resgate } = editando;
    if (!nome?.trim() || !inicio || !fim_acumulo || !limite_resgate) { setAviso('Preencha nome e as três datas do período.'); return; }
    const dados = { nome: nome.trim(), inicio, fim_acumulo, limite_resgate };
    const r = id
      ? await supabase.from('gam_periodos').update(dados).eq('id', id)
      : await supabase.from('gam_periodos').insert(dados);
    if (r.error) { setAviso(traduzErro(r.error.message)); return; }
    setEditando(null);
    setAviso('Período salvo. As pendências sem período foram reprocessadas.');
    await carregar();
  }

  async function confirmarExclusao() {
    const p = excluir!;
    setExcluir(null);
    const r = await supabase.from('gam_periodos').delete().eq('id', p.id);
    if (r.error) setAviso(traduzErro(r.error.message));
    await carregar();
  }

  async function reprocessar() {
    setReprocessando(true);
    const { data, error } = await supabase.rpc('gam_reprocessar_pendentes');
    setAviso(error ? error.message : `${data ?? 0} pendência(s) resolvida(s).`);
    await carregar();
    setReprocessando(false);
  }

  if (carregando) {
    return <div className="flex items-center gap-2 text-body text-zinc-500"><Loader2 size={16} className="animate-spin" /> Carregando…</div>;
  }

  const pendentes = eventos.filter(e => e.situacao === 'pendente');

  return (
    <div className="flex flex-col gap-6">
      <Aviso texto={aviso} onFechar={() => setAviso('')} />

      {/* Pontuação */}
      <section className={`${cartao} p-4 flex flex-col gap-4`}>
        <header>
          <h2 className="text-heading font-semibold text-zinc-100">Pontuação</h2>
          <p className="text-body text-zinc-400">
            Cada etapa pontua uma vez por card, para o corretor do card, se ele já tinha ativado a conta no Programa de Parceiros.
            Os pontos entram igualmente no saldo de ranking e no de troca.
          </p>
        </header>

        <label className="flex flex-wrap items-center gap-3">
          <span className="w-48 text-body text-zinc-300">Lançamento do programa</span>
          <input type="date" className={campo} value={lancamento} disabled={!podeEditar} onChange={e => setLancamento(e.target.value)} />
          <span className="text-caption text-zinc-500">{lancamento ? 'Etapas alcançadas antes desta data não pontuam.' : 'Sem data: nada pontua ainda.'}</span>
        </label>

        <div className="flex flex-col gap-1">
          <label className="flex flex-wrap items-center gap-3">
            <span className="w-48 text-body text-zinc-300">Valor do ponto</span>
            <span className="text-body text-zinc-500">R$</span>
            <input
              type="number" min={0.01} step={0.01}
              className={`${campo} w-28 tabular-nums`}
              value={valorPonto} disabled={!podeEditar}
              onChange={e => setValorPonto(e.target.value)}
              aria-label="Valor do ponto em reais"
            />
            <span className="text-caption text-zinc-500">
              {(() => { const vp = Number(String(valorPonto).replace(',', '.')); return vp > 0 ? `R$ 1 = ${(1 / vp).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} pontos.` : ''; })()}
              {' '}Igual para todos os empreendimentos.
            </span>
          </label>
          {podeEditar && Math.abs(Number(String(valorPonto).replace(',', '.')) - valorPontoSalvo) > 0.00001 && (
            <p className="text-caption text-amber-300 sm:pl-[204px]">
              Ao salvar, os pontos de todos os prêmios são recalculados (custo ÷ valor do ponto). Resgates já pedidos e saldos dos corretores não mudam.
            </p>
          )}
        </div>

        <div className="flex flex-col gap-2">
          {etapas.map((et, i) => (
            <div key={et.etapa} className="flex flex-wrap items-center gap-3">
              <span className="w-48 text-body text-zinc-300">{ETAPA_LABEL[et.etapa]}</span>
              <input
                type="number" min={0} step={1}
                className={`${campo} w-28 tabular-nums`}
                value={et.pontos}
                disabled={!podeEditar}
                onChange={e => setEtapas(ls => ls.map((x, j) => (j === i ? { ...x, pontos: Math.max(0, Math.floor(Number(e.target.value) || 0)) } : x)))}
                aria-label={`Pontos de ${ETAPA_LABEL[et.etapa]}`}
              />
              <span className="text-body text-zinc-500">
                pontos
                {Number(valorPonto) > 0 && <span className="text-caption"> · {(et.pontos * Number(valorPonto)).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</span>}
              </span>
              <label className="inline-flex items-center gap-2 text-body text-zinc-300">
                <input
                  type="checkbox" className="h-4 w-4 accent-blue-600"
                  checked={et.ativa} disabled={!podeEditar}
                  onChange={e => setEtapas(ls => ls.map((x, j) => (j === i ? { ...x, ativa: e.target.checked } : x)))}
                />
                Pontua
              </label>
            </div>
          ))}
        </div>

        {podeEditar && (
          <div>
            <button type="button" className={botao} onClick={salvarConfig} disabled={salvandoConfig}>
              {salvandoConfig && <Loader2 size={14} className="animate-spin" />} Salvar pontuação
            </button>
          </div>
        )}
      </section>

      {/* Períodos */}
      <section className={`${cartao} p-4 flex flex-col gap-4`}>
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-heading font-semibold text-zinc-100">Períodos de resgate</h2>
            <p className="text-body text-zinc-400">Os pontos de troca acumulam no período e zeram depois do limite de resgate. Resgatar prêmios não muda a posição no ranking. Os rankings têm datas próprias, definidas pelo administrador, e podem cobrir mais de um período.</p>
          </div>
          {podeEditar && !editando && (
            <button type="button" className={botao} onClick={() => setEditando({ nome: '', inicio: '', fim_acumulo: '', limite_resgate: '' })}>
              <Plus size={14} /> Novo período
            </button>
          )}
        </header>

        {editando && (
          <form onSubmit={salvarPeriodo} className="flex flex-wrap items-end gap-3 rounded-xl border border-zinc-900 bg-[#0c0c0e] p-3">
            <label className="flex flex-col gap-1">
              <span className="text-caption text-zinc-500">Nome</span>
              <input className={`${campo} w-48`} value={editando.nome ?? ''} placeholder="Ex.: 1º trimestre 2027" onChange={e => setEditando(p => ({ ...p, nome: e.target.value }))} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-caption text-zinc-500">Início</span>
              <input type="date" className={campo} value={editando.inicio ?? ''} onChange={e => setEditando(p => ({ ...p, inicio: e.target.value }))} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-caption text-zinc-500">Fim do acúmulo</span>
              <input
                type="date" className={campo} value={editando.fim_acumulo ?? ''}
                onChange={e => {
                  const fim = e.target.value;
                  setEditando(p => ({ ...p, fim_acumulo: fim, limite_resgate: p?.limite_resgate || (fim ? somaDias(fim, diasResgate) : '') }));
                }}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-caption text-zinc-500">Limite de resgate</span>
              <input type="date" className={campo} value={editando.limite_resgate ?? ''} onChange={e => setEditando(p => ({ ...p, limite_resgate: e.target.value }))} />
            </label>
            <div className="flex gap-2">
              <button type="submit" className={botao}>Salvar</button>
              <button type="button" className="px-3 py-1.5 text-body text-zinc-400 hover:text-zinc-200" onClick={() => setEditando(null)}>Cancelar</button>
            </div>
          </form>
        )}

        {periodos.length === 0 ? (
          <p className="text-body text-zinc-500">Nenhum período cadastrado. Sem período, as etapas alcançadas ficam pendentes até haver um que cubra a data.</p>
        ) : (
          <table className="w-full text-body">
            <thead>
              <tr className="text-left text-caption font-medium text-zinc-500 border-b border-zinc-900">
                <th className="py-2 pr-4 font-medium">Período</th>
                <th className="py-2 pr-4 font-medium">Acúmulo</th>
                <th className="py-2 pr-4 font-medium">Resgate até</th>
                <th className="py-2 font-medium sr-only">Ações</th>
              </tr>
            </thead>
            <tbody>
              {periodos.map(p => (
                <tr key={p.id} className="border-b border-zinc-900 last:border-0 hover:bg-[#161619] transition-colors">
                  <td className="py-2 pr-4 text-zinc-100">{p.nome}</td>
                  <td className="py-2 pr-4 text-zinc-400 tabular-nums">{dataBr(p.inicio)} a {dataBr(p.fim_acumulo)}</td>
                  <td className="py-2 pr-4 text-zinc-400 tabular-nums">{dataBr(p.limite_resgate)}</td>
                  <td className="py-2 text-right whitespace-nowrap">
                    {podeEditar && (
                      <div className="inline-flex items-center gap-3">
                        <button type="button" className="text-zinc-400 hover:text-zinc-100" onClick={() => setEditando(p)}>Editar</button>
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
        )}
      </section>

      {/* Eventos */}
      <section className={`${cartao} p-4 flex flex-col gap-4`}>
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-heading font-semibold text-zinc-100">Etapas alcançadas</h2>
            <p className="text-body text-zinc-400">
              {pendentes.length
                ? <><span className="text-amber-400">{pendentes.length} pendente(s)</span>: corrija o card (corretor da lista do CV, cliente, empreendimento) ou cadastre o período. Ao corrigir, pontua com a data original.</>
                : 'Nenhuma pendência.'}
            </p>
          </div>
          {podeEditar && pendentes.length > 0 && (
            <button type="button" className={botao} onClick={reprocessar} disabled={reprocessando}>
              <RefreshCw size={14} className={reprocessando ? 'animate-spin' : ''} /> Reprocessar pendências
            </button>
          )}
        </header>

        {eventos.length === 0 ? (
          <p className="text-body text-zinc-500">Nenhuma etapa alcançada ainda.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-body">
              <thead>
                <tr className="text-left text-caption font-medium text-zinc-500 border-b border-zinc-900">
                  <th className="py-2 pr-4 font-medium">Quando</th>
                  <th className="py-2 pr-4 font-medium">Card</th>
                  <th className="py-2 pr-4 font-medium">Etapa</th>
                  <th className="py-2 pr-4 font-medium">Corretor</th>
                  <th className="py-2 pr-4 font-medium">Situação</th>
                </tr>
              </thead>
              <tbody>
                {[...pendentes, ...eventos.filter(e => e.situacao !== 'pendente')].map(e => (
                  <tr key={e.id} className="border-b border-zinc-900 last:border-0 hover:bg-[#161619] transition-colors align-top">
                    <td className="py-2 pr-4 text-zinc-400 tabular-nums whitespace-nowrap">{dataHoraBr(e.alcancada_em)}</td>
                    <td className="py-2 pr-4 text-zinc-300">{e.card ? `#${e.card.numero ?? ''} ${e.card.cliente ?? ''}` : 'Card excluído ou sem acesso'}</td>
                    <td className="py-2 pr-4 text-zinc-300 whitespace-nowrap">{ETAPA_LABEL[e.etapa]}</td>
                    <td className="py-2 pr-4 text-zinc-300">{e.corretor_texto ?? <span className="text-zinc-500">Sem corretor</span>}</td>
                    <td className="py-2 pr-4">
                      <span className={SITUACAO_LABEL[e.situacao].cls}>{SITUACAO_LABEL[e.situacao].texto}</span>
                      {e.motivo && <span className="block text-caption text-zinc-500">{e.motivo}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmModal
        isOpen={!!excluir}
        title="Excluir período"
        message={excluir ? `Excluir "${excluir.nome}"? Só é possível se ainda não houver pontos lançados nele.` : ''}
        confirmText="Excluir"
        onConfirm={confirmarExclusao}
        onCancel={() => setExcluir(null)}
      />
    </div>
  );
}
