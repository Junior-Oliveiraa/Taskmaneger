import React, { useEffect, useRef, useState } from 'react';
import { Check, Construction, Settings } from 'lucide-react';
import { usePermissoes } from '../../lib/permissoes';
import { ABAS_GAMIFICACAO, EVENTO_ABRIR_RESGATE, FocoGamificacao, GamificacaoAba, haResgateParaAbrir, podeVerGamificacao } from '../../lib/gamificacao';
import ParticipantesAba from './ParticipantesAba';
import KanbanPeriodosAba from './KanbanPeriodosAba';
import PremiosResgatesAba from './PremiosResgatesAba';
import RankingsAba from './RankingsAba';
import { CARD, Vazio } from './ui';
import CampanhasAba from './CampanhasAba';
import AdministrarLpAba from './AdministrarLpAba';
import PainelAba from './PainelAba';
import AuditoriaAba from './AuditoriaAba';
import ValorPontoAba from './ValorPontoAba';
import ResgatesConfigAba from './ResgatesConfigAba';

// Telas do menu Gamificação. Cada aba tem título e descrição; as que ainda não
// foram construídas mostram o aviso "Em construção". Etapa 2: Participantes;
// etapa 3: Kanban e períodos e o extrato; etapa 4a: Rankings e visibilidade,
// Prêmios e resgates; etapa 4b: Campanhas e regras; etapa 5: Administrar a LP;
// etapa 6: Painel e Auditoria. Notificações ficou para depois (decisão do usuário).

// Abas de configuração: ficam no menu da engrenagem, à direita da barra.
const ABAS_CONFIG: GamificacaoAba[] = ['valor_ponto', 'kanban_periodos', 'visibilidade', 'resgates', 'notificacoes'];

export default function GamificacaoView() {
  const permissoes = usePermissoes();
  // Vindo de uma notificação de resgate: abre direto em Prêmios e resgates.
  const [aba, setAbaBruta] = useState<GamificacaoAba>(() => (haResgateParaAbrir() ? 'premios' : 'painel'));
  // Pendência clicada no Painel: a aba aberta rola até o ponto e o destaca.
  // Trocar de aba pela barra limpa o foco.
  const [foco, setFoco] = useState<FocoGamificacao | null>(null);
  const setAba = (a: GamificacaoAba, f: FocoGamificacao | null = null) => { setFoco(f); setAbaBruta(a); };
  useEffect(() => {
    const irParaPremios = () => { setFoco(null); setAbaBruta('premios'); };
    window.addEventListener(EVENTO_ABRIR_RESGATE, irParaPremios);
    return () => window.removeEventListener(EVENTO_ABRIR_RESGATE, irParaPremios);
  }, []);
  const [configAberto, setConfigAberto] = useState(false);
  const configRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!configAberto) return;
    const fora = (e: MouseEvent) => { if (!configRef.current?.contains(e.target as Node)) setConfigAberto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setConfigAberto(false); };
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', fora); document.removeEventListener('keydown', esc); };
  }, [configAberto]);

  // O App já não abre esta tela para quem não pode; a checagem repetida aqui
  // garante que ela não renderize mesmo se for montada por outro caminho.
  if (!podeVerGamificacao(permissoes)) return null;

  // Auditoria: só master e administrador (o banco também recusa os demais).
  const abas = ABAS_GAMIFICACAO.filter(a => a.id !== 'auditoria' || permissoes.isMaster);
  const atual = abas.find(a => a.id === aba) ?? abas[0];
  const abasBarra = abas.filter(a => !ABAS_CONFIG.includes(a.id));
  const abasConfig = abas.filter(a => ABAS_CONFIG.includes(a.id));
  const emConfig = ABAS_CONFIG.includes(atual.id);

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Mesma barra de abas do Comercial (ComercialTabBar). A engrenagem fica
          fora da área rolável para o menu dela não ser cortado. */}
      <div className="flex items-end gap-4 view-pad-x pt-4 short:pt-2.5 border-b border-zinc-900 shrink-0 bg-[#08080a]">
      <div role="tablist" aria-label="Gamificação" className="flex-1 min-w-0 flex items-center gap-4 xl:gap-6 overflow-x-auto no-scrollbar">
        {abasBarra.map(a => (
          <button
            key={a.id}
            role="tab"
            aria-selected={aba === a.id}
            onClick={() => setAba(a.id)}
            className={`pb-3 short:pb-2 text-sm short:text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              aba === a.id ? 'text-zinc-100 border-blue-500' : 'text-zinc-500 border-transparent hover:text-zinc-300'
            }`}
          >
            {a.label}
          </button>
        ))}
      </div>

      <div ref={configRef} className="relative shrink-0">
        <button
          type="button"
          aria-label="Configurações da gamificação"
          title="Configurações"
          aria-haspopup="menu"
          aria-expanded={configAberto}
          onClick={() => setConfigAberto(v => !v)}
          className={`pb-3 short:pb-2 px-1 inline-flex items-center border-b-2 transition-colors ${
            emConfig ? 'text-zinc-100 border-blue-500' : 'text-zinc-500 border-transparent hover:text-zinc-300'
          }`}
        >
          <Settings size={18} aria-hidden />
        </button>
        {configAberto && (
          <div role="menu" className="absolute right-0 top-full mt-1 w-64 p-1 bg-[#18181b] border border-zinc-700 rounded-lg shadow-xl z-30">
            {abasConfig.map(a => (
              <button
                key={a.id}
                type="button"
                role="menuitem"
                onClick={() => { setAba(a.id); setConfigAberto(false); }}
                className={`w-full flex items-center justify-between gap-2 h-9 px-2.5 rounded-md text-body text-left hover:bg-[#1f1f23] ${
                  atual.id === a.id ? 'text-zinc-100' : 'text-zinc-300'
                }`}
              >
                {a.label}
                {atual.id === a.id && <Check size={16} className="text-blue-400" aria-hidden />}
              </button>
            ))}
          </div>
        )}
      </div>
      </div>

      <div role="tabpanel" className="flex-1 overflow-auto bg-[#08080a] text-zinc-200 scrollbar-minimal">
        <div className="max-w-[1600px] w-full mx-auto view-pad-x pt-5 short:pt-3 pb-6 flex flex-col gap-4">
          <header className="min-w-0">
            <h1 className="text-title font-semibold text-zinc-100">{atual.label}</h1>
            <p className="text-body text-zinc-400">{atual.descricao}</p>
          </header>

          {atual.id === 'painel' ? (
            <PainelAba onIr={setAba} />
          ) : atual.id === 'auditoria' ? (
            <AuditoriaAba />
          ) : atual.id === 'participantes' ? (
            <ParticipantesAba />
          ) : atual.id === 'kanban_periodos' ? (
            <KanbanPeriodosAba foco={foco} />
          ) : atual.id === 'lp' ? (
            <AdministrarLpAba />
          ) : atual.id === 'campanhas' ? (
            <div className="tela-campanhas"><CampanhasAba foco={foco} /></div>
          ) : atual.id === 'visibilidade' ? (
            <RankingsAba />
          ) : atual.id === 'premios' ? (
            <PremiosResgatesAba foco={foco} />
          ) : atual.id === 'resgates' ? (
            <ResgatesConfigAba />
          ) : atual.id === 'valor_ponto' ? (
            <ValorPontoAba />
          ) : (
            <div className={CARD}><Vazio icone={Construction} titulo="Em construção" texto="Esta tela entra numa próxima etapa do programa." /></div>
          )}
        </div>
      </div>
    </div>
  );
}
