import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { usePermissoes } from '../../lib/permissoes';
import { CHAVE_SC, carregarPendencias } from '../../lib/sucessoClienteApi';
import { consumirAberturaSc, EVENTO_ABRIR_SC, type AberturaSc } from '../../lib/sucessoCliente';
import { useTratativasSc } from './dados';
import { atrasada } from '../../lib/scTratativa';
import ClientesAba from './ClientesAba';
import PesquisasAba from './PesquisasAba';
import PendenciasAba from './PendenciasAba';
import EmpreendimentosAba from './EmpreendimentosAba';
import SincronizacaoAba from './SincronizacaoAba';
import EnviosAba from './EnviosAba';
import VisitasAba from './VisitasAba';
import TratativasAba from './TratativasAba';
import PainelAba from './PainelAba';

// Sucesso do Cliente (docs/sucesso-do-cliente.md). Fase 1: clientes vindos do
// CV CRM, datas manuais de vistoria e chaves, previsão de entrega por
// empreendimento e sincronização. Fase 2: aba Pesquisas (editor, prévia e
// links de teste). Fase 3: ativação, aba Envios (simulação × envio real,
// remetente, fila) e Visitas à obra. Fase 4: aba Tratativas (notas baixas,
// regras e avisos) e perfil completo do cliente. Fase 5: aba Painel (indicadores
// agregados, Excel, CSV e PDF). Quem só tem o módulo Indicadores (Diretoria)
// vê apenas o Painel, sem dados pessoais.
// Visual: mesmo kit da Gamificação (gamificacao/ui.tsx), padrão Início/Minhas tarefas.

type Aba = 'painel' | 'clientes' | 'tratativas' | 'pesquisas' | 'envios' | 'visitas' | 'pendencias' | 'empreendimentos' | 'sincronizacao';

const ABAS: { id: Aba; label: string }[] = [
  { id: 'painel', label: 'Painel' },
  { id: 'clientes', label: 'Clientes' },
  { id: 'tratativas', label: 'Tratativas' },
  { id: 'pesquisas', label: 'Pesquisas' },
  { id: 'envios', label: 'Envios' },
  { id: 'visitas', label: 'Visitas à obra' },
  { id: 'pendencias', label: 'Pendências' },
  { id: 'empreendimentos', label: 'Empreendimentos' },
  { id: 'sincronizacao', label: 'Sincronização com o CV' },
];

export default function SucessoClienteView() {
  const permissoes = usePermissoes();
  const [inicial] = useState<AberturaSc | null>(() => consumirAberturaSc());
  const verDados = permissoes.pode('sucesso_cliente');
  const [aba, setAba] = useState<Aba>(verDados ? inicial?.aba ?? 'clientes' : 'painel');
  const [tratativaAberta, setTratativaAberta] = useState<string | null>(inicial?.aba === 'tratativas' ? inicial.tratativa : null);
  const podeEditar = permissoes.pode('sucesso_cliente', 'editar');

  // Notificação clicada com a seção já aberta.
  useEffect(() => {
    const abrir = () => {
      const a = consumirAberturaSc();
      if (!a) return;
      setAba(verDados ? a.aba : 'painel');
      if (a.aba === 'tratativas') setTratativaAberta(a.tratativa);
    };
    window.addEventListener(EVENTO_ABRIR_SC, abrir);
    return () => window.removeEventListener(EVENTO_ABRIR_SC, abrir);
  }, [verDados]);

  const pendencias = useQuery({ queryKey: [...CHAVE_SC, 'pendencias'], queryFn: carregarPendencias, staleTime: 30_000, enabled: verDados });
  const tratativas = useTratativasSc(verDados);
  const qtdPendencias = pendencias.data?.length ?? 0;
  const agora = Date.now();
  const qtdTratativas = (tratativas.data ?? []).filter(t => t.status !== 'resolvida').length;
  const temAtrasada = (tratativas.data ?? []).some(t => atrasada(t, agora));

  if (!permissoes.podeAlgum(['sucesso_cliente', 'sucesso_cliente_indicadores'])) return null;
  const abas = verDados ? ABAS : ABAS.filter(a => a.id === 'painel');

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="flex items-end gap-4 view-pad-x pt-4 short:pt-2.5 border-b border-zinc-900 shrink-0 bg-[#08080a]">
        <div role="tablist" aria-label="Sucesso do Cliente" className="flex-1 min-w-0 flex items-center gap-4 xl:gap-6 overflow-x-auto no-scrollbar">
          {abas.map(a => (
            <button
              key={a.id}
              role="tab"
              aria-selected={aba === a.id}
              onClick={() => setAba(a.id)}
              className={`pb-3 short:pb-2 text-body font-medium whitespace-nowrap shrink-0 transition-colors border-b-2 inline-flex items-center gap-2 ${
                aba === a.id ? 'text-zinc-100 border-blue-500' : 'text-zinc-500 border-transparent hover:text-zinc-300'
              }`}
            >
              {a.label}
              {a.id === 'pendencias' && qtdPendencias > 0 && <span className="badge-neutral">{qtdPendencias}</span>}
              {a.id === 'tratativas' && qtdTratativas > 0 && (
                <span className="badge-neutral inline-flex items-center gap-1">
                  {qtdTratativas}
                  {temAtrasada && (
                    <span className="size-1.5 rounded-full bg-amber-400" title="Há tratativa com prazo vencido">
                      <span className="sr-only">, há tratativa com prazo vencido</span>
                    </span>
                  )}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto view-pad-x py-5">
        {aba === 'painel' && <PainelAba verDados={verDados} />}
        {verDados && aba === 'clientes' && <ClientesAba podeEditar={podeEditar} />}
        {aba === 'tratativas' && (
          <TratativasAba podeEditar={podeEditar} aberta={tratativaAberta} onAbrir={setTratativaAberta} />
        )}
        {aba === 'pesquisas' && <PesquisasAba podeEditar={podeEditar} />}
        {aba === 'envios' && <EnviosAba podeEditar={podeEditar} />}
        {aba === 'visitas' && <VisitasAba podeEditar={podeEditar} />}
        {aba === 'pendencias' && <PendenciasAba podeEditar={podeEditar} />}
        {aba === 'empreendimentos' && <EmpreendimentosAba podeEditar={podeEditar} />}
        {aba === 'sincronizacao' && <SincronizacaoAba podeEditar={podeEditar} />}
      </div>
    </div>
  );
}
