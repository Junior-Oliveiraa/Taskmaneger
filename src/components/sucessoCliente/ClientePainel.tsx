import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2, X } from 'lucide-react';
import ControleSegmentado from '../ControleSegmentado';
import { AREA_TEXTO, BOTAO, BOTAO_PRIMARIO, CAIXA, CAMPO, FOCO } from '../gamificacao/ui';
import {
  dataBr, documentoMascarado, formatarCelular, hojeBrasilia, nomeUnidade, recebePesquisa, reservaEncerrada,
  type ClienteLinha, type UnidadeDoCliente,
} from '../../lib/sucessoCliente';
import {
  CHAVE_SC, carregarAlteracoes, definirRecebe, salvarContato, salvarDatas, type AlteracaoSc, type BaseSc,
} from '../../lib/sucessoClienteApi';
import { useRecarregarSc, useTratativasSc } from './dados';
import { SeloFase } from './SeloFase';
import PesquisasCliente from './PesquisasCliente';
import ResumoCliente from './ResumoCliente';
import TratativasCliente from './TratativasCliente';

// Perfil do cliente. Fase 1: dados do CV, contato (CV × corrigido no Orbit),
// canal preferido, bloqueio, unidades com os demais compradores e as datas
// manuais de vistoria e chaves. Fase 3: pesquisas recebidas e convite manual.
// Fase 4: perfil completo — indicadores do cliente e linha do tempo (convites,
// e-mails, respostas com comentários, indicações, depoimentos, tratativas,
// visitas e alterações no Orbit) e as tratativas do cliente.

type Canal = 'auto' | 'whatsapp' | 'email';
type Parte = 'resumo' | 'pesquisas' | 'tratativas' | 'cadastro';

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
  const pendentes = (tratativas.data ?? []).filter(t => t.idpessoa_cv === p.idpessoa_cv && t.status !== 'resolvida').length;

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onFechar(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onFechar]);

  return (
    <div className="fixed inset-0 z-[100] flex justify-end bg-black/40 backdrop-blur-sm animate-fade-in" onClick={onFechar}>
      <aside
        role="dialog" aria-modal="true" aria-label={`Cliente ${p.nome}`}
        className="h-full w-full max-w-[620px] bg-[#0f0f11] border-l border-zinc-900 shadow-2xl flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-3 px-5 py-4 border-b border-zinc-900">
          <div className="min-w-0">
            <h2 className="text-title font-semibold text-zinc-50 truncate">{p.nome}</h2>
            <p className="mt-1 text-caption text-zinc-400">
              {[documentoMascarado(p.tipo_pessoa, p.documento_final), cliente.titular ? 'Titular' : 'Comprador associado',
                `${cliente.unidades.length} ${cliente.unidades.length === 1 ? 'unidade' : 'unidades'}`].filter(Boolean).join(' · ')}
            </p>
          </div>
          <button type="button" onClick={onFechar} aria-label="Fechar"
            className={`shrink-0 size-8 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-[#1f1f23] ${FOCO}`}>
            <X size={16} aria-hidden />
          </button>
        </header>

        <div className="px-5 pt-4">
          <ControleSegmentado<Parte> ariaLabel="Partes do perfil" valor={parte} onChange={setParte}
            opcoes={[
              { id: 'resumo', label: 'Resumo' },
              { id: 'pesquisas', label: 'Pesquisas' },
              { id: 'tratativas', label: 'Tratativas', contagem: pendentes || undefined, alerta: pendentes },
              { id: 'cadastro', label: 'Cadastro' },
            ]} />
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5 flex flex-col gap-7">
          {parte === 'resumo' && <ResumoCliente cliente={cliente} alteracoes={alteracoes} />}
          {parte === 'pesquisas' && <PesquisasCliente cliente={cliente} podeEditar={podeEditar} />}
          {parte === 'tratativas' && <TratativasCliente cliente={cliente} onFechar={onFechar} />}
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
  bloqueio_motivo: 'Motivo do bloqueio', recebe_pesquisa: 'Recebe pesquisas', data_vistoria: 'Vistoria', data_chaves: 'Entrega das chaves',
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
    }))), [q.data]);
}
