import React, { useEffect, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Loader2, MessageCircle } from 'lucide-react';
import AreaCorretor from './AreaCorretor';
import LpPublica from './LpPublica';
import { supabaseParceiros as sb, chamarGamCorretor } from '../../lib/supabaseParceiros';
import { cpfValido, emailDeLogin, formatarCpf, nomeProprio, somenteDigitos, SENHA_MINIMA } from '../../lib/gamCorretor';
import { linkWhatsapp, mesclarLp, type LpDados } from '../../lib/gamLp';
import { LP_EMPRESA } from '../../lib/lpCorretorEmpresa';
import {
  APOIO, BTN_AZUL, BTN_CONTORNO, CAIXA, CAMPO as campo, CINZA, DISPLAY, ERRO, FOCO, FONTE, LINHA, PRETO, ROTULO, ROTULO_CAMPO, TEXTO,
} from './estiloLp';

// /programadeparceiros — página do corretor no Programa de Parceiros.
// Sem login: LP pública (etapa 5, conteúdo do Orbit em gam_lp_publica).
// Entrar (CPF + senha) e Primeiro acesso (cria a conta a partir do cadastro do
// CV). Logado: área do corretor (AreaCorretor).
// Tudo na linha visual da LP pública (estiloLp), para que entrar não mude a
// cara da página. Roda fora do app interno (main.tsx), com cliente Supabase e
// sessão próprios.

interface Participante {
  nome: string;
  papel: 'corretor' | 'gerente' | 'dono';
  imobiliaria: string | null;
}

type Tela = 'inicio' | 'entrar' | 'ativar';

const DADOS_VAZIOS: LpDados = { conteudo: null, campanhas: [], premios: [], etapas: [] };

async function carregarParticipante(): Promise<Participante | null> {
  // RLS: o corretor só enxerga o próprio cadastro, e só se estiver ativo e no CV.
  const { data: p } = await sb.from('gam_participantes').select('id, nome').maybeSingle();
  if (!p) return null;
  const { data: v } = await sb
    .from('gam_vinculos')
    .select('papel, gam_imobiliarias(nome)')
    .eq('participante_id', p.id)
    .is('fim', null)
    .maybeSingle();
  const imob = (v as any)?.gam_imobiliarias;
  return {
    nome: p.nome,
    papel: ((v as any)?.papel ?? 'corretor') as Participante['papel'],
    imobiliaria: ((n: string | undefined) => (n ? nomeProprio(n) : null))(Array.isArray(imob) ? imob[0]?.nome : imob?.nome),
  };
}

export default function ParceirosPage() {
  const [carregando, setCarregando] = useState(true);
  const [participante, setParticipante] = useState<Participante | null>(null);
  const [tela, setTela] = useState<Tela>('inicio');
  const [aviso, setAviso] = useState('');
  const [dados, setDados] = useState<LpDados>(DADOS_VAZIOS);

  useEffect(() => {
    document.title = 'Programa de Parceiros · Uchôa';
    (async () => {
      const [{ data: { session } }, lp] = await Promise.all([sb.auth.getSession(), sb.rpc('gam_lp_publica')]);
      if (lp.data) setDados(lp.data as LpDados);
      if (session) {
        const p = await carregarParticipante();
        if (p) setParticipante(p);
        else await sb.auth.signOut();
      }
      setCarregando(false);
    })();
  }, []);

  const conteudo = mesclarLp(dados.conteudo);
  const whats = linkWhatsapp(conteudo.contato.whatsapp, 'Olá! Preciso de ajuda com o Programa de Parceiros.');

  async function aposLogin(): Promise<string | null> {
    const p = await carregarParticipante();
    if (!p) {
      await sb.auth.signOut();
      return 'Seu acesso ao Programa de Parceiros não está ativo. Fale com o suporte da Uchôa.';
    }
    setParticipante(p);
    window.scrollTo({ top: 0 });
    return null;
  }

  async function sair() {
    await sb.auth.signOut();
    setParticipante(null);
    setTela('inicio');
  }

  const irPara = (t: Tela) => { setTela(t); window.scrollTo({ top: 0 }); };

  if (carregando) {
    return (
      <div className="min-h-dvh bg-white flex items-center justify-center">
        <Loader2 size={24} className="text-[#0056B3] animate-spin" aria-label="Carregando" />
      </div>
    );
  }

  if (participante) return <AreaCorretor participante={participante} conteudo={conteudo} onSair={sair} />;

  if (tela === 'inicio') {
    return <LpPublica dados={dados} onEntrar={() => { setAviso(''); irPara('entrar'); }} onParticipar={() => irPara('ativar')} />;
  }

  return (
    <div className={`min-h-dvh ${CINZA} ${TEXTO} ${FONTE} flex flex-col`}>
      <div className={`${PRETO} text-white`}>
        <div className="max-w-[1400px] mx-auto px-6 md:px-12 h-[68px] md:h-[80px] flex items-center">
          <button type="button" onClick={() => irPara('inicio')} className={`${FOCO} focus-visible:ring-offset-[#0A0A0A]`} aria-label="Voltar para o início">
            <img src={LP_EMPRESA.logoUrl} alt={LP_EMPRESA.nome} className="h-9 md:h-11 w-auto brightness-0 invert" />
          </button>
        </div>
      </div>
      <main className="flex-1 w-full max-w-lg mx-auto px-5 py-10 md:py-16">
        {tela === 'entrar' ? (
          <Entrar onVoltar={() => irPara('inicio')} onPrimeiroAcesso={() => irPara('ativar')} aposLogin={aposLogin}
            aviso={aviso} suporte={conteudo.contato.texto_suporte} whats={whats} />
        ) : (
          <Ativar onVoltar={() => irPara('inicio')} onEntrar={(msg) => { setAviso(msg); irPara('entrar'); }} aposLogin={aposLogin}
            semCadastro={conteudo.contato.texto_sem_cadastro} whats={whats} />
        )}
      </main>
      <footer className={`${PRETO} px-6 py-6 text-center text-[12px] font-light text-white/40`}>© {new Date().getFullYear()} {LP_EMPRESA.nome}</footer>
    </div>
  );
}

function Voltar({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={`self-start mb-6 inline-flex items-center gap-2 text-[12px] tracking-[0.2em] uppercase font-semibold ${TEXTO} hover:text-[#0056B3] transition-colors ${FOCO}`}>
      <ArrowLeft size={14} strokeWidth={1.5} aria-hidden /> Voltar
    </button>
  );
}

/** Cabeçalho do formulário: rótulo azul, título em Outfit e texto de apoio. */
function Topo({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <header>
      <span className={ROTULO}>Programa de Parceiros</span>
      <h1 className={`m-0 ${DISPLAY} font-normal text-[34px] md:text-[40px] leading-[1.1] ${TEXTO}`}>{titulo}</h1>
      <p className={`mt-3 m-0 text-[14px] leading-relaxed ${APOIO}`}>{texto}</p>
    </header>
  );
}

function CampoCpf({ valor, onChange }: { valor: string; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className={ROTULO_CAMPO}>CPF</span>
      <input
        className={campo}
        inputMode="numeric"
        autoComplete="username"
        placeholder="000.000.000-00"
        value={formatarCpf(valor)}
        onChange={e => onChange(somenteDigitos(e.target.value).slice(0, 11))}
      />
    </label>
  );
}

function CampoSenha({ rotulo, valor, onChange, novo }: { rotulo: string; valor: string; onChange: (v: string) => void; novo?: boolean }) {
  const [ver, setVer] = useState(false);
  return (
    <label className="block">
      <span className={ROTULO_CAMPO}>{rotulo}</span>
      <div className="relative">
        <input
          className={`${campo} pr-12`}
          type={ver ? 'text' : 'password'}
          autoComplete={novo ? 'new-password' : 'current-password'}
          value={valor}
          onChange={e => onChange(e.target.value)}
        />
        <button
          type="button"
          onClick={() => setVer(v => !v)}
          className={`absolute inset-y-0 right-0 w-12 flex items-center justify-center ${APOIO} hover:text-[#0A0A0A]`}
          aria-label={ver ? 'Esconder senha' : 'Mostrar senha'}
        >
          {ver ? <EyeOff size={18} strokeWidth={1.5} /> : <Eye size={18} strokeWidth={1.5} />}
        </button>
      </div>
    </label>
  );
}

function Erro({ texto }: { texto: string }) {
  if (!texto) return null;
  return <p role="alert" className={ERRO}>{texto}</p>;
}

function Whatsapp({ href, texto }: { href: string | null; texto: string }) {
  if (!href) return null;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={`${BTN_CONTORNO} w-full`}>
      <MessageCircle size={16} strokeWidth={1.5} aria-hidden /> {texto}
    </a>
  );
}

const LINK_TEXTO = `self-start pb-0.5 border-b border-[#0A0A0A] text-[12px] tracking-[0.2em] uppercase font-semibold ${TEXTO} hover:text-[#0056B3] hover:border-[#0056B3] transition-colors ${FOCO}`;

function Entrar({ onVoltar, onPrimeiroAcesso, aposLogin, aviso, suporte, whats }: {
  onVoltar: () => void; onPrimeiroAcesso: () => void; aposLogin: () => Promise<string | null>;
  aviso: string; suporte: string; whats: string | null;
}) {
  const [cpf, setCpf] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setErro('');
    if (!cpfValido(cpf)) { setErro('CPF inválido. Confira os números.'); return; }
    if (!senha) { setErro('Informe a senha.'); return; }
    setEnviando(true);
    const { error } = await sb.auth.signInWithPassword({ email: emailDeLogin(cpf), password: senha });
    if (error) {
      const limite = /rate|too many/i.test(error.message);
      setErro(limite ? 'Muitas tentativas. Aguarde alguns minutos e tente de novo.' : 'CPF ou senha incorretos. Se ainda não criou sua senha, use "Primeiro acesso".');
    } else {
      const msg = await aposLogin();
      if (msg) setErro(msg);
    }
    setEnviando(false);
  }

  return (
    <form onSubmit={enviar} className="flex flex-col" noValidate>
      <Voltar onClick={onVoltar} />
      <div className={`${CAIXA} p-6 md:p-10 flex flex-col gap-5`}>
        <Topo titulo="Entrar" texto="Use o CPF do seu cadastro de corretor e a sua senha." />
        {aviso && <p className={`m-0 border ${LINHA} ${CINZA} px-4 py-3 text-[14px] ${TEXTO}`}>{aviso}</p>}
        <CampoCpf valor={cpf} onChange={setCpf} />
        <CampoSenha rotulo="Senha" valor={senha} onChange={setSenha} />
        <Erro texto={erro} />
        <button type="submit" className={`${BTN_AZUL} w-full`} disabled={enviando}>
          {enviando && <Loader2 size={16} className="animate-spin" aria-hidden />} Entrar
        </button>
        <button type="button" onClick={onPrimeiroAcesso} className={LINK_TEXTO}>
          Primeiro acesso? Crie sua senha
        </button>
      </div>
      <div className="mt-6 flex flex-col gap-3">
        <p className={`m-0 text-[13px] font-light ${APOIO}`}>{suporte}</p>
        <Whatsapp href={whats} texto="Falar com o suporte" />
      </div>
    </form>
  );
}

function Ativar({ onVoltar, onEntrar, aposLogin, semCadastro, whats }: {
  onVoltar: () => void; onEntrar: (aviso: string) => void; aposLogin: () => Promise<string | null>;
  semCadastro: string; whats: string | null;
}) {
  const [cpf, setCpf] = useState('');
  const [senha, setSenha] = useState('');
  const [confirma, setConfirma] = useState('');
  const [autorizaNome, setAutorizaNome] = useState(false);
  const [autorizaFoto, setAutorizaFoto] = useState(false);
  const [erro, setErro] = useState('');
  const [naoEncontrado, setNaoEncontrado] = useState(false);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setErro('');
    setNaoEncontrado(false);
    if (!cpfValido(cpf)) { setErro('CPF inválido. Confira os números.'); return; }
    if (senha.length < SENHA_MINIMA) { setErro(`A senha precisa ter pelo menos ${SENHA_MINIMA} caracteres.`); return; }
    if (senha !== confirma) { setErro('As duas senhas não são iguais.'); return; }
    setEnviando(true);
    const r = await chamarGamCorretor('ativar', { cpf, senha, autorizaNome, autorizaFoto });
    if (r.ok === false) {
      setEnviando(false);
      if (r.codigo === 'ja_ativado') { onEntrar(r.erro); return; }
      if (r.codigo === 'nao_encontrado') setNaoEncontrado(true);
      setErro(r.erro);
      return;
    }
    const { error } = await sb.auth.signInWithPassword({ email: emailDeLogin(cpf), password: senha });
    if (error) {
      setEnviando(false);
      onEntrar('Conta criada. Entre com seu CPF e a senha que você acabou de criar.');
      return;
    }
    const msg = await aposLogin();
    if (msg) setErro(msg);
    setEnviando(false);
  }

  const marcar = 'mt-0.5 size-4 shrink-0 accent-[#0056B3]';
  return (
    <form onSubmit={enviar} className="flex flex-col" noValidate>
      <Voltar onClick={onVoltar} />
      <div className={`${CAIXA} p-6 md:p-10 flex flex-col gap-5`}>
        <Topo titulo="Primeiro acesso" texto="Informe o CPF do seu cadastro de corretor no CV e crie uma senha." />
        <CampoCpf valor={cpf} onChange={setCpf} />
        <CampoSenha rotulo={`Senha (mínimo ${SENHA_MINIMA} caracteres)`} valor={senha} onChange={setSenha} novo />
        <CampoSenha rotulo="Repita a senha" valor={confirma} onChange={setConfirma} novo />

        <fieldset className={`m-0 p-0 pt-5 border-0 border-t ${LINHA} flex flex-col gap-3`}>
          <legend className="sr-only">Ranking</legend>
          <p className={`m-0 ${ROTULO_CAMPO}`}>Ranking (você pode mudar depois)</p>
          <label className={`flex items-start gap-3 text-[14px] ${TEXTO}`}>
            <input type="checkbox" className={marcar} checked={autorizaNome} onChange={e => setAutorizaNome(e.target.checked)} />
            Autorizo mostrar meu nome nos rankings.
          </label>
          <label className={`flex items-start gap-3 text-[14px] ${TEXTO}`}>
            <input type="checkbox" className={marcar} checked={autorizaFoto} onChange={e => setAutorizaFoto(e.target.checked)} />
            Autorizo mostrar minha foto nos rankings.
          </label>
        </fieldset>

        <Erro texto={erro} />
        {naoEncontrado && <Whatsapp href={whats} texto="Pedir cadastro no WhatsApp" />}
        <button type="submit" className={`${BTN_AZUL} w-full`} disabled={enviando}>
          {enviando && <Loader2 size={16} className="animate-spin" aria-hidden />} Criar minha senha
        </button>
      </div>
      {semCadastro && !naoEncontrado && (
        <div className="mt-6 flex flex-col gap-3">
          <p className={`m-0 text-[13px] font-light ${APOIO}`}>{semCadastro}</p>
          <Whatsapp href={whats} texto="Falar com a Uchôa" />
        </div>
      )}
    </form>
  );
}
