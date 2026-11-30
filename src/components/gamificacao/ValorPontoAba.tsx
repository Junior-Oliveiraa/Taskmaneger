import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { usePermissoes } from '../../lib/permissoes';
import { Aviso, BOTAO_PRIMARIO, CAB_TABELA, CAMPO, CARTAO } from './ui';

// Configuração do valor do ponto (menu da engrenagem da Gamificação). É um
// valor só, do programa inteiro (gam_config.valor_ponto): o corretor junta
// pontos de vários empreendimentos e troca no mesmo catálogo. Mudar recalcula
// os pontos de todos os prêmios no banco (gatilho gam_config_valor_ponto:
// pontos = custo ÷ valor do ponto, para cima, mínimo 1).

interface Premio { id: string; nome: string; valor_reais: number; pontos: number | null; forma: string; ativo: boolean }

const reais = (v: number, casas = 2) =>
  'R$ ' + v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
const num = (s: string) => Number(String(s).replace(',', '.'));
const pontosDe = (custo: number, vp: number) => Math.max(1, Math.ceil(custo / vp - 0.000001));

export default function ValorPontoAba() {
  const podeEditar = usePermissoes().pode('gamificacao', 'editar');
  const [carregando, setCarregando] = useState(true);
  const [aviso, setAviso] = useState('');
  const [valor, setValor] = useState('');
  const [salvo, setSalvo] = useState(0);
  const [salvando, setSalvando] = useState(false);
  const [premios, setPremios] = useState<Premio[]>([]);

  async function carregar() {
    const [cfg, pr] = await Promise.all([
      supabase.from('gam_config').select('valor_ponto').eq('id', 'default').maybeSingle(),
      supabase.from('gam_premios').select('id, nome, valor_reais, pontos, forma, ativo').order('ordem').order('pontos'),
    ]);
    if (cfg.error || pr.error) setAviso((cfg.error ?? pr.error)!.message);
    const vp = Number(cfg.data?.valor_ponto) || 0.25;
    setValor(String(vp));
    setSalvo(vp);
    setPremios(((pr.data ?? []) as Premio[]).filter(p => p.forma !== 'campanha'));
    setCarregando(false);
  }

  useEffect(() => { carregar(); }, []);

  async function salvar() {
    const vp = num(valor);
    if (!(vp > 0)) { setAviso('Informe um valor do ponto acima de zero.'); return; }
    setSalvando(true);
    setAviso('');
    const { error } = await supabase.from('gam_config').update({ valor_ponto: vp }).eq('id', 'default');
    setSalvando(false);
    if (error) { setAviso(`Não foi possível salvar: ${error.message}`); return; }
    setAviso('Valor do ponto salvo para todo o programa. Os pontos de todos os prêmios foram recalculados.');
    await carregar();
  }

  if (carregando) {
    return <div className="flex items-center gap-2 text-body text-zinc-500"><Loader2 size={16} className="animate-spin" /> Carregando…</div>;
  }

  const vp = num(valor);
  const valido = vp > 0;
  const mudou = valido && Math.abs(vp - salvo) > 0.00001;

  return (
    <div className="flex flex-col gap-4">
      <Aviso texto={aviso} onFechar={() => setAviso('')} />

      <section className={`${CARTAO} p-4 flex flex-col gap-4`}>
        <header>
          <h2 className="text-heading font-semibold text-zinc-100">Valor do ponto</h2>
          <p className="text-body text-zinc-400">
            Um valor só para todo o programa e todos os empreendimentos: o corretor junta pontos de vários produtos e troca
            no mesmo catálogo. O que muda de um empreendimento para outro é quantos pontos cada etapa rende (Calculadora de
            premiação), nunca quanto vale o ponto.
          </p>
        </header>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2">
            <span className="text-body text-zinc-300">R$</span>
            <input
              type="number" min={0.01} step={0.01}
              className={`${CAMPO} w-28 tabular-nums`}
              value={valor} disabled={!podeEditar}
              onChange={e => setValor(e.target.value)}
              aria-label="Valor do ponto em reais"
            />
            <span className="text-body text-zinc-400">por ponto</span>
          </label>
          {valido && (
            <span className="text-caption text-zinc-500">
              R$ 1 = {(1 / vp).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} pontos · 1.000 pontos = {reais(1000 * vp)}
            </span>
          )}
          {podeEditar && (
            <button type="button" className={`${BOTAO_PRIMARIO} ml-auto`} disabled={!mudou || salvando} onClick={salvar}>
              {salvando && <Loader2 size={14} className="animate-spin" />} Salvar valor do ponto
            </button>
          )}
        </div>

        {mudou && (
          <p role="status" className="text-caption text-amber-300">
            Ao salvar, os pontos de todos os prêmios são recalculados (custo ÷ valor do ponto, para cima). Resgates já pedidos e
            saldos dos corretores não mudam. A calculadora e as campanhas passam a usar o novo valor.
          </p>
        )}
        {!podeEditar && <p className="text-caption text-zinc-500">Só quem edita a Gamificação pode alterar o valor do ponto.</p>}
      </section>

      {premios.length > 0 && (
        <section className={`${CARTAO} p-4 flex flex-col gap-3`}>
          <header>
            <h2 className="text-heading font-semibold text-zinc-100">Prêmios do catálogo</h2>
            <p className="text-body text-zinc-400">
              {mudou ? 'Como ficam os pontos de cada prêmio com o novo valor.' : 'Pontos de cada prêmio no valor atual.'}
            </p>
          </header>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-body border-collapse">
              <thead><tr>
                {['Prêmio', 'Custo', mudou ? 'Pontos hoje' : 'Pontos', ...(mudou ? ['Com o novo valor'] : [])].map(t => (
                  <th key={t} className={`${CAB_TABELA} py-2 px-2 text-right first:text-left first:pl-0 last:pr-0`}>{t}</th>
                ))}
              </tr></thead>
              <tbody>
                {premios.map(p => {
                  const novo = valido ? pontosDe(Number(p.valor_reais), vp) : null;
                  return (
                    <tr key={p.id} className="border-b border-zinc-900 last:border-0">
                      <td className="py-2.5 pr-2 text-zinc-200">
                        {p.nome}{!p.ativo && <span className="ml-2 text-caption text-zinc-500">inativo</span>}
                      </td>
                      <td className="py-2.5 px-2 text-right text-zinc-400 tabular-nums">{reais(Number(p.valor_reais))}</td>
                      <td className="py-2.5 px-2 text-right tabular-nums last:pr-0">{p.pontos?.toLocaleString('pt-BR') ?? '—'}</td>
                      {mudou && (
                        <td className="py-2.5 pl-2 text-right font-semibold text-blue-300 tabular-nums">{novo?.toLocaleString('pt-BR') ?? '—'}</td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
