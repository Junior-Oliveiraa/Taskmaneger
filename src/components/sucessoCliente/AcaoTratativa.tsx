import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { LifeBuoy, Loader2 } from 'lucide-react';
import { LINK } from './kit';
import { CHAVE_TRATATIVAS, abrirTratativa } from '../../lib/scTratativaApi';
import { STATUS_TRATATIVA, type StatusTratativa } from '../../lib/scTratativa';

/**
 * Abrir tratativa a partir de uma resposta (à mão, vale com a abertura automática
 * desligada). Se a resposta já tem tratativa, mostra a situação. `onAberta` recebe
 * o id da tratativa criada (ex.: para abri-la em seguida).
 */
export default function AcaoTratativa({ respostaId, status, podeEditar, onAberta }: {
  respostaId: string;
  status: StatusTratativa | null;
  podeEditar: boolean;
  onAberta?: (tratativaId: string) => void;
}) {
  const qc = useQueryClient();
  const [abrindo, setAbrindo] = useState(false);
  const [erro, setErro] = useState('');

  if (status) return <span className="text-caption text-zinc-400">Tratativa: {STATUS_TRATATIVA[status]} (veja em Tratativas)</span>;
  if (!podeEditar) return null;

  async function abrir() {
    setAbrindo(true);
    setErro('');
    try {
      const id = await abrirTratativa(respostaId);
      await qc.invalidateQueries({ queryKey: CHAVE_TRATATIVAS });
      onAberta?.(id);
    } catch (e) {
      setErro((e as Error).message);
    }
    setAbrindo(false);
  }

  return (
    <span className="flex flex-wrap items-center gap-3">
      <button type="button" className={`${LINK} self-start`} disabled={abrindo} onClick={abrir}>
        {abrindo ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <LifeBuoy size={14} aria-hidden />} Abrir tratativa
      </button>
      {erro && <span role="alert" className="text-caption text-red-300">{erro}</span>}
    </span>
  );
}
