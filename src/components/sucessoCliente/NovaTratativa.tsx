import React, { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { BOTAO, CAIXA, CAMPO, FOCO } from './kit';
import { nomeUnidade } from '../../lib/sucessoCliente';
import { useBaseSc } from './dados';
import RespostasSemTratativa from './RespostasSemTratativa';

// Abrir tratativa à mão pela aba Tratativas: escolher o cliente e a resposta.

const sem = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export default function NovaTratativa({ onAberta, onFechar }: { onAberta: (tratativaId: string) => void; onFechar: () => void }) {
  const base = useBaseSc();
  const [busca, setBusca] = useState('');
  const [pessoa, setPessoa] = useState<number | null>(null);

  const achados = useMemo(() => {
    const q = sem(busca.trim());
    if (q.length < 2) return [];
    return (base.data?.pessoas ?? []).filter(p => sem(p.nome).includes(q)).slice(0, 8);
  }, [busca, base.data]);
  const escolhida = pessoa != null ? base.data?.pessoas.find(p => p.idpessoa_cv === pessoa) ?? null : null;
  const reservaPor = useMemo(() => new Map((base.data?.reservas ?? []).map(r => [r.idreserva_cv, r])), [base.data]);

  return (
    <div className={`${CAIXA} p-4 flex flex-col gap-3`} role="region" aria-label="Abrir tratativa">
      <div className="flex items-center gap-3">
        <h3 className="text-body font-medium text-zinc-200">Abrir tratativa</h3>
        <button type="button" onClick={onFechar} aria-label="Fechar" className={`ml-auto size-8 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-[#1f1f23] ${FOCO}`}>
          <X size={16} aria-hidden />
        </button>
      </div>

      {!escolhida ? (
        <>
          <label className="flex flex-col gap-1">
            <span className="text-caption text-zinc-400">Cliente (digite ao menos 2 letras do nome)</span>
            <span className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" aria-hidden />
              <input className={`${CAMPO} w-full pl-9`} value={busca} onChange={e => setBusca(e.target.value)} autoFocus placeholder="Nome do cliente" />
            </span>
          </label>
          {busca.trim().length >= 2 && !achados.length && <p className="text-caption text-zinc-500">Nenhum cliente com esse nome.</p>}
          <ul className="flex flex-col gap-1">
            {achados.map(p => (
              <li key={p.idpessoa_cv}>
                <button type="button" className={`${BOTAO} w-full justify-start`} onClick={() => setPessoa(p.idpessoa_cv)}>{p.nome}</button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <div className="flex items-center gap-3">
            <span className="text-body text-zinc-200">{escolhida.nome}</span>
            <button type="button" className={BOTAO} onClick={() => setPessoa(null)}>Trocar cliente</button>
          </div>
          <RespostasSemTratativa idpessoa={escolhida.idpessoa_cv} podeEditar onAberta={onAberta}
            unidade={r => { const x = r != null ? reservaPor.get(r) : undefined; return x ? `${x.empreendimento} · ${nomeUnidade(x)}` : ''; }} />
        </>
      )}
    </div>
  );
}
