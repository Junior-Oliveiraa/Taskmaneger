import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { BOTAO, BOTAO_PRIMARIO, CAB_TABELA, CARD, CAMPO, Carregando, LINHA, LINK, Lista } from './kit';
import { CHAVE_SC } from '../../lib/sucessoClienteApi';
import {
  carregarConfigTratativas, carregarRegras, excluirRegra, salvarConfigTratativas, salvarRegra,
} from '../../lib/scTratativaApi';
import {
  FASES_REGRA, PRAZO_PADRAO_HORAS, ehRegraPadrao, horasPorExtenso, ordenarRegras, type FaseRegra, type RegraTratativa,
} from '../../lib/scTratativa';
import { useEmpreendimentosSc, useResponsaveisSc } from './dados';
import { AvisosDoPrazo, CatalogoTratativas } from './AvisosECatalogo';

// Regras e avisos das tratativas (fase 4). A abertura automática nasce
// desligada; a regra padrão nasce sem responsável. A regra mais específica
// vale: empreendimento + fase > empreendimento > fase > padrão.

const CHAVE_REGRAS = [...CHAVE_SC, 'tratativa-regras'];
const CHAVE_CONFIG = [...CHAVE_SC, 'tratativa-config'];

interface Rascunho {
  id: string | null;
  padrao: boolean;
  emp: string;
  fase: FaseRegra | '';
  responsavel: string;
  avisar: string[];
  prazo: string;
}

export default function RegrasTratativas({ podeEditar }: { podeEditar: boolean }) {
  const regras = useQuery({ queryKey: CHAVE_REGRAS, queryFn: carregarRegras });
  const emps = useEmpreendimentosSc();
  const usuarios = useResponsaveisSc();
  const qc = useQueryClient();
  const [rascunho, setRascunho] = useState<Rascunho | null>(null);

  const nomeEmp = (id: number) => emps.data?.find(e => e.idempreendimento_cv === id)?.nome ?? 'Empreendimento';
  const lista = useMemo(() => ordenarRegras(regras.data ?? [], nomeEmp), [regras.data, emps.data]); // eslint-disable-line react-hooks/exhaustive-deps

  async function excluir(r: RegraTratativa) {
    if (!window.confirm('Excluir esta regra? As tratativas novas passam a seguir a regra mais geral.')) return;
    try {
      await excluirRegra(r.id);
      await qc.invalidateQueries({ queryKey: CHAVE_REGRAS });
    } catch (e) {
      window.alert((e as Error).message);
    }
  }

  const editar = (r: RegraTratativa) => setRascunho({
    id: r.id, padrao: ehRegraPadrao(r), emp: r.idempreendimento_cv != null ? String(r.idempreendimento_cv) : '',
    fase: r.fase ?? '', responsavel: r.responsavel ?? '', avisar: r.avisar, prazo: String(r.prazo_horas),
  });

  return (
    <div className="flex flex-col gap-4">
      <AberturaAutomatica podeEditar={podeEditar} />
      <AvisosDoPrazo podeEditar={podeEditar} />

      <section className={`${CARD} flex flex-col`}>
        <div className="flex flex-wrap items-start justify-between gap-3 p-4">
          <div>
            <p className="text-body font-medium text-zinc-200">Quem cuida</p>
            <p className="text-caption text-zinc-400 max-w-[80ch]">
              Vale a regra mais específica: empreendimento e fase, depois só o empreendimento, depois só a fase e, por último, a padrão.
              O responsável e quem estiver em “Avisar” recebem o aviso no Orbit (sino e Caixa de entrada) quando a tratativa abre e quando o
              prazo vence. O aviso não leva o nome do cliente.
            </p>
          </div>
          {podeEditar && !rascunho && (
            <button type="button" className={BOTAO_PRIMARIO}
              onClick={() => setRascunho({ id: null, padrao: false, emp: '', fase: '', responsavel: '', avisar: [], prazo: String(PRAZO_PADRAO_HORAS) })}>
              <Plus size={14} aria-hidden /> Nova regra
            </button>
          )}
        </div>

        {rascunho && (
          <FormRegra inicial={rascunho} onFechar={() => setRascunho(null)}
            onSalvo={async () => { await qc.invalidateQueries({ queryKey: CHAVE_REGRAS }); setRascunho(null); }} />
        )}

        {regras.isLoading ? <div className="p-4"><Carregando /></div> : regras.error ? (
          <p className="p-4 text-body text-red-300">{(regras.error as Error).message}</p>
        ) : (
          <div className="overflow-x-auto border-t border-zinc-900">
            <table className="w-full text-body">
              <thead>
                <tr className={CAB_TABELA}>
                  <th className="px-4 py-2.5 font-medium">Vale para</th>
                  <th className="px-4 py-2.5 font-medium">Responsável</th>
                  <th className="px-4 py-2.5 font-medium">Avisar também</th>
                  <th className="px-4 py-2.5 font-medium">Prazo</th>
                  {podeEditar && <th className="px-4 py-2.5" />}
                </tr>
              </thead>
              <tbody>
                {lista.map(r => (
                  <tr key={r.id} className={LINHA}>
                    <td className="px-4 py-3 text-zinc-200">
                      {ehRegraPadrao(r) ? 'Padrão (todos os casos sem regra própria)'
                        : [r.idempreendimento_cv != null ? nomeEmp(r.idempreendimento_cv) : 'Todos os empreendimentos',
                           r.fase ? `fase ${FASES_REGRA.find(f => f.id === r.fase)!.label}` : 'todas as fases'].join(' · ')}
                    </td>
                    <td className={`px-4 py-3 ${r.responsavel ? 'text-zinc-300' : 'text-amber-300'}`}>{usuarios.nome(r.responsavel)}</td>
                    <td className="px-4 py-3 text-zinc-400">{r.avisar.length ? r.avisar.map(id => usuarios.nome(id)).join(', ') : 'Ninguém'}</td>
                    <td className="px-4 py-3 text-zinc-300">{horasPorExtenso(r.prazo_horas)}</td>
                    {podeEditar && (
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button type="button" className={LINK} onClick={() => editar(r)}><Pencil size={14} aria-hidden /> Editar</button>
                        {!ehRegraPadrao(r) && (
                          <button type="button" className={`${LINK} ml-3`} onClick={() => excluir(r)}><Trash2 size={14} aria-hidden /> Excluir</button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <CatalogoTratativas podeEditar={podeEditar} />
    </div>
  );
}

function AberturaAutomatica({ podeEditar }: { podeEditar: boolean }) {
  const q = useQuery({ queryKey: CHAVE_CONFIG, queryFn: carregarConfigTratativas });
  const regras = useQuery({ queryKey: CHAVE_REGRAS, queryFn: carregarRegras });
  const padraoComResponsavel = !!regras.data?.some(r => ehRegraPadrao(r) && r.responsavel);
  const [automaticas, setAutomaticas] = useState(false);
  const [neutras, setNeutras] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  useEffect(() => { if (q.data) { setAutomaticas(q.data.automaticas); setNeutras(q.data.neutras); } }, [q.data]);

  const mudou = !!q.data && (automaticas !== q.data.automaticas || neutras !== q.data.neutras);

  async function salvar() {
    setSalvando(true);
    setMsg(null);
    try {
      await salvarConfigTratativas({ automaticas, neutras: automaticas && neutras });
      await q.refetch();
      setMsg({ ok: true, texto: 'Salvo.' });
    } catch (e) {
      setMsg({ ok: false, texto: (e as Error).message });
    }
    setSalvando(false);
  }

  if (q.isLoading) return <Carregando />;
  const ligada = q.data?.automaticas;

  return (
    <section className={`${CARD} p-4 flex flex-col gap-3`}>
      <div>
        <p className="text-body font-medium text-zinc-200">Abertura automática: {ligada ? 'ligada' : 'desligada'}</p>
        <p className="text-caption text-zinc-400 max-w-[80ch]">
          {ligada
            ? 'Toda resposta de cliente com nota negativa (NPS 0 a 6, CSAT 1 ou 2, CES 1 a 3) abre uma tratativa na hora.'
            : 'Nenhuma resposta abre tratativa sozinha. Dá para abrir à mão a partir de uma resposta, no perfil do cliente.'}
        </p>
      </div>
      <label className="inline-flex items-center gap-2 text-body text-zinc-200 cursor-pointer select-none">
        <input type="checkbox" className="accent-blue-500" checked={automaticas} disabled={!podeEditar || (!automaticas && !padraoComResponsavel)} onChange={e => setAutomaticas(e.target.checked)} />
        Abrir tratativa automaticamente para notas negativas
      </label>
      {!padraoComResponsavel && !regras.isLoading && (
        <p role="status" className="text-caption text-amber-300">
          Para ligar, escolha primeiro o responsável na regra padrão (abaixo, em “Quem cuida”). Sem ele, as tratativas abertas sozinhas ficariam sem dono.
        </p>
      )}
      <label className={`inline-flex items-center gap-2 text-body cursor-pointer select-none ${automaticas ? 'text-zinc-200' : 'text-zinc-500'}`}>
        <input type="checkbox" className="accent-blue-500" checked={automaticas && neutras} disabled={!podeEditar || !automaticas}
          onChange={e => setNeutras(e.target.checked)} />
        Abrir também para notas neutras (NPS 7 ou 8, CSAT 3, CES 4)
      </label>
      {podeEditar && (
        <div className="flex items-center gap-3">
          <button type="button" className={BOTAO_PRIMARIO} disabled={!mudou || salvando} onClick={salvar}>
            {salvando && <Loader2 size={14} className="animate-spin" aria-hidden />} Salvar
          </button>
          {msg && <span role={msg.ok ? 'status' : 'alert'} className={`text-caption ${msg.ok ? 'text-emerald-300' : 'text-red-300'}`}>{msg.texto}</span>}
        </div>
      )}
    </section>
  );
}

function FormRegra({ inicial, onFechar, onSalvo }: { inicial: Rascunho; onFechar: () => void; onSalvo: () => Promise<void> }) {
  const emps = useEmpreendimentosSc();
  const usuarios = useResponsaveisSc();
  const [r, setR] = useState(inicial);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const set = <K extends keyof Rascunho>(k: K, v: Rascunho[K]) => setR(x => ({ ...x, [k]: v }));

  async function salvar() {
    setSalvando(true);
    setErro('');
    try {
      await salvarRegra(r.id, {
        idempreendimento_cv: r.emp ? Number(r.emp) : null,
        fase: r.fase || null,
        responsavel: r.responsavel || null,
        avisar: r.avisar,
        prazo_horas: Number(r.prazo) || PRAZO_PADRAO_HORAS,
      });
      await onSalvo();
    } catch (e) {
      setErro((e as Error).message);
    }
    setSalvando(false);
  }

  const rotulo = 'text-caption text-zinc-400';
  return (
    <div className="border-t border-zinc-900 p-4 flex flex-col gap-3 bg-[#0c0c0e]">
      <p className="text-body font-medium text-zinc-200">{r.padrao ? 'Regra padrão' : r.id ? 'Editar regra' : 'Nova regra'}</p>
      {!r.padrao && (
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className={rotulo}>Empreendimento</span>
            <Lista<string> ariaLabel="Empreendimento" valor={r.emp} onChange={v => set('emp', v)} className="w-full"
              opcoes={[{ value: '', label: 'Todos os empreendimentos' },
                ...(emps.data ?? []).map(e => ({ value: String(e.idempreendimento_cv), label: e.nome }))]} />
          </label>
          <label className="flex flex-col gap-1">
            <span className={rotulo}>Fase da jornada</span>
            <Lista<FaseRegra | ''> ariaLabel="Fase da jornada" valor={r.fase} onChange={v => set('fase', v)} className="w-full"
              opcoes={[{ value: '', label: 'Todas as fases' }, ...FASES_REGRA.map(f => ({ value: f.id, label: f.label }))]} />
          </label>
        </div>
      )}
      <div className="grid sm:grid-cols-2 gap-3">
        <label className="flex flex-col gap-1">
          <span className={rotulo}>Responsável{r.padrao ? ' (obrigatório para a abertura automática)' : ''}</span>
          <Lista<string> ariaLabel="Responsável" valor={r.responsavel} onChange={v => set('responsavel', v)} className="w-full"
            opcoes={[{ value: '', label: 'Sem responsável' },
              ...(usuarios.data ?? []).filter(u => u.pode_editar).map(u => ({ value: u.id, label: u.nome }))]} />
        </label>
        <label className="flex flex-col gap-1">
          <span className={rotulo}>Prazo (horas)</span>
          <input type="number" min={1} max={720} className={CAMPO} value={r.prazo} onChange={e => set('prazo', e.target.value)} />
          <span className="text-caption text-zinc-500">{Number(r.prazo) >= 1 ? horasPorExtenso(Number(r.prazo)) : 'De 1 hora a 30 dias'}</span>
        </label>
      </div>
      <fieldset className="flex flex-col gap-1.5">
        <legend className={`${rotulo} mb-1.5`}>Avisar também</legend>
        <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1 max-h-[200px] overflow-y-auto">
          {(usuarios.data ?? []).map(u => (
            <li key={u.id}>
              <label className="inline-flex items-center gap-2 text-body text-zinc-300 cursor-pointer select-none">
                <input type="checkbox" className="accent-blue-500" checked={r.avisar.includes(u.id)}
                  onChange={e => set('avisar', e.target.checked ? [...r.avisar, u.id] : r.avisar.filter(x => x !== u.id))} />
                {u.nome}
              </label>
            </li>
          ))}
        </ul>
        <span className="text-caption text-zinc-500">Só aparece quem tem acesso ao Sucesso do Cliente. Responsável precisa poder editar.</span>
      </fieldset>
      <div className="flex items-center gap-3">
        <button type="button" className={BOTAO_PRIMARIO} disabled={salvando} onClick={salvar}>
          {salvando && <Loader2 size={14} className="animate-spin" aria-hidden />} Salvar regra
        </button>
        <button type="button" className={BOTAO} onClick={onFechar}>Cancelar</button>
        {erro && <span role="alert" className="text-caption text-red-300">{erro}</span>}
      </div>
    </div>
  );
}
