import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { BOTAO, BOTAO_PRIMARIO, CARD, CAMPO, Carregando, LINK, Lista } from './kit';
import { CHAVE_SC } from '../../lib/sucessoClienteApi';
import {
  CHAVE_CATALOGO, carregarCatalogo, carregarConfigTratativas, excluirCatalogo, salvarAvisosTratativas, salvarCatalogo,
} from '../../lib/scTratativaApi';
import { itensCatalogo, type ItemCatalogo } from '../../lib/scTratativa';
import { useResponsaveisSc } from './dados';
import { Filtro } from './Filtros';

// Regras e avisos — ciclo das tratativas (fase 3): aviso antes do vencimento,
// escalada ao gestor e o catálogo de categorias, subcategorias e setores.
// Aviso e escalada nascem DESLIGADOS e avisam só dentro do Orbit.

const CHAVE_CONFIG = [...CHAVE_SC, 'tratativa-config'];
const HORAS_SUGERIDAS = 12;

export function AvisosDoPrazo({ podeEditar }: { podeEditar: boolean }) {
  const q = useQuery({ queryKey: CHAVE_CONFIG, queryFn: carregarConfigTratativas });
  const usuarios = useResponsaveisSc();
  const [antecipar, setAntecipar] = useState(false);
  const [horas, setHoras] = useState(String(HORAS_SUGERIDAS));
  const [escalar, setEscalar] = useState(false);
  const [gestores, setGestores] = useState<string[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);

  useEffect(() => {
    if (!q.data) return;
    setAntecipar(q.data.avisoHoras != null);
    setHoras(String(q.data.avisoHoras ?? HORAS_SUGERIDAS));
    setEscalar(q.data.escalarGestor);
    setGestores(q.data.gestores);
  }, [q.data]);

  const avisoHoras = antecipar ? Number(horas) : null;
  const mudou = !!q.data && (
    avisoHoras !== q.data.avisoHoras || escalar !== q.data.escalarGestor
    || gestores.length !== q.data.gestores.length || gestores.some(g => !q.data!.gestores.includes(g))
  );
  const horasValidas = !antecipar || (Number.isInteger(avisoHoras) && avisoHoras! >= 1 && avisoHoras! <= 168);
  const gestoresOk = !escalar || gestores.length > 0;

  async function salvar() {
    setSalvando(true);
    setMsg(null);
    try {
      await salvarAvisosTratativas({ avisoHoras, escalarGestor: escalar, gestores });
      await q.refetch();
      setMsg({ ok: true, texto: 'Salvo.' });
    } catch (e) {
      setMsg({ ok: false, texto: (e as Error).message });
    }
    setSalvando(false);
  }

  if (q.isLoading) return <Carregando />;
  return (
    <section className={`${CARD} p-4 flex flex-col gap-3`}>
      <div>
        <p className="text-body font-medium text-zinc-200">Prazo e gestores</p>
        <p className="text-caption text-zinc-400 max-w-[80ch]">
          Os dois avisos abaixo estão desligados até você ligar. Chegam só no Orbit (sino e Caixa de entrada), sem o nome do cliente,
          e cada um sai uma vez por tratativa. Quem é avisado antes do vencimento: o responsável e quem está em “Avisar também” na regra.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex items-center gap-2 text-body text-zinc-200 cursor-pointer select-none">
          <input type="checkbox" className="accent-blue-500" checked={antecipar} disabled={!podeEditar} onChange={e => setAntecipar(e.target.checked)} />
          Avisar antes de vencer, com antecedência de
        </label>
        <input type="number" min={1} max={168} className={`${CAMPO} w-[90px]`} value={horas} disabled={!podeEditar || !antecipar}
          onChange={e => setHoras(e.target.value)} aria-label="Horas de antecedência" />
        <span className="text-body text-zinc-300">horas</span>
      </div>
      {!horasValidas && <p role="alert" className="text-caption text-red-300">A antecedência vai de 1 a 168 horas.</p>}

      <label className="inline-flex items-center gap-2 text-body text-zinc-200 cursor-pointer select-none">
        <input type="checkbox" className="accent-blue-500" checked={escalar} disabled={!podeEditar} onChange={e => setEscalar(e.target.checked)} />
        Escalar ao gestor quando o prazo vencer sem resolução
      </label>

      <fieldset className="flex flex-col gap-1.5">
        <legend className="text-caption text-zinc-400 mb-1.5">Gestores (recebem a escalada)</legend>
        <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1 max-h-[200px] overflow-y-auto">
          {(usuarios.data ?? []).map(u => (
            <li key={u.id}>
              <label className="inline-flex items-center gap-2 text-body text-zinc-300 cursor-pointer select-none">
                <input type="checkbox" className="accent-blue-500" checked={gestores.includes(u.id)} disabled={!podeEditar}
                  onChange={e => setGestores(g => (e.target.checked ? [...g, u.id] : g.filter(x => x !== u.id)))} />
                {u.nome}
              </label>
            </li>
          ))}
        </ul>
        {!gestoresOk && <span role="alert" className="text-caption text-red-300">Escolha ao menos um gestor para ligar a escalada.</span>}
      </fieldset>

      {podeEditar && (
        <div className="flex items-center gap-3">
          <button type="button" className={BOTAO_PRIMARIO} disabled={!mudou || salvando || !horasValidas || !gestoresOk} onClick={salvar}>
            {salvando && <Loader2 size={14} className="animate-spin" aria-hidden />} Salvar
          </button>
          {msg && <span role={msg.ok ? 'status' : 'alert'} className={`text-caption ${msg.ok ? 'text-emerald-300' : 'text-red-300'}`}>{msg.texto}</span>}
        </div>
      )}
    </section>
  );
}

// ── Catálogo ─────────────────────────────────────────────────────────────────

export function CatalogoTratativas({ podeEditar }: { podeEditar: boolean }) {
  const q = useQuery({ queryKey: CHAVE_CATALOGO, queryFn: carregarCatalogo });
  const qc = useQueryClient();
  const [erro, setErro] = useState('');
  const itens = q.data ?? [];
  const categorias = useMemo(() => itensCatalogo(itens, 'categoria', { incluirInativos: true }), [itens]);
  const setores = useMemo(() => itensCatalogo(itens, 'setor', { incluirInativos: true }), [itens]);

  async function agir(fn: () => Promise<unknown>) {
    setErro('');
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: CHAVE_CATALOGO });
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  if (q.isLoading) return <Carregando />;
  return (
    <section className={`${CARD} p-4 flex flex-col gap-4`}>
      <div>
        <p className="text-body font-medium text-zinc-200">Categorias, subcategorias e setores</p>
        <p className="text-caption text-zinc-400 max-w-[80ch]">
          Usados para classificar as tratativas. O que já foi usado não pode ser excluído, só desativado (some das listas de escolha, mas
          continua nas tratativas antigas). A reincidência considera a mesma unidade e categoria em até 90 dias.
        </p>
      </div>
      {erro && <p role="alert" className="text-caption text-red-300">{erro}</p>}

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="flex flex-col gap-3">
          <p className="text-body text-zinc-200">Categorias</p>
          {categorias.map(c => (
            <div key={c.id} className="flex flex-col gap-1.5">
              <LinhaItem item={c} podeEditar={podeEditar} onSalvar={p => agir(() => salvarCatalogo(c.id, { tipo: 'categoria', ...p, ordem: c.ordem }))}
                onExcluir={() => agir(() => excluirCatalogo(c.id))} />
              <div className="ml-5 flex flex-col gap-1.5">
                {itensCatalogo(itens, 'subcategoria', { pai: c.id, incluirInativos: true }).map(s => (
                  <LinhaItem key={s.id} item={s} podeEditar={podeEditar}
                    onSalvar={p => agir(() => salvarCatalogo(s.id, { tipo: 'subcategoria', pai_id: c.id, ...p, ordem: s.ordem }))}
                    onExcluir={() => agir(() => excluirCatalogo(s.id))} />
                ))}
                {podeEditar && <NovoItem rotulo={`Nova subcategoria de ${c.nome}`} onCriar={nome => agir(() => salvarCatalogo(null, { tipo: 'subcategoria', nome, pai_id: c.id }))} />}
              </div>
            </div>
          ))}
          {podeEditar && <NovoItem rotulo="Nova categoria" onCriar={nome => agir(() => salvarCatalogo(null, { tipo: 'categoria', nome, ordem: categorias.length + 1 }))} />}
        </div>

        <div className="flex flex-col gap-3">
          <p className="text-body text-zinc-200">Setores</p>
          {setores.map(s => (
            <LinhaItem key={s.id} item={s} podeEditar={podeEditar} onSalvar={p => agir(() => salvarCatalogo(s.id, { tipo: 'setor', ...p, ordem: s.ordem }))}
              onExcluir={() => agir(() => excluirCatalogo(s.id))} />
          ))}
          {podeEditar && <NovoItem rotulo="Novo setor" onCriar={nome => agir(() => salvarCatalogo(null, { tipo: 'setor', nome, ordem: setores.length + 1 }))} />}
        </div>
      </div>
    </section>
  );
}

function LinhaItem({ item, podeEditar, onSalvar, onExcluir }: {
  item: ItemCatalogo;
  podeEditar: boolean;
  onSalvar: (p: { nome: string; ativa: boolean }) => void;
  onExcluir: () => void;
}) {
  const [nome, setNome] = useState(item.nome);
  useEffect(() => setNome(item.nome), [item.nome]);
  return (
    <div className="flex items-center gap-2">
      <input className={`${CAMPO} flex-1 min-w-0 ${item.ativa ? '' : 'opacity-60'}`} value={nome} disabled={!podeEditar} maxLength={80}
        aria-label={`Nome: ${item.nome}`} onChange={e => setNome(e.target.value)}
        onBlur={() => { if (nome.trim() && nome.trim() !== item.nome) onSalvar({ nome: nome.trim(), ativa: item.ativa }); else setNome(item.nome); }} />
      {podeEditar && (
        <>
          <button type="button" className={LINK} onClick={() => onSalvar({ nome: item.nome, ativa: !item.ativa })}>
            {item.ativa ? 'Desativar' : 'Ativar'}
          </button>
          <button type="button" className={LINK} aria-label={`Excluir ${item.nome}`} onClick={() => { if (window.confirm(`Excluir "${item.nome}"?`)) onExcluir(); }}>
            <Trash2 size={14} aria-hidden />
          </button>
        </>
      )}
    </div>
  );
}

function NovoItem({ rotulo, onCriar }: { rotulo: string; onCriar: (nome: string) => void }) {
  const [nome, setNome] = useState('');
  return (
    <div className="flex items-center gap-2">
      <input className={`${CAMPO} flex-1 min-w-0`} value={nome} maxLength={80} placeholder={rotulo} aria-label={rotulo} onChange={e => setNome(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && nome.trim()) { onCriar(nome.trim()); setNome(''); } }} />
      <button type="button" className={BOTAO} disabled={!nome.trim()} onClick={() => { onCriar(nome.trim()); setNome(''); }}>
        <Plus size={14} aria-hidden /> Adicionar
      </button>
    </div>
  );
}
