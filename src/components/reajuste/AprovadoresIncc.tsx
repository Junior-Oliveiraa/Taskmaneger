// Aprovadores do reajuste INCC-DI automático, no painel "Reajuste" da Tabela
// de Vendas (só administrador). Quem está aqui recebe a sugestão do dia 1º por
// WhatsApp e no Orbit e decide pela página /reajuste/<id>.
//  - Real: decide de verdade (o reajuste altera os preços).
//  - Teste: só recebe sugestões de teste; os botões não alteram preço.
//  - Pausado: continua cadastrado, mas não recebe avisos nem decide.
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Loader2, Plus, Trash2 } from 'lucide-react';
import {
  carregarAprovadores, removerAprovador, salvarAprovador,
  type AprovadorReajuste, type UsuarioCandidato,
} from '../../lib/reajusteIncc';

const SELECT = 'h-8 px-2 text-xs text-zinc-200 bg-zinc-900/60 border border-zinc-800 rounded-lg focus:outline-none focus:border-blue-500/50';

export default function AprovadoresIncc() {
  const [aprovadores, setAprovadores] = useState<AprovadorReajuste[] | null>(null);
  const [usuarios, setUsuarios] = useState<UsuarioCandidato[]>([]);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [novo, setNovo] = useState('');
  const [novoTeste, setNovoTeste] = useState(false);
  const [removendo, setRemovendo] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    try {
      const d = await carregarAprovadores();
      setAprovadores(d.aprovadores);
      setUsuarios(d.usuarios);
      setErro('');
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível carregar os aprovadores.');
    }
  }, []);
  useEffect(() => { void carregar(); }, [carregar]);

  const executar = async (chave: string, acao: () => Promise<void>) => {
    setOcupado(chave);
    setErro('');
    try {
      await acao();
      await carregar();
    } catch (e: any) {
      setErro(e?.message || 'Não foi possível salvar.');
    } finally {
      setOcupado(null);
    }
  };

  const reais = aprovadores?.filter(a => a.ativo && !a.teste).length ?? 0;

  return (
    <div className="flex flex-col gap-2 pt-3 border-t border-zinc-800">
      <div className="flex flex-col gap-0.5">
        <h4 className="text-xs font-semibold text-zinc-200">Aprovadores do reajuste automático (INCC-DI)</h4>
        <p className="text-[11px] text-zinc-500">
          Recebem a sugestão do dia 1º por WhatsApp e no Orbit e decidem pela página do reajuste. O primeiro a decidir cada tabela vale.
        </p>
      </div>

      {aprovadores === null && !erro ? (
        <div className="py-2 flex items-center gap-2 text-[11px] text-zinc-500">
          <Loader2 size={12} className="animate-spin" aria-hidden /> Carregando…
        </div>
      ) : (
        <>
          {aprovadores && aprovadores.length > 0 && (
            <ul className="flex flex-col divide-y divide-zinc-800/60 border border-zinc-800 rounded-lg">
              {aprovadores.map(a => (
                <li key={a.user_id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <span className={`text-xs font-medium ${a.ativo ? 'text-zinc-200' : 'text-zinc-500'}`}>{a.nome}</span>
                    {!a.tem_telefone && (
                      <span className="ml-2 inline-flex items-center gap-1 text-[11px] text-amber-400">
                        <AlertTriangle size={11} aria-hidden /> sem telefone: só recebe no Orbit
                      </span>
                    )}
                  </div>
                  <select aria-label={`Tipo de aprovador de ${a.nome}`} className={SELECT}
                    value={a.teste ? 'teste' : 'real'} disabled={ocupado !== null}
                    onChange={e => executar(a.user_id, () => salvarAprovador(a.user_id, a.ativo, e.target.value === 'teste'))}>
                    <option value="real">Real (altera preços)</option>
                    <option value="teste">Teste (não altera)</option>
                  </select>
                  <select aria-label={`Situação de ${a.nome}`} className={SELECT}
                    value={a.ativo ? 'ativo' : 'pausado'} disabled={ocupado !== null}
                    onChange={e => executar(a.user_id, () => salvarAprovador(a.user_id, e.target.value === 'ativo', a.teste))}>
                    <option value="ativo">Ativo</option>
                    <option value="pausado">Pausado</option>
                  </select>
                  {removendo === a.user_id ? (
                    <span className="flex items-center gap-1">
                      <button type="button" onClick={() => setRemovendo(null)} disabled={ocupado !== null}
                        className="h-8 px-2 text-xs text-zinc-400 hover:text-zinc-200 rounded-lg">Cancelar</button>
                      <button type="button" disabled={ocupado !== null}
                        onClick={() => executar(a.user_id, async () => { await removerAprovador(a.user_id); setRemovendo(null); })}
                        className="h-8 px-2 text-xs font-semibold text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg hover:bg-red-500/20">
                        Remover
                      </button>
                    </span>
                  ) : (
                    <button type="button" onClick={() => setRemovendo(a.user_id)} disabled={ocupado !== null}
                      aria-label={`Remover ${a.nome}`} title="Remover"
                      className="size-8 inline-flex items-center justify-center text-zinc-500 hover:text-red-400 hover:bg-zinc-800 rounded-lg">
                      {ocupado === a.user_id ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <Trash2 size={13} aria-hidden />}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}

          {aprovadores && reais === 0 && (
            <p className="flex items-center gap-1.5 text-[11px] text-amber-400">
              <AlertTriangle size={12} aria-hidden /> Nenhum aprovador real ativo: a sugestão do dia 1º não chega a ninguém.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Usuário" className={`${SELECT} flex-1 min-w-[180px]`} value={novo}
              onChange={e => setNovo(e.target.value)} disabled={ocupado !== null}>
              <option value="">Adicionar aprovador…</option>
              {usuarios.map(u => (
                <option key={u.id} value={u.id}>{u.nome}{u.tem_telefone ? '' : ' (sem telefone)'}</option>
              ))}
            </select>
            <select aria-label="Tipo do novo aprovador" className={SELECT} value={novoTeste ? 'teste' : 'real'}
              onChange={e => setNovoTeste(e.target.value === 'teste')} disabled={ocupado !== null}>
              <option value="real">Real (altera preços)</option>
              <option value="teste">Teste (não altera)</option>
            </select>
            <button type="button" disabled={!novo || ocupado !== null}
              onClick={() => executar('novo', async () => { await salvarAprovador(novo, true, novoTeste); setNovo(''); setNovoTeste(false); })}
              className="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:bg-zinc-800 disabled:text-zinc-600 rounded-lg">
              {ocupado === 'novo' ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <Plus size={13} aria-hidden />} Adicionar
            </button>
          </div>
        </>
      )}

      {erro && (
        <p className="text-[11px] text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">{erro}</p>
      )}
    </div>
  );
}
