import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowLeft, ArrowUp, Copy, ExternalLink, Link2, Loader2, Mail, Monitor, Plus, Power, Smartphone, Trash2, X } from 'lucide-react';
import { AREA_TEXTO, BOTAO, BOTAO_PRIMARIO, CAIXA, CAMPO, CARTAO, FOCO, LINK, Lista } from '../gamificacao/ui';
import ControleSegmentado from '../ControleSegmentado';
import PesquisaLp from '../pesquisa/PesquisaLp';
import {
  CANAIS, COR_PADRAO, DIAS_LEMBRETE, DIAS_VALIDADE, ESCALAS, GATILHOS, LIMITE_PERGUNTAS, TIPOS_NOVOS, TIPOS_PERGUNTA,
  aplicarVariaveis, descricaoGatilho, ehEscala, emailCompleto, emailValido, inserirAntesDoMotivo, moverPergunta, novaPergunta, validarConteudo,
  type AcaoPromotor, type ConteudoPesquisa, type MensagensEmail, type Pergunta, type TipoAcao, type VisualPesquisa,
} from '../../lib/scPesquisa';
import {
  CHAVE_PESQUISAS, apagarTestes, ativarPesquisa, carregarTestes, enviarEmailTeste, gerarLinkTeste, salvarPesquisa,
  type ConfigPesquisa, type PesquisaSc, type RespostaSc, type VersaoSc,
} from '../../lib/scPesquisaApi';
import { pesquisaUrl } from '../../lib/scPesquisaPublica';
import type { EmpreendimentoLinha } from '../../lib/sucessoClienteApi';
import { SeloAtiva } from './SeloFase';
import { LP_EMPRESA } from '../../lib/lpCorretorEmpresa';

// Editor de uma pesquisa (fases 2 e 3): perguntas, aparência, ação para
// promotores, textos do e-mail e regras de envio à esquerda; prévia ao vivo da página do cliente à direita.
// Salvar edita a versão atual enquanto ela não tiver resposta de cliente; depois
// disso, cria a versão seguinte (o banco decide, sc_salvar_pesquisa).

type Secao = 'perguntas' | 'aparencia' | 'promotores' | 'email' | 'envio' | 'testes';

const SECOES: { id: Secao; label: string }[] = [
  { id: 'perguntas', label: 'Perguntas' },
  { id: 'aparencia', label: 'Aparência' },
  { id: 'promotores', label: 'Nota alta' },
  { id: 'email', label: 'E-mail' },
  { id: 'envio', label: 'Envio' },
  { id: 'testes', label: 'Testes e versões' },
];

const ACOES: { value: TipoAcao; label: string }[] = [
  { value: 'nenhuma', label: 'Nada (só o agradecimento)' },
  { value: 'indicacao', label: 'Pedir indicação' },
  { value: 'depoimento', label: 'Pedir depoimento' },
  { value: 'link', label: 'Botão com link (ex.: avaliação no Google)' },
];

const ICONE = `size-7 inline-flex items-center justify-center rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-[#1f1f23] disabled:opacity-30 disabled:pointer-events-none transition-colors ${FOCO}`;

const configDe = (p: PesquisaSc): ConfigPesquisa => ({
  nome: p.nome, prazo_dias: p.prazo_dias, empreendimentos: p.empreendimentos, canal: p.canal,
});
const conteudoDe = (v: VersaoSc): ConteudoPesquisa => ({
  perguntas: v.perguntas, visual: v.visual ?? {}, acao_promotor: v.acao_promotor ?? { tipo: 'nenhuma' }, mensagens: v.mensagens ?? {},
});

/** Comparação sem ligar para ordem de chaves nem para campo vazio × ausente. */
function assinatura(v: unknown): string {
  return JSON.stringify(v, (_, x) => {
    if (x === '' || x === undefined) return undefined;
    if (x && typeof x === 'object' && !Array.isArray(x)) {
      return Object.fromEntries(Object.keys(x).sort().map(k => [k, (x as Record<string, unknown>)[k]]));
    }
    return x;
  });
}

const dataHora = (ts: string | null | undefined) =>
  ts ? new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

export default function PesquisaEditor({ pesquisa, podeEditar, empreendimentos, onVoltar }: {
  pesquisa: PesquisaSc;
  podeEditar: boolean;
  empreendimentos: EmpreendimentoLinha[];
  onVoltar: () => void;
}) {
  const qc = useQueryClient();
  const [secao, setSecao] = useState<Secao>('perguntas');
  const [config, setConfig] = useState<ConfigPesquisa>(() => configDe(pesquisa));
  const [conteudo, setConteudo] = useState<ConteudoPesquisa>(() => conteudoDe(pesquisa.versao));
  const [largura, setLargura] = useState<'celular' | 'computador'>('celular');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');

  // Depois de salvar (ou de outra pessoa salvar), o rascunho volta a ser o gravado.
  const marca = `${pesquisa.updated_at}|${pesquisa.versao.id}|${pesquisa.versao.editada_em ?? ''}`;
  useEffect(() => {
    setConfig(configDe(pesquisa));
    setConteudo(conteudoDe(pesquisa.versao));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marca]);

  const sujo = assinatura(config) !== assinatura(configDe(pesquisa)) || assinatura(conteudo) !== assinatura(conteudoDe(pesquisa.versao));

  const setPerguntas = (perguntas: Pergunta[]) => { setConteudo(c => ({ ...c, perguntas })); setAviso(''); };
  const setVisual = (v: Partial<VisualPesquisa>) => { setConteudo(c => ({ ...c, visual: { ...c.visual, ...v } })); setAviso(''); };
  const setAcao = (a: Partial<AcaoPromotor>) => { setConteudo(c => ({ ...c, acao_promotor: { ...c.acao_promotor, ...a } })); setAviso(''); };
  const setMensagens = (m: Partial<MensagensEmail>) => { setConteudo(c => ({ ...c, mensagens: { ...c.mensagens, ...m } })); setAviso(''); };
  const [ativando, setAtivando] = useState(false);

  async function alternarAtiva() {
    if (!pesquisa.ativa) {
      if (sujo) { setErro('Salve as alterações antes de ativar.'); return; }
      if (!emailCompleto(pesquisa.versao.mensagens)) { setErro('Escreva o assunto e o texto do e-mail (parte E-mail) antes de ativar.'); return; }
      const msg = pesquisa.gatilho === 'manual'
        ? 'Ativar esta pesquisa? Ela passa a aceitar convites manuais, pelo perfil do cliente.'
        : 'Ativar esta pesquisa? A partir de hoje, os clientes que atenderem às condições entram na lista de envio; nada anterior a hoje é enviado. Enquanto a aba Envios estiver em simulação, nenhum e-mail sai.';
      if (!window.confirm(msg)) return;
    } else if (!window.confirm('Desativar esta pesquisa? Os envios automáticos ainda na fila são cancelados.')) {
      return;
    }
    setErro('');
    setAtivando(true);
    try {
      await ativarPesquisa(pesquisa.id, !pesquisa.ativa);
      setAviso(pesquisa.ativa ? 'Pesquisa desativada.' : 'Pesquisa ativada.');
      await qc.invalidateQueries({ queryKey: CHAVE_PESQUISAS });
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setAtivando(false);
    }
  }

  async function salvar() {
    const problema = validarConteudo(conteudo, pesquisa.escalas)
      ?? (!config.nome.trim() ? 'Dê um nome à pesquisa.' : null)
      ?? (config.empreendimentos && !config.empreendimentos.length ? 'Escolha pelo menos um empreendimento, ou "Todos".' : null);
    if (problema) { setErro(problema); return; }
    setErro('');
    setSalvando(true);
    try {
      const r = await salvarPesquisa(pesquisa.id, config, conteudo);
      setAviso(r.nova
        ? `Versão ${r.numero} criada: a anterior já tinha respostas de clientes e ficou guardada como estava.`
        : `Salvo na versão ${r.numero}.`);
      await qc.invalidateQueries({ queryKey: CHAVE_PESQUISAS });
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  function descartar() {
    setConfig(configDe(pesquisa));
    setConteudo(conteudoDe(pesquisa.versao));
    setErro('');
  }

  function voltar() {
    if (sujo && !window.confirm('Sair sem salvar as alterações?')) return;
    onVoltar();
  }

  const empPrevia = (config.empreendimentos?.length
    ? empreendimentos.find(e => e.idempreendimento_cv === config.empreendimentos![0])?.nome
    : empreendimentos[0]?.nome) ?? 'Residencial Exemplo';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={voltar} className={LINK}><ArrowLeft size={16} aria-hidden /> Pesquisas</button>
        <span className="text-zinc-700" aria-hidden>/</span>
        <h2 className="text-heading font-semibold text-zinc-100">{pesquisa.nome}</h2>
        <SeloAtiva ativa={pesquisa.ativa} />
        <span className="text-caption text-zinc-500">
          Versão {pesquisa.versao.numero} · {pesquisa.versao.editada_em ? `editada em ${dataHora(pesquisa.versao.editada_em)}` : `criada em ${dataHora(pesquisa.versao.criada_em)}`}
        </span>
        {podeEditar && (
          <div className="ml-auto flex items-center gap-2">
            {sujo && <span className="text-caption text-amber-300">Alterações não salvas</span>}
            <button type="button" onClick={alternarAtiva} disabled={ativando || salvando} className={BOTAO}>
              {ativando ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Power size={14} aria-hidden />}
              {pesquisa.ativa ? 'Desativar' : 'Ativar'}
            </button>
            <button type="button" onClick={descartar} disabled={!sujo || salvando} className={BOTAO}>Descartar</button>
            <button type="button" onClick={salvar} disabled={!sujo || salvando} className={BOTAO_PRIMARIO}>
              {salvando && <Loader2 size={14} className="animate-spin" aria-hidden />} Salvar
            </button>
          </div>
        )}
      </div>
      {erro && <p className="text-body text-red-300" role="alert">{erro}</p>}
      {aviso && !erro && <p className="text-body text-emerald-300" role="status">{aviso}</p>}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start">
        <div className="flex flex-col gap-4 min-w-0">
          <div className="overflow-x-auto no-scrollbar">
            <ControleSegmentado<Secao> opcoes={SECOES} valor={secao} onChange={setSecao} ariaLabel="Partes da pesquisa" />
          </div>
          <fieldset disabled={!podeEditar} className="m-0 p-0 border-0 min-w-0">
            {secao === 'perguntas' && <EditorPerguntas perguntas={conteudo.perguntas} onChange={setPerguntas} />}
            {secao === 'aparencia' && <EditorAparencia visual={conteudo.visual} onChange={setVisual} />}
            {secao === 'promotores' && <EditorPromotores acao={conteudo.acao_promotor} onChange={setAcao} />}
            {secao === 'email' && <EditorEmail mensagens={conteudo.mensagens} onChange={setMensagens} />}
            {secao === 'envio' && (
              <EditorEnvio pesquisa={pesquisa} config={config} onChange={c => { setConfig(x => ({ ...x, ...c })); setAviso(''); }} empreendimentos={empreendimentos} />
            )}
          </fieldset>
          {secao === 'testes' && (
            <TestesEVersoes pesquisa={pesquisa} podeEditar={podeEditar} sujo={sujo}
              onCarregarVersao={v => { setConteudo(conteudoDe(v)); setSecao('perguntas'); setAviso(`Versão ${v.numero} carregada no editor. Salve para usá-la.`); }} />
          )}
        </div>

        <section aria-label="Prévia da página do cliente" className="xl:sticky xl:top-0 flex flex-col gap-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-body font-medium text-zinc-300">Prévia</h3>
            <ControleSegmentado<'celular' | 'computador'>
              opcoes={[{ id: 'celular', label: 'Celular' }, { id: 'computador', label: 'Computador' }]}
              valor={largura} onChange={setLargura} ariaLabel="Largura da prévia" />
          </div>
          <div className="rounded-2xl border border-zinc-900 bg-[#0c0c0e] p-2 overflow-hidden">
            <div className={`mx-auto h-[min(780px,calc(100dvh-220px))] min-h-[480px] overflow-y-auto rounded-xl bg-[#F5F5F5] ${largura === 'celular' ? 'max-w-[390px]' : ''}`}>
              {secao === 'email'
                ? <PreviaEmail mensagens={conteudo.mensagens} cor={conteudo.visual.cor} vars={{ nome: 'Maria', empreendimento: empPrevia, unidade: 'Bloco A · 101' }} />
                : (
                  <PesquisaLp
                    dados={{ nome: 'Maria', empreendimento: empPrevia, unidade: 'Bloco A · 101', ...conteudo }}
                    indicador={pesquisa.indicador}
                    aviso="Prévia: nada do que for respondido aqui é gravado."
                  />
                )}
            </div>
          </div>
          <p className="text-caption text-zinc-500 flex items-center gap-1.5">
            {largura === 'celular' ? <Smartphone size={14} aria-hidden /> : <Monitor size={14} aria-hidden />}
            Na prévia, o cliente se chama Maria e a unidade é Bloco A · 101.
          </p>
        </section>
      </div>
    </div>
  );
}

// ── Perguntas ─────────────────────────────────────────────────────────────────

function EditorPerguntas({ perguntas, onChange }: { perguntas: Pergunta[]; onChange: (p: Pergunta[]) => void }) {
  const alterar = (id: string, mud: Partial<Pergunta>) => onChange(perguntas.map(p => (p.id === id ? { ...p, ...mud } : p)));

  return (
    <div className="flex flex-col gap-3">
      <p className="text-caption text-zinc-500">
        Use {'{nome}'}, {'{empreendimento}'} e {'{unidade}'} nos textos. As perguntas de nota e a do motivo são fixas: dá para mudar o texto, não
        para tirar.
      </p>
      {perguntas.map((p, i) => {
        const motivo = p.id === 'motivo';
        return (
          <div key={p.id} className={`${CAIXA} p-3 flex flex-col gap-2`}>
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-caption text-zinc-500 tabular-nums w-5">{i + 1}</span>
              <span className="text-caption text-zinc-400 truncate">{TIPOS_PERGUNTA[p.tipo]}{motivo ? ' · motivo da nota' : ''}</span>
              <div className="ml-auto flex items-center gap-0.5 shrink-0">
                <button type="button" className={ICONE} aria-label="Subir" title="Subir"
                  disabled={motivo || i === 0} onClick={() => onChange(moverPergunta(perguntas, p.id, -1))}><ArrowUp size={14} /></button>
                <button type="button" className={ICONE} aria-label="Descer" title="Descer"
                  disabled={motivo || perguntas[i + 1]?.id === 'motivo' || i === perguntas.length - 1}
                  onClick={() => onChange(moverPergunta(perguntas, p.id, 1))}><ArrowDown size={14} /></button>
                <button type="button" className={ICONE} aria-label="Remover pergunta" title={p.fixa ? 'Pergunta fixa' : 'Remover'}
                  disabled={!!p.fixa} onClick={() => onChange(perguntas.filter(x => x.id !== p.id))}><Trash2 size={14} /></button>
              </div>
            </div>
            <textarea className={`${AREA_TEXTO} w-full resize-y`} rows={2} maxLength={300} value={p.titulo}
              aria-label={`Texto da pergunta ${i + 1}`} placeholder="Escreva a pergunta"
              onChange={e => alterar(p.id, { titulo: e.target.value })} />

            {ehEscala(p.tipo) && (
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="flex flex-col gap-1">
                  <span className="text-caption text-zinc-500">Rótulo da nota {ESCALAS[p.tipo].min}</span>
                  <input className={CAMPO} maxLength={40} value={p.rotulo_min ?? ''} placeholder={ESCALAS[p.tipo].rotuloMin}
                    onChange={e => alterar(p.id, { rotulo_min: e.target.value })} />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-caption text-zinc-500">Rótulo da nota {ESCALAS[p.tipo].max}</span>
                  <input className={CAMPO} maxLength={40} value={p.rotulo_max ?? ''} placeholder={ESCALAS[p.tipo].rotuloMax}
                    onChange={e => alterar(p.id, { rotulo_max: e.target.value })} />
                </label>
              </div>
            )}

            {(p.tipo === 'escolha' || p.tipo === 'multipla') && (
              <div className="flex flex-col gap-1.5">
                {(p.opcoes ?? []).map((o, j) => (
                  <div key={j} className="flex items-center gap-1.5">
                    <input className={`${CAMPO} flex-1 min-w-0`} maxLength={120} value={o} aria-label={`Opção ${j + 1}`}
                      onChange={e => alterar(p.id, { opcoes: (p.opcoes ?? []).map((x, k) => (k === j ? e.target.value : x)) })} />
                    <button type="button" className={ICONE} aria-label={`Remover opção ${j + 1}`} disabled={(p.opcoes ?? []).length <= 2}
                      onClick={() => alterar(p.id, { opcoes: (p.opcoes ?? []).filter((_, k) => k !== j) })}><X size={14} /></button>
                  </div>
                ))}
                {(p.opcoes ?? []).length < 12 && (
                  <button type="button" className={`${LINK} self-start`}
                    onClick={() => alterar(p.id, { opcoes: [...(p.opcoes ?? []), `Opção ${(p.opcoes ?? []).length + 1}`] })}>
                    <Plus size={14} aria-hidden /> Opção
                  </button>
                )}
              </div>
            )}

            {!ehEscala(p.tipo) && (
              <label className="inline-flex items-center gap-2 text-body text-zinc-300 self-start cursor-pointer">
                <input type="checkbox" className="size-4 accent-blue-500" checked={!!p.obrigatoria}
                  onChange={e => alterar(p.id, { obrigatoria: e.target.checked })} />
                Obrigatória
              </label>
            )}
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-caption text-zinc-500">Acrescentar:</span>
        {TIPOS_NOVOS.map(t => (
          <button key={t} type="button" className={BOTAO} disabled={perguntas.length >= LIMITE_PERGUNTAS}
            onClick={() => onChange(inserirAntesDoMotivo(perguntas, novaPergunta(t, perguntas.map(p => p.id))))}>
            <Plus size={14} aria-hidden /> {TIPOS_PERGUNTA[t]}
          </button>
        ))}
      </div>
    </div>
  );
}

// ── Aparência ────────────────────────────────────────────────────────────────

function Campo({ rotulo, ajuda, children }: { rotulo: string; ajuda?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-body text-zinc-300">{rotulo}</span>
      {children}
      {ajuda && <span className="text-caption text-zinc-500">{ajuda}</span>}
    </label>
  );
}

function EditorAparencia({ visual, onChange }: { visual: VisualPesquisa; onChange: (v: Partial<VisualPesquisa>) => void }) {
  const cor = visual.cor || COR_PADRAO;
  return (
    <div className={`${CARTAO} p-4 flex flex-col gap-4`}>
      <header><h3 className="text-body font-medium text-zinc-200">Página do cliente</h3></header>
      <Campo rotulo="Título">
        <input className={CAMPO} maxLength={120} value={visual.titulo ?? ''} onChange={e => onChange({ titulo: e.target.value })} />
      </Campo>
      <Campo rotulo="Abertura" ajuda="Aparece abaixo do título. Use {nome}, {empreendimento} e {unidade}.">
        <textarea className={`${AREA_TEXTO} resize-y`} rows={3} maxLength={600} value={visual.introducao ?? ''}
          onChange={e => onChange({ introducao: e.target.value })} />
      </Campo>
      <Campo rotulo="Agradecimento" ajuda="Aparece depois que o cliente envia a resposta.">
        <textarea className={`${AREA_TEXTO} resize-y`} rows={3} maxLength={600} value={visual.agradecimento ?? ''}
          onChange={e => onChange({ agradecimento: e.target.value })} />
      </Campo>
      <div className="grid gap-4 sm:grid-cols-[auto_minmax(0,1fr)]">
        <Campo rotulo="Cor de destaque">
          <span className="flex items-center gap-2">
            <input type="color" value={/^#[0-9a-fA-F]{6}$/.test(cor) ? cor : COR_PADRAO} onChange={e => onChange({ cor: e.target.value })}
              className="h-8 w-10 rounded-md border border-zinc-800 bg-transparent cursor-pointer" aria-label="Escolher cor" />
            <input className={`${CAMPO} w-28 font-mono`} maxLength={7} value={visual.cor ?? ''} placeholder={COR_PADRAO}
              onChange={e => onChange({ cor: e.target.value })} aria-label="Cor em hexadecimal" />
          </span>
        </Campo>
        <Campo rotulo="Imagem de capa (opcional)" ajuda="Endereço https:// de uma imagem. Fica escurecida atrás do título.">
          <input className={CAMPO} value={visual.capa_url ?? ''} placeholder="https://" onChange={e => onChange({ capa_url: e.target.value })} />
        </Campo>
      </div>
    </div>
  );
}

// ── Ação para quem deu nota alta ─────────────────────────────────────────────

function EditorPromotores({ acao, onChange }: { acao: AcaoPromotor; onChange: (a: Partial<AcaoPromotor>) => void }) {
  return (
    <div className={`${CARTAO} p-4 flex flex-col gap-4`}>
      <header><h3 className="text-body font-medium text-zinc-200">Depois de uma nota alta</h3></header>
      <p className="text-caption text-zinc-500 -mt-1">
        Aparece logo após o envio, só para quem deu nota positiva: NPS 9 ou 10, CSAT 4 ou 5, CES de 5 a 7.
      </p>
      <Campo rotulo="O que pedir">
        <Lista valor={acao.tipo} onChange={v => onChange({ tipo: v })} opcoes={ACOES} ariaLabel="O que pedir" className="w-full max-w-[420px]" />
      </Campo>
      {acao.tipo !== 'nenhuma' && (
        <>
          <Campo rotulo="Título">
            <input className={CAMPO} maxLength={120} value={acao.titulo ?? ''} onChange={e => onChange({ titulo: e.target.value })} />
          </Campo>
          <Campo rotulo="Texto">
            <textarea className={`${AREA_TEXTO} resize-y`} rows={3} maxLength={600} value={acao.texto ?? ''} onChange={e => onChange({ texto: e.target.value })} />
          </Campo>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Texto do botão">
              <input className={CAMPO} maxLength={40} value={acao.botao ?? ''} onChange={e => onChange({ botao: e.target.value })} />
            </Campo>
            {acao.tipo === 'link' && (
              <Campo rotulo="Endereço do botão">
                <input className={CAMPO} value={acao.link ?? ''} placeholder="https://" onChange={e => onChange({ link: e.target.value })} />
              </Campo>
            )}
          </div>
          {acao.tipo === 'indicacao' && (
            <p className="text-caption text-zinc-500">O cliente pode indicar até 3 pessoas, com nome e celular ou e-mail.</p>
          )}
        </>
      )}
    </div>
  );
}

// ── E-mail ───────────────────────────────────────────────────────────────────

function EditorEmail({ mensagens, onChange }: { mensagens: MensagensEmail; onChange: (m: Partial<MensagensEmail>) => void }) {
  return (
    <div className={`${CARTAO} p-4 flex flex-col gap-4`}>
      <header><h3 className="text-body font-medium text-zinc-200">E-mail do convite</h3></header>
      <p className="text-caption text-zinc-500 -mt-1">
        Use {'{nome}'}, {'{empreendimento}'} e {'{unidade}'}. O link entra sozinho, como botão, com a validade e o link para deixar de receber.
        A cor do botão é a cor de destaque da Aparência.
      </p>
      <Campo rotulo="Assunto">
        <input className={CAMPO} maxLength={120} value={mensagens.assunto ?? ''} onChange={e => onChange({ assunto: e.target.value })} />
      </Campo>
      <Campo rotulo="Texto" ajuda="Deixe uma linha em branco para separar parágrafos.">
        <textarea className={`${AREA_TEXTO} resize-y`} rows={6} maxLength={2000} value={mensagens.texto ?? ''} onChange={e => onChange({ texto: e.target.value })} />
      </Campo>
      <Campo rotulo="Texto do botão">
        <input className={`${CAMPO} max-w-[280px]`} maxLength={40} value={mensagens.botao ?? ''} placeholder="Responder pesquisa"
          onChange={e => onChange({ botao: e.target.value })} />
      </Campo>
      <header className="pt-2 border-t border-zinc-900"><h3 className="text-body font-medium text-zinc-200">Lembrete ({DIAS_LEMBRETE} dias depois, se não respondeu)</h3></header>
      <Campo rotulo="Assunto do lembrete">
        <input className={CAMPO} maxLength={120} value={mensagens.lembrete_assunto ?? ''} onChange={e => onChange({ lembrete_assunto: e.target.value })} />
      </Campo>
      <Campo rotulo="Texto do lembrete">
        <textarea className={`${AREA_TEXTO} resize-y`} rows={4} maxLength={2000} value={mensagens.lembrete_texto ?? ''}
          onChange={e => onChange({ lembrete_texto: e.target.value })} />
      </Campo>
    </div>
  );
}

/** Prévia aproximada do e-mail (o HTML de verdade sai da edge function sc-enviar). */
function PreviaEmail({ mensagens, cor, vars }: { mensagens: MensagensEmail; cor?: string; vars: { nome: string; empreendimento: string; unidade: string } }) {
  const [tipo, setTipo] = useState<'convite' | 'lembrete'>('convite');
  const lembrete = tipo === 'lembrete';
  const assunto = aplicarVariaveis(lembrete ? mensagens.lembrete_assunto || `Lembrete: ${mensagens.assunto ?? ''}` : mensagens.assunto, vars);
  const texto = aplicarVariaveis(lembrete ? mensagens.lembrete_texto || mensagens.texto : mensagens.texto, vars);
  const destaque = cor && /^#[0-9a-fA-F]{6}$/.test(cor) ? cor : COR_PADRAO;
  const validade = new Date(Date.now() + DIAS_VALIDADE * 86_400_000).toLocaleDateString('pt-BR');
  return (
    <div className="lp-uchoa p-4 flex flex-col gap-3 font-[Arial,Helvetica,sans-serif] text-[#0A0A0A]">
      <div className="self-start">
        <ControleSegmentado<'convite' | 'lembrete'> opcoes={[{ id: 'convite', label: 'Convite' }, { id: 'lembrete', label: 'Lembrete' }]}
          valor={tipo} onChange={setTipo} ariaLabel="Qual e-mail" />
      </div>
      <p className="m-0 text-[13px] text-[#4B5563]">Assunto: <span className="text-[#0A0A0A] font-semibold">{assunto || '(sem assunto)'}</span></p>
      <div className="bg-white border border-[#E5E7EB]">
        <div className="p-6" style={{ borderBottom: `3px solid ${destaque}` }}>
          <img src={LP_EMPRESA.logoUrl} alt={LP_EMPRESA.nome} className="h-9 w-auto" />
        </div>
        <div className="px-6 pt-8 pb-2">
          {(texto || '(sem texto)').split(/\n{2,}/).map((p, i) => (
            <p key={i} className="m-0 mb-4 text-[16px] leading-relaxed whitespace-pre-line">{p}</p>
          ))}
        </div>
        <div className="px-6 pb-6">
          <span className="inline-block px-7 py-4 text-white text-[14px] font-bold tracking-[1px] uppercase" style={{ backgroundColor: destaque }}>
            {mensagens.botao?.trim() || 'Responder pesquisa'}
          </span>
          <p className="m-0 mt-4 text-[13px] text-[#4B5563]">O link vale até {validade} e aceita uma resposta.</p>
        </div>
        <div className="px-6 py-4 border-t border-[#E5E7EB] text-[12px] text-[#9CA3AF]">
          <p className="m-0">{LP_EMPRESA.nome}</p>
          <p className="m-0 mt-2">Não quer mais receber nossas pesquisas? <span className="underline">Clique aqui</span>.</p>
        </div>
      </div>
    </div>
  );
}

// ── Envio ────────────────────────────────────────────────────────────────────

function EditorEnvio({ pesquisa, config, onChange, empreendimentos }: {
  pesquisa: PesquisaSc; config: ConfigPesquisa; onChange: (c: Partial<ConfigPesquisa>) => void; empreendimentos: EmpreendimentoLinha[];
}) {
  const manual = pesquisa.gatilho === 'manual';
  const escolhidos = config.empreendimentos;
  return (
    <div className={`${CARTAO} p-4 flex flex-col gap-4`}>
      <header><h3 className="text-body font-medium text-zinc-200">Quando e para quem</h3></header>
      <Campo rotulo="Nome da pesquisa">
        <input className={CAMPO} maxLength={80} value={config.nome} onChange={e => onChange({ nome: e.target.value })} />
      </Campo>

      <div className="flex flex-col gap-1">
        <span className="text-body text-zinc-300">Gatilho: {GATILHOS[pesquisa.gatilho]}</span>
        <span className="text-caption text-zinc-500">{descricaoGatilho(pesquisa.gatilho, config.prazo_dias)}</span>
      </div>
      {!manual && (
        <Campo rotulo={pesquisa.gatilho === 'obra' ? 'Ciclo, em dias (30 a 365)' : 'Prazo, em dias'}>
          <input type="number" inputMode="numeric" className={`${CAMPO} w-28 tabular-nums`} min={pesquisa.gatilho === 'obra' ? 30 : 0} max={730}
            value={config.prazo_dias ?? ''} onChange={e => onChange({ prazo_dias: e.target.value === '' ? null : Math.trunc(Number(e.target.value)) })} />
        </Campo>
      )}

      {!manual && (
        <div className="flex flex-col gap-2">
          <span className="text-body text-zinc-300">Empreendimentos</span>
          <ControleSegmentado<'todos' | 'escolher'>
            opcoes={[{ id: 'todos', label: 'Todos' }, { id: 'escolher', label: 'Escolher' }]}
            valor={escolhidos ? 'escolher' : 'todos'}
            onChange={v => onChange({ empreendimentos: v === 'todos' ? null : (escolhidos ?? []) })}
            ariaLabel="Empreendimentos" />
          {escolhidos && (
            <div className={`${CAIXA} p-2 flex flex-col max-h-[220px] overflow-y-auto`}>
              {empreendimentos.map(e => (
                <label key={e.idempreendimento_cv} className="flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-[#161619] text-body text-zinc-300 cursor-pointer">
                  <input type="checkbox" className="size-4 accent-blue-500" checked={escolhidos.includes(e.idempreendimento_cv)}
                    onChange={ev => onChange({
                      empreendimentos: ev.target.checked ? [...escolhidos, e.idempreendimento_cv] : escolhidos.filter(x => x !== e.idempreendimento_cv),
                    })} />
                  {e.nome}
                </label>
              ))}
              {!empreendimentos.length && <span className="px-2 py-1.5 text-caption text-zinc-500">Nenhum empreendimento sincronizado.</span>}
            </div>
          )}
          <span className="text-caption text-zinc-500">Empreendimentos novos entram sozinhos quando a opção é "Todos".</span>
        </div>
      )}

      <div className="flex flex-col gap-1">
        <span className="text-body text-zinc-300">Canal: {CANAIS.email}</span>
        <span className="text-caption text-zinc-500">O WhatsApp está desligado por enquanto; quando for ligado, a escolha do canal aparece aqui.</span>
      </div>

      <div className={`${CAIXA} p-3 flex flex-col gap-1.5`}>
        <span className="flex items-center gap-2 text-body text-zinc-300">Situação: <SeloAtiva ativa={pesquisa.ativa} /></span>
        <span className="text-caption text-zinc-500">
          {pesquisa.ativa && pesquisa.ativada_em ? `Ativada em ${dataHora(pesquisa.ativada_em)}. ` : ''}
          Ativada, entram só os convites cuja data de envio cair a partir da ativação. Enquanto a aba Envios estiver em simulação, nada sai.
        </span>
        <span className="text-caption text-zinc-500">
          Regras fixas: o link vale {DIAS_VALIDADE} dias e aceita uma resposta; um lembrete depois de 3 dias; a mesma pesquisa nunca vai duas
          vezes para a mesma pessoa, unidade e evento.
        </span>
      </div>
    </div>
  );
}

// ── Testes e versões ─────────────────────────────────────────────────────────

/** E-mail de teste: sai na hora, mesmo em simulação (vai para quem testa, não para cliente). */
function EmailTeste({ pesquisa, sujo, onEnviado }: { pesquisa: PesquisaSc; sujo: boolean; onEnviado: () => void }) {
  const [email, setEmail] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (!emailValido(email)) { setMsg({ ok: false, texto: 'Informe um e-mail válido.' }); return; }
    setMsg(null);
    setEnviando(true);
    try {
      await enviarEmailTeste(pesquisa.id, email.trim());
      setMsg({ ok: true, texto: `E-mail de teste enviado para ${email.trim()}. O link dele aparece na lista acima.` });
      onEnviado();
    } catch (err) {
      setMsg({ ok: false, texto: (err as Error).message });
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={enviar} className={`${CARTAO} p-4 flex flex-col gap-3`}>
      <header><h3 className="text-body font-medium text-zinc-200">E-mail de teste</h3></header>
      <p className="text-caption text-zinc-500">
        Manda o e-mail da versão salva, com o link de teste, para o endereço que você informar. Precisa do remetente e do endereço do site
        configurados na aba Envios. Até 20 por dia.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input type="email" className={`${CAMPO} flex-1 min-w-[220px]`} placeholder="voce@empresa.com.br" value={email}
          onChange={e => setEmail(e.target.value)} aria-label="E-mail para o teste" />
        <button type="submit" disabled={enviando || sujo} className={BOTAO}>
          {enviando ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Mail size={14} aria-hidden />} Enviar teste
        </button>
      </div>
      {sujo && <span className="text-caption text-amber-300">Salve as alterações antes de enviar o teste.</span>}
      {msg && <p className={`text-body ${msg.ok ? 'text-emerald-300' : 'text-red-300'}`} role={msg.ok ? 'status' : 'alert'}>{msg.texto}</p>}
    </form>
  );
}

const valorTexto = (v: unknown) =>
  Array.isArray(v) ? v.join(', ') : v === 'sim' ? 'Sim' : v === 'nao' ? 'Não' : String(v ?? '—');

const SENTIMENTO: Record<string, string> = { positivo: 'positiva', neutro: 'neutra', negativo: 'negativa' };

function TestesEVersoes({ pesquisa, podeEditar, sujo, onCarregarVersao }: {
  pesquisa: PesquisaSc; podeEditar: boolean; sujo: boolean; onCarregarVersao: (v: VersaoSc) => void;
}) {
  const qc = useQueryClient();
  const chave = [...CHAVE_PESQUISAS, 'testes', pesquisa.id];
  const testes = useQuery({ queryKey: chave, queryFn: () => carregarTestes(pesquisa.id), refetchInterval: 15_000 });
  const [gerando, setGerando] = useState(false);
  const [erro, setErro] = useState('');
  const [copiado, setCopiado] = useState<string | null>(null);

  const respostaDe = useMemo(() => {
    const m = new Map<string, RespostaSc>();
    for (const r of testes.data?.respostas ?? []) m.set(r.convite_id, r);
    return m;
  }, [testes.data]);

  async function gerar() {
    setErro('');
    setGerando(true);
    try {
      const token = await gerarLinkTeste(pesquisa.id);
      await qc.invalidateQueries({ queryKey: chave });
      await copiar(token);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setGerando(false);
    }
  }

  async function copiar(token: string) {
    try {
      await navigator.clipboard.writeText(pesquisaUrl(token));
      setCopiado(token);
      window.setTimeout(() => setCopiado(c => (c === token ? null : c)), 2500);
    } catch { /* sem permissão de área de transferência: o link continua visível */ }
  }

  async function apagar() {
    if (!window.confirm('Apagar todos os links e respostas de teste desta pesquisa?')) return;
    setErro('');
    try {
      await apagarTestes(pesquisa.id);
      await qc.invalidateQueries({ queryKey: chave });
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  const convites = testes.data?.convites ?? [];
  const versaoNum = (id: string) => pesquisa.versoes.find(v => v.id === id)?.numero;

  return (
    <div className="flex flex-col gap-4">
      <div className={`${CARTAO} p-4 flex flex-col gap-3`}>
        <header className="flex items-center gap-2">
          <h3 className="text-body font-medium text-zinc-200">Links de teste</h3>
          {podeEditar && convites.length > 0 && (
            <button type="button" onClick={apagar} className={`${LINK} ml-auto`}><Trash2 size={14} aria-hidden /> Apagar testes</button>
          )}
        </header>
        <p className="text-caption text-zinc-500">
          Abre a página como o cliente veria, com o seu primeiro nome e uma unidade de exemplo. A resposta fica guardada aqui, marcada como
          teste, e nunca entra nos indicadores. O link usa a versão salva.
        </p>
        {podeEditar && (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={gerar} disabled={gerando || sujo} className={BOTAO_PRIMARIO}>
              {gerando ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Link2 size={14} aria-hidden />} Gerar link de teste
            </button>
            {sujo && <span className="text-caption text-amber-300">Salve as alterações antes de gerar o link.</span>}
          </div>
        )}
        {erro && <p className="text-body text-red-300" role="alert">{erro}</p>}
        {testes.isLoading && <span className="text-caption text-zinc-500">Carregando…</span>}

        {convites.map(c => {
          const r = respostaDe.get(c.id);
          return (
            <div key={c.id} className={`${CAIXA} p-3 flex flex-col gap-2`}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-body text-zinc-200">Teste de {dataHora(c.criado_em)}</span>
                <span className="text-caption text-zinc-500">
                  v{versaoNum(c.versao_id) ?? '?'} · {r ? `respondido em ${dataHora(c.respondido_em)}` : c.aberto_em ? 'aberto, sem resposta' : 'ainda não aberto'}
                </span>
                <span className="ml-auto flex items-center gap-1">
                  <button type="button" className={LINK} onClick={() => copiar(c.token)}>
                    <Copy size={14} aria-hidden /> {copiado === c.token ? 'Copiado' : 'Copiar link'}
                  </button>
                  <a href={pesquisaUrl(c.token)} target="_blank" rel="noopener noreferrer" className={`${LINK} ml-2`}>
                    <ExternalLink size={14} aria-hidden /> Abrir
                  </a>
                </span>
              </div>
              {r && (
                <div className="flex flex-col gap-1.5 border-t border-zinc-900 pt-2">
                  <span className="text-body text-zinc-200">
                    Nota {r.nota} ({r.indicador.toUpperCase()}) · leitura {SENTIMENTO[r.sentimento]}
                  </span>
                  {r.respostas.filter(x => !ehEscala(x.tipo as Pergunta['tipo']) || x.id !== 'nota').map(x => (
                    <span key={x.id} className="text-caption text-zinc-400">
                      <span className="text-zinc-500">{x.titulo}</span> — {valorTexto(x.valor)}
                    </span>
                  ))}
                  {r.sc_indicacoes.map(i => (
                    <span key={i.id} className="text-caption text-zinc-400">Indicação: {i.nome} · {i.celular ?? ''} {i.email ?? ''}</span>
                  ))}
                  {r.sc_depoimentos.map(d => (
                    <span key={d.id} className="text-caption text-zinc-400">
                      Depoimento{d.autoriza_publicar ? ' (autoriza publicar)' : ''}: {d.texto}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {podeEditar && <EmailTeste pesquisa={pesquisa} sujo={sujo} onEnviado={() => qc.invalidateQueries({ queryKey: chave })} />}

      <div className={`${CARTAO} p-4 flex flex-col gap-3`}>
        <header><h3 className="text-body font-medium text-zinc-200">Versões</h3></header>
        <p className="text-caption text-zinc-500">
          A versão fica travada quando recebe a primeira resposta de cliente; salvar depois disso cria a versão seguinte, e as respostas antigas
          continuam ligadas à versão que o cliente viu. Respostas de teste não travam.
        </p>
        <ul className="flex flex-col">
          {pesquisa.versoes.map(v => (
            <li key={v.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 border-b border-zinc-900 last:border-0">
              <span className="text-body text-zinc-200 tabular-nums">Versão {v.numero}</span>
              {v.id === pesquisa.versao_atual && <span className="badge-neutral">atual</span>}
              <span className="text-caption text-zinc-500">
                criada em {dataHora(v.criada_em)}{v.editada_em ? ` · editada em ${dataHora(v.editada_em)}` : ''} · {v.perguntas.length} perguntas
              </span>
              {podeEditar && v.id !== pesquisa.versao_atual && (
                <button type="button" className={`${LINK} ml-auto`} onClick={() => onCarregarVersao(v)}>Carregar no editor</button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
