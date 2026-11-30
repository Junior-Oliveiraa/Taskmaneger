import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, History, Pencil, Plus, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import ControleSegmentado from '../ControleSegmentado';
import { Aviso, CARD, Carregando, FOCO, Vazio } from './ui';

// Auditoria da Gamificação (etapa 6): quem mudou o quê e quando. Só master e
// administrador (o banco recusa os demais). Os registros são gravados pelos
// gatilhos gam_auditar desde a etapa 1; aqui só se lê (gam_auditoria_lista).

interface Registro {
  id: number; em: string; tabela: string; registro: string | null; acao: 'insert' | 'update' | 'delete';
  antes: Record<string, unknown> | null; depois: Record<string, unknown> | null;
  usuario_id: string | null; usuario: string; alvo: string | null;
}

type Periodo = 'hoje' | '7' | '30' | '90';

export const TABELA: Record<string, string> = {
  gam_participantes: 'Participante',
  gam_imobiliarias: 'Imobiliária',
  gam_vinculos: 'Vínculo com imobiliária',
  gam_periodos: 'Período de resgate',
  gam_config: 'Configuração do programa',
  gam_etapas_pontuacao: 'Pontos por etapa',
  gam_lancamentos: 'Retirada de pontos',
  gam_premios: 'Prêmio',
  gam_resgates: 'Resgate',
  gam_rankings: 'Ranking',
  gam_visibilidade: 'Visibilidade de ranking',
  gam_campanhas: 'Campanha',
  gam_campanha_metas: 'Meta de campanha',
  gam_campanha_pesos: 'Peso de empreendimento',
  gam_campanha_premios: 'Prêmio de campanha',
  gam_campanha_ganhadores: 'Ganhador de campanha',
  gam_contestacoes: 'Pedido de revisão',
  gam_lp: 'LP do Programa de Parceiros',
};

const CAMPO: Record<string, string> = {
  nome: 'Nome', situacao: 'Situação', bloqueio_motivo: 'Motivo do bloqueio', pontos: 'Pontos', valor_reais: 'Valor (R$)',
  estoque: 'Estoque', ativo: 'Ativo', ativa: 'Pontua', forma: 'Forma', lancamento_em: 'Lançamento do programa',
  dias_resgate_apos_fim: 'Dias de resgate após o fim', inicio: 'Início', fim: 'Fim', fim_acumulo: 'Fim do acúmulo',
  limite_resgate: 'Limite de resgate', publicado: 'Publicado', nivel: 'Nível', papel: 'Papel', papel_manual: 'Papel ajustado',
  auth_user_id: 'Acesso (login)', ativado_em: 'Ativado em', motivo: 'Motivo', pontos_ranking: 'Pontos de ranking',
  pontos_troca: 'Pontos de troca', motivo_recusa: 'Motivo da recusa', resposta: 'Resposta', regulamento: 'Regulamento',
  ativada_em: 'Ativada em', resultado_previo_em: 'Resultado prévio em', ganhadores_em: 'Ganhadores em', descricao: 'Descrição',
  mostrar_valor_lp: 'Valor estimado na LP', foto_url: 'Foto', capa_url: 'Capa', imobiliaria_id: 'Imobiliária',
  no_cv: 'No CV', autoriza_nome_ranking: 'Autoriza nome', autoriza_foto_ranking: 'Autoriza foto', foto_path: 'Foto do corretor',
  peso: 'Peso', quantidade: 'Quantidade', janela: 'Janela', bonus: 'Bônus', saldo: 'Vai para', posicao: 'Posição',
  classificacoes: 'Classificações', empreendimentos: 'Empreendimentos', imobiliarias: 'Imobiliárias', bonus_teto: 'Teto de bônus',
  contestacao_dias: 'Dias de contestação', pesos_saldo: 'Peso vai para', etapa: 'Etapa', tipo: 'Tipo', perfil: 'Perfil',
  mensagem: 'Mensagem', email: 'E-mail', telefone: 'Telefone', creci: 'CRECI', cnpj: 'CNPJ', ordem: 'Ordem',
};
const IGNORAR = new Set(['atualizado_em', 'atualizado_por', 'criado_em', 'criado_por', 'id', 'rascunho', 'publicado', 'publicado_por', 'ativada_por', 'ganhadores_por', 'aprovado_por', 'entregue_por', 'recusado_por', 'respondido_por']);

const hora = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const diaChave = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

function fmt(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Sim' : 'Não';
  if (typeof v === 'number') return v.toLocaleString('pt-BR');
  if (typeof v === 'string') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return new Date(`${v}T12:00:00`).toLocaleDateString('pt-BR');
    if (/^\d{4}-\d{2}-\d{2}T/.test(v)) return new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    return v.length > 120 ? `${v.slice(0, 120)}…` : v;
  }
  const s = JSON.stringify(v);
  return s.length > 120 ? `${s.slice(0, 120)}…` : s;
}

/** Campos que mudaram (update) ou os preenchidos (insert/delete). */
function mudancas(r: Registro): { campo: string; antes: unknown; depois: unknown }[] {
  const a = r.antes ?? {}, d = r.depois ?? {};
  const chaves = [...new Set([...Object.keys(a), ...Object.keys(d)])].filter(k => !IGNORAR.has(k));
  if (r.acao === 'update') return chaves.filter(k => JSON.stringify(a[k]) !== JSON.stringify(d[k])).map(k => ({ campo: k, antes: a[k], depois: d[k] }));
  const fonte = r.acao === 'insert' ? d : a;
  return chaves.filter(k => fonte[k] !== null && fonte[k] !== '' && !k.endsWith('_id')).map(k => ({ campo: k, antes: r.acao === 'delete' ? a[k] : undefined, depois: r.acao === 'insert' ? d[k] : undefined }));
}

function frase(r: Registro): string {
  if (r.tabela === 'gam_lp') return 'publicou a LP do Programa de Parceiros';
  if (r.tabela === 'gam_lancamentos') {
    const d = r.depois ?? {};
    return `retirou ${Math.abs(Number(d.pontos_ranking ?? 0))} de ranking e ${Math.abs(Number(d.pontos_troca ?? 0))} de troca`;
  }
  const verbo = r.acao === 'insert' ? 'criou' : r.acao === 'delete' ? 'excluiu' : 'alterou';
  const oQue = (TABELA[r.tabela] ?? r.tabela).toLowerCase();
  if (r.tabela === 'gam_etapas_pontuacao') return `${verbo} os pontos da etapa ${fmt((r.depois ?? r.antes)?.etapa)}`;
  return `${verbo} ${r.acao === 'insert' ? (oQue.startsWith('a') ? 'a ' : 'o ') : ''}${oQue}`;
}

export default function AuditoriaAba() {
  const [periodo, setPeriodo] = useState<Periodo>('7');
  const [tabela, setTabela] = useState('');
  const [usuario, setUsuario] = useState('');
  const [lista, setLista] = useState<Registro[] | null>(null);
  const [erro, setErro] = useState('');
  const [aberto, setAberto] = useState<number | null>(null);

  useEffect(() => {
    setLista(null);
    const hoje = new Date();
    const de = new Date(hoje);
    de.setDate(de.getDate() - (periodo === 'hoje' ? 0 : Number(periodo) - 1));
    const iso = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
    supabase.rpc('gam_auditoria_lista', { p_de: iso(de), p_ate: iso(hoje), p_usuario: null, p_tabela: tabela || null, p_limite: 1000 })
      .then(({ data, error }) => { if (error) { setErro(error.message); setLista([]); } else setLista((data ?? []) as Registro[]); });
  }, [periodo, tabela]);

  const pessoas = useMemo(() => [...new Map((lista ?? []).map(r => [r.usuario_id ?? 'sistema', r.usuario])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR')), [lista]);
  const filtrada = (lista ?? []).filter(r => !usuario || (r.usuario_id ?? 'sistema') === usuario);
  const grupos = useMemo(() => {
    const m = new Map<string, Registro[]>();
    for (const r of filtrada) { const k = diaChave(r.em); m.set(k, [...(m.get(k) ?? []), r]); }
    return [...m.entries()];
  }, [filtrada]);

  const select = 'h-8 rounded-lg bg-[#0c0c0e] border border-zinc-800 px-3 text-body text-zinc-100 [color-scheme:dark]';

  return (
    <div className="flex flex-col gap-4">
      <Aviso texto={erro} onFechar={() => setErro('')} />
      <section aria-label="Histórico de alterações" className={`flex flex-col ${CARD}`}>
        <header className="flex items-center justify-between gap-3 px-4 py-3 border-b border-zinc-900 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-heading font-semibold text-zinc-100 mr-1">Histórico</h2>
            <select className={select} value={tabela} onChange={e => setTabela(e.target.value)} aria-label="Tipo de registro">
              <option value="">Todos os tipos</option>
              {Object.entries(TABELA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <select className={select} value={usuario} onChange={e => setUsuario(e.target.value)} aria-label="Pessoa">
              <option value="">Todas as pessoas</option>
              {pessoas.map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}
            </select>
          </div>
          <ControleSegmentado<Periodo> ariaLabel="Período" valor={periodo} onChange={setPeriodo}
            opcoes={[{ id: 'hoje', label: 'Hoje' }, { id: '7', label: '7 dias' }, { id: '30', label: '30 dias' }, { id: '90', label: '90 dias' }]} />
        </header>

        {lista == null ? (
          <div className="p-4"><Carregando /></div>
        ) : filtrada.length === 0 ? (
          <Vazio icone={History} titulo="Nenhuma alteração neste período" texto="Mude o período ou os filtros para ver mais." />
        ) : (
          <ul aria-label="Alterações">
            {grupos.map(([dia, regs]) => (
              <React.Fragment key={dia}>
                <li role="presentation" className="sticky top-0 z-10 px-4 py-1.5 bg-[#121214] border-b border-zinc-900 text-caption font-semibold text-zinc-300">
                  {dia.charAt(0).toUpperCase() + dia.slice(1)}
                </li>
                {regs.map(r => {
                  const muds = mudancas(r);
                  const Icone = r.acao === 'insert' ? Plus : r.acao === 'delete' ? Trash2 : Pencil;
                  const aberta = aberto === r.id;
                  const resumo = r.acao === 'update' ? muds.slice(0, 2).map(m => `${CAMPO[m.campo] ?? m.campo.replace(/_/g, ' ')}: ${fmt(m.antes)} → ${fmt(m.depois)}`).join(' · ') : '';
                  return (
                    <li key={r.id} className="border-b border-zinc-900 last:border-0">
                      <button type="button" onClick={() => setAberto(aberta ? null : r.id)} aria-expanded={aberta}
                        className={`w-full flex items-start gap-3 px-4 py-3 text-left hover:bg-[#161619] transition-colors ${FOCO}`}>
                        <span className={`mt-0.5 size-6 shrink-0 inline-flex items-center justify-center rounded-md border border-white/10 bg-[#1f1f23] ${r.acao === 'delete' ? 'text-red-400' : r.acao === 'insert' ? 'text-emerald-400' : 'text-zinc-300'}`}>
                          <Icone size={12} aria-hidden />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-body text-zinc-200">
                            <span className="font-medium text-zinc-100">{r.usuario}</span> {frase(r)}
                            {r.alvo && <> · <span className="text-zinc-100">{r.alvo}</span></>}
                          </span>
                          {resumo && <span className="block truncate text-caption text-zinc-500">{resumo}{muds.length > 2 ? ` · +${muds.length - 2}` : ''}</span>}
                        </span>
                        <span className="shrink-0 text-caption text-zinc-500 tabular-nums">{hora(r.em)}</span>
                        <ChevronDown size={14} className={`mt-1 shrink-0 text-zinc-500 transition-transform ${aberta ? 'rotate-180' : ''}`} aria-hidden />
                      </button>
                      {aberta && (
                        <div className="px-4 pb-3 pl-13">
                          {muds.length === 0 ? (
                            <p className="text-caption text-zinc-500">Sem detalhes de campos.</p>
                          ) : (
                            <table className="w-full text-body">
                              <thead>
                                <tr className="text-left text-caption font-medium text-zinc-500 border-b border-zinc-900">
                                  <th className="py-1.5 pr-4 font-medium">Campo</th>
                                  {r.acao !== 'insert' && <th className="py-1.5 pr-4 font-medium">Antes</th>}
                                  {r.acao !== 'delete' && <th className="py-1.5 font-medium">Depois</th>}
                                </tr>
                              </thead>
                              <tbody>
                                {muds.map(m => (
                                  <tr key={m.campo} className="border-b border-zinc-900 last:border-0 align-top">
                                    <td className="py-1.5 pr-4 text-zinc-400 whitespace-nowrap">{CAMPO[m.campo] ?? m.campo.replace(/_/g, ' ')}</td>
                                    {r.acao !== 'insert' && <td className="py-1.5 pr-4 text-zinc-400 break-words">{fmt(m.antes)}</td>}
                                    {r.acao !== 'delete' && <td className="py-1.5 text-zinc-100 break-words">{fmt(m.depois)}</td>}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </React.Fragment>
            ))}
          </ul>
        )}
      </section>
      {lista && lista.length >= 1000 && <p className="text-caption text-zinc-500">Mostrando as 1.000 alterações mais recentes. Use os filtros para refinar.</p>}
    </div>
  );
}
