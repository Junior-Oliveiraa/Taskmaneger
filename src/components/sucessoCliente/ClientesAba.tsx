import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, Copy, Mail, Phone, Search, Users } from 'lucide-react';
import ControleSegmentado from '../ControleSegmentado';
import { CAB_TABELA, CARD, CAMPO, Carregando, FOCO, LINHA, Lista, Vazio } from '../gamificacao/ui';
import {
  FASES, filtrarClientes, formatarCelular, hojeBrasilia, montarClientes, nomeCliente, nomeEmpreendimento, ordenarClientes,
  type ClienteLinha, type Fase, type FiltroSituacao, type Ordem,
} from '../../lib/sucessoCliente';
import { useQuery } from '@tanstack/react-query';
import { CHAVE_SC, definirRecebe } from '../../lib/sucessoClienteApi';
import { carregarResumoRespostas } from '../../lib/scTratativaApi';
import { resumirPorCliente, type ResumoCliente } from '../../lib/scTratativa';
import { useBaseSc, useEmpreendimentosSc, useRecarregarSc, useTratativasSc } from './dados';
import ClientePainel from './ClientePainel';
import { SeloFase, SeloNota } from './SeloFase';

// Lista de clientes do pós-venda (um por pessoa; cada um pode ter várias
// unidades; a coluna Empreendimento usa o nome do Orbit, salvo em terceiros). Fase 4: a última nota de cada cliente na coluna Pesquisas e os
// filtros "Última nota negativa" e "Com tratativa". Os indicadores agregados
// (NPS, CSAT, CES, taxa de resposta) ficam no painel da fase 5.

const POR_PAGINA = 100;

/** Situações da lista: as do cadastro (filtrarClientes) + as das pesquisas. */
type Situacao = FiltroSituacao | 'nota_negativa' | 'tratativa';

const ORDENS: { value: Ordem; label: string }[] = [
  { value: 'nome', label: 'Ordenar por nome' },
  { value: 'compra', label: 'Compra mais recente' },
  { value: 'fase', label: 'Fase mais adiantada' },
  { value: 'unidades', label: 'Mais unidades' },
];

export default function ClientesAba({ podeEditar }: { podeEditar: boolean }) {
  const base = useBaseSc();
  const emps = useEmpreendimentosSc();

  const [busca, setBusca] = useState('');
  const [empreendimento, setEmpreendimento] = useState<string>('');
  const [fase, setFase] = useState<Fase | ''>('');
  const [situacao, setSituacao] = useState<Situacao>('todos');
  const respostas = useQuery({ queryKey: [...CHAVE_SC, 'resumo-respostas'], queryFn: carregarResumoRespostas, staleTime: 60_000 });
  const tratativas = useTratativasSc();
  const resumo = useMemo(() => resumirPorCliente(respostas.data ?? [], tratativas.data ?? []), [respostas.data, tratativas.data]);
  const passaResumo = (c: ClienteLinha) => {
    const r = resumo.get(c.pessoa.idpessoa_cv);
    if (situacao === 'nota_negativa') return r?.ultima?.sentimento === 'negativo';
    if (situacao === 'tratativa') return !!r?.tratativasPendentes;
    return true;
  };
  const [soTitulares, setSoTitulares] = useState(true);
  const [ordem, setOrdem] = useState<Ordem>('nome');
  const [limite, setLimite] = useState(POR_PAGINA);
  const [aberto, setAberto] = useState<number | null>(null);

  // Nome de cada empreendimento como no Orbit (o da Tabela de Vendas); terceiros mantém o do CV.
  const nomesEmp = useMemo(() => new Map((emps.data ?? []).map(e => [e.idempreendimento_cv, nomeEmpreendimento(e, e.nome)])), [emps.data]);
  const nomeEmp = (id: number, nomeCv: string) => nomesEmp.get(id) ?? nomeCv;

  const hoje = hojeBrasilia();
  const clientes = useMemo(
    () => (base.data ? montarClientes(base.data.pessoas, base.data.reservas, base.data.vinculos, hoje) : []),
    [base.data, hoje],
  );
  const filtrados = useMemo(() => ordenarClientes(filtrarClientes(clientes, {
    busca, empreendimento: empreendimento ? Number(empreendimento) : null, fase: fase || null,
    situacao: situacao === 'nota_negativa' || situacao === 'tratativa' ? 'todos' : situacao, soTitulares,
  }).filter(passaResumo), ordem), [clientes, busca, empreendimento, fase, situacao, soTitulares, ordem, resumo]); // eslint-disable-line react-hooks/exhaustive-deps

  const contagem = useMemo(() => {
    const lista = soTitulares ? clientes.filter(c => c.titular) : clientes;
    return {
      todos: lista.length,
      bloqueados: lista.filter(c => c.pessoa.bloqueado || c.pessoa.descadastrado_em).length,
      encerrados: lista.filter(c => c.fase === 'encerrada').length,
      nota_negativa: lista.filter(c => resumo.get(c.pessoa.idpessoa_cv)?.ultima?.sentimento === 'negativo').length,
      tratativa: lista.filter(c => !!resumo.get(c.pessoa.idpessoa_cv)?.tratativasPendentes).length,
    };
  }, [clientes, soTitulares, resumo]);

  if (base.isLoading) return <Carregando texto="Carregando clientes…" />;
  if (base.error) return <p className="text-body text-red-300">Não foi possível carregar os clientes: {(base.error as Error).message}</p>;
  if (clientes.length === 0) {
    return (
      <div className={CARD}>
        <Vazio icone={Users} titulo="Nenhum cliente ainda"
          texto="Os clientes chegam do CV CRM toda segunda-feira e sempre que uma unidade é vendida na Tabela de Vendas. Abra a aba Sincronização com o CV para buscar agora." />
      </div>
    );
  }

  const selecionado = aberto != null ? clientes.find(c => c.pessoa.idpessoa_cv === aberto) ?? null : null;
  const mudarFiltro = <T,>(set: (v: T) => void) => (v: T) => { set(v); setLimite(POR_PAGINA); };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative flex-1 min-w-[220px] max-w-[360px]">
          <span className="sr-only">Buscar cliente</span>
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" aria-hidden />
          <input className={`${CAMPO} w-full pl-8`} placeholder="Nome, e-mail, celular, unidade…" value={busca}
            onChange={e => mudarFiltro(setBusca)(e.target.value)} />
        </label>
        <Lista<string> ariaLabel="Empreendimento" valor={empreendimento} onChange={mudarFiltro(setEmpreendimento)} className="min-w-[200px]"
          placeholder="Empreendimento"
          opcoes={[{ value: '', label: 'Todos os empreendimentos' },
            ...(emps.data ?? []).map(e => ({ value: String(e.idempreendimento_cv), label: nomeEmp(e.idempreendimento_cv, e.nome) }))
              .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'))]} />
        <Lista<Fase | ''> ariaLabel="Fase da jornada" valor={fase} onChange={mudarFiltro(setFase)} className="min-w-[160px]" placeholder="Fase"
          opcoes={[{ value: '', label: 'Todas as fases' }, ...FASES.map(f => ({ value: f.id, label: f.label }))]} />
        <Lista<Ordem> ariaLabel="Ordenar" valor={ordem} onChange={setOrdem} className="min-w-[190px]" opcoes={ORDENS} />
        <label className="inline-flex items-center gap-2 text-body text-zinc-300 cursor-pointer select-none">
          <input type="checkbox" className="accent-blue-500" checked={soTitulares} onChange={e => mudarFiltro(setSoTitulares)(e.target.checked)} />
          Só titulares
        </label>
      </div>

      <ControleSegmentado<Situacao>
        ariaLabel="Situação do cliente"
        valor={situacao}
        onChange={mudarFiltro(setSituacao)}
        opcoes={[
          { id: 'todos', label: 'Todos', contagem: contagem.todos },
          { id: 'bloqueados', label: 'Bloqueados', contagem: contagem.bloqueados },
          { id: 'encerrados', label: 'Distrato', contagem: contagem.encerrados },
          { id: 'nota_negativa', label: 'Última nota negativa', contagem: contagem.nota_negativa },
          { id: 'tratativa', label: 'Com tratativa', contagem: contagem.tratativa, alerta: contagem.tratativa },
        ]}
      />

      <div className={`${CARD} overflow-x-auto`}>
        <table className="w-full min-w-[1080px] table-fixed text-body">
          <colgroup>
            <col className="w-[19%]" /><col className="w-[17%]" /><col className="w-[9%]" />
            <col className="w-[22%]" /><col className="w-[14%]" /><col className="w-[19%]" />
          </colgroup>
          <thead>
            <tr className={CAB_TABELA}>
              <th className="px-5 py-3 font-medium">Cliente</th>
              <th className="px-5 py-3 font-medium">Empreendimento</th>
              <th className="px-5 py-3 font-medium">Fase</th>
              <th className="px-5 py-3 font-medium">E-mail</th>
              <th className="px-5 py-3 font-medium">Celular</th>
              <th className="px-5 py-3 font-medium">Jornada</th>
            </tr>
          </thead>
          <tbody>
            {filtrados.slice(0, limite).map(c => (
              <tr key={c.pessoa.idpessoa_cv} className={`${LINHA} cursor-pointer`} onClick={() => setAberto(c.pessoa.idpessoa_cv)}>
                <td className="px-5 py-3 align-middle">
                  <button type="button" className="text-left text-zinc-100 hover:underline focus-visible:outline-none focus-visible:underline"
                    onClick={e => { e.stopPropagation(); setAberto(c.pessoa.idpessoa_cv); }}>
                    {nomeCliente(c.pessoa.nome)}
                  </button>
                  {!c.titular && <div className="text-caption text-zinc-500">Comprador associado</div>}
                </td>
                <td className="px-5 py-3 align-middle text-zinc-300">
                  {empreendimentosDe(c, nomeEmp).map(e => (
                    <div key={e.id} className={e.encerrado ? 'text-zinc-500 line-through decoration-zinc-600' : ''}>{e.nome}</div>
                  ))}
                </td>
                <td className="px-5 py-3 align-middle"><SeloFase fase={c.fase} /></td>
                <td className="px-5 py-3 align-middle text-zinc-300"><ContatoEmail c={c} /></td>
                <td className="px-5 py-3 align-middle text-zinc-300"><ContatoCelular c={c} /></td>
                <td className="px-5 py-3 align-middle text-zinc-300"><StatusJornada c={c} resumo={resumo.get(c.pessoa.idpessoa_cv)} podeEditar={podeEditar} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {filtrados.length === 0 && <Vazio icone={Search} titulo="Nenhum cliente com esses filtros" />}
      </div>

      <div className="flex items-center justify-between text-caption text-zinc-500">
        <span>{Math.min(limite, filtrados.length)} de {filtrados.length} clientes</span>
        {filtrados.length > limite && (
          <button type="button" className="text-zinc-300 hover:text-zinc-100" onClick={() => setLimite(l => l + POR_PAGINA)}>Mostrar mais</button>
        )}
      </div>

      {selecionado && (
        <ClientePainel cliente={selecionado} base={base.data!} podeEditar={podeEditar} onFechar={() => setAberto(null)} />
      )}
    </div>
  );
}

/** Empreendimentos do cliente (um por linha, sem repetir); riscado se todas as unidades dele foram encerradas. */
function empreendimentosDe(c: ClienteLinha, nomeEmp: (id: number, nomeCv: string) => string) {
  const por = new Map<number, { id: number; nome: string; encerrado: boolean }>();
  for (const u of c.unidades) {
    const id = u.reserva.idempreendimento_cv;
    const atual = por.get(id);
    if (atual) atual.encerrado = atual.encerrado && u.fase === 'encerrada';
    else por.set(id, { id, nome: nomeEmp(id, u.reserva.empreendimento), encerrado: u.fase === 'encerrada' });
  }
  return [...por.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

/** Copia o texto no clique (sem abrir o perfil do cliente) e mostra a confirmação por 1,5 s. */
function Copiavel({ texto, rotulo, children }: { texto: string; rotulo: string; children: React.ReactNode }) {
  const [copiado, setCopiado] = useState(false);
  async function copiar(e: React.MouseEvent) {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 1500);
    } catch {
      // Sem permissão da área de transferência: nada a fazer além de não marcar como copiado.
    }
  }
  return (
    <button type="button" onClick={copiar} title={copiado ? 'Copiado!' : `Copiar ${rotulo}`} aria-label={`Copiar ${rotulo}`}
      className="group inline-flex items-center gap-1.5 min-w-0 max-w-full whitespace-nowrap text-left rounded hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40">
      {children}
      {copiado
        ? <Check size={13} className="text-emerald-400 shrink-0" aria-hidden />
        : <Copy size={13} className="text-zinc-600 group-hover:text-zinc-300 shrink-0" aria-hidden />}
      <span className="sr-only" aria-live="polite">{copiado ? 'Copiado' : ''}</span>
    </button>
  );
}

const SEM_DADO = <span className="text-zinc-600">—</span>;

function ContatoEmail({ c }: { c: ClienteLinha }) {
  if (c.semContato) {
    return <span className="inline-flex items-center gap-1.5 text-amber-300"><AlertTriangle size={14} aria-hidden /> Sem contato</span>;
  }
  if (!c.contato.email) return SEM_DADO;
  return (
    <Copiavel texto={c.contato.email} rotulo="e-mail">
      <Mail size={13} className="text-zinc-500 shrink-0" aria-hidden /><span className="truncate">{c.contato.email}</span>
    </Copiavel>
  );
}

function ContatoCelular({ c }: { c: ClienteLinha }) {
  if (!c.contato.celular) return SEM_DADO;
  return (
    <Copiavel texto={formatarCelular(c.contato.celular)} rotulo="celular">
      <Phone size={13} className="text-zinc-500 shrink-0" aria-hidden />{formatarCelular(c.contato.celular)}
    </Copiavel>
  );
}

function StatusJornada({ c, resumo, podeEditar }: { c: ClienteLinha; resumo?: ResumoCliente; podeEditar: boolean }) {
  return (
    <div className="flex flex-col gap-1">
      <ChaveJornada c={c} podeEditar={podeEditar} />
      {resumo?.ultima && (
        <span className="inline-flex items-center gap-1.5 text-caption text-zinc-500">
          Última nota <SeloNota nota={resumo.ultima.nota} indicador={resumo.ultima.indicador} sentimento={resumo.ultima.sentimento} />
        </span>
      )}
      {!!resumo?.tratativasPendentes && (
        <span className="text-caption text-amber-300">
          {resumo.tratativasPendentes === 1 ? '1 tratativa pendente' : `${resumo.tratativasPendentes} tratativas pendentes`}
        </span>
      )}
    </div>
  );
}

/**
 * Ativo = o cliente recebe as pesquisas da jornada. Liga/desliga todas as
 * unidades dele que seguem ativas (a escolha de cada unidade continua no perfil).
 * Bloqueado, descadastrado ou só com distrato: fica desativado e não dá para ligar aqui.
 */
function ChaveJornada({ c, podeEditar }: { c: ClienteLinha; podeEditar: boolean }) {
  const recarregar = useRecarregarSc();
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const motivo = c.pessoa.descadastrado_em ? 'Descadastrado: pediu para não receber'
    : c.pessoa.bloqueado ? 'Bloqueado no cadastro'
    : c.fase === 'encerrada' ? 'Só tem unidades com distrato ou canceladas'
    : null;
  const ligado = c.recebe;
  const travado = !podeEditar || !!motivo || salvando;

  async function alternar(e: React.MouseEvent) {
    e.stopPropagation();
    setSalvando(true);
    setErro(null);
    try {
      const alvo = !ligado;
      await Promise.all(c.unidades.filter(u => u.fase !== 'encerrada')
        .map(u => definirRecebe(u.reserva.idreserva_cv, c.pessoa.idpessoa_cv, alvo)));
      await recarregar();
    } catch (err) {
      setErro((err as Error).message);
    }
    setSalvando(false);
  }

  return (
    <div className="flex flex-col gap-0.5">
      <span className="inline-flex items-center gap-2">
        <button type="button" role="switch" aria-checked={ligado} aria-label={`Jornada de ${nomeCliente(c.pessoa.nome)}: ${ligado ? 'ativa' : 'desativada'}`}
          title={motivo ?? (podeEditar ? (ligado ? 'Desativar: não recebe mais as pesquisas' : 'Ativar: passa a receber as pesquisas') : 'Sem permissão para editar')}
          disabled={travado} onClick={alternar}
          className={`w-10 h-6 rounded-full border border-zinc-800 bg-zinc-900 flex items-center p-0.5 transition-colors enabled:hover:border-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed ${FOCO}`}>
          <span className={`size-4 rounded-full shadow-md transition-transform duration-200 ${ligado ? 'translate-x-4 bg-blue-400' : 'translate-x-0 bg-zinc-500'}`} />
        </button>
        <span className={ligado ? 'text-zinc-200' : 'text-zinc-500'}>{ligado ? 'Ativo' : 'Desativado'}</span>
        {c.pessoa.canal_preferido && ligado && <span className="text-caption text-zinc-500">prefere {c.pessoa.canal_preferido === 'email' ? 'e-mail' : 'WhatsApp'}</span>}
      </span>
      {motivo && <span className="text-caption text-zinc-500">{motivo}</span>}
      {erro && <span className="text-caption text-red-300">{erro}</span>}
    </div>
  );
}
