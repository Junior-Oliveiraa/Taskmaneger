import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Building2, Loader2, X } from 'lucide-react';
import { CHAVE_PESQUISAS, carregarConvitesPessoa } from '../../lib/scPesquisaApi';
import ControleSegmentado from '../ControleSegmentado';
import { AREA_TEXTO, BOTAO, BOTAO_PRIMARIO, CAIXA, CAMPO, FOCO } from './kit';
import {
  dataBr, formatarCelular, hojeBrasilia, nomeCliente, nomeEmpreendimento, nomeUnidade, recebePesquisa, reservaEncerrada,
  type ClienteLinha, type UnidadeDoCliente,
} from '../../lib/sucessoCliente';
import {
  CHAVE_SC, carregarAlteracoes, definirRecebe, salvarContato, salvarDatas, type AlteracaoSc, type BaseSc,
} from '../../lib/sucessoClienteApi';
import { useEmpreendimentosSc, useRecarregarSc, useTratativasSc } from './dados';
import { IndicadoresCliente, PerfilClienteForm } from './TopoCliente';
import { SeloFase } from './SeloFase';
import PesquisasCliente from './PesquisasCliente';
import ResumoCliente from './ResumoCliente';
import LimiteParte from './LimiteParte';
import TratativasCliente from './TratativasCliente';
import Aurora from './Aurora';
import { AURORA, AURORA_DEGRADE } from './cores';

// Perfil do cliente. Fase 1: dados do CV, contato (CV × corrigido no Orbit),
// canal preferido, bloqueio, unidades com os demais compradores e as datas
// manuais de vistoria e chaves. Fase 3: pesquisas recebidas e convite manual.
// Fase 4: perfil completo — indicadores do cliente e linha do tempo (convites,
// e-mails, respostas com comentários, indicações, depoimentos, tratativas,
// visitas e alterações no Orbit) e as tratativas do cliente.

type Canal = 'auto' | 'whatsapp' | 'email';
export type Parte = 'resumo' | 'pesquisas' | 'tratativas' | 'cadastro';
const NOME_PARTE: Record<Parte, string> = { resumo: 'Resumo', pesquisas: 'Pesquisas', tratativas: 'Tratativas', cadastro: 'Cadastro' };
const PARTES: Parte[] = ['resumo', 'pesquisas', 'tratativas', 'cadastro'];

/** Iniciais do nome (primeiro e último), para o avatar. */
const iniciais = (nome: string) => {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  return ((partes[0]?.[0] ?? '') + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase() || '?';
};

export default function ClientePainel({ cliente, base, podeEditar, onFechar }: {
  cliente: ClienteLinha;
  base: BaseSc;
  podeEditar: boolean;
  onFechar: () => void;
}) {
  const p = cliente.pessoa;
  const [parte, setParte] = useState<Parte>('resumo');
  const alteracoes = useAlteracoes(cliente);
  const tratativas = useTratativasSc();
  const doCliente = (tratativas.data ?? []).filter(t => t.idpessoa_cv === p.idpessoa_cv);
  const pendentes = doCliente.filter(t => t.status !== 'resolvida').length;
  // Mesma consulta das pesquisas do cliente (cache compartilhado): contagem da aba.
  const convites = useQuery({ queryKey: [...CHAVE_PESQUISAS, 'cliente', p.idpessoa_cv], queryFn: () => carregarConvitesPessoa(p.idpessoa_cv) });
  // Nome do empreendimento como na lista (o do Orbit, ou o nome curto).
  const emps = useEmpreendimentosSc();
  const nomeEmp = (id: number, nomeCv: string) => nomeEmpreendimento(emps.data?.find(e => e.idempreendimento_cv === id), nomeCv);
  // No topo, as unidades ativas; só com distrato, mostra todas (riscadas).
  const ativas = cliente.unidades.filter(u => u.fase !== 'encerrada');
  const unidadesTopo = ativas.length ? ativas : cliente.unidades;

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onFechar(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onFechar]);

  return (
    <div className="fixed inset-0 z-[100] flex justify-end bg-black/40 backdrop-blur-sm animate-fade-in" onClick={onFechar}>
      <aside
        role="dialog" aria-modal="true" aria-label={`Cliente ${p.nome}`}
        className="h-full w-full md:w-1/2 md:min-w-[640px] bg-[#0f0f11] border-l border-zinc-900 shadow-2xl flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        <header className="relative isolate overflow-hidden flex items-center justify-between gap-3 px-6 py-5 border-b border-zinc-900">
          <Aurora intensidade={1.3} className="h-full" />
          <div className="min-w-0 flex items-center gap-4">
            {/* Anel em degradê aurora (como o anel da referência). */}
            <span aria-hidden className="size-12 shrink-0 rounded-full p-[2px]"
              style={{ background: `conic-gradient(from 200deg, ${AURORA.azul}, ${AURORA.azulClaro}, ${AURORA.verdeAgua}, ${AURORA.verde}, ${AURORA.azul})` }}>
              <span className="size-full inline-flex items-center justify-center rounded-full bg-[#0f0f11] text-body font-semibold text-zinc-50">
                {iniciais(nomeCliente(p.nome))}
              </span>
            </span>
            <div className="min-w-0 flex flex-col gap-1">
              <h2 className="text-title font-semibold text-zinc-50 truncate" title={nomeCliente(p.nome)}>{nomeCliente(p.nome)}</h2>
              <ul className="flex flex-wrap gap-x-4 gap-y-1 text-body text-zinc-400" aria-label="Empreendimento e unidade">
                {unidadesTopo.map(u => (
                  <li key={u.reserva.idreserva_cv} className={`inline-flex items-center gap-1.5 ${u.fase === 'encerrada' ? 'text-zinc-500 line-through decoration-zinc-600' : ''}`}>
                    <Building2 size={14} className="shrink-0 text-zinc-500" aria-hidden />
                    {nomeEmp(u.reserva.idempreendimento_cv, u.reserva.empreendimento)}
                    <span className="text-zinc-600">·</span>
                    {/* Só a unidade, sem a torre/bloco. */}
                    {u.reserva.unidade || nomeUnidade(u.reserva)}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <button type="button" onClick={onFechar} aria-label="Fechar"
            className={`shrink-0 size-8 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-[#1f1f23] ${FOCO}`}>
            <X size={16} aria-hidden />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-6 py-5 flex flex-col gap-7">
          <div className="flex flex-col gap-4">
            <IndicadoresCliente cliente={cliente} />
            <PerfilClienteForm cliente={cliente} podeEditar={podeEditar} />
          </div>

          <div role="tablist" aria-label="Partes do perfil" className="-mb-3 flex gap-6 overflow-x-auto border-b border-zinc-800">
            {PARTES.map(id => {
              const ativa = parte === id;
              const contagem = id === 'pesquisas' ? convites.data?.length : id === 'tratativas' ? doCliente.length : undefined;
              return (
                <button key={id} type="button" role="tab" aria-selected={ativa} onClick={() => setParte(id)}
                  className={`relative inline-flex items-center gap-2 whitespace-nowrap pb-3 pt-1 text-body transition-colors rounded-t ${FOCO} ${
                    ativa ? 'font-medium text-zinc-50' : 'text-zinc-400 hover:text-zinc-200'}`}>
                  {ativa && <span aria-hidden className="absolute inset-x-0 -bottom-px h-0.5 rounded-full" style={{ background: AURORA_DEGRADE }} />}
                  {NOME_PARTE[id]}
                  {contagem != null && (
                    <span className={`min-w-5 rounded-full px-1.5 text-caption tabular-nums ${
                      id === 'tratativas' && pendentes ? '' : 'bg-zinc-800 text-zinc-400'}`}
                      style={id === 'tratativas' && pendentes ? { background: `color-mix(in srgb, ${AURORA.prazo} 18%, transparent)`, color: AURORA.prazo } : undefined}
                      title={id === 'tratativas' && pendentes ? `${pendentes} pendente${pendentes === 1 ? '' : 's'}` : undefined}>
                      {contagem}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <LimiteParte nome={NOME_PARTE[parte]} chave={parte}>
          {parte === 'resumo' && <ResumoCliente cliente={cliente} alteracoes={alteracoes} podeEditar={podeEditar} onIrPara={setParte} />}
          {parte === 'pesquisas' && <PesquisasCliente cliente={cliente} podeEditar={podeEditar} />}
          {parte === 'tratativas' && <TratativasCliente cliente={cliente} podeEditar={podeEditar} onFechar={onFechar} />}
          {parte === 'cadastro' && (
            <>
              <SecaoContato cliente={cliente} podeEditar={podeEditar} />
              <section className="flex flex-col gap-3">
                <h3 className="text-heading font-semibold text-zinc-200">Unidades</h3>
                {cliente.unidades.map(u => (
                  <CartaoUnidade key={u.reserva.idreserva_cv} u={u} base={base} podeEditar={podeEditar} idpessoa={p.idpessoa_cv} />
                ))}
              </section>
            </>
          )}
          </LimiteParte>
        </div>
      </aside>
    </div>
  );
}

function SecaoContato({ cliente, podeEditar }: { cliente: ClienteLinha; podeEditar: boolean }) {
  const p = cliente.pessoa;
  const recarregar = useRecarregarSc();
  const [email, setEmail] = useState(p.email_manual ?? '');
  const [celular, setCelular] = useState(p.celular_manual ? formatarCelular(p.celular_manual) : '');
  const [canal, setCanal] = useState<Canal>(p.canal_preferido ?? 'auto');
  const [bloqueado, setBloqueado] = useState(p.bloqueado);
  const [motivo, setMotivo] = useState(p.bloqueio_motivo ?? '');
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);

  const mudou = email !== (p.email_manual ?? '')
    || celular.replace(/\D/g, '') !== (p.celular_manual ?? '').replace(/^55(?=\d{10,11}$)/, '')
    || canal !== (p.canal_preferido ?? 'auto') || bloqueado !== p.bloqueado || motivo !== (p.bloqueio_motivo ?? '');

  async function salvar() {
    setSalvando(true);
    setMsg(null);
    try {
      await salvarContato(p.idpessoa_cv, { email, celular, canal: canal === 'auto' ? null : canal, bloqueado, motivo });
      await recarregar();
      setMsg({ ok: true, texto: 'Contato salvo. A sincronização com o CV não apaga estas escolhas.' });
    } catch (e) {
      setMsg({ ok: false, texto: (e as Error).message });
    }
    setSalvando(false);
  }

  const rotulo = 'text-caption text-zinc-400';
  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-heading font-semibold text-zinc-200">Contato</h3>
      {p.descadastrado_em && (
        <p className={`${CAIXA} px-3 py-2 text-body text-zinc-300`}>
          Pediu para não receber mais pesquisas em {dataBr(p.descadastrado_em)}.
        </p>
      )}
      <div className="grid sm:grid-cols-2 gap-3">
        <label className="flex flex-col gap-1">
          <span className={rotulo}>E-mail</span>
          <input type="email" className={CAMPO} value={email} disabled={!podeEditar} onChange={e => setEmail(e.target.value)}
            placeholder={p.email_cv ?? 'Sem e-mail no CV'} />
          <span className="text-caption text-zinc-500">{p.email_manual ? `Corrigido no Orbit${p.email_cv ? ` · no CV: ${p.email_cv}` : ''}` : 'Vazio = usa o do CV'}</span>
        </label>
        <label className="flex flex-col gap-1">
          <span className={rotulo}>Celular (WhatsApp)</span>
          <input type="tel" className={CAMPO} value={celular} disabled={!podeEditar} onChange={e => setCelular(e.target.value)}
            placeholder={p.celular_cv ? formatarCelular(p.celular_cv) : 'Sem celular no CV'} />
          <span className="text-caption text-zinc-500">{p.celular_manual ? `Corrigido no Orbit${p.celular_cv ? ` · no CV: ${formatarCelular(p.celular_cv)}` : ''}` : 'Vazio = usa o do CV'}</span>
        </label>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className={rotulo}>Canal preferido</span>
        <div className={podeEditar ? '' : 'pointer-events-none opacity-60'}>
          <ControleSegmentado<Canal> ariaLabel="Canal preferido" valor={canal} onChange={setCanal}
            opcoes={[{ id: 'auto', label: 'Definido pela pesquisa' }, { id: 'whatsapp', label: 'WhatsApp' }, { id: 'email', label: 'E-mail' }]} />
        </div>
      </div>
      <label className="inline-flex items-center gap-2 text-body text-zinc-200 cursor-pointer select-none">
        <input type="checkbox" className="accent-blue-500" checked={bloqueado} disabled={!podeEditar} onChange={e => setBloqueado(e.target.checked)} />
        Bloquear contato (não recebe nenhuma pesquisa)
      </label>
      {bloqueado && (
        <textarea className={AREA_TEXTO} rows={2} value={motivo} disabled={!podeEditar} placeholder="Motivo do bloqueio (obrigatório)"
          onChange={e => setMotivo(e.target.value)} />
      )}
      {podeEditar && (
        <div className="flex items-center gap-3">
          <button type="button" className={BOTAO_PRIMARIO} disabled={!mudou || salvando} onClick={salvar}>
            {salvando && <Loader2 size={14} className="animate-spin" aria-hidden />} Salvar contato
          </button>
          {!mudou && !msg && <span className="text-caption text-zinc-500">Nada alterado</span>}
          {msg && <span role="status" className={`text-caption ${msg.ok ? 'text-emerald-300' : 'text-red-300'}`}>{msg.texto}</span>}
        </div>
      )}
    </section>
  );
}

function CartaoUnidade({ u, base, podeEditar, idpessoa }: { u: UnidadeDoCliente; base: BaseSc; podeEditar: boolean; idpessoa: number }) {
  const r = u.reserva;
  const recarregar = useRecarregarSc();
  const [vistoria, setVistoria] = useState(r.data_vistoria ?? '');
  const [chaves, setChaves] = useState(r.data_chaves ?? '');
  const [salvando, setSalvando] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const hoje = hojeBrasilia();
  const encerrada = reservaEncerrada(r);

  const compradores = useMemo(() => {
    const nomes = new Map(base.pessoas.map(p => [p.idpessoa_cv, p.nome]));
    return base.vinculos
      .filter(v => v.idreserva_cv === r.idreserva_cv && v.ativo_cv && v.papel !== 'ex_titular')
      .sort((a, b) => (a.papel === 'titular' ? -1 : b.papel === 'titular' ? 1 : 0))
      .map(v => ({ v, nome: nomes.get(v.idpessoa_cv) ?? `Pessoa ${v.idpessoa_cv}` }));
  }, [base, r.idreserva_cv]);

  async function executar(chave: string, acao: () => Promise<void>, ok: string) {
    setSalvando(chave);
    setMsg(null);
    try {
      await acao();
      await recarregar();
      setMsg({ ok: true, texto: ok });
    } catch (e) {
      setMsg({ ok: false, texto: (e as Error).message });
    }
    setSalvando(null);
  }

  const mudouDatas = vistoria !== (r.data_vistoria ?? '') || chaves !== (r.data_chaves ?? '');

  return (
    <div className={`${CAIXA} p-4 flex flex-col gap-3`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-body font-medium text-zinc-100">{r.empreendimento} <span className="text-zinc-400">· {nomeUnidade(r)}</span></p>
          <p className="text-caption text-zinc-500">
            {[r.situacao && `No CV: ${r.situacao}`, r.data_contrato ? `Contrato em ${dataBr(r.data_contrato)}` : r.data_venda ? `Venda em ${dataBr(r.data_venda)}` : null,
              r.distrato && (r.data_distrato ? `Distrato em ${dataBr(r.data_distrato)}` : 'Distrato'),
              r.data_cancelamento && `Cancelada em ${dataBr(r.data_cancelamento)}`].filter(Boolean).join(' · ')}
          </p>
        </div>
        <SeloFase fase={u.fase} />
      </div>

      <div className="grid sm:grid-cols-[1fr_1fr_auto] gap-3 items-end">
        <label className="flex flex-col gap-1">
          <span className="text-caption text-zinc-400">Vistoria</span>
          <input type="date" className={CAMPO} max={hoje} value={vistoria} disabled={!podeEditar || encerrada} onChange={e => setVistoria(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-caption text-zinc-400">Entrega das chaves</span>
          <input type="date" className={CAMPO} max={hoje} value={chaves} disabled={!podeEditar || encerrada} onChange={e => setChaves(e.target.value)} />
        </label>
        {podeEditar && !encerrada && (
          <button type="button" className={BOTAO} disabled={!mudouDatas || salvando === 'datas'}
            onClick={() => executar('datas', () => salvarDatas(r.idreserva_cv, vistoria || null, chaves || null), 'Datas salvas.')}>
            {salvando === 'datas' && <Loader2 size={14} className="animate-spin" aria-hidden />} Salvar datas
          </button>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-caption text-zinc-400">Compradores desta unidade</span>
        <ul className="flex flex-col">
          {compradores.map(({ v, nome }) => {
            const recebe = recebePesquisa(v);
            return (
              <li key={v.idpessoa_cv} className="flex items-center justify-between gap-3 py-1.5 border-b border-zinc-900 last:border-0">
                <span className="min-w-0 text-body text-zinc-200 truncate">
                  {nome}{v.idpessoa_cv === idpessoa && <span className="text-zinc-500"> (este cliente)</span>}
                  <span className="block text-caption text-zinc-500">
                    {v.papel === 'titular' ? 'Titular' : v.tipo_associacao ? `Associado · ${v.tipo_associacao}` : 'Associado'}
                  </span>
                </span>
                <label className={`shrink-0 inline-flex items-center gap-2 text-caption ${encerrada ? 'text-zinc-600' : 'text-zinc-300'} cursor-pointer select-none`}>
                  <input type="checkbox" className="accent-blue-500" checked={recebe && !encerrada}
                    disabled={!podeEditar || encerrada || salvando === `r${v.idpessoa_cv}`}
                    onChange={e => executar(`r${v.idpessoa_cv}`, () => definirRecebe(r.idreserva_cv, v.idpessoa_cv, e.target.checked),
                      e.target.checked ? `${nome} passa a receber as pesquisas desta unidade, com link próprio.` : `${nome} não recebe mais as pesquisas desta unidade.`)} />
                  Recebe pesquisas
                </label>
              </li>
            );
          })}
        </ul>
      </div>
      {encerrada && <p className="text-caption text-zinc-500">Unidade com distrato ou cancelada: não recebe pesquisas. As demais unidades do cliente seguem normais.</p>}
      {msg && <p role="status" className={`text-caption ${msg.ok ? 'text-emerald-300' : 'text-red-300'}`}>{msg.texto}</p>}
    </div>
  );
}

const CAMPOS: Record<string, string> = {
  email_manual: 'E-mail', celular_manual: 'Celular', canal_preferido: 'Canal preferido', bloqueado: 'Bloqueio',
  bloqueio_motivo: 'Motivo do bloqueio', como_chamar: 'Como prefere ser chamado', profissao: 'Profissão',
  data_nascimento: 'Data de nascimento', interesses: 'Interesses', observacoes: 'Observações', recebe_pesquisa: 'Recebe pesquisas', data_vistoria: 'Vistoria', data_chaves: 'Entrega das chaves',
};

function valorLegivel(campo: string, v: unknown): string {
  if (v == null || v === '') return 'vazio';
  if (typeof v === 'boolean') return v ? 'sim' : 'não';
  if (campo.startsWith('data_')) return dataBr(String(v));
  if (campo === 'celular_manual') return formatarCelular(String(v));
  if (campo === 'canal_preferido') return v === 'email' ? 'e-mail' : 'WhatsApp';
  return String(v);
}

/** Alterações feitas no Orbit no cadastro do cliente e das unidades, prontas para a linha do tempo. */
function useAlteracoes(cliente: ClienteLinha) {
  const ids = cliente.unidades.map(u => u.reserva.idreserva_cv);
  const q = useQuery({
    queryKey: [...CHAVE_SC, 'alteracoes', cliente.pessoa.idpessoa_cv, ids.join(',')],
    queryFn: () => carregarAlteracoes(cliente.pessoa.idpessoa_cv, ids),
  });
  return useMemo(() => (q.data ?? []).flatMap((a: AlteracaoSc) =>
    Object.keys(a.depois ?? {}).filter(k => k in CAMPOS).map(k => ({
      id: `${a.id}-${k}`, em: a.em, usuario: a.usuario,
      texto: `${CAMPOS[k]}: ${valorLegivel(k, a.antes?.[k])} → ${valorLegivel(k, a.depois?.[k])}`,
      campo: CAMPOS[k], antes: valorLegivel(k, a.antes?.[k]), depois: valorLegivel(k, a.depois?.[k]),
    }))), [q.data]);
}
