import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Building2, FileX, Loader2, MailX, PhoneOff, RefreshCw, UserPlus, Users } from 'lucide-react';
import { Aviso, BOTAO_PRIMARIO, CARD, Carregando, Indicador } from './kit';
import { CHAVE_SC, carregarSync, sincronizarAgora } from '../../lib/sucessoClienteApi';
import { useRecarregarSc } from './dados';
import SincronizacaoExtras from './SincronizacaoExtras';

// Estado da sincronização com o CV CRM (edge function sc-cvcrm-sync): roda toda
// segunda às 6h40, até 15 minutos depois de uma venda em qualquer Tabela de
// Vendas e pelo botão. As contagens são da última execução bem-sucedida e
// servem de diagnóstico (quantos clientes estão sem e-mail ou sem celular no CV).

const dataHora = (s: string | null) => (s ? new Date(s).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');

export default function SincronizacaoAba({ podeEditar }: { podeEditar: boolean }) {
  const recarregar = useRecarregarSc();
  const sync = useQuery({ queryKey: [...CHAVE_SC, 'sync'], queryFn: carregarSync, refetchInterval: 15_000 });
  const [rodando, setRodando] = useState(false);
  const [aviso, setAviso] = useState('');

  async function sincronizar() {
    setRodando(true);
    setAviso('Sincronizando com o CV CRM. Pode levar alguns minutos…');
    try {
      const r = await sincronizarAgora();
      setAviso(r.aviso);
    } catch (e) {
      setAviso((e as Error).message);
    }
    await recarregar();
    setRodando(false);
  }

  if (sync.isLoading) return <Carregando />;
  const s = sync.data;
  const est = s?.estatisticas ?? null;
  const emAndamento = rodando || s?.status === 'em_andamento';

  return (
    <div className="flex flex-col gap-4 max-w-[1100px]">
      <Aviso texto={aviso} onFechar={() => setAviso('')} />

      {s?.desativada && (
        <div role="note" className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-body text-amber-100">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-300" aria-hidden />
          <p>
            Integração com o CV desativada. A sincronização semanal, a disparada por venda e o botão não buscam nada no CV,
            e a base não muda. Os dados abaixo são da última sincronização feita antes de desativar.
          </p>
        </div>
      )}

      <section className={`${CARD} p-4 flex flex-wrap items-center justify-between gap-4`}>
        <div className="flex flex-col gap-1">
          <p className="text-body font-medium text-zinc-200">
            {emAndamento ? 'Sincronização em andamento…'
              : s?.status === 'ok' ? `Última sincronização: ${dataHora(s.concluido_em)}`
              : s?.status === 'erro' ? 'A última sincronização falhou'
              : 'Ainda não sincronizado'}
          </p>
          <p className="text-caption text-zinc-400">
            Automática toda segunda-feira às 6h40 e até 15 minutos depois que uma unidade é marcada como vendida em qualquer Tabela de Vendas.
            Busca no CV as reservas vendidas, os compradores associados, os contatos e os distratos. Nunca apaga o que foi corrigido no Orbit.
            {s?.origem && s.iniciado_em && <> Última execução {s.origem === 'manual' ? 'manual' : s.origem === 'venda' ? 'disparada por venda' : 'semanal'}, iniciada em {dataHora(s.iniciado_em)}.</>}
          </p>
          {s?.pendente_desde && !emAndamento && (
            <p className="text-caption text-zinc-300">Venda registrada em {dataHora(s.pendente_desde)}: nova sincronização em até 15 minutos.</p>
          )}
          {s?.status === 'erro' && s.erro && (
            <p className="mt-1 inline-flex items-start gap-1.5 text-caption text-red-300"><AlertTriangle size={13} className="mt-0.5" aria-hidden /> {s.erro}</p>
          )}
        </div>
        {podeEditar && !s?.desativada && (
          <button type="button" className={BOTAO_PRIMARIO} disabled={emAndamento} onClick={sincronizar}>
            {emAndamento ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <RefreshCw size={14} aria-hidden />} Sincronizar agora
          </button>
        )}
      </section>

      {est && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Indicador icone={Users} titulo="Clientes titulares" valor={est.clientes ?? 0} nota={`${est.associados ?? 0} compradores associados`} />
          <Indicador icone={UserPlus} titulo="Unidades vendidas" valor={est.reservas_ativas ?? 0} nota={`${est.reservas ?? 0} reservas no total`} />
          <Indicador icone={FileX} titulo="Distratos" valor={est.distratos ?? 0} nota="Unidades que não recebem pesquisa" />
          <Indicador icone={Building2} titulo="Empreendimentos" valor={est.empreendimentos ?? 0} />
          <Indicador icone={MailX} titulo="Sem e-mail no CV" valor={est.sem_email ?? 0} nota="Corrija no perfil do cliente" destaque={(est.sem_email ?? 0) > 0} />
          <Indicador icone={PhoneOff} titulo="Sem celular no CV" valor={est.sem_celular ?? 0} nota="Corrija no perfil do cliente" />
        </div>
      )}

      <SincronizacaoExtras podeEditar={podeEditar} />
    </div>
  );
}
