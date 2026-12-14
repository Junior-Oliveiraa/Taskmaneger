import React, { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Paperclip, Trash2 } from 'lucide-react';
import { AREA_TEXTO, BOTAO, BOTAO_PRIMARIO, CAIXA, CAMPO, LINK, Lista } from './kit';
import {
  CHAVE_CATALOGO, TAMANHO_MAX_ANEXO, TIPOS_ANEXO, atualizarTratativa, carregarAnexos, carregarCatalogo, carregarContatos,
  enviarAnexo, excluirAnexo, excluirContato, linkDoAnexo, registrarContato,
} from '../../lib/scTratativaApi';
import {
  CANAIS_CONTATO, PRIORIDADES, duracaoHumana, itensCatalogo, tempoAtePrimeiroRetorno,
  type CanalContato, type Prioridade, type TratativaSc,
} from '../../lib/scTratativa';
import { Filtro } from './Filtros';

// Painel da tratativa — ciclo (fase 3): classificação, contatos com o cliente e anexos.

const dataHora = (ts: string) =>
  new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** ISO → valor do <input type="datetime-local"> no fuso do navegador. */
const paraCampo = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

// ── Classificação ────────────────────────────────────────────────────────────

export function Classificacao({ t, podeEditar, onSalvo }: { t: TratativaSc; podeEditar: boolean; onSalvo: () => Promise<void> }) {
  const catalogo = useQuery({ queryKey: CHAVE_CATALOGO, queryFn: carregarCatalogo, staleTime: 60_000 });
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const itens = catalogo.data ?? [];

  const categorias = useMemo(() => itensCatalogo(itens, 'categoria', { manter: t.categoria_id }), [itens, t.categoria_id]);
  const subcategorias = useMemo(
    () => (t.categoria_id ? itensCatalogo(itens, 'subcategoria', { pai: t.categoria_id, manter: t.subcategoria_id }) : []),
    [itens, t.categoria_id, t.subcategoria_id],
  );
  const setores = useMemo(() => itensCatalogo(itens, 'setor', { manter: t.setor_id }), [itens, t.setor_id]);

  async function mudar(p: Parameters<typeof atualizarTratativa>[1]) {
    setSalvando(true);
    setErro('');
    try {
      await atualizarTratativa(t.id, p);
      await onSalvo();
    } catch (e) {
      setErro((e as Error).message);
    }
    setSalvando(false);
  }

  const desligado = !podeEditar || salvando;
  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-heading font-semibold text-zinc-200">Classificação</h3>
      {catalogo.error && <p role="alert" className="text-caption text-red-300">{(catalogo.error as Error).message}</p>}
      <div className="grid sm:grid-cols-2 gap-3">
        <Filtro rotulo="Categoria">
          <Lista<string> ariaLabel="Categoria" valor={t.categoria_id ?? ''} disabled={desligado} className="w-full" placeholder="Sem categoria"
            opcoes={[{ value: '', label: 'Sem categoria' }, ...categorias.map(c => ({ value: c.id, label: c.ativa ? c.nome : `${c.nome} (inativa)` }))]}
            onChange={v => mudar({ categoria_id: v || null, subcategoria_id: null })} />
        </Filtro>
        <Filtro rotulo="Subcategoria">
          <Lista<string> ariaLabel="Subcategoria" valor={t.subcategoria_id ?? ''} disabled={desligado || !t.categoria_id} className="w-full"
            placeholder={t.categoria_id ? 'Sem subcategoria' : 'Escolha a categoria antes'}
            opcoes={[{ value: '', label: 'Sem subcategoria' }, ...subcategorias.map(c => ({ value: c.id, label: c.ativa ? c.nome : `${c.nome} (inativa)` }))]}
            onChange={v => mudar({ subcategoria_id: v || null })} />
        </Filtro>
        <Filtro rotulo="Setor responsável">
          <Lista<string> ariaLabel="Setor" valor={t.setor_id ?? ''} disabled={desligado} className="w-full" placeholder="Sem setor"
            opcoes={[{ value: '', label: 'Sem setor' }, ...setores.map(c => ({ value: c.id, label: c.ativa ? c.nome : `${c.nome} (inativo)` }))]}
            onChange={v => mudar({ setor_id: v || null })} />
        </Filtro>
        <Filtro rotulo="Prioridade">
          <Lista<Prioridade> ariaLabel="Prioridade" valor={t.prioridade ?? 'normal'} disabled={desligado} className="w-full"
            opcoes={PRIORIDADES.map(p => ({ value: p.id, label: p.label }))} onChange={v => mudar({ prioridade: v })} />
        </Filtro>
      </div>
      {t.status !== 'resolvida' && (t.causa || podeEditar) && <CausaSolucao t={t} podeEditar={podeEditar} onSalvo={onSalvo} />}
      {erro && <p role="alert" className="text-caption text-red-300">{erro}</p>}
    </section>
  );
}

/** Causa e solução podem ser registradas antes de resolver (rascunho que o histórico guarda). */
function CausaSolucao({ t, podeEditar, onSalvo }: { t: TratativaSc; podeEditar: boolean; onSalvo: () => Promise<void> }) {
  const [causa, setCausa] = useState(t.causa ?? '');
  const [solucao, setSolucao] = useState(t.solucao ?? '');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const mudou = causa !== (t.causa ?? '') || solucao !== (t.solucao ?? '');

  async function salvar() {
    setSalvando(true);
    setErro('');
    try {
      await atualizarTratativa(t.id, { causa: causa || null, solucao: solucao || null });
      await onSalvo();
    } catch (e) {
      setErro((e as Error).message);
    }
    setSalvando(false);
  }

  return (
    <div className="flex flex-col gap-2">
      <Filtro rotulo="Causa (obrigatória para resolver)">
        <textarea className={AREA_TEXTO} rows={2} maxLength={4000} value={causa} disabled={!podeEditar} onChange={e => setCausa(e.target.value)} aria-label="Causa" />
      </Filtro>
      <Filtro rotulo="Solução (obrigatória para resolver)">
        <textarea className={AREA_TEXTO} rows={2} maxLength={4000} value={solucao} disabled={!podeEditar} onChange={e => setSolucao(e.target.value)} aria-label="Solução" />
      </Filtro>
      {podeEditar && mudou && (
        <div className="flex items-center gap-3">
          <button type="button" className={BOTAO} disabled={salvando} onClick={salvar}>
            {salvando && <Loader2 size={14} className="animate-spin" aria-hidden />} Salvar causa e solução
          </button>
          {erro && <span role="alert" className="text-caption text-red-300">{erro}</span>}
        </div>
      )}
    </div>
  );
}

// ── Contatos ─────────────────────────────────────────────────────────────────

export function Contatos({ t, podeEditar, nomeUsuario, onSalvo }: {
  t: TratativaSc;
  podeEditar: boolean;
  nomeUsuario: (id: string | null) => string;
  onSalvo: () => Promise<void>;
}) {
  const qc = useQueryClient();
  const chave = ['sc', 'tratativa-contatos', t.id];
  const contatos = useQuery({ queryKey: chave, queryFn: () => carregarContatos(t.id) });
  const [canal, setCanal] = useState<CanalContato>('telefone');
  const [em, setEm] = useState(() => paraCampo(new Date()));
  const [resumo, setResumo] = useState('');
  const [combinado, setCombinado] = useState('');
  const [ate, setAte] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');

  const retorno = tempoAtePrimeiroRetorno(t);

  async function registrar() {
    setSalvando(true);
    setErro('');
    try {
      await registrarContato(t.id, { canal, em: new Date(em).toISOString(), resumo, combinado: combinado || undefined, combinado_ate: ate || null });
      setResumo(''); setCombinado(''); setAte(''); setEm(paraCampo(new Date()));
      await Promise.all([qc.invalidateQueries({ queryKey: chave }), onSalvo()]);
    } catch (e) {
      setErro((e as Error).message);
    }
    setSalvando(false);
  }

  async function excluir(id: string) {
    if (!window.confirm('Excluir este registro de contato?')) return;
    try {
      await excluirContato(id);
      await Promise.all([qc.invalidateQueries({ queryKey: chave }), onSalvo()]);
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-heading font-semibold text-zinc-200">Contatos com o cliente</h3>
      <p className="text-caption text-zinc-400">
        {retorno != null ? `Primeiro retorno ao cliente: ${duracaoHumana(retorno)} depois da abertura.` : 'Ainda sem nenhum contato registrado com o cliente.'}
      </p>

      {podeEditar && (
        <div className={`${CAIXA} p-3 flex flex-col gap-2`}>
          <div className="grid sm:grid-cols-2 gap-3">
            <Filtro rotulo="Canal">
              <Lista<CanalContato> ariaLabel="Canal do contato" valor={canal} onChange={setCanal} className="w-full"
                opcoes={CANAIS_CONTATO.map(c => ({ value: c.id, label: c.label }))} />
            </Filtro>
            <Filtro rotulo="Quando">
              <input type="datetime-local" className={`${CAMPO} w-full`} value={em} max={paraCampo(new Date())} onChange={e => setEm(e.target.value)} aria-label="Data e hora do contato" />
            </Filtro>
          </div>
          <Filtro rotulo="O que foi conversado">
            <textarea className={AREA_TEXTO} rows={2} maxLength={4000} value={resumo} onChange={e => setResumo(e.target.value)} aria-label="Resumo do contato" />
          </Filtro>
          <div className="grid sm:grid-cols-2 gap-3">
            <Filtro rotulo="O que ficou combinado (opcional)">
              <textarea className={AREA_TEXTO} rows={2} maxLength={4000} value={combinado} onChange={e => setCombinado(e.target.value)} aria-label="Combinado" />
            </Filtro>
            <Filtro rotulo="Combinado até (opcional)">
              <input type="date" className={`${CAMPO} w-full`} value={ate} onChange={e => setAte(e.target.value)} aria-label="Data combinada" />
            </Filtro>
          </div>
          <div className="flex items-center gap-3">
            <button type="button" className={BOTAO_PRIMARIO} disabled={!resumo.trim() || !em || salvando} onClick={registrar}>
              {salvando && <Loader2 size={14} className="animate-spin" aria-hidden />} Registrar contato
            </button>
            {erro && <span role="alert" className="text-caption text-red-300">{erro}</span>}
          </div>
        </div>
      )}

      {contatos.isLoading && <p className="text-caption text-zinc-500">Carregando…</p>}
      {contatos.error && <p role="alert" className="text-caption text-red-300">{(contatos.error as Error).message}</p>}
      <ul className="flex flex-col gap-2">
        {(contatos.data ?? []).map(c => (
          <li key={c.id} className={`${CAIXA} px-3 py-2 flex flex-col gap-1`}>
            <span className="flex flex-wrap items-center gap-x-3 text-caption text-zinc-500">
              <span className="text-zinc-300">{CANAIS_CONTATO.find(x => x.id === c.canal)?.label ?? c.canal}</span>
              <span className="tabular-nums">{dataHora(c.em)}</span>
              <span>{nomeUsuario(c.autor)}</span>
              {podeEditar && (
                <button type="button" className={`${LINK} ml-auto`} onClick={() => excluir(c.id)} aria-label="Excluir contato">
                  <Trash2 size={14} aria-hidden />
                </button>
              )}
            </span>
            <p className="text-body text-zinc-200 whitespace-pre-wrap">{c.resumo}</p>
            {c.combinado && (
              <p className="text-caption text-zinc-400 whitespace-pre-wrap">
                Combinado{c.combinado_ate ? ` até ${c.combinado_ate.split('-').reverse().join('/')}` : ''}: {c.combinado}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ── Anexos ───────────────────────────────────────────────────────────────────

export function Anexos({ t, podeEditar }: { t: TratativaSc; podeEditar: boolean }) {
  const qc = useQueryClient();
  const chave = ['sc', 'tratativa-anexos', t.id];
  const anexos = useQuery({ queryKey: chave, queryFn: () => carregarAnexos(t.id) });
  const entrada = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  async function enviar(arquivos: FileList | null) {
    if (!arquivos?.length) return;
    setEnviando(true);
    setErro('');
    try {
      for (const a of Array.from(arquivos)) await enviarAnexo(t.id, a);
    } catch (e) {
      setErro((e as Error).message);
    }
    if (entrada.current) entrada.current.value = '';
    await qc.invalidateQueries({ queryKey: chave });
    setEnviando(false);
  }

  async function abrir(caminho: string) {
    setErro('');
    try {
      window.open(await linkDoAnexo(caminho), '_blank', 'noopener,noreferrer');
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  async function excluir(id: string) {
    if (!window.confirm('Excluir este anexo?')) return;
    try {
      await excluirAnexo(id);
      await qc.invalidateQueries({ queryKey: chave });
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  const tamanho = (b: number) => (b >= 1_048_576 ? `${(b / 1_048_576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-heading font-semibold text-zinc-200">Anexos</h3>
      {podeEditar && (
        <div className="flex flex-wrap items-center gap-3">
          <input ref={entrada} type="file" multiple accept={TIPOS_ANEXO.join(',')} className="hidden" onChange={e => enviar(e.target.files)} aria-label="Escolher arquivos" />
          <button type="button" className={BOTAO} disabled={enviando} onClick={() => entrada.current?.click()}>
            {enviando ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Paperclip size={14} aria-hidden />} Anexar arquivo
          </button>
          <span className="text-caption text-zinc-500">PDF, JPG, PNG ou WebP, até {Math.round(TAMANHO_MAX_ANEXO / 1_048_576)} MB cada. Ficam em área privada.</span>
        </div>
      )}
      {erro && <p role="alert" className="text-caption text-red-300">{erro}</p>}
      {anexos.isLoading && <p className="text-caption text-zinc-500">Carregando…</p>}
      {anexos.data && !anexos.data.length && <p className="text-caption text-zinc-500">Nenhum anexo.</p>}
      <ul className="flex flex-col gap-1.5">
        {(anexos.data ?? []).map(a => (
          <li key={a.id} className={`${CAIXA} px-3 py-2 flex items-center gap-3`}>
            <button type="button" className={`${LINK} min-w-0`} onClick={() => abrir(a.caminho)}>
              <Paperclip size={14} aria-hidden /> <span className="truncate">{a.nome}</span>
            </button>
            <span className="text-caption text-zinc-500 shrink-0">{tamanho(a.tamanho)} · {dataHora(a.criado_em)}</span>
            {podeEditar && (
              <button type="button" className={`${LINK} ml-auto shrink-0`} onClick={() => excluir(a.id)} aria-label={`Excluir ${a.nome}`}>
                <Trash2 size={14} aria-hidden />
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
