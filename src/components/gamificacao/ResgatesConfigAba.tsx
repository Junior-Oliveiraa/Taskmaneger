import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { usePermissoes } from '../../lib/permissoes';
import { useAuth } from '../../context/AuthContext';
import { Aviso, BOTAO_PRIMARIO, CAMPO, CARTAO, Lista } from './ui';

// Configuração dos resgates (menu da engrenagem da Gamificação). O prêmio é
// sempre retirado na sede: aqui ficam o usuário do Orbit que responde pelos
// resgates (recebe a notificação de cada pedido e conversa com o corretor), o
// endereço e o horário da sede e o prazo padrão para o prêmio ficar pronto.
// Tudo em gam_config (migração 20261202120000).

interface Config {
  resgate_responsavel_id: string | null;
  resgate_local: string;
  resgate_horario: string | null;
  resgate_prazo_dias: number;
}

export default function ResgatesConfigAba() {
  const podeEditar = usePermissoes().pode('gamificacao', 'editar');
  const { allUsers } = useAuth();
  const [carregando, setCarregando] = useState(true);
  const [aviso, setAviso] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [cfg, setCfg] = useState<Config>({ resgate_responsavel_id: null, resgate_local: '', resgate_horario: '', resgate_prazo_dias: 10 });

  useEffect(() => {
    supabase.from('gam_config')
      .select('resgate_responsavel_id, resgate_local, resgate_horario, resgate_prazo_dias')
      .eq('id', 'default').maybeSingle()
      .then(({ data, error }) => {
        if (error) setAviso(error.message);
        else if (data) setCfg({ ...(data as Config), resgate_horario: (data as Config).resgate_horario ?? '' });
        setCarregando(false);
      });
  }, []);

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (!cfg.resgate_local.trim()) { setAviso('Informe o endereço da sede.'); return; }
    const prazo = Math.round(Number(cfg.resgate_prazo_dias));
    if (!(prazo >= 1 && prazo <= 90)) { setAviso('O prazo precisa ficar entre 1 e 90 dias.'); return; }
    setSalvando(true);
    const { error } = await supabase.from('gam_config').update({
      resgate_responsavel_id: cfg.resgate_responsavel_id || null,
      resgate_local: cfg.resgate_local.trim(),
      resgate_horario: cfg.resgate_horario?.trim() || null,
      resgate_prazo_dias: prazo,
    }).eq('id', 'default');
    setSalvando(false);
    setAviso(error ? `Não foi possível salvar: ${error.message}` : 'Configuração dos resgates salva. Vale para os próximos pedidos.');
  }

  if (carregando) {
    return <div className="flex items-center gap-2 text-body text-zinc-500"><Loader2 size={16} className="animate-spin" /> Carregando…</div>;
  }

  const usuarios = [...allUsers].sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email, 'pt-BR'));
  const responsavel = usuarios.find(u => u.id === cfg.resgate_responsavel_id);

  return (
    <div className="flex flex-col gap-4">
      <Aviso texto={aviso} onFechar={() => setAviso('')} />

      <form onSubmit={salvar} className={`${CARTAO} p-4 flex flex-col gap-5 max-w-3xl`}>
        <header>
          <h2 className="text-heading font-semibold text-zinc-100">Resgates na sede</h2>
          <p className="text-body text-zinc-400">
            Todo prêmio é retirado na sede da construtora, para registrar o momento com fotos e gerar conteúdo. Não há envio
            nem outros pontos de entrega.
          </p>
        </header>

        <label className="flex flex-col gap-1.5">
          <span className="text-body font-medium text-zinc-200">Responsável pelos resgates</span>
          <Lista<string> className="w-full max-w-md" valor={cfg.resgate_responsavel_id ?? ''} disabled={!podeEditar}
            placeholder="Escolha um usuário"
            onChange={v => setCfg({ ...cfg, resgate_responsavel_id: v || null })}
            opcoes={usuarios.map(u => ({ value: u.id, label: u.name || u.email }))} ariaLabel="Responsável pelos resgates" />
          <span className="text-caption text-zinc-500">
            Recebe a notificação de cada pedido, das mensagens do corretor e dos cancelamentos, e responde na conversa do
            resgate. {responsavel && !responsavel.phone ? 'Sem celular no cadastro: o aviso chega só pela caixa de entrada.' : 'Com celular no cadastro, o novo pedido também chega por WhatsApp.'}
          </span>
          {!cfg.resgate_responsavel_id && (
            <span className="text-caption text-amber-300">Sem responsável, ninguém é avisado dos novos pedidos.</span>
          )}
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-body font-medium text-zinc-200">Endereço da sede para a retirada</span>
          <input className={`${CAMPO} w-full`} value={cfg.resgate_local} disabled={!podeEditar} maxLength={200}
            placeholder="Ex.: Sede da Uchôa, Av. ..., nº ..., bairro"
            onChange={e => setCfg({ ...cfg, resgate_local: e.target.value })} />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-body font-medium text-zinc-200">Horário de retirada</span>
          <input className={`${CAMPO} w-full`} value={cfg.resgate_horario ?? ''} disabled={!podeEditar} maxLength={120}
            placeholder="Ex.: segunda a sexta, das 9h às 17h"
            onChange={e => setCfg({ ...cfg, resgate_horario: e.target.value })} />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-body font-medium text-zinc-200">Prazo padrão para o prêmio ficar pronto</span>
          <span className="flex items-center gap-2">
            <input type="number" min={1} max={90} className={`${CAMPO} w-24 tabular-nums`} value={cfg.resgate_prazo_dias}
              disabled={!podeEditar} onChange={e => setCfg({ ...cfg, resgate_prazo_dias: Number(e.target.value) })} />
            <span className="text-body text-zinc-400">dias corridos a partir do pedido</span>
          </span>
          <span className="text-caption text-zinc-500">O corretor vê a previsão no resgate. Dá para mudar a data de cada resgate na aprovação.</span>
        </label>

        {podeEditar ? (
          <button type="submit" className={`${BOTAO_PRIMARIO} self-start`} disabled={salvando}>
            {salvando && <Loader2 size={14} className="animate-spin" />} Salvar
          </button>
        ) : (
          <p className="text-caption text-zinc-500">Só quem edita a Gamificação pode alterar esta configuração.</p>
        )}
      </form>
    </div>
  );
}
