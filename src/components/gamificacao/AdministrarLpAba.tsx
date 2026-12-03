import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, ImagePlus, Loader2, Plus, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { usePermissoes } from '../../lib/permissoes';
import { reduzirImagem } from '../../lib/imagem';
import { BLOCO_LABEL, mesclarLp, mover, novoId, type BlocoId, type LpConteudo, type LpDados } from '../../lib/gamLp';
import { REGULAMENTO_PROGRAMA, camposAPreencher } from '../../lib/gamRegulamento';
import ControleSegmentado from '../ControleSegmentado';
import LpPublica from '../parceiros/LpPublica';
import { AREA_TEXTO, Aviso, BOTAO, BOTAO_PRIMARIO, CAIXA, CAMPO, CARD, CARTAO, Carregando, FOCO } from './ui';

// Aba Administrar a LP (etapa 5). Edita o rascunho do conteúdo (gam_lp) e
// mostra a prévia com a mesma página pública. Publicar copia o rascunho para
// o publicado (gam_lp_publicar); a LP só lê o publicado.

const dataHoraBr = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function Campo({ rotulo, valor, onChange, multilinha, placeholder, dica }: {
  rotulo: string; valor: string; onChange: (v: string) => void; multilinha?: boolean; placeholder?: string; dica?: string;
}) {
  return (
    <label className="flex flex-col gap-1 min-w-0">
      <span className="text-caption text-zinc-400">{rotulo}</span>
      {multilinha
        ? <textarea className={`${AREA_TEXTO} min-h-[72px]`} value={valor} placeholder={placeholder} onChange={e => onChange(e.target.value)} />
        : <input className={CAMPO} value={valor} placeholder={placeholder} onChange={e => onChange(e.target.value)} />}
      {dica && <span className="text-caption text-zinc-500">{dica}</span>}
    </label>
  );
}

/** Imagem com envio (reduzida antes) para o bucket público gam-premios/lp. */
function CampoImagem({ rotulo, valor, onChange, onErro }: { rotulo: string; valor: string | null; onChange: (v: string | null) => void; onErro: (m: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState(false);
  async function escolher(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setEnviando(true);
    try {
      const blob = await reduzirImagem(f, 1600);
      const caminho = `lp/${crypto.randomUUID()}.${blob.type === 'image/webp' ? 'webp' : 'jpg'}`;
      const up = await supabase.storage.from('gam-premios').upload(caminho, blob, { contentType: blob.type, cacheControl: '31536000' });
      if (up.error) throw up.error;
      onChange(supabase.storage.from('gam-premios').getPublicUrl(caminho).data.publicUrl);
    } catch (err: any) {
      onErro(`Não foi possível enviar a imagem: ${err?.message ?? err}`);
    }
    setEnviando(false);
  }
  return (
    <div className="flex flex-col gap-1">
      <span className="text-caption text-zinc-400">{rotulo}</span>
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => input.current?.click()} aria-label={valor ? 'Trocar imagem' : 'Enviar imagem'}
          className={`relative h-16 w-28 shrink-0 overflow-hidden rounded-lg border border-zinc-800 bg-[#0c0c0e] flex items-center justify-center text-zinc-500 hover:border-zinc-600 ${FOCO}`}>
          {enviando ? <Loader2 size={16} className="animate-spin" /> : valor ? <img src={valor} alt="" className="h-full w-full object-cover" /> : <ImagePlus size={18} />}
        </button>
        <div className="flex flex-col gap-1">
          <button type="button" onClick={() => input.current?.click()} className={`self-start rounded text-body text-zinc-300 hover:text-zinc-50 ${FOCO}`}>{valor ? 'Trocar' : 'Enviar imagem'}</button>
          {valor && <button type="button" onClick={() => onChange(null)} className={`self-start rounded text-caption text-zinc-500 hover:text-red-400 ${FOCO}`}>Remover</button>}
        </div>
        <input ref={input} type="file" accept="image/*" className="hidden" onChange={escolher} />
      </div>
    </div>
  );
}

/** Lista de itens (slides, vantagens, produtos, dúvidas): adicionar, ocultar, reordenar e excluir. */
function ListaItens<T extends { id: string; visivel: boolean }>({ itens, onChange, rotuloNovo, criar, titulo, children }: {
  itens: T[];
  onChange: (itens: T[]) => void;
  rotuloNovo: string;
  criar: () => T;
  titulo: (item: T, i: number) => string;
  children: (item: T, set: (parcial: Partial<T>) => void) => React.ReactNode;
}) {
  const icone = `size-7 inline-flex items-center justify-center rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-[#1f1f23] disabled:opacity-30 ${FOCO}`;
  return (
    <div className="flex flex-col gap-2">
      {itens.map((it, i) => {
        const set = (p: Partial<T>) => onChange(itens.map((x, j) => (j === i ? { ...x, ...p } : x)));
        return (
          <div key={it.id} className={`${CAIXA} ${it.visivel ? '' : 'opacity-60'}`}>
            <div className="flex items-center gap-1 px-3 py-2 border-b border-zinc-900">
              <span className="min-w-0 flex-1 truncate text-body text-zinc-200">{titulo(it, i) || 'Sem título'}</span>
              <button type="button" className={icone} onClick={() => set({ visivel: !it.visivel } as Partial<T>)} aria-label={it.visivel ? 'Ocultar' : 'Mostrar'} title={it.visivel ? 'Ocultar' : 'Mostrar'}>
                {it.visivel ? <Eye size={14} /> : <EyeOff size={14} />}
              </button>
              <button type="button" className={icone} disabled={i === 0} onClick={() => onChange(mover(itens, i, -1))} aria-label="Subir" title="Subir"><ArrowUp size={14} /></button>
              <button type="button" className={icone} disabled={i === itens.length - 1} onClick={() => onChange(mover(itens, i, 1))} aria-label="Descer" title="Descer"><ArrowDown size={14} /></button>
              <button type="button" className={`${icone} hover:text-red-400`} onClick={() => onChange(itens.filter((_, j) => j !== i))} aria-label="Excluir" title="Excluir"><Trash2 size={14} /></button>
            </div>
            <div className="p-3 grid gap-3 sm:grid-cols-2">{children(it, set)}</div>
          </div>
        );
      })}
      <button type="button" onClick={() => onChange([...itens, criar()])} className={`${BOTAO} self-start`}><Plus size={14} aria-hidden /> {rotuloNovo}</button>
    </div>
  );
}

function Bloco({ titulo, descricao, children }: { titulo: string; descricao?: string; children: React.ReactNode }) {
  return (
    <section className={`${CARTAO} p-4 flex flex-col gap-3`}>
      <header>
        <h3 className="text-heading font-semibold text-zinc-100">{titulo}</h3>
        {descricao && <p className="text-caption text-zinc-400">{descricao}</p>}
      </header>
      {children}
    </section>
  );
}

export default function AdministrarLpAba() {
  const podeEditar = usePermissoes().pode('gamificacao', 'editar');
  const [carregando, setCarregando] = useState(true);
  const [aviso, setAviso] = useState('');
  const [c, setC] = useState<LpConteudo>(() => mesclarLp(null));
  const [salvo, setSalvo] = useState('');
  const [publicado, setPublicado] = useState('');
  const [publicadoEm, setPublicadoEm] = useState<string | null>(null);
  const [vivos, setVivos] = useState<Omit<LpDados, 'conteudo'>>({ campanhas: [], premios: [], etapas: [] });
  const [tela, setTela] = useState<'celular' | 'computador'>('celular');
  const [ocupado, setOcupado] = useState<'' | 'salvar' | 'publicar'>('');

  async function carregar() {
    const [lp, pub] = await Promise.all([
      supabase.from('gam_lp').select('rascunho, publicado, publicado_em').eq('id', 'default').maybeSingle(),
      supabase.rpc('gam_lp_publica'),
    ]);
    if (lp.error) setAviso(lp.error.message);
    const r = mesclarLp(lp.data?.rascunho as any);
    // Regulamento vazio vem preenchido com o padrão, como alteração não salva.
    setC(r.cadastro.regulamento.trim() ? r : { ...r, cadastro: { ...r.cadastro, regulamento: REGULAMENTO_PROGRAMA } });
    setSalvo(JSON.stringify(r));
    setPublicado(JSON.stringify(mesclarLp(lp.data?.publicado as any)));
    setPublicadoEm(lp.data?.publicado_em ?? null);
    const d = (pub.data ?? {}) as LpDados;
    setVivos({ campanhas: d.campanhas ?? [], premios: d.premios ?? [], etapas: d.etapas ?? [] });
    setCarregando(false);
  }
  useEffect(() => { carregar(); }, []);

  const atual = JSON.stringify(c);
  const naoSalvo = atual !== salvo;
  const naoPublicado = atual !== publicado;

  async function salvar(): Promise<boolean> {
    setOcupado('salvar');
    const { error } = await supabase.from('gam_lp').update({ rascunho: c }).eq('id', 'default');
    setOcupado('');
    if (error) { setAviso(`Não foi possível salvar: ${error.message}`); return false; }
    setSalvo(atual);
    return true;
  }

  async function publicar() {
    const faltam = camposAPreencher(c.cadastro.regulamento);
    if (faltam.length) { setAviso(`Preencha o regulamento antes de publicar: ${faltam.join(', ')}`); return; }
    if (naoSalvo && !(await salvar())) return;
    setOcupado('publicar');
    const { error } = await supabase.rpc('gam_lp_publicar');
    setOcupado('');
    if (error) { setAviso(error.message); return; }
    setAviso('LP publicada. Os corretores já veem a nova versão.');
    await carregar();
  }

  const set = <K extends keyof LpConteudo>(k: K, v: Partial<LpConteudo[K]>) => setC(x => ({ ...x, [k]: { ...(x[k] as object), ...v } as LpConteudo[K] }));
  const dadosPrevia: LpDados = useMemo(() => ({ conteudo: c, ...vivos }), [c, vivos]);
  const icone = `size-7 inline-flex items-center justify-center rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-[#1f1f23] disabled:opacity-30 ${FOCO}`;

  if (carregando) return <Carregando />;

  return (
    <div className="flex flex-col gap-4">
      <Aviso texto={aviso} onFechar={() => setAviso('')} />

      {/* Barra de publicação */}
      <div className={`${CARD} sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 px-4 py-3`}>
        <div className="flex items-center gap-2 text-body min-w-0">
          <span className={`size-2 rounded-full shrink-0 ${naoPublicado ? 'bg-amber-400' : 'bg-emerald-400'}`} aria-hidden />
          <span className="text-zinc-200">{naoPublicado ? 'Alterações não publicadas' : 'Tudo publicado'}</span>
          <span className="text-caption text-zinc-500 truncate">
            {publicadoEm ? `· última publicação em ${dataHoraBr(publicadoEm)}` : ''}{naoSalvo ? ' · rascunho não salvo' : ''}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <a href="/programadeparceiros" target="_blank" rel="noopener noreferrer" className={BOTAO}>Abrir LP</a>
          {podeEditar && (
            <>
              <button type="button" className={BOTAO} disabled={!naoSalvo || !!ocupado} onClick={() => { salvar().then(ok => ok && setAviso('Rascunho salvo. Publique para os corretores verem.')); }}>
                {ocupado === 'salvar' && <Loader2 size={14} className="animate-spin" />} Salvar rascunho
              </button>
              <button type="button" className={BOTAO_PRIMARIO} disabled={!naoPublicado || !!ocupado} onClick={publicar}>
                {ocupado === 'publicar' && <Loader2 size={14} className="animate-spin" />} Publicar
              </button>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-4 items-start">
        <fieldset disabled={!podeEditar} className="flex flex-col gap-4 min-w-0">
          <Bloco titulo="Blocos da página" descricao="Ordem e visibilidade das seções da página pública.">
            <div className="flex flex-col divide-y divide-zinc-900">
              {c.blocos.map((b, i) => (
                <div key={b.id} className="flex items-center gap-1 py-1.5">
                  <span className={`flex-1 text-body ${b.visivel ? 'text-zinc-100' : 'text-zinc-500'}`}>{BLOCO_LABEL[b.id as BlocoId]}</span>
                  <button type="button" className={icone} onClick={() => setC(x => ({ ...x, blocos: x.blocos.map((y, j) => (j === i ? { ...y, visivel: !y.visivel } : y)) }))}
                    aria-label={b.visivel ? 'Ocultar bloco' : 'Mostrar bloco'} title={b.visivel ? 'Ocultar' : 'Mostrar'}>
                    {b.visivel ? <Eye size={14} /> : <EyeOff size={14} />}
                  </button>
                  <button type="button" className={icone} disabled={i === 0} onClick={() => setC(x => ({ ...x, blocos: mover(x.blocos, i, -1) }))} aria-label="Subir"><ArrowUp size={14} /></button>
                  <button type="button" className={icone} disabled={i === c.blocos.length - 1} onClick={() => setC(x => ({ ...x, blocos: mover(x.blocos, i, 1) }))} aria-label="Descer"><ArrowDown size={14} /></button>
                </div>
              ))}
            </div>
          </Bloco>

          <Bloco titulo="Abertura e slides" descricao="Slides aparecem só com imagem e dentro do período (se informado).">
            <Campo rotulo="Chamada principal" valor={c.abertura.titulo} onChange={v => set('abertura', { titulo: v })} />
            <Campo rotulo="Texto" valor={c.abertura.texto} onChange={v => set('abertura', { texto: v })} multilinha />
            <div className="grid gap-3 sm:grid-cols-2">
              <Campo rotulo="Botão de participar" valor={c.abertura.botao_participar} onChange={v => set('abertura', { botao_participar: v })} />
              <Campo rotulo="Botão de entrar" valor={c.abertura.botao_entrar} onChange={v => set('abertura', { botao_entrar: v })} />
            </div>
            <Campo rotulo="Nota abaixo dos botões" valor={c.abertura.nota} onChange={v => set('abertura', { nota: v })} />

            <ListaItens itens={c.abertura.slides} onChange={slides => set('abertura', { slides })} rotuloNovo="Slide"
              criar={() => ({ id: novoId('s'), imagem: null, titulo: '', texto: '', botao: '', link: '', visivel: true, inicio: null, fim: null })}
              titulo={s => s.titulo}>
              {(s, up) => (
                <>
                  <CampoImagem rotulo="Imagem" valor={s.imagem} onChange={imagem => up({ imagem })} onErro={setAviso} />
                  <div className="grid gap-3">
                    <Campo rotulo="Título" valor={s.titulo} onChange={titulo => up({ titulo })} />
                    <Campo rotulo="Texto" valor={s.texto} onChange={texto => up({ texto })} />
                  </div>
                  <Campo rotulo="Texto do botão" valor={s.botao} onChange={botao => up({ botao })} placeholder="Opcional" />
                  <Campo rotulo="Link do botão" valor={s.link} onChange={link => up({ link })} placeholder="https://" />
                  <label className="flex flex-col gap-1"><span className="text-caption text-zinc-400">Exibir a partir de</span>
                    <input type="date" className={CAMPO} value={s.inicio ?? ''} onChange={e => up({ inicio: e.target.value || null })} /></label>
                  <label className="flex flex-col gap-1"><span className="text-caption text-zinc-400">Exibir até</span>
                    <input type="date" className={CAMPO} value={s.fim ?? ''} onChange={e => up({ fim: e.target.value || null })} /></label>
                </>
              )}
            </ListaItens>
          </Bloco>

          <Bloco titulo="Vantagens">
            <Campo rotulo="Título" valor={c.vantagens.titulo} onChange={v => set('vantagens', { titulo: v })} />
            <Campo rotulo="Texto" valor={c.vantagens.texto} onChange={v => set('vantagens', { texto: v })} />
            <ListaItens itens={c.vantagens.itens} onChange={itens => set('vantagens', { itens })} rotuloNovo="Vantagem"
              criar={() => ({ id: novoId('v'), titulo: '', texto: '', imagem: null, visivel: true })} titulo={v => v.titulo}>
              {(v, up) => (
                <>
                  <div className="grid gap-3">
                    <Campo rotulo="Título" valor={v.titulo} onChange={titulo => up({ titulo })} />
                    <Campo rotulo="Texto" valor={v.texto} onChange={texto => up({ texto })} multilinha />
                  </div>
                  <CampoImagem rotulo="Imagem (opcional)" valor={v.imagem} onChange={imagem => up({ imagem })} onErro={setAviso} />
                </>
              )}
            </ListaItens>
          </Bloco>

          <Bloco titulo="Empreendimentos" descricao="Cards da seção Empreendimentos da LP: foto, nome, situação, bairro, quartos, área e link. Não indique o padrão (MCMV, médio ou alto).">
            <Campo rotulo="Título" valor={c.produtos.titulo} onChange={v => set('produtos', { titulo: v })} />
            <Campo rotulo="Texto" valor={c.produtos.texto} onChange={v => set('produtos', { texto: v })} />
            <ListaItens itens={c.produtos.itens} onChange={itens => set('produtos', { itens })} rotuloNovo="Empreendimento"
              criar={() => ({ id: novoId('p'), nome: '', resumo: '', foto: null, botao: 'Conhecer', link: '', visivel: true })} titulo={p => p.nome}>
              {(p, up) => (
                <>
                  <CampoImagem rotulo="Foto" valor={p.foto} onChange={foto => up({ foto })} onErro={setAviso} />
                  <div className="grid gap-3">
                    <Campo rotulo="Nome" valor={p.nome} onChange={nome => up({ nome })} />
                    <Campo rotulo="Resumo" valor={p.resumo} onChange={resumo => up({ resumo })} multilinha />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Campo rotulo="Situação" valor={p.situacao ?? ''} onChange={situacao => up({ situacao })} placeholder="Lançamento" />
                    <Campo rotulo="Bairro" valor={p.bairro ?? ''} onChange={bairro => up({ bairro })} placeholder="Jatiúca" />
                    <Campo rotulo="Quartos" valor={p.quartos ?? ''} onChange={quartos => up({ quartos })} placeholder="2 a 3 quartos" />
                    <Campo rotulo="Área" valor={p.area ?? ''} onChange={area => up({ area })} placeholder="52 a 91 m²" />
                  </div>
                  <Campo rotulo="Texto do botão" valor={p.botao} onChange={botao => up({ botao })} />
                  <Campo rotulo="Link do site" valor={p.link} onChange={link => up({ link })} placeholder="https://" />
                </>
              )}
            </ListaItens>
          </Bloco>

          <Bloco titulo="Campanhas e prêmios" descricao="As campanhas ativas, os pontos por etapa e os prêmios da loja entram automaticamente. Valor estimado só nos prêmios marcados em Prêmios e resgates.">
            <Campo rotulo="Título" valor={c.campanhas.titulo} onChange={v => set('campanhas', { titulo: v })} />
            <Campo rotulo="Texto" valor={c.campanhas.texto} onChange={v => set('campanhas', { texto: v })} multilinha />
            <Campo rotulo="Título dos prêmios" valor={c.campanhas.titulo_premios} onChange={v => set('campanhas', { titulo_premios: v })} />
          </Bloco>

          <Bloco titulo="Cadastro, regulamento e dúvidas">
            <Campo rotulo="Chamada final" valor={c.cadastro.titulo} onChange={v => set('cadastro', { titulo: v })} />
            <Campo rotulo="Texto" valor={c.cadastro.texto} onChange={v => set('cadastro', { texto: v })} multilinha />
            <Campo rotulo="Texto do botão" valor={c.cadastro.botao} onChange={v => set('cadastro', { botao: v })} />
            <Campo rotulo="Regulamento do programa" valor={c.cadastro.regulamento} onChange={v => set('cadastro', { regulamento: v })} multilinha
              dica="Valide com o jurídico antes de publicar. Os trechos entre [colchetes] precisam ser preenchidos; a LP não publica enquanto houver algum." />
            <ListaItens itens={c.cadastro.faq} onChange={faq => set('cadastro', { faq })} rotuloNovo="Pergunta"
              criar={() => ({ id: novoId('f'), pergunta: '', resposta: '', visivel: true })} titulo={f => f.pergunta}>
              {(f, up) => (
                <>
                  <Campo rotulo="Pergunta" valor={f.pergunta} onChange={pergunta => up({ pergunta })} />
                  <Campo rotulo="Resposta" valor={f.resposta} onChange={resposta => up({ resposta })} multilinha />
                </>
              )}
            </ListaItens>
          </Bloco>

          <Bloco titulo="Contato e suporte">
            <Campo rotulo="WhatsApp (com DDI e DDD)" valor={c.contato.whatsapp} onChange={v => set('contato', { whatsapp: v })} placeholder="5582999999999" />
            <Campo rotulo="Quem não está no CV" valor={c.contato.texto_sem_cadastro} onChange={v => set('contato', { texto_sem_cadastro: v })} multilinha />
            <Campo rotulo="Esqueceu a senha" valor={c.contato.texto_suporte} onChange={v => set('contato', { texto_suporte: v })} multilinha />
          </Bloco>

          <Bloco titulo="Área do corretor" descricao="Textos de apoio que aparecem depois do login.">
            <Campo rotulo="Início" valor={c.area.boas_vindas} onChange={v => set('area', { boas_vindas: v })} />
            <Campo rotulo="Loja" valor={c.area.texto_loja} onChange={v => set('area', { texto_loja: v })} />
            <Campo rotulo="Rankings" valor={c.area.texto_rankings} onChange={v => set('area', { texto_rankings: v })} />
          </Bloco>
        </fieldset>

        {/* Prévia: a mesma página pública, com o rascunho. */}
        <section className={`${CARD} xl:sticky xl:top-20 flex flex-col overflow-hidden`}>
          <header className="flex items-center justify-between gap-3 px-4 py-3 border-b border-zinc-900">
            <h3 className="text-heading font-semibold text-zinc-100">Prévia do rascunho</h3>
            <ControleSegmentado<'celular' | 'computador'> ariaLabel="Tamanho da prévia"
              opcoes={[{ id: 'celular', label: 'Celular' }, { id: 'computador', label: 'Computador' }]} valor={tela} onChange={setTela} />
          </header>
          <div className="bg-[#0c0c0e] p-3 max-h-[calc(100vh-11rem)] overflow-auto scrollbar-minimal">
            <div className={`mx-auto overflow-hidden rounded-xl border border-zinc-800 ${tela === 'celular' ? 'w-[390px] max-w-full' : 'w-full'}`}>
              <LpPublica dados={dadosPrevia} onEntrar={() => {}} onParticipar={() => {}} previa />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

