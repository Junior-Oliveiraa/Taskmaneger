// Página pública da pesquisa (/pesquisa/<token>). Só fala com três RPCs liberadas
// para anon; o token é o segredo do link e não dá acesso a mais nada.
import { supabase } from './supabase';
import type { AcaoPromotor, Pergunta, Sentimento, VisualPesquisa } from './scPesquisa';

export const PESQUISA_BASE_PATH = '/pesquisa';

export function pesquisaUrl(token: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}${PESQUISA_BASE_PATH}/${token}`;
}

export type PesquisaPublica =
  | {
      estado: 'aberta';
      teste: boolean;
      /** Link real (não de teste): mostra "não quero mais receber". */
      pode_sair?: boolean;
      nome: string | null;
      empreendimento: string | null;
      unidade: string | null;
      perguntas: Pergunta[];
      visual: VisualPesquisa;
      acao_promotor: AcaoPromotor;
    }
  | { estado: 'respondida'; nome: string | null; visual: VisualPesquisa }
  | { estado: 'expirada'; nome: string | null; visual: VisualPesquisa }
  | { estado: 'invalida' };

export async function buscarPesquisaPublica(token: string): Promise<PesquisaPublica> {
  const { data, error } = await supabase.rpc('sc_pesquisa_publica', { p_token: token });
  if (error) throw new Error(error.message);
  return (data as PesquisaPublica | null) ?? { estado: 'invalida' };
}

export interface RespostaEnviada { sentimento: Sentimento; acao: AcaoPromotor | null }

export async function responderPesquisa(token: string, respostas: Record<string, unknown>): Promise<RespostaEnviada> {
  const { data, error } = await supabase.rpc('sc_responder_pesquisa', { p_token: token, p_respostas: respostas });
  if (error) throw new Error(error.message);
  return data as RespostaEnviada;
}

export type DadosAcao =
  | { indicacoes: { nome: string; celular: string | null; email: string | null }[] }
  | { texto: string; autoriza_publicar: boolean };

/** "Não quero mais receber pesquisas" (link de teste não descadastra ninguém). */
export async function descadastrar(token: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('sc_descadastrar_publico', { p_token: token });
  if (error) throw new Error(error.message);
  return data === true;
}

export const sairUrl = (token: string) => `${PESQUISA_BASE_PATH}/sair/${token}`;

export async function enviarAcaoPromotor(token: string, dados: DadosAcao): Promise<void> {
  const { error } = await supabase.rpc('sc_acao_promotor_publica', { p_token: token, p_dados: dados });
  if (error) throw new Error(error.message);
}
