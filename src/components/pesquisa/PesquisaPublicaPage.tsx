import React, { useEffect, useState } from 'react';
import type { Escala } from '../../lib/scPesquisa';
import {
  buscarPesquisaPublica, descadastrar, enviarAcaoPromotor, responderPesquisa, sairUrl, type PesquisaPublica,
} from '../../lib/scPesquisaPublica';
import { LP_EMPRESA, canaisDeContato } from '../../lib/lpCorretorEmpresa';
import { APOIO, BTN_PRETO, ERRO, FONTE, LINHA } from '../parceiros/estiloLp';
import PesquisaLp, { MolduraPesquisa } from './PesquisaLp';

// /pesquisa/<token>: página pública da pesquisa de satisfação, fora do app
// interno (main.tsx), sem login. Fala só com as RPCs de lib/scPesquisaPublica.

/** Escala do indicador principal: a primeira pergunta de nota. */
const indicadorDe = (d: Extract<PesquisaPublica, { estado: 'aberta' }>): Escala =>
  (d.perguntas.find(p => p.tipo === 'nps' || p.tipo === 'csat' || p.tipo === 'ces')?.tipo as Escala) ?? 'nps';

export default function PesquisaPublicaPage({ token }: { token: string }) {
  useEffect(() => {
    // Link pessoal: fora dos buscadores.
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    document.title = 'Pesquisa de satisfação';
    return () => { meta.remove(); };
  }, []);

  // /pesquisa/sair/<token>: "não quero mais receber".
  if (token.startsWith('sair/')) return <PaginaSair token={token.slice(5)} />;
  return <PaginaPesquisa token={token} />;
}

/**
 * Pede confirmação antes de descadastrar: alguns provedores de e-mail abrem os
 * links da mensagem sozinhos, e um descadastro sem clique seria indevido.
 */
function PaginaSair({ token }: { token: string }) {
  const [estado, setEstado] = useState<'pergunta' | 'enviando' | 'feito' | 'erro'>('pergunta');
  async function confirmar() {
    setEstado('enviando');
    try {
      setEstado((await descadastrar(token)) ? 'feito' : 'erro');
    } catch {
      setEstado('erro');
    }
  }
  return (
    <div className="min-h-screen bg-[#F5F5F5]">
      <MolduraPesquisa visual={{}} titulo={estado === 'feito' ? 'Pronto' : 'Deixar de receber pesquisas'}>
        <div className={`bg-white border ${LINHA} p-6 @3xl:p-8 flex flex-col gap-5`}>
          {estado === 'feito' && (
            <p className="m-0 text-[18px] leading-relaxed">Você não vai mais receber pesquisas de satisfação da {LP_EMPRESA.nome}.</p>
          )}
          {estado === 'erro' && (
            <p className={ERRO} role="alert">Este link não é válido. Confira se ele foi copiado por inteiro.</p>
          )}
          {(estado === 'pergunta' || estado === 'enviando') && (
            <>
              <p className="m-0 text-[18px] leading-relaxed">
                Quer deixar de receber as nossas pesquisas de satisfação? Os outros contatos sobre o seu imóvel continuam normalmente.
              </p>
              <button type="button" onClick={confirmar} disabled={estado === 'enviando'} className={`${BTN_PRETO} self-start`}>
                {estado === 'enviando' ? 'Enviando…' : 'Não quero mais receber'}
              </button>
            </>
          )}
        </div>
      </MolduraPesquisa>
    </div>
  );
}

function PaginaPesquisa({ token }: { token: string }) {
  const [dados, setDados] = useState<PesquisaPublica | null>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    buscarPesquisaPublica(token).then(setDados).catch(e => setErro((e as Error).message));
  }, [token]);

  if (erro) {
    return <Mensagem titulo="Não foi possível abrir a pesquisa" texto="Verifique a sua conexão e tente de novo em instantes." />;
  }
  if (!dados) return <div className={`${FONTE} min-h-screen bg-[#F5F5F5]`} aria-busy="true" />;

  if (dados.estado === 'invalida') {
    return <Mensagem titulo="Link inválido" texto="Este link de pesquisa não existe ou foi cancelado. Confira se ele foi copiado por inteiro." />;
  }
  if (dados.estado === 'respondida') {
    return (
      <Mensagem visual={dados.visual} titulo="Pesquisa respondida"
        texto={`${dados.nome ? `${dados.nome}, a` : 'A'} sua resposta já foi registrada. Obrigado por participar!`} />
    );
  }
  if (dados.estado === 'expirada') {
    return (
      <Mensagem visual={dados.visual} titulo="Este link expirou"
        texto="O prazo para responder esta pesquisa terminou. Se quiser falar com a gente, use um dos canais abaixo." contatos />
    );
  }

  return (
    <div className="min-h-screen bg-[#F5F5F5]">
      <PesquisaLp
        dados={dados}
        indicador={indicadorDe(dados)}
        aviso={dados.teste ? 'Link de teste: a resposta não entra nos indicadores.' : undefined}
        onEnviar={r => responderPesquisa(token, r)}
        onAcao={d => enviarAcaoPromotor(token, d)}
        linkSair={dados.pode_sair ? sairUrl(token) : undefined}
      />
    </div>
  );
}

function Mensagem({ titulo, texto, visual = {}, contatos }: {
  titulo: string; texto: string; visual?: Parameters<typeof MolduraPesquisa>[0]['visual']; contatos?: boolean;
}) {
  return (
    <div className="min-h-screen bg-[#F5F5F5]">
      <MolduraPesquisa visual={visual} titulo={titulo}>
        <div className={`bg-white border ${LINHA} p-6 @3xl:p-8`}>
          <p className="m-0 text-[18px] leading-relaxed">{texto}</p>
          {contatos && (
            <ul className={`m-0 mt-5 p-0 list-none flex flex-col gap-2 text-[15px] ${APOIO}`}>
              {canaisDeContato().filter(c => c.label === 'WhatsApp' || c.label === 'E-mail').map(c => (
                <li key={c.label}>
                  {c.label}: <a href={c.href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{c.texto}</a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </MolduraPesquisa>
    </div>
  );
}
