import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Briefcase, Cake, Check, CheckCircle2, ClipboardList, Gauge, Loader2, MessageCircle, Pencil, Plus, Tag, UserRound, type LucideIcon } from 'lucide-react';
import { AREA_TEXTO, BOTAO, BOTAO_PRIMARIO, CAIXA, CAMPO, FOCO } from './kit';
import { dataBr, hojeBrasilia, type ClienteLinha } from '../../lib/sucessoCliente';
import { CHAVE_SC, carregarPerfil, salvarPerfil, type PerfilCliente } from '../../lib/sucessoClienteApi';
import { CHAVE_PESQUISAS, carregarConvitesPessoa } from '../../lib/scPesquisaApi';
import { ROTULO_ESCALA, indicadoresCliente } from '../../lib/scTratativa';
import { rotuloFaixa } from '../../lib/scSaude';
import type { Sentimento } from '../../lib/scPesquisa';
import { useTratativasSc } from './dados';
import { useSaudeClientes } from './saude';
import { AURORA, COR_FAIXA, COR_SENTIMENTO, veu } from './cores';
import { ReguaSaude } from './SeloSaude';

// Topo da ficha do cliente (2026-12-13): os indicadores do cliente numa faixa só
// e, abaixo, o perfil que ajuda o relacionamento (como prefere ser chamado,
// profissão, nascimento, interesses, observações). O detalhe da saúde, os planos
// de ação e a linha do tempo seguem no Resumo.

const decimal = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });

const ROTULO_SENT: Record<Sentimento, { nps: string; outro: string }> = {
  positivo: { nps: 'Promotor', outro: 'Positiva' },
  neutro: { nps: 'Neutro', outro: 'Neutra' },
  negativo: { nps: 'Detrator', outro: 'Negativa' },
};

const SELO = 'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-caption whitespace-nowrap';
const SELO_NEUTRO = `${SELO} border-dashed border-zinc-700 text-zinc-400`;
/** Selo na cor dada (véu + contorno + texto na cor). */
const SeloCor = ({ cor, children }: { cor: string; children: React.ReactNode }) => (
  <span className={SELO} style={{ ...veu(cor), color: cor }}>{children}</span>
);

export function IndicadoresCliente({ cliente }: { cliente: ClienteLinha }) {
  const id = cliente.pessoa.idpessoa_cv;
  const convites = useQuery({ queryKey: [...CHAVE_PESQUISAS, 'cliente', id], queryFn: () => carregarConvitesPessoa(id) });
  const tratativas = useTratativasSc();
  const saude = useSaudeClientes()?.get(id);
  const ind = useMemo(() => indicadoresCliente(convites.data ?? []), [convites.data]);
  const doCliente = (tratativas.data ?? []).filter(t => t.idpessoa_cv === id);
  const pendentes = doCliente.filter(t => t.status !== 'resolvida').length;
  const nota = saude && saude.faixa !== 'sem_dados' ? saude.nota : null;
  const semPesquisa = saude?.fatores.find(f => f.id === 'satisfacao')?.nota == null;
  const dicaSaude = !saude ? undefined
    : saude.critico ?? (saude.faixa === 'sem_dados'
      ? (semPesquisa ? 'Falta uma pesquisa respondida' : 'Faltam dados para a nota')
      : saude.principais[0] ? `Pesa mais: ${saude.principais[0].label.toLowerCase()}` : undefined);

  return (
    <section aria-label="Indicadores do cliente" className="grid grid-cols-1 sm:grid-cols-3 gap-3">
      <Bloco icone={Activity} titulo="Saúde"
        valor={nota != null ? <>{nota}<span className="ml-1 text-caption font-normal text-zinc-500">/100</span></> : '—'}
        selo={!saude ? <span className={SELO_NEUTRO}>Calculando…</span>
          : saude.faixa === 'sem_dados' ? <span className={SELO_NEUTRO}>Sem dados</span>
          : <SeloCor cor={COR_FAIXA[saude.faixa]}>{rotuloFaixa(saude.faixa)}</SeloCor>}
        nota={dicaSaude}>
        {saude && nota != null && <ReguaSaude nota={nota} faixa={saude.faixa} />}
      </Bloco>
      <Bloco icone={MessageCircle} titulo="Pesquisas respondidas" valor={ind.recebidas ? `${ind.respondidas} de ${ind.recebidas}` : '—'}
        selo={ind.taxa != null ? <span className={SELO_NEUTRO}>{ind.taxa}% de resposta</span> : undefined}
        nota={ind.recebidas ? undefined : 'Nenhuma recebida'} />
      {ind.porIndicador.map(i => (
        <Bloco key={i.indicador} icone={Gauge} titulo={`${ROTULO_ESCALA[i.indicador]} · última nota`} valor={String(i.ultima)}
          selo={<SeloCor cor={COR_SENTIMENTO[i.ultimaSentimento]}>{ROTULO_SENT[i.ultimaSentimento][i.indicador === 'nps' ? 'nps' : 'outro']}</SeloCor>}
          nota={i.qtd > 1 ? `média ${decimal(i.media)} em ${i.qtd} respostas` : '1 resposta'} />
      ))}
      <Bloco icone={ClipboardList} titulo="Tratativas" valor={String(pendentes)}
        selo={pendentes
          ? <SeloCor cor={AURORA.prazo}>{pendentes === 1 ? '1 pendente' : `${pendentes} pendentes`}</SeloCor>
          : <SeloCor cor={COR_SENTIMENTO.positivo}><Check size={12} aria-hidden /> Nada pendente</SeloCor>}
        nota={`${doCliente.length} no total`} />
    </section>
  );
}

function Bloco({ icone: Icone, titulo, valor, selo, nota, children }: {
  icone: LucideIcon; titulo: string; valor: React.ReactNode; selo?: React.ReactNode; nota?: string; children?: React.ReactNode;
}) {
  return (
    <div className={`${CAIXA} p-4 flex flex-col gap-2 min-w-0`}>
      <span className="flex items-center gap-2 min-w-0 text-body text-zinc-300">
        <span aria-hidden className="size-7 shrink-0 inline-flex items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400">
          <Icone size={14} />
        </span>
        <span className="truncate" title={titulo}>{titulo}</span>
      </span>
      <span className="text-title font-semibold tabular-nums text-zinc-50">{valor}</span>
      {children}
      {(selo || nota) && (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
          {selo}
          {nota && <span className="text-caption text-zinc-500 truncate" title={nota}>{nota}</span>}
        </span>
      )}
    </div>
  );
}

/** Idade e, se estiver perto, quantos dias faltam para o aniversário. */
function sobreNascimento(data: string, hoje: string): string | null {
  const [a, m, d] = data.split('-').map(Number);
  const [ha, hm, hd] = hoje.split('-').map(Number);
  if (!a || !m || !d) return null;
  const idade = ha - a - (hm < m || (hm === m && hd < d) ? 1 : 0);
  if (idade < 0 || idade > 130) return null;
  const base = Date.UTC(ha, hm - 1, hd);
  let prox = Date.UTC(ha, m - 1, d);
  if (prox < base) prox = Date.UTC(ha + 1, m - 1, d);
  const faltam = Math.round((prox - base) / 86_400_000);
  const aniversario = faltam === 0 ? ' · aniversário hoje' : faltam <= 30 ? ` · aniversário em ${faltam} ${faltam === 1 ? 'dia' : 'dias'}` : '';
  return `${idade} anos${aniversario}`;
}

const VAZIO: PerfilCliente = { como_chamar: null, profissao: null, data_nascimento: null, interesses: null, observacoes: null };

export function PerfilClienteForm({ cliente, podeEditar }: { cliente: ClienteLinha; podeEditar: boolean }) {
  const id = cliente.pessoa.idpessoa_cv;
  const qc = useQueryClient();
  const chave = [...CHAVE_SC, 'perfil', id];
  const perfil = useQuery({ queryKey: chave, queryFn: () => carregarPerfil(id), retry: false });
  const [f, setF] = useState<PerfilCliente>(VAZIO);
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  // Mostra o resumo; os campos só aparecem ao clicar em Editar.
  const [editando, setEditando] = useState(false);
  useEffect(() => { if (perfil.data && !editando) setF(perfil.data); }, [perfil.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const atual = perfil.data ?? VAZIO;
  const norm = (v: string | null) => (v ?? '').trim();
  const mudou = (Object.keys(VAZIO) as (keyof PerfilCliente)[]).some(k => norm(f[k]) !== norm(atual[k]));
  const set = (k: keyof PerfilCliente) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { setF(x => ({ ...x, [k]: e.target.value })); setMsg(null); };
  const hoje = hojeBrasilia();
  const nascimento = f.data_nascimento ? sobreNascimento(f.data_nascimento, hoje) : null;

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setSalvando(true);
    setMsg(null);
    try {
      await salvarPerfil(id, f);
      await qc.invalidateQueries({ queryKey: chave });
      await qc.invalidateQueries({ queryKey: [...CHAVE_SC, 'alteracoes', id] });
      setMsg({ ok: true, texto: 'Perfil salvo.' });
      setEditando(false);
    } catch (err) {
      setMsg({ ok: false, texto: (err as Error).message });
    }
    setSalvando(false);
  }

  if (perfil.error) {
    const semColunas = /column|coluna|does not exist/i.test((perfil.error as Error).message);
    return (
      <p className={`${CAIXA} px-3 py-2 text-caption text-zinc-400`}>
        {semColunas ? 'O perfil do cliente (profissão, nascimento…) fica disponível depois que a atualização do banco for aplicada.'
          : `Não foi possível carregar o perfil: ${(perfil.error as Error).message}`}
      </p>
    );
  }

  const rotulo = 'text-caption text-zinc-400';

  if (!editando) {
    const interesses = (atual.interesses ?? '').split(/[,;\n]/).map(x => x.trim()).filter(Boolean);
    const nascAtual = atual.data_nascimento ? sobreNascimento(atual.data_nascimento, hoje) : null;
    const fatos = [
      { icone: UserRound, rotulo: 'Prefere ser chamado', valor: norm(atual.como_chamar), extra: '' },
      { icone: Briefcase, rotulo: 'Profissão', valor: norm(atual.profissao), extra: '' },
      { icone: Cake, rotulo: 'Nascimento', valor: atual.data_nascimento ? dataBr(atual.data_nascimento) : '', extra: nascAtual ?? '' },
    ];
    const vazio = !fatos.some(f => f.valor) && !interesses.length && !norm(atual.observacoes);
    const editar = () => { setF(atual); setMsg(null); setEditando(true); };
    return (
      <section aria-label="Perfil do cliente" className={`${CAIXA} p-4 flex flex-col gap-4`}>
        <div className="flex items-center gap-3">
          <h3 className="text-heading font-semibold text-zinc-200">Perfil do cliente</h3>
          {msg?.ok && (
            <span role="status" className="inline-flex items-center gap-1 text-caption text-emerald-300">
              <CheckCircle2 size={14} aria-hidden /> {msg.texto.replace(/\.$/, '')}
            </span>
          )}
          {podeEditar && !perfil.isLoading && (
            <button type="button" className={`${BOTAO} ml-auto`} onClick={editar}>
              <Pencil size={14} aria-hidden /> {vazio ? 'Preencher perfil' : 'Editar'}
            </button>
          )}
        </div>
        {perfil.isLoading ? (
          <div aria-hidden className="h-12 rounded-lg bg-zinc-900/40 animate-pulse" />
        ) : vazio ? (
          <p className="text-body text-zinc-500">Nada registrado ainda. Como prefere ser chamado, profissão, aniversário e interesses ajudam a puxar conversa.</p>
        ) : (
          <>
            <dl className="grid gap-3 sm:grid-cols-3">
              {fatos.map(({ icone: Icone, rotulo: r, valor, extra }) => (
                <div key={r} className="flex items-center gap-3 min-w-0">
                  <span aria-hidden className="size-9 shrink-0 inline-flex items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400">
                    <Icone size={16} />
                  </span>
                  <div className="min-w-0">
                    <dt className="text-caption text-zinc-500">{r}</dt>
                    <dd className={`text-body truncate ${valor ? 'font-semibold text-zinc-50' : 'text-zinc-600'}`} title={valor ? `${valor}${extra ? ` · ${extra}` : ''}` : undefined}>
                      {valor || 'Não informado'}
                      {valor && extra && <span className="font-normal text-zinc-400"> · {extra}</span>}
                    </dd>
                  </div>
                </div>
              ))}
            </dl>
            {(interesses.length > 0 || podeEditar) && (
              <div className="flex flex-col gap-2">
                <span className="text-caption text-zinc-500">Interesses</span>
                <ul className="flex flex-wrap gap-2">
                  {interesses.map(i => (
                    <li key={i} className="inline-flex items-center gap-1.5 rounded-full border border-teal-400/30 bg-teal-400/10 px-3 py-1 text-caption font-medium text-teal-200">
                      <Tag size={12} aria-hidden /> {i}
                    </li>
                  ))}
                  {podeEditar && (
                    <li>
                      <button type="button" onClick={editar}
                        className={`inline-flex items-center gap-1.5 rounded-full border border-dashed border-zinc-700 px-3 py-1 text-caption text-zinc-400 hover:text-zinc-100 hover:border-zinc-500 transition-colors ${FOCO}`}>
                        <Plus size={12} aria-hidden /> Adicionar
                      </button>
                    </li>
                  )}
                </ul>
              </div>
            )}
            {norm(atual.observacoes) && (
              <div className="flex flex-col gap-1 border-l-2 border-zinc-700 pl-3">
                <span className="text-caption text-zinc-500">Antes de falar com o cliente</span>
                <p className="text-body text-zinc-300 whitespace-pre-line">{atual.observacoes}</p>
              </div>
            )}
          </>
        )}
      </section>
    );
  }

  return (
    <form onSubmit={salvar} aria-label="Perfil do cliente" className={`${CAIXA} p-4 flex flex-col gap-3`}>
      <h3 className="text-heading font-semibold text-zinc-200">Editar perfil do cliente</h3>
      <fieldset disabled={!podeEditar || perfil.isLoading} className="m-0 p-0 border-0 min-w-0 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <label className="flex flex-col gap-1">
          <span className={rotulo}>Como prefere ser chamado</span>
          <input className={CAMPO} maxLength={80} value={f.como_chamar ?? ''} onChange={set('como_chamar')} placeholder="Ex.: Dr. Paulo, Ju" />
        </label>
        <label className="flex flex-col gap-1">
          <span className={rotulo}>Profissão</span>
          <input className={CAMPO} maxLength={120} value={f.profissao ?? ''} onChange={set('profissao')} placeholder="Ex.: médica, engenheiro" />
        </label>
        <label className="flex flex-col gap-1">
          <span className={rotulo}>Data de nascimento</span>
          <input type="date" className={CAMPO} max={hoje} min="1900-01-01" value={f.data_nascimento ?? ''} onChange={set('data_nascimento')} />
          {nascimento && <span className="text-caption text-zinc-500">{nascimento}</span>}
        </label>
        <label className="flex flex-col gap-1 sm:col-span-2 xl:col-span-3">
          <span className={rotulo}>Interesses</span>
          <input className={CAMPO} maxLength={500} value={f.interesses ?? ''} onChange={set('interesses')}
            placeholder="Ex.: pet (golden), corrida, viaja muito, filhos pequenos" />
        </label>
        <label className="flex flex-col gap-1 sm:col-span-2 xl:col-span-3">
          <span className={rotulo}>Observações</span>
          <textarea className={`${AREA_TEXTO} min-h-[64px]`} maxLength={2000} rows={2} value={f.observacoes ?? ''} onChange={set('observacoes')}
            placeholder="O que vale saber antes de falar com o cliente" />
        </label>
      </fieldset>
      {podeEditar && (
        <div className="flex items-center gap-3">
          <button type="submit" className={BOTAO_PRIMARIO} disabled={!mudou || salvando}>
            {salvando && <Loader2 size={14} className="animate-spin" aria-hidden />} Salvar perfil
          </button>
          <button type="button" className={BOTAO} disabled={salvando} onClick={() => { setF(atual); setMsg(null); setEditando(false); }}>Cancelar</button>
          {msg && <span role={msg.ok ? 'status' : 'alert'} className={`text-caption ${msg.ok ? 'text-emerald-300' : 'text-red-300'}`}>{msg.texto}</span>}
        </div>
      )}
    </form>
  );
}
