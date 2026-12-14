import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Loader2, Mail, Send } from 'lucide-react';
import { BOTAO, BOTAO_PRIMARIO, CAB_TABELA, CAIXA, CAMPO, CARD, CARTAO, Carregando, Indicador, LINHA, LINK } from './kit';
import ControleSegmentado from '../ControleSegmentado';
import { CHAVE_SC } from '../../lib/sucessoClienteApi';
import {
  carregarConfigEnvio, carregarMensagens, carregarSimulacao, salvarConfigEnvio, webhookBrevoUrl, type ConfigEnvio, type MensagemSc,
} from '../../lib/scPesquisaApi';
import { SITUACAO_CANDIDATO, STATUS_MENSAGEM, emailValido, rotuloEvento } from '../../lib/scPesquisa';
import { semFicticios } from '../../lib/scFicticios';
import { useModoFicticios, useMostrarFicticios } from './Ficticios';
import { dataBr } from '../../lib/sucessoCliente';

// Envios (fase 3): modo (simulação × envio real), remetente e horários; a lista
// do que sairia hoje pelas pesquisas ativas; e o histórico das mensagens.
// Começa em simulação: nada sai para cliente até alguém ligar o envio real.

const CHAVE_CONFIG = [...CHAVE_SC, 'envio-config'];
const CHAVE_SIMULACAO = [...CHAVE_SC, 'simulacao'];
const CHAVE_MENSAGENS = [...CHAVE_SC, 'mensagens'];

const dataHora = (ts: string | null) =>
  ts ? new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }) : '—';

export default function EnviosAba({ podeEditar }: { podeEditar: boolean }) {
  const config = useQuery({ queryKey: CHAVE_CONFIG, queryFn: carregarConfigEnvio });
  if (config.isLoading) return <Carregando />;
  if (config.error || !config.data) return <p className="text-body text-red-300">{(config.error as Error)?.message ?? 'Erro ao carregar.'}</p>;
  return (
    <div className="flex flex-col gap-4">
      <FaixaModo cfg={config.data} />
      <div className="grid gap-4 2xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)] items-start">
        <div className="flex flex-col gap-4">
          <FormConfig cfg={config.data} podeEditar={podeEditar} />
          {podeEditar && <WebhookBrevo />}
        </div>
        <div className="flex flex-col gap-4 min-w-0">
          <Simulacao modo={config.data.modo} />
          <Mensagens />
        </div>
      </div>
    </div>
  );
}

function FaixaModo({ cfg }: { cfg: ConfigEnvio }) {
  const real = cfg.modo === 'envio';
  return (
    <div className={`${CAIXA} px-4 py-3 flex items-start gap-3 ${real ? 'border-emerald-500/30' : 'border-amber-500/30'}`}>
      <span aria-hidden className={`mt-1.5 size-2.5 shrink-0 rounded-full border ${real ? 'bg-emerald-400/15 border-emerald-400/40' : 'bg-amber-400/15 border-amber-400/40'}`} />
      <p className="text-body text-zinc-300">
        {real
          ? <>Envio real ligado{cfg.modo_alterado_em ? ` em ${dataHora(cfg.modo_alterado_em)}` : ''}. As pesquisas ativas mandam e-mail para os clientes, em dias úteis, das {cfg.envio_inicio}h às {cfg.envio_fim}h.</>
          : <>Modo simulação: nenhum e-mail sai para clientes. A lista ao lado mostra o que sairia hoje pelas pesquisas ativas. E-mails de teste continuam funcionando.</>}
      </p>
    </div>
  );
}

function FormConfig({ cfg, podeEditar }: { cfg: ConfigEnvio; podeEditar: boolean }) {
  const qc = useQueryClient();
  const [f, setF] = useState(cfg);
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  // Segunda etapa para ligar o envio real: digitar ENVIAR.
  const [confirmando, setConfirmando] = useState(false);
  const [palavra, setPalavra] = useState('');
  const simulacao = useQuery({ queryKey: [...CHAVE_SC, 'simulacao-confirmacao'], queryFn: () => carregarSimulacao(false), enabled: confirmando });
  useEffect(() => { setF(cfg); setConfirmando(false); setPalavra(''); }, [cfg]);

  const set = (c: Partial<ConfigEnvio>) => { setF(x => ({ ...x, ...c })); setMsg(null); };

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (f.remetente_email && !emailValido(f.remetente_email)) { setMsg({ ok: false, texto: 'E-mail do remetente inválido.' }); return; }
    const ligando = f.modo === 'envio' && cfg.modo !== 'envio';
    if (ligando && !confirmando) { setConfirmando(true); setPalavra(''); return; }
    if (ligando && palavra.trim() !== 'ENVIAR') { setMsg({ ok: false, texto: 'Digite ENVIAR para ligar o envio real.' }); return; }
    setSalvando(true);
    try {
      await salvarConfigEnvio({
        modo: f.modo,
        remetente_email: f.remetente_email?.trim() || null,
        remetente_nome: f.remetente_nome?.trim() || 'Uchôa Empreendimentos',
        responder_para: f.responder_para?.trim() || null,
        site_url: f.site_url?.trim().replace(/\/+$/, '') || null,
        envio_inicio: Number(f.envio_inicio),
        envio_fim: Number(f.envio_fim),
        limite_diario: Number(f.limite_diario),
        limite_cliente_dias: f.limite_cliente_dias ? Number(f.limite_cliente_dias) : null,
        ...(ligando ? { confirmacao: palavra.trim() } : {}),
      });
      setConfirmando(false);
      setMsg({ ok: true, texto: 'Configuração salva.' });
      await qc.invalidateQueries({ queryKey: CHAVE_SC });
    } catch (err) {
      setMsg({ ok: false, texto: (err as Error).message });
    } finally {
      setSalvando(false);
    }
  }

  const campo = (rotulo: string, filho: React.ReactNode, ajuda?: string) => (
    <label className="flex flex-col gap-1">
      <span className="text-body text-zinc-300">{rotulo}</span>
      {filho}
      {ajuda && <span className="text-caption text-zinc-500">{ajuda}</span>}
    </label>
  );

  return (
    <form onSubmit={salvar} className={`${CARTAO} p-4 flex flex-col gap-4`}>
      <header><h3 className="text-body font-medium text-zinc-200">Configuração do envio</h3></header>
      <fieldset disabled={!podeEditar} className="m-0 p-0 border-0 flex flex-col gap-4 min-w-0">
        <div className="flex flex-col gap-1">
          <span className="text-body text-zinc-300">Modo</span>
          <ControleSegmentado<'simulacao' | 'envio'>
            opcoes={[{ id: 'simulacao', label: 'Simulação' }, { id: 'envio', label: 'Envio real' }]}
            valor={f.modo} onChange={m => set({ modo: m })} ariaLabel="Modo de envio" />
        </div>
        {campo('E-mail do remetente', (
          <input className={CAMPO} type="email" value={f.remetente_email ?? ''} onChange={e => set({ remetente_email: e.target.value })}
            placeholder="pesquisa@uchoaempreendimentos.com.br" />
        ), 'Precisa ser um remetente confirmado no Brevo, do domínio autenticado.')}
        {campo('Nome do remetente', (
          <input className={CAMPO} maxLength={80} value={f.remetente_nome ?? ''} onChange={e => set({ remetente_nome: e.target.value })} />
        ))}
        {campo('Responder para (opcional)', (
          <input className={CAMPO} type="email" value={f.responder_para ?? ''} onChange={e => set({ responder_para: e.target.value })}
            placeholder="atendimento@..." />
        ), 'Se o cliente responder o e-mail, a resposta vai para este endereço.')}
        {campo('Endereço do Orbit', (
          <span className="flex gap-2">
            <input className={`${CAMPO} flex-1 min-w-0`} value={f.site_url ?? ''} onChange={e => set({ site_url: e.target.value })} placeholder="https://..." />
            <button type="button" className={BOTAO} onClick={() => set({ site_url: window.location.origin })}>Usar este</button>
          </span>
        ), 'Base dos links dos e-mails (/pesquisa/...). Use o endereço público, não o localhost.')}
        {campo('Intervalo mínimo por cliente (dias)', (
          <input type="number" min={1} max={365} className={`${CAMPO} tabular-nums w-[160px]`} placeholder="Sem limite" value={f.limite_cliente_dias ?? ''}
            onChange={e => set({ limite_cliente_dias: e.target.value ? Number(e.target.value) : null })} />
        ), 'Somando todas as pesquisas, o cliente recebe no máximo um convite neste intervalo. Vazio = sem limite. Sugestão: 30.')}
        {confirmando && f.modo === 'envio' && cfg.modo !== 'envio' && (
          <div role="alert" className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 flex flex-col gap-2 text-body text-amber-200">
            <p>Ligar o envio real manda e-mail para clientes de verdade.{' '}
              {simulacao.isLoading ? 'Contando os destinatários…'
                : simulacao.data ? `Hoje sairiam ${simulacao.data.filter(c => c.situacao === 'enviar').length} convites.`
                  : 'Não foi possível contar os destinatários.'}</p>
            <label className="flex flex-col gap-1">
              <span>Para confirmar, digite ENVIAR e salve de novo.</span>
              <input className={`${CAMPO} w-[200px]`} value={palavra} autoFocus aria-label="Digite ENVIAR" onChange={e => setPalavra(e.target.value)} />
            </label>
          </div>
        )}
        <div className="grid grid-cols-3 gap-2">
          {campo('Das (h)', <input type="number" min={0} max={23} className={`${CAMPO} tabular-nums`} value={f.envio_inicio}
            onChange={e => set({ envio_inicio: Number(e.target.value) })} />)}
          {campo('Até (h)', <input type="number" min={1} max={24} className={`${CAMPO} tabular-nums`} value={f.envio_fim}
            onChange={e => set({ envio_fim: Number(e.target.value) })} />)}
          {campo('Limite/dia', <input type="number" min={1} max={5000} className={`${CAMPO} tabular-nums`} value={f.limite_diario}
            onChange={e => set({ limite_diario: Number(e.target.value) })} />)}
        </div>
        <span className="text-caption text-zinc-500 -mt-2">
          Automáticos saem só de segunda a sexta, nesse horário de Brasília. Envios manuais e e-mails de teste saem na hora e contam no limite.
        </span>
        {podeEditar && (
          <div className="flex items-center gap-2">
            <button type="submit" disabled={salvando} className={BOTAO_PRIMARIO}>
              {salvando && <Loader2 size={14} className="animate-spin" aria-hidden />} Salvar
            </button>
          </div>
        )}
        {msg && <p className={`text-body ${msg.ok ? 'text-emerald-300' : 'text-red-300'}`} role={msg.ok ? 'status' : 'alert'}>{msg.texto}</p>}
      </fieldset>
    </form>
  );
}

function WebhookBrevo() {
  const [url, setUrl] = useState<string | null>(null);
  const [erro, setErro] = useState('');
  const [copiado, setCopiado] = useState(false);
  async function mostrar() {
    try { setUrl(await webhookBrevoUrl()); } catch (e) { setErro((e as Error).message); }
  }
  return (
    <div className={`${CARTAO} p-4 flex flex-col gap-3`}>
      <header><h3 className="text-body font-medium text-zinc-200">Retorno do Brevo</h3></header>
      <p className="text-caption text-zinc-500">
        Para registrar entrega, abertura, clique, falha e descadastro, cadastre este endereço no Brevo (Transacional › Configurações ›
        Webhook), com os eventos Entregue, Aberto, Clicado, Hard bounce, Soft bounce, Bloqueado, E-mail inválido, Erro, Spam e Descadastro.
        O endereço tem um código secreto: não compartilhe.
      </p>
      {!url && <button type="button" className={`${BOTAO} self-start`} onClick={mostrar}>Mostrar endereço</button>}
      {url && (
        <div className="flex gap-2">
          <input readOnly className={`${CAMPO} flex-1 min-w-0 font-mono text-caption`} value={url} onFocus={e => e.target.select()} aria-label="Endereço do webhook" />
          <button type="button" className={BOTAO} onClick={async () => { await navigator.clipboard.writeText(url).catch(() => {}); setCopiado(true); }}>
            <Copy size={14} aria-hidden /> {copiado ? 'Copiado' : 'Copiar'}
          </button>
        </div>
      )}
      {erro && <p className="text-body text-red-300">{erro}</p>}
    </div>
  );
}

function Simulacao({ modo }: { modo: ConfigEnvio['modo'] }) {
  const ficticios = useMostrarFicticios();
  const modoFic = useModoFicticios();
  const sim = useQuery({ queryKey: [...CHAVE_SIMULACAO, ficticios], queryFn: () => carregarSimulacao(ficticios), staleTime: 60_000 });
  const [filtro, setFiltro] = useState<'enviar' | 'nao'>('enviar');
  // "Só fictícios": o servidor manda reais e fictícios; aqui ficam só os fictícios.
  const lista = useMemo(() => semFicticios(sim.data ?? [], modoFic, c => [c.idpessoa_cv, c.idreserva_cv]), [sim.data, modoFic]);
  const contagem = useMemo(() => {
    const c: Record<string, number> = {};
    for (const x of lista) c[x.situacao] = (c[x.situacao] ?? 0) + 1;
    return c;
  }, [lista]);
  const visiveis = lista.filter(x => (filtro === 'enviar' ? x.situacao === 'enviar' : x.situacao !== 'enviar'));

  return (
    <div className={`${CARTAO} p-4 flex flex-col gap-3 min-w-0`}>
      <header className="flex flex-wrap items-center gap-2">
        <h3 className="text-body font-medium text-zinc-200">{modo === 'envio' ? 'Devidos hoje' : 'O que sairia hoje (simulação)'}</h3>
        <button type="button" className={`${LINK} ml-auto`} onClick={() => sim.refetch()} disabled={sim.isFetching}>
          {sim.isFetching ? 'Atualizando…' : 'Atualizar'}
        </button>
      </header>
      <p className="text-caption text-zinc-500">
        Pesquisas ativas, só convites com data de envio a partir da ativação (e no máximo 30 dias atrás). Em envio real, a rotina de 30 em 30
        minutos cria os convites; quem já recebeu sai desta lista.
      </p>
      {sim.isLoading && <Carregando />}
      {sim.error && <p className="text-body text-red-300">{(sim.error as Error).message}</p>}
      {sim.data && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Indicador icone={Send} titulo="Sairiam hoje" valor={contagem.enviar ?? 0} destaque />
            <Indicador icone={Mail} titulo="Sem e-mail" valor={contagem.sem_email ?? 0} />
            <Indicador icone={Mail} titulo="Adiados, bloqueados ou descadastrados"
              valor={(contagem.adiado ?? 0) + (contagem.bloqueado ?? 0) + (contagem.descadastrado ?? 0)} />
          </div>
          <ControleSegmentado<'enviar' | 'nao'>
            opcoes={[{ id: 'enviar', label: 'Sairiam', contagem: contagem.enviar ?? 0 },
              { id: 'nao', label: 'Não sairiam', contagem: lista.length - (contagem.enviar ?? 0) }]}
            valor={filtro} onChange={setFiltro} ariaLabel="Filtrar" />
          {!visiveis.length
            ? <p className="text-caption text-zinc-500">{lista.length ? 'Nada nesta lista.' : 'Nenhuma pesquisa ativa tem envio devido hoje.'}</p>
            : (
              <div className={`${CARD} overflow-x-auto`}>
                <table className="w-full text-body">
                  <thead>
                    <tr className={CAB_TABELA}>
                      <th className="px-3 py-2 font-medium">Cliente</th>
                      <th className="px-3 py-2 font-medium">Unidade</th>
                      <th className="px-3 py-2 font-medium">Pesquisa</th>
                      <th className="px-3 py-2 font-medium">Data de envio</th>
                      <th className="px-3 py-2 font-medium">Situação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visiveis.slice(0, 300).map(x => (
                      <tr key={`${x.pesquisa_id}-${x.idpessoa_cv}-${x.idreserva_cv}-${x.evento}`} className={LINHA}>
                        <td className="px-3 py-2 text-zinc-200">{x.nome}<span className="block text-caption text-zinc-500">{x.email ?? 'sem e-mail'}</span></td>
                        <td className="px-3 py-2 text-zinc-400">{x.empreendimento}<span className="block text-caption">{x.unidade ?? ''}</span></td>
                        <td className="px-3 py-2 text-zinc-300">{x.pesquisa}<span className="block text-caption text-zinc-500">{rotuloEvento(x.evento)}</span></td>
                        <td className="px-3 py-2 text-zinc-400 tabular-nums whitespace-nowrap">{dataBr(x.data_disparo)}</td>
                        <td className="px-3 py-2 text-zinc-400">{SITUACAO_CANDIDATO[x.situacao] ?? x.situacao}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {visiveis.length > 300 && <p className="px-3 py-2 text-caption text-zinc-500">Mostrando 300 de {visiveis.length}.</p>}
              </div>
            )}
        </>
      )}
    </div>
  );
}

function Mensagens() {
  const mostrarFic = useModoFicticios();
  const selecionar = useCallback((l: MensagemSc[]) => semFicticios(l, mostrarFic, m => [m.convite?.idpessoa_cv, m.convite?.idreserva_cv]), [mostrarFic]);
  const msgs = useQuery({ queryKey: CHAVE_MENSAGENS, queryFn: () => carregarMensagens(200), refetchInterval: 30_000, select: selecionar });
  return (
    <div className={`${CARTAO} p-4 flex flex-col gap-3 min-w-0`}>
      <header><h3 className="text-body font-medium text-zinc-200">Últimas mensagens</h3></header>
      {msgs.isLoading && <Carregando />}
      {msgs.error && <p className="text-body text-red-300">{(msgs.error as Error).message}</p>}
      {msgs.data && !msgs.data.length && <p className="text-caption text-zinc-500">Nenhuma mensagem ainda.</p>}
      {!!msgs.data?.length && (
        <div className={`${CARD} overflow-x-auto`}>
          <table className="w-full text-body">
            <thead>
              <tr className={CAB_TABELA}>
                <th className="px-3 py-2 font-medium">Quando</th>
                <th className="px-3 py-2 font-medium">Para</th>
                <th className="px-3 py-2 font-medium">Tipo</th>
                <th className="px-3 py-2 font-medium">Situação</th>
              </tr>
            </thead>
            <tbody>
              {msgs.data.map(m => (
                <tr key={m.id} className={LINHA}>
                  <td className="px-3 py-2 text-zinc-400 tabular-nums whitespace-nowrap">{dataHora(m.enviada_em ?? m.criada_em)}</td>
                  <td className="px-3 py-2 text-zinc-300">{m.destino}</td>
                  <td className="px-3 py-2 text-zinc-400">
                    {m.tipo === 'lembrete' ? 'Lembrete' : 'Convite'}
                    {m.convite?.teste ? ' · teste' : m.manual ? ' · manual' : ''}
                    {m.convite && !m.convite.teste && <span className="block text-caption text-zinc-500">{rotuloEvento(m.convite.evento)}</span>}
                  </td>
                  <td className="px-3 py-2 text-zinc-400">
                    {STATUS_MENSAGEM[m.status] ?? m.status}{m.convite?.respondido_em ? ' · respondeu' : ''}
                    {m.erro && <span className="block text-caption text-red-300/80">{m.erro}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
