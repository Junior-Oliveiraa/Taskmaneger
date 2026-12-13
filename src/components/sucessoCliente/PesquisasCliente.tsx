import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, LifeBuoy, Link2, Loader2, Mail } from 'lucide-react';
import { BOTAO, CAIXA, CAMPO, LINK, Lista } from '../gamificacao/ui';
import { nomeUnidade, reservaEncerrada, type ClienteLinha } from '../../lib/sucessoCliente';
import { STATUS_MENSAGEM, rotuloEvento } from '../../lib/scPesquisa';
import { CHAVE_PESQUISAS, carregarConvitesPessoa, carregarPesquisas, conviteManual, type ConviteCliente } from '../../lib/scPesquisaApi';
import { pesquisaUrl } from '../../lib/scPesquisaPublica';
import { CHAVE_TRATATIVAS, abrirTratativa } from '../../lib/scTratativaApi';
import { STATUS_TRATATIVA, type StatusTratativa } from '../../lib/scTratativa';
import { useTratativasSc } from './dados';

// Perfil do cliente — pesquisas (fase 3): convites recebidos, com situação e
// nota, e o convite manual (ex.: assistência técnica): escolher pesquisa ativa e
// unidade, copiar o link ou mandar por e-mail (só fora da simulação).
// Fase 4: cada resposta mostra a tratativa dela ou permite abrir uma à mão.

const SENTIMENTO: Record<string, string> = { positivo: 'positiva', neutro: 'neutra', negativo: 'negativa' };

const dataHora = (ts: string) =>
  new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function situacao(c: ConviteCliente): string {
  const r = c.sc_respostas[0];
  if (r) return `Respondeu em ${dataHora(c.respondido_em!)}: nota ${r.nota} (${r.indicador.toUpperCase()}, leitura ${SENTIMENTO[r.sentimento]})`;
  if (new Date(c.expira_em).getTime() < Date.now()) return 'Expirou sem resposta';
  const msg = [...c.sc_mensagens].sort((a, b) => (a.tipo === 'lembrete' ? 1 : 0) - (b.tipo === 'lembrete' ? 1 : 0)).pop();
  const partes = [c.aberto_em ? 'Abriu o link, sem resposta' : msg ? STATUS_MENSAGEM[msg.status] : 'Link gerado (não enviado por e-mail)'];
  if (c.sc_mensagens.some(m => m.tipo === 'lembrete' && m.status !== 'cancelada' && m.status !== 'pendente')) partes.push('lembrete enviado');
  return partes.join(' · ');
}

export default function PesquisasCliente({ cliente, podeEditar }: { cliente: ClienteLinha; podeEditar: boolean }) {
  const id = cliente.pessoa.idpessoa_cv;
  const qc = useQueryClient();
  const chave = [...CHAVE_PESQUISAS, 'cliente', id];
  const convites = useQuery({ queryKey: chave, queryFn: () => carregarConvitesPessoa(id) });
  const pesquisas = useQuery({ queryKey: CHAVE_PESQUISAS, queryFn: carregarPesquisas, staleTime: 30_000 });

  const tratativas = useTratativasSc();
  const tratativaPor = useMemo(() => new Map((tratativas.data ?? []).map(t => [t.resposta_id, t])), [tratativas.data]);
  const nomePesquisa = useMemo(() => new Map((pesquisas.data ?? []).map(p => [p.id, p.nome])), [pesquisas.data]);
  const unidadePor = useMemo(() => new Map(cliente.unidades.map(u => [u.reserva.idreserva_cv, nomeUnidade(u.reserva)])), [cliente.unidades]);
  const [copiado, setCopiado] = useState<string | null>(null);

  async function copiar(token: string) {
    try {
      await navigator.clipboard.writeText(pesquisaUrl(token));
      setCopiado(token);
      window.setTimeout(() => setCopiado(c => (c === token ? null : c)), 2500);
    } catch { /* sem área de transferência */ }
  }

  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-heading font-semibold text-zinc-200">Pesquisas</h3>
      {convites.isLoading && <span className="text-caption text-zinc-500">Carregando…</span>}
      {convites.error && <p className="text-body text-red-300">{(convites.error as Error).message}</p>}
      {convites.data?.length === 0 && <p className="text-caption text-zinc-500">Nenhuma pesquisa enviada a este cliente.</p>}
      {convites.data?.map(c => (
        <div key={c.id} className={`${CAIXA} p-3 flex flex-col gap-1`}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-body text-zinc-200">{nomePesquisa.get(c.pesquisa_id) ?? 'Pesquisa'}</span>
            <span className="text-caption text-zinc-500">
              {rotuloEvento(c.evento)} · {c.idreserva_cv ? unidadePor.get(c.idreserva_cv) ?? 'Unidade' : ''} · {dataHora(c.criado_em)}
              {c.origem === 'manual' ? ' · manual' : ''}
            </span>
            {!c.respondido_em && new Date(c.expira_em).getTime() > Date.now() && (
              <button type="button" className={`${LINK} ml-auto`} onClick={() => copiar(c.token)}>
                <Copy size={14} aria-hidden /> {copiado === c.token ? 'Copiado' : 'Copiar link'}
              </button>
            )}
          </div>
          <span className="text-caption text-zinc-400">{situacao(c)}</span>
          {c.sc_respostas[0]?.motivo && <span className="text-caption text-zinc-400">“{c.sc_respostas[0].motivo}”</span>}
          {c.sc_respostas[0] && (
            <AcaoTratativa respostaId={c.sc_respostas[0].id} status={tratativaPor.get(c.sc_respostas[0].id)?.status ?? null} podeEditar={podeEditar} />
          )}
        </div>
      ))}
      {podeEditar && (
        <ConviteManual cliente={cliente} pesquisas={(pesquisas.data ?? []).filter(p => p.ativa)}
          onCriado={async token => { await qc.invalidateQueries({ queryKey: chave }); if (token) await copiar(token); }} />
      )}
    </section>
  );
}

function ConviteManual({ cliente, pesquisas, onCriado }: {
  cliente: ClienteLinha;
  pesquisas: { id: string; nome: string }[];
  onCriado: (tokenParaCopiar: string | null) => Promise<void>;
}) {
  const unidades = cliente.unidades.filter(u => !reservaEncerrada(u.reserva));
  const [pesquisa, setPesquisa] = useState('');
  const [unidade, setUnidade] = useState(unidades.length === 1 ? String(unidades[0].reserva.idreserva_cv) : '');
  const [referencia, setReferencia] = useState('');
  const [enviando, setEnviando] = useState<'link' | 'email' | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);

  if (!pesquisas.length) {
    return <p className="text-caption text-zinc-500">Convite manual: nenhuma pesquisa ativa. Ative uma na aba Pesquisas.</p>;
  }
  if (!unidades.length) return null;

  async function criar(enviar: boolean) {
    if (!pesquisa || !unidade) { setMsg({ ok: false, texto: 'Escolha a pesquisa e a unidade.' }); return; }
    setMsg(null);
    setEnviando(enviar ? 'email' : 'link');
    try {
      const token = await conviteManual(pesquisa, Number(unidade), cliente.pessoa.idpessoa_cv, referencia.trim(), enviar);
      await onCriado(enviar ? null : token);
      setMsg({ ok: true, texto: enviar ? 'Convite enviado por e-mail.' : 'Link criado e copiado.' });
      setReferencia('');
    } catch (e) {
      setMsg({ ok: false, texto: (e as Error).message });
    } finally {
      setEnviando(null);
    }
  }

  return (
    <div className={`${CAIXA} p-3 flex flex-col gap-2`}>
      <span className="text-body text-zinc-300">Convite manual</span>
      <div className="grid gap-2 sm:grid-cols-2">
        <Lista valor={pesquisa} onChange={setPesquisa} opcoes={pesquisas.map(p => ({ value: p.id, label: p.nome }))}
          placeholder="Pesquisa" ariaLabel="Pesquisa" className="w-full" />
        <Lista valor={unidade} onChange={setUnidade}
          opcoes={unidades.map(u => ({ value: String(u.reserva.idreserva_cv), label: `${u.reserva.empreendimento} · ${nomeUnidade(u.reserva)}` }))}
          placeholder="Unidade" ariaLabel="Unidade" className="w-full" />
      </div>
      <input className={CAMPO} maxLength={60} value={referencia} onChange={e => setReferencia(e.target.value)}
        placeholder="Referência (opcional), ex.: número do chamado" aria-label="Referência" />
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BOTAO} disabled={!!enviando} onClick={() => criar(false)}>
          {enviando === 'link' ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Link2 size={14} aria-hidden />} Gerar e copiar link
        </button>
        <button type="button" className={BOTAO} disabled={!!enviando} onClick={() => criar(true)}>
          {enviando === 'email' ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Mail size={14} aria-hidden />} Enviar por e-mail
        </button>
      </div>
      <span className="text-caption text-zinc-500">
        Com a mesma referência, o cliente não recebe a mesma pesquisa duas vezes. O e-mail só sai com a aba Envios fora da simulação.
      </span>
      {msg && <p className={`text-body ${msg.ok ? 'text-emerald-300' : 'text-red-300'}`} role={msg.ok ? 'status' : 'alert'}>{msg.texto}</p>}
    </div>
  );
}

function AcaoTratativa({ respostaId, status, podeEditar }: { respostaId: string; status: StatusTratativa | null; podeEditar: boolean }) {
  const qc = useQueryClient();
  const [abrindo, setAbrindo] = useState(false);
  const [erro, setErro] = useState('');

  if (status) return <span className="text-caption text-zinc-400">Tratativa: {STATUS_TRATATIVA[status]} (veja em Tratativas)</span>;
  if (!podeEditar) return null;

  async function abrir() {
    setAbrindo(true);
    setErro('');
    try {
      await abrirTratativa(respostaId);
      await qc.invalidateQueries({ queryKey: CHAVE_TRATATIVAS });
    } catch (e) {
      setErro((e as Error).message);
    }
    setAbrindo(false);
  }

  return (
    <span className="flex flex-wrap items-center gap-3">
      <button type="button" className={`${LINK} self-start`} disabled={abrindo} onClick={abrir}>
        {abrindo ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <LifeBuoy size={14} aria-hidden />} Abrir tratativa
      </button>
      {erro && <span role="alert" className="text-caption text-red-300">{erro}</span>}
    </span>
  );
}
