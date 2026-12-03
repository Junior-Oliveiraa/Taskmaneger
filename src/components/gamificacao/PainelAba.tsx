import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, Building2, Footprints, KeyRound, Trophy, Wallet } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { nomeProprio } from '../../lib/gamCorretor';
import KpiCard, { LINK_KPI, BOTAO_KPI } from '../KpiCard';
import type { FocoGamificacao, GamificacaoAba } from '../../lib/gamificacao';
import { Aviso, CARD, Carregando, FOCO, Vazio } from './ui';

// Painel do menu Gamificação (etapa 6). Mesma estrutura do Início:
// indicadores, gráficos por semana, listas e pendências com atalho. Os
// números vêm prontos do banco (gam_painel).

interface Painel {
  base: { participantes: number; ativos: number; ativaram_30d: number; bloqueados: number };
  mes: { visitas: number; propostas: number; vendas: number; pontos: number };
  bonus_mes: number;
  pendencias: number;
  pontos_em_aberto: number;
  valor_ponto: number | null;
  resgates: { andamento: number; pedidos: number; entregues_mes: number };
  campanhas_ativas: number;
  campanhas_acao: number;
  contestacoes: number;
  semanas: { inicio: string; ativacoes: number; pontos: number }[];
  top_imobiliarias: { nome: string; pontos: number }[];
  top_corretores: { nome: string; imobiliaria: string | null; pontos: number }[];
}

const n = (v: number) => Number(v).toLocaleString('pt-BR');
const reais = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const ddmm = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

/** Barras por semana (12), com rótulo no hover e a última em destaque. */
function BarrasSemana({ valores, rotulos, sufixo }: { valores: number[]; rotulos: string[]; sufixo: string }) {
  const max = Math.max(1, ...valores);
  return (
    <div className="flex flex-col gap-2">
      <div className="h-32 flex items-end gap-1.5" role="img" aria-label={valores.map((v, i) => `${rotulos[i]}: ${v} ${sufixo}`).join('; ')}>
        {valores.map((v, i) => (
          <div key={i} className="flex-1 h-full flex flex-col justify-end group relative">
            <span className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-[#1f1f23] px-1.5 py-0.5 text-caption text-zinc-200 opacity-0 group-hover:opacity-100 transition-opacity">
              {n(v)}
            </span>
            <div
              className={`w-full rounded-t-[3px] ${i === valores.length - 1 ? 'bg-blue-500' : 'bg-zinc-700 group-hover:bg-zinc-500'} transition-colors`}
              style={{ height: `${Math.max(v > 0 ? 4 : 1, (v / max) * 100)}%` }}
            />
          </div>
        ))}
      </div>
      <div className="flex justify-between text-caption text-zinc-500">
        <span>{rotulos[0]}</span><span>{rotulos[rotulos.length - 1]}</span>
      </div>
    </div>
  );
}

function Quadro({ titulo, acao, children }: { titulo: string; acao?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-label={titulo} className={`flex flex-col ${CARD}`}>
      <header className="flex items-center justify-between gap-3 px-4 py-3 border-b border-zinc-900">
        <h2 className="text-heading font-semibold text-zinc-100">{titulo}</h2>
        {acao}
      </header>
      {children}
    </section>
  );
}

export default function PainelAba({ onIr }: { onIr: (aba: GamificacaoAba, foco?: FocoGamificacao) => void }) {
  const [p, setP] = useState<Painel | null>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    supabase.rpc('gam_painel').then(({ data, error }) => {
      if (error) setErro(error.message); else setP(data as Painel);
    });
  }, []);

  if (erro) return <Aviso texto={erro} onFechar={() => setErro('')} />;
  if (!p) return <Carregando />;

  const rotulos = p.semanas.map(s => ddmm(s.inicio));
  const etapasMes = p.mes.visitas + p.mes.propostas + p.mes.vendas;
  const pendencias = [
    { qtd: p.pendencias, texto: 'etapas do kanban pendentes (corretor, cliente, empreendimento ou período)', aba: 'kanban_periodos' as GamificacaoAba, foco: 'kanban_pendentes' as FocoGamificacao },
    { qtd: p.resgates.pedidos, texto: 'pedidos de resgate para aprovar', aba: 'premios' as GamificacaoAba, foco: 'resgates_andamento' as FocoGamificacao },
    { qtd: p.resgates.andamento - p.resgates.pedidos, texto: 'resgates aprovados aguardando entrega', aba: 'premios' as GamificacaoAba, foco: 'resgates_andamento' as FocoGamificacao },
    { qtd: p.contestacoes, texto: 'pedidos de revisão sem resposta', aba: 'campanhas' as GamificacaoAba, foco: 'contestacoes' as FocoGamificacao },
    { qtd: p.campanhas_acao, texto: 'campanhas para apurar ou publicar ganhadores', aba: 'campanhas' as GamificacaoAba, foco: 'campanhas_acao' as FocoGamificacao },
  ].filter(x => x.qtd > 0);
  const totalPend = pendencias.reduce((s, x) => s + x.qtd, 0);

  return (
    <div className="flex flex-col view-gap">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 view-gap-sm">
        <KpiCard
          icone={AlertTriangle}
          titulo="Pendências"
          alerta={totalPend > 0}
          rodape={pendencias.length > 0
            ? <button type="button" onClick={() => onIr(pendencias[0].aba, pendencias[0].foco)} className={BOTAO_KPI}>Resolver <ArrowRight size={14} aria-hidden /></button>
            : <span className="text-caption text-zinc-400">Nada aguardando a equipe</span>}
        >
          <span className={`text-metric font-semibold tabular-nums ${totalPend > 0 ? 'text-red-400' : 'text-zinc-50'}`}>{totalPend}</span>
        </KpiCard>

        <KpiCard
          icone={KeyRound}
          titulo="Corretores ativos"
          rodape={<button type="button" onClick={() => onIr('participantes')} className={LINK_KPI}>Ver participantes <ArrowRight size={12} aria-hidden /></button>}
        >
          <div className="flex items-baseline gap-2 min-w-0">
            <span className="text-metric font-semibold tabular-nums text-zinc-50">{n(p.base.ativos)}</span>
            <span className="text-caption text-zinc-400 truncate">de {n(p.base.participantes)} · +{n(p.base.ativaram_30d)} em 30 dias</span>
          </div>
        </KpiCard>

        <KpiCard
          icone={Footprints}
          titulo="Etapas pontuadas no mês"
          rodape={<span className="text-caption text-zinc-400">{n(p.mes.visitas)} visitas · {n(p.mes.propostas)} propostas · {n(p.mes.vendas)} vendas</span>}
        >
          <div className="flex items-baseline gap-2 min-w-0">
            <span className="text-metric font-semibold tabular-nums text-zinc-50">{n(etapasMes)}</span>
            <span className="text-caption text-zinc-400 truncate">{n(p.mes.pontos + p.bonus_mes)} pontos</span>
          </div>
        </KpiCard>

        <KpiCard
          icone={Wallet}
          titulo="Pontos de troca em aberto"
          rodape={<button type="button" onClick={() => onIr('premios')} className={LINK_KPI}>Prêmios e resgates <ArrowRight size={12} aria-hidden /></button>}
        >
          <div className="flex items-baseline gap-2 min-w-0">
            <span className="text-metric font-semibold tabular-nums text-zinc-50">{n(p.pontos_em_aberto)}</span>
            <span className="text-caption text-zinc-400 truncate">{p.valor_ponto != null ? `custo estimado ${reais(p.pontos_em_aberto * p.valor_ponto)}` : 'sem prêmios ativos'}</span>
          </div>
        </KpiCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 view-gap-sm">
        <Quadro titulo="Pontos por semana" acao={<span className="text-caption text-zinc-400">últimas 12 semanas</span>}>
          <div className="p-4 pt-8"><BarrasSemana valores={p.semanas.map(s => Number(s.pontos))} rotulos={rotulos} sufixo="pontos" /></div>
        </Quadro>
        <Quadro titulo="Ativações por semana" acao={<span className="text-caption text-zinc-400">últimas 12 semanas</span>}>
          <div className="p-4 pt-8"><BarrasSemana valores={p.semanas.map(s => Number(s.ativacoes))} rotulos={rotulos} sufixo="ativações" /></div>
        </Quadro>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] view-gap-sm items-start">
        <Quadro titulo="Pendências">
          {pendencias.length === 0 ? (
            <Vazio icone={AlertTriangle} titulo="Tudo em dia" texto="Nenhuma etapa, resgate, revisão ou campanha aguardando a equipe." />
          ) : (
            <ul className="flex flex-col divide-y divide-zinc-900">
              {pendencias.map(x => (
                <li key={x.texto}>
                  <button type="button" onClick={() => onIr(x.aba, x.foco)} className={`w-full flex items-center gap-3 px-4 min-h-11 py-2 text-left hover:bg-[#161619] transition-colors ${FOCO}`}>
                    <span className="w-8 text-body font-semibold text-zinc-100 tabular-nums">{n(x.qtd)}</span>
                    <span className="flex-1 text-body text-zinc-300">{x.texto}</span>
                    <ArrowRight size={14} className="text-zinc-500" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Quadro>

        <Quadro titulo="Imobiliárias do mês">
          {p.top_imobiliarias.length === 0 ? (
            <Vazio icone={Building2} titulo="Sem pontos no mês" />
          ) : (
            <ol className="flex flex-col divide-y divide-zinc-900">
              {p.top_imobiliarias.map((x, i) => (
                <li key={x.nome} className="flex items-center gap-3 px-4 min-h-11 py-2 hover:bg-[#161619] transition-colors">
                  <span className="w-6 text-body text-zinc-500 tabular-nums">{i + 1}º</span>
                  <span className="flex-1 min-w-0 truncate text-body text-zinc-100">{nomeProprio(x.nome)}</span>
                  <span className="text-body text-zinc-300 tabular-nums">{n(x.pontos)}</span>
                </li>
              ))}
            </ol>
          )}
        </Quadro>

        <Quadro titulo="Corretores do mês">
          {p.top_corretores.length === 0 ? (
            <Vazio icone={Trophy} titulo="Sem pontos no mês" />
          ) : (
            <ol className="flex flex-col divide-y divide-zinc-900">
              {p.top_corretores.map((x, i) => (
                <li key={`${x.nome}-${i}`} className="flex items-center gap-3 px-4 min-h-11 py-2 hover:bg-[#161619] transition-colors">
                  <span className="w-6 text-body text-zinc-500 tabular-nums">{i + 1}º</span>
                  <span className="flex-1 min-w-0">
                    <span className="block truncate text-body text-zinc-100">{x.nome}</span>
                    <span className="block truncate text-caption text-zinc-500">{x.imobiliaria ? nomeProprio(x.imobiliaria) : 'Autônomo'}</span>
                  </span>
                  <span className="text-body text-zinc-300 tabular-nums">{n(x.pontos)}</span>
                </li>
              ))}
            </ol>
          )}
        </Quadro>
      </div>

      <p className="text-caption text-zinc-500">
        Campanhas ativas: {n(p.campanhas_ativas)} · resgates entregues no mês: {n(p.resgates.entregues_mes)} · participantes bloqueados: {n(p.base.bloqueados)}
      </p>
    </div>
  );
}
