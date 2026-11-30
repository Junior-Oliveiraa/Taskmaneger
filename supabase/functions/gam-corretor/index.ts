// Programa de Parceiros (gamificação): contas de login dos corretores.
//
// Ações (POST { action, payload }):
//   • ativar    — pública. O corretor informa CPF e senha; se o CPF está na base
//                 (vinda do CV), ativo e sem conta, cria o login. Limite de
//                 tentativas por IP (só o hash do IP é guardado).
//   • redefinir — master/administrador (JWT de quem chama). Desliga a conta do
//                 participante e apaga o login, para ele ativar de novo
//                 (esqueceu a senha → fala com o suporte).
//
// O login do corretor é CPF + senha; a conta usa o e-mail interno
// <cpf>@parceiros.invalid (ver _shared/gamCorretor.ts). Nenhum e-mail é enviado.
// app_metadata.tipo = 'corretor' faz o handle_new_user NÃO criar users_profile.
//
// Deploy: npx supabase functions deploy gam-corretor --no-verify-jwt

// @ts-ignore
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
// @ts-ignore
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.42.0";
// @ts-ignore
import { cpfValido, somenteDigitos, emailDeLogin, SENHA_MINIMA } from "../_shared/gamCorretor.ts";

// @ts-ignore
const env = (k: string) => Deno.env.get(k) || '';

// Limite por IP: 10 tentativas a cada 15 minutos e 30 por dia.
const LIMITE_JANELA = 10;
const JANELA_MS = 15 * 60 * 1000;
const LIMITE_DIA = 30;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const erro = (status: number, codigo: string, mensagem: string) => json({ codigo, error: mensagem }, status);

async function hashIp(req: Request): Promise<string> {
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim()
    || req.headers.get('cf-connecting-ip') || 'desconhecido';
  const dados = new TextEncoder().encode(`${ip}|${env('SUPABASE_SERVICE_ROLE_KEY').slice(-16)}`);
  const h = await crypto.subtle.digest('SHA-256', dados);
  return Array.from(new Uint8Array(h)).map(b => b.toString(16).padStart(2, '0')).join('');
}

// deno-lint-ignore no-explicit-any
async function excedeuLimite(db: any, ipHash: string, acao: string): Promise<boolean> {
  const agora = Date.now();
  const desde = (ms: number) => new Date(agora - ms).toISOString();
  const [{ count: janela }, { count: dia }] = await Promise.all([
    db.from('gam_tentativas').select('id', { count: 'exact', head: true }).eq('ip_hash', ipHash).eq('acao', acao).gte('criado_em', desde(JANELA_MS)),
    db.from('gam_tentativas').select('id', { count: 'exact', head: true }).eq('ip_hash', ipHash).eq('acao', acao).gte('criado_em', desde(24 * 3600 * 1000)),
  ]);
  if ((janela ?? 0) >= LIMITE_JANELA || (dia ?? 0) >= LIMITE_DIA) return true;
  await db.from('gam_tentativas').insert({ ip_hash: ipHash, acao });
  // Limpeza: tentativas com mais de 2 dias não servem para nada.
  await db.from('gam_tentativas').delete().lt('criado_em', desde(2 * 24 * 3600 * 1000));
  return false;
}

const MSG_NAO_ENCONTRADO =
  'Não encontramos este CPF no cadastro de corretores da Uchôa no CV. Peça à sua imobiliária ou à Uchôa para cadastrar ou atualizar seu CPF no CV. Os cadastros são atualizados aqui uma vez por dia.';

// deno-lint-ignore no-explicit-any
async function ativar(db: any, req: Request, payload: any) {
  if (await excedeuLimite(db, await hashIp(req), 'ativar')) {
    return erro(429, 'limite', 'Muitas tentativas. Aguarde 15 minutos e tente de novo.');
  }

  const cpf = somenteDigitos(payload?.cpf);
  const senha = String(payload?.senha ?? '');
  if (!cpfValido(cpf)) return erro(400, 'cpf_invalido', 'CPF inválido. Confira os números.');
  if (senha.length < SENHA_MINIMA) return erro(400, 'senha_curta', `A senha precisa ter pelo menos ${SENHA_MINIMA} caracteres.`);

  const { data: p, error } = await db.from('gam_participantes')
    .select('id, nome, situacao, no_cv, auth_user_id').eq('cpf', cpf).maybeSingle();
  if (error) throw error;
  if (!p || !p.no_cv) return erro(404, 'nao_encontrado', MSG_NAO_ENCONTRADO);
  if (p.situacao === 'bloqueado') return erro(403, 'bloqueado', 'Seu acesso ao Programa de Parceiros está bloqueado. Fale com o suporte da Uchôa.');
  if (p.auth_user_id) {
    return erro(409, 'ja_ativado', 'Este CPF já tem conta. Entre com CPF e senha. Esqueceu a senha? Fale com o suporte da Uchôa.');
  }

  const novaConta = () => db.auth.admin.createUser({
    email: emailDeLogin(cpf),
    password: senha,
    email_confirm: true,
    app_metadata: { tipo: 'corretor' },
    user_metadata: { name: p.nome },
  });
  let { data: criado, error: eCriar } = await novaConta();
  if (eCriar) {
    // Login antigo sem participante (redefinição incompleta): apaga e recria.
    const { data: orfao } = await db.rpc('gam_login_orfao', { p_email: emailDeLogin(cpf) });
    if (orfao) {
      await db.auth.admin.deleteUser(orfao);
      ({ data: criado, error: eCriar } = await novaConta());
    }
  }
  if (eCriar || !criado?.user) {
    console.error('gam-corretor createUser', eCriar?.message);
    return erro(500, 'falha_conta', 'Não foi possível criar sua conta agora. Tente mais tarde ou fale com o suporte da Uchôa.');
  }

  // Só liga se ninguém ligou antes (duas ativações ao mesmo tempo).
  const { data: ligado, error: eLigar } = await db.from('gam_participantes')
    .update({
      auth_user_id: criado.user.id,
      situacao: 'ativo',
      ativado_em: new Date().toISOString(),
      autoriza_nome_ranking: payload?.autorizaNome === true,
      autoriza_foto_ranking: payload?.autorizaFoto === true,
    })
    .eq('id', p.id).is('auth_user_id', null).neq('situacao', 'bloqueado')
    .select('id');
  if (eLigar || !ligado?.length) {
    await db.auth.admin.deleteUser(criado.user.id);
    if (eLigar) throw eLigar;
    return erro(409, 'ja_ativado', 'Este CPF já tem conta. Entre com CPF e senha.');
  }
  return json({ ok: true });
}

// deno-lint-ignore no-explicit-any
async function redefinir(db: any, req: Request, payload: any) {
  const auth = req.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return erro(401, 'sem_login', 'Faça login no Orbit.');
  const participante = String(payload?.participanteId ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(participante)) return erro(400, 'invalido', 'Participante inválido.');

  // A função do banco confere master/administrador com o JWT de quem chamou e
  // grava a auditoria em nome dele; aqui só se apaga o login devolvido.
  const comoUsuario = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), {
    global: { headers: { Authorization: auth } },
  });
  const { data: authId, error } = await comoUsuario.rpc('gam_redefinir_acesso', { p_participante: participante });
  if (error) return erro(error.code === '42501' ? 403 : 400, 'recusado', error.message);
  if (authId) {
    const { error: eApagar } = await db.auth.admin.deleteUser(authId);
    if (eApagar) console.error('gam-corretor deleteUser', eApagar.message);
  }
  return json({ ok: true });
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return erro(405, 'metodo', 'Método não permitido.');
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'));
  try {
    const { action, payload } = await req.json().catch(() => ({}));
    if (action === 'ativar') return await ativar(db, req, payload);
    if (action === 'redefinir') return await redefinir(db, req, payload);
    return erro(400, 'acao', 'Ação desconhecida.');
  } catch (e) {
    console.error('gam-corretor', (e as Error).message);
    return erro(500, 'falha', 'Erro inesperado. Tente de novo em instantes.');
  }
});
