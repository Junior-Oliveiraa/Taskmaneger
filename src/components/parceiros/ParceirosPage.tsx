import React, { useEffect, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Loader2, MessageCircle } from 'lucide-react';
import AreaCorretor from './AreaCorretor';
import LpPublica from './LpPublica';
import { supabaseParceiros as sb, chamarGamCorretor } from '../../lib/supabaseParceiros';
import { cpfValido, emailDeLogin, formatarCpf, nomeProprio, somenteDigitos, SENHA_MINIMA } from '../../lib/gamCorretor';
import { linkWhatsapp, mesclarLp, type LpDados } from '../../lib/gamLp';
import { LP_EMPRESA } from '../../lib/lpCorretorEmpresa';
import { BOTAO, BOTAO_PRIMARIO, CARD, FOCO } from '../gamificacao/ui';

// /programadeparceiros — página do corretor no Programa de Parceiros.
// Sem login: LP pública (etapa 5, conteúdo do Orbit em gam_lp_publica).
// Entrar (CPF + senha) e Primeiro acesso (cria a conta a partir do cadastro do
// CV). Logado: área do corretor (AreaCorretor).
// Mesma estrutura visual do Orbit. Roda fora do app interno (main.tsx), com
// cliente Supabase e sessão próprios.

// 16px nos campos: abaixo disso o Safari do iPhone dá zoom ao focar.
const campo =
  'w-full h-11 rounded-lg bg-[#0c0c0e] border border-zinc-800 px-3 text-[16px] text-zinc-100 outline-none ' +
  'placeholder:text-zinc-500 focus:border-zinc-600 [color-scheme:dark]';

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
      <div className="min-h-dvh bg-[#08080a] flex items-center justify-center">
        <Loader2 size={24} className="text-zinc-400 animate-spin" aria-label="Carregando" />
      </div>
    );
  }

  if (participante) return <AreaCorretor participante={participante} conteudo={conteudo} onSair={sair} />;

  if (tela === 'inicio') {
    return <LpPublica dados={dados} onEntrar={() => { setAviso(''); irPara('entrar'); }} onParticipar={() => irPara('ativar')} />;
  }

  return (
    <div className="min-h-dvh bg-[#08080a] text-zinc-200 flex flex-col">
      <div className="border-b border-zinc-900">
        <div className="max-w-5xl mx-auto px-5 h-14 flex items-center">
          <button type="button" onClick={() => irPara('inicio')} className={`rounded ${FOCO}`} aria-label="Voltar para o início">
            <img src={LP_EMPRESA.logoUrl} alt={LP_EMPRESA.nome} className="h-8 w-auto" />
          </button>
        </div>
      </div>
      <main className="flex-1 w-full max-w-md mx-auto px-5 py-8">
        {tela === 'entrar' ? (
          <Entrar onVoltar={() => irPara('inicio')} onPrimeiroAcesso={() => irPara('ativar')} aposLogin={aposLogin}
            aviso={aviso} suporte={conteudo.contato.texto_suporte} whats={whats} />
        ) : (
          <Ativar onVoltar={() => irPara('inicio')} onEntrar={(msg) => { setAviso(msg); irPara('entrar'); }} aposLogin={aposLogin}
            semCadastro={conteudo.contato.texto_sem_cadastro} whats={whats} />
        )}
      </main>
      <footer className="px-5 py-6 text-center text-caption text-zinc-600">{LP_EMPRESA.nome}</footer>
    </div>
  );
}

function Voltar({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={`self-start -ml-1 mb-4 inline-flex items-center gap-1.5 rounded text-body text-zinc-400 hover:text-zinc-100 ${FOCO}`}>
      <ArrowLeft size={16} aria-hidden /> Voltar
    </button>
  );
}

function CampoCpf({ valor, onChange }: { valor: string; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className="block mb-1.5 text-body text-zinc-400">CPF</span>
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
      <span className="block mb-1.5 text-body text-zinc-400">{rotulo}</span>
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
          className="absolute inset-y-0 right-0 w-12 flex items-center justify-center text-zinc-500 hover:text-zinc-300"
          aria-label={ver ? 'Esconder senha' : 'Mostrar senha'}
        >
          {ver ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
    </label>
  );
}

function Erro({ texto }: { texto: string }) {
  if (!texto) return null;
  return <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-body text-red-300">{texto}</p>;
}

function Whatsapp({ href, texto }: { href: string | null; texto: string }) {
  if (!href) return null;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={`${BOTAO} w-full h-11`}>
      <MessageCircle size={16} aria-hidden /> {texto}
    </a>
  );
}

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
      <div className={`${CARD} p-5 flex flex-col gap-4`}>
        <header>
          <h1 className="text-title font-semibold text-zinc-100">Entrar</h1>
          <p className="text-body text-zinc-400">Use o CPF do seu cadastro de corretor e a sua senha.</p>
        </header>
        {aviso && <p className="rounded-lg border border-zinc-800 bg-[#0c0c0e] px-3 py-2.5 text-body text-zinc-300">{aviso}</p>}
        <CampoCpf valor={cpf} onChange={setCpf} />
        <CampoSenha rotulo="Senha" valor={senha} onChange={setSenha} />
        <Erro texto={erro} />
        <button type="submit" className={`${BOTAO_PRIMARIO} w-full h-11`} disabled={enviando}>
          {enviando && <Loader2 size={16} className="animate-spin" aria-hidden />} Entrar
        </button>
        <button type="button" onClick={onPrimeiroAcesso} className={`self-start rounded text-body text-zinc-300 underline decoration-zinc-600 underline-offset-2 hover:text-zinc-50 ${FOCO}`}>
          Primeiro acesso? Crie sua senha
        </button>
      </div>
      <div className="mt-4 flex flex-col gap-3">
        <p className="text-caption text-zinc-500">{suporte}</p>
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

  return (
    <form onSubmit={enviar} className="flex flex-col" noValidate>
      <Voltar onClick={onVoltar} />
      <div className={`${CARD} p-5 flex flex-col gap-4`}>
        <header>
          <h1 className="text-title font-semibold text-zinc-100">Primeiro acesso</h1>
          <p className="text-body text-zinc-400">Informe o CPF do seu cadastro de corretor no CV e crie uma senha.</p>
        </header>
        <CampoCpf valor={cpf} onChange={setCpf} />
        <CampoSenha rotulo={`Senha (mínimo ${SENHA_MINIMA} caracteres)`} valor={senha} onChange={setSenha} novo />
        <CampoSenha rotulo="Repita a senha" valor={confirma} onChange={setConfirma} novo />

        <fieldset className="flex flex-col gap-3 pt-1">
          <legend className="mb-2 text-body text-zinc-400">Ranking (você pode mudar depois)</legend>
          <label className="flex items-start gap-3 text-body text-zinc-300">
            <input type="checkbox" className="mt-0.5 size-4 accent-blue-600" checked={autorizaNome} onChange={e => setAutorizaNome(e.target.checked)} />
            Autorizo mostrar meu nome nos rankings.
          </label>
          <label className="flex items-start gap-3 text-body text-zinc-300">
            <input type="checkbox" className="mt-0.5 size-4 accent-blue-600" checked={autorizaFoto} onChange={e => setAutorizaFoto(e.target.checked)} />
            Autorizo mostrar minha foto nos rankings.
          </label>
        </fieldset>

        <Erro texto={erro} />
        {naoEncontrado && <Whatsapp href={whats} texto="Pedir cadastro no WhatsApp" />}
        <button type="submit" className={`${BOTAO_PRIMARIO} w-full h-11`} disabled={enviando}>
          {enviando && <Loader2 size={16} className="animate-spin" aria-hidden />} Criar minha senha
        </button>
      </div>
      {semCadastro && !naoEncontrado && (
        <div className="mt-4 flex flex-col gap-3">
          <p className="text-caption text-zinc-500">{semCadastro}</p>
          <Whatsapp href={whats} texto="Falar com a Uchôa" />
        </div>
      )}
    </form>
  );
}
