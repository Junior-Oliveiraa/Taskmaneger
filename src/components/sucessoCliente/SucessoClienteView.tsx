import React, { useEffect, useRef, useState } from 'react';
import { usePermissoes } from '../../lib/permissoes';
import { consumirAberturaSc, EVENTO_ABRIR_SC, resumoPendencias, type AberturaSc } from '../../lib/sucessoCliente';
import { usePendenciasSc, useTratativasSc } from './dados';
import { ChaveFicticios, ProvedorFicticios } from './Ficticios';
import { atrasada } from '../../lib/scTratativa';
import { buscaComRotaSc, lerRotaSc, secaoDaAba, type AbaSc, type RotaSc } from '../../lib/scRota';
import ClientesAba from './ClientesAba';
import PesquisasAba from './PesquisasAba';
import JornadaAba from './JornadaAba';
import PendenciasAba from './PendenciasAba';
import EmpreendimentosAba from './EmpreendimentosAba';
import SincronizacaoAba from './SincronizacaoAba';
import VistoriasAba from './VistoriasAba';
import EnviosAba from './EnviosAba';
import VisitasAba from './VisitasAba';
import TratativasAba from './TratativasAba';
import PainelAba from './PainelAba';
import Aurora from './Aurora';
import { AURORA, AURORA_DEGRADE } from './cores';

// Sucesso do Cliente (docs/sucesso-do-cliente.md). Fase 1: clientes vindos do
// CV CRM, datas manuais de vistoria e chaves, previsão de entrega por
// empreendimento e sincronização. Fase 2: aba Pesquisas (editor, prévia e
// links de teste). Fase 3: ativação, aba Envios (simulação × envio real,
// remetente, fila) e Visitas à obra. Fase 4: aba Tratativas (notas baixas,
// regras e avisos) e perfil completo do cliente. Fase 5: aba Painel (indicadores
// agregados, Excel, CSV e PDF). Quem só tem o módulo Indicadores (Diretoria)
// vê apenas o Painel, sem dados pessoais.
// Visual: kit da Gamificação via ./kit (botão principal em degradê) e estilo
// aurora pela classe `.aurora` (cores remapeadas em src/index.css; tokens em cores.ts).

export default function SucessoClienteView({ onAbaChange }: { onAbaChange?: (aba: AbaSc) => void }) {
  return (
    <ProvedorFicticios>
      <SucessoClienteConteudo onAbaChange={onAbaChange} />
    </ProvedorFicticios>
  );
}

function SucessoClienteConteudo({ onAbaChange }: { onAbaChange?: (aba: AbaSc) => void }) {
  const permissoes = usePermissoes();
  // Origem: pedido de abertura (notificação, menu) > endereço da página > padrão.
  const [inicial] = useState<Partial<RotaSc> | null>(() => consumirAberturaSc() ?? lerRotaSc(window.location.search));
  const verDados = permissoes.pode('sucesso_cliente');
  const [aba, setAba] = useState<AbaSc>(verDados ? inicial?.aba ?? 'clientes' : 'painel');
  const [tratativaAberta, setTratativaAberta] = useState<string | null>(inicial?.aba === 'tratativas' ? inicial.tratativa ?? null : null);
  const [clienteAberto, setClienteAberto] = useState<number | null>(inicial?.aba === 'clientes' ? inicial.cliente ?? null : null);
  const rolagem = useRef<HTMLDivElement>(null);
  const primeiraRota = useRef(true);
  const podeEditar = permissoes.pode('sucesso_cliente', 'editar');

  // Notificação clicada com a seção já aberta.
  useEffect(() => {
    const abrir = () => {
      const a = consumirAberturaSc();
      if (!a) return;
      setAba(verDados ? a.aba : 'painel');
      setTratativaAberta(a.aba === 'tratativas' ? a.tratativa ?? null : null);
      setClienteAberto(a.aba === 'clientes' ? a.cliente ?? null : null);
    };
    window.addEventListener(EVENTO_ABRIR_SC, abrir);
    return () => window.removeEventListener(EVENTO_ABRIR_SC, abrir);
  }, [verDados]);

  // Aba trocada: volta ao topo e avisa o App (breadcrumb e menu).
  useEffect(() => {
    rolagem.current?.scrollTo({ top: 0 });
    onAbaChange?.(aba);
  }, [aba, onAbaChange]);

  // Endereço da página acompanha o que está aberto (aba, tratativa, ficha); Voltar restaura.
  const rota: RotaSc = { aba, tratativa: tratativaAberta, cliente: clienteAberto };
  useEffect(() => {
    const nova = buscaComRotaSc(window.location.search, rota);
    if (nova === window.location.search) { primeiraRota.current = false; return; }
    // A primeira gravação só descreve a tela que acabou de abrir (não cria um passo no Voltar).
    const gravar = primeiraRota.current ? 'replaceState' : 'pushState';
    primeiraRota.current = false;
    window.history[gravar](window.history.state, '', `${window.location.pathname}${nova}`);
  }, [aba, tratativaAberta, clienteAberto]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const voltar = () => {
      const r = lerRotaSc(window.location.search);
      if (!r) return;
      setAba(verDados ? r.aba : 'painel');
      setTratativaAberta(r.tratativa);
      setClienteAberto(r.cliente);
    };
    window.addEventListener('popstate', voltar);
    return () => {
      window.removeEventListener('popstate', voltar);
    };
  }, [verDados]);

  // Ao sair do módulo, o endereço deixa de mencionar o Sucesso do Cliente.
  useEffect(() => () => {
    const limpa = buscaComRotaSc(window.location.search, null);
    if (limpa !== window.location.search) window.history.replaceState(window.history.state, '', `${window.location.pathname}${limpa}`);
  }, []);

  const pendencias = usePendenciasSc(verDados);
  const tratativas = useTratativasSc(verDados);
  const resumoPend = resumoPendencias(pendencias.data ?? []);
  const qtdPendencias = resumoPend.unidades;
  const agora = Date.now();
  const qtdTratativas = (tratativas.data ?? []).filter(t => t.status !== 'resolvida').length;
  const temAtrasada = (tratativas.data ?? []).some(t => atrasada(t, agora));

  if (!permissoes.podeAlgum(['sucesso_cliente', 'sucesso_cliente_indicadores'])) return null;
  // Só as abas do item do menu aberto; quem não vê dados pessoais fica no Painel.
  const secao = secaoDaAba(verDados ? aba : 'painel');

  return (
    <div className="aurora relative isolate flex-1 flex flex-col min-h-0">
      <Aurora />
      <div className="flex items-end gap-4 view-pad-x pt-4 short:pt-2.5 border-b border-zinc-900/70 shrink-0 bg-[#08080a]/40 backdrop-blur-sm">
        <div role="tablist" aria-label={secao.label} className="flex-1 min-w-0 flex items-center gap-4 xl:gap-6 overflow-x-auto no-scrollbar">
          {secao.abas.map(a => (
            <button
              key={a.id}
              role="tab"
              aria-selected={aba === a.id}
              onClick={() => setAba(a.id)}
              className={`relative pb-3 short:pb-2 text-body font-medium whitespace-nowrap shrink-0 transition-colors inline-flex items-center gap-2 ${
                aba === a.id ? 'text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              {aba === a.id && <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 rounded-full" style={{ background: AURORA_DEGRADE }} />}
              {a.label}
              {a.id === 'pendencias' && qtdPendencias > 0 && (
                <span className="badge-neutral" title={resumoPend.texto}>
                  {qtdPendencias}<span className="sr-only"> — {resumoPend.texto}</span>
                </span>
              )}
              {a.id === 'tratativas' && qtdTratativas > 0 && (
                <span className="badge-neutral inline-flex items-center gap-1">
                  {qtdTratativas}
                  {temAtrasada && (
                    <span className="size-1.5 rounded-full" style={{ background: AURORA.prazo }} title="Há tratativa com prazo vencido">
                      <span className="sr-only">, há tratativa com prazo vencido</span>
                    </span>
                  )}
                </span>
              )}
            </button>
          ))}
        </div>
        {verDados && <ChaveFicticios />}
      </div>

      <div ref={rolagem} className="flex-1 min-h-0 overflow-y-auto view-pad-x py-5">
        {aba === 'painel' && <PainelAba verDados={verDados} />}
        {verDados && aba === 'clientes' && <ClientesAba podeEditar={podeEditar} aberto={clienteAberto} onAbrir={setClienteAberto} />}
        {(aba === 'tratativas' || aba === 'regras') && (
          <TratativasAba podeEditar={podeEditar} regras={aba === 'regras'} aberta={tratativaAberta} onAbrir={setTratativaAberta} />
        )}
        {aba === 'jornada' && <JornadaAba podeEditar={podeEditar} />}
        {aba === 'pesquisas' && <PesquisasAba podeEditar={podeEditar} />}
        {aba === 'envios' && <EnviosAba podeEditar={podeEditar} />}
        {aba === 'visitas' && <VisitasAba podeEditar={podeEditar} />}
        {aba === 'vistorias' && <VistoriasAba podeEditar={podeEditar} />}
        {aba === 'pendencias' && <PendenciasAba podeEditar={podeEditar} />}
        {aba === 'empreendimentos' && <EmpreendimentosAba podeEditar={podeEditar} />}
        {aba === 'sincronizacao' && <SincronizacaoAba podeEditar={podeEditar} />}
      </div>
    </div>
  );
}
