// =============================================================================
// Sucesso do Cliente — envio dos e-mails de pesquisa pelo Brevo (fase 3)
// -----------------------------------------------------------------------------
// Quem chama:
//   • a rotina sc_processar_envios (pg_net, sem JWT), depois de criar a fila;
//   • o Orbit (JWT de quem edita o módulo), logo depois de um envio manual;
//   • o Orbit com { teste: { pesquisa_id, email } }: e-mail de teste da pesquisa.
//
// Regras: convites automáticos só saem no modo 'envio', em dia útil, dentro do
// horário comercial de Brasília; os manuais e os de teste saem na hora. Todos
// contam no limite diário. Antes de mandar, confere de novo bloqueio,
// descadastro, distrato e (no lembrete) se já respondeu. Até 3 tentativas.
//
// A chave do Brevo (BREVO_API_KEY) só existe aqui, nos secrets da função.
// Deploy: npx supabase functions deploy sc-enviar --no-verify-jwt
// =============================================================================

// @ts-ignore
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
// @ts-ignore
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.42.0";
// @ts-ignore
import { dentroDoHorario, inicioDoDiaBrasilia, montarEmail } from "./email.ts";

// @ts-ignore
const env = (k: string) => Deno.env.get(k) || '';

const EMPRESA = 'Uchôa Empreendimentos';
const MAX_TENTATIVAS = 3;
const LOTE = 100;
const TESTES_POR_DIA = 20;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

async function quemChamou(req: Request): Promise<{ usuario: string | null; negado: boolean }> {
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token || token === env('SUPABASE_ANON_KEY')) return { usuario: null, negado: false };
  const comoUsuario = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: u } = await comoUsuario.auth.getUser(token);
  if (!u?.user) return { usuario: null, negado: false };
  const { data: pode } = await comoUsuario.rpc('pode', { p_modulo: 'sucesso_cliente', p_nivel: 'editar' });
  return { usuario: u.user.id, negado: pode !== true };
}

interface Config {
  modo: 'simulacao' | 'envio';
  remetente_email: string | null;
  remetente_nome: string;
  responder_para: string | null;
  site_url: string | null;
  envio_inicio: number;
  envio_fim: number;
  limite_diario: number;
}

interface Mensagem { id: string; convite_id: string; tipo: 'convite' | 'lembrete'; destino: string; manual: boolean; tentativas: number }

const primeiroNome = (nome: string | null | undefined) => {
  const p = (nome ?? '').trim().split(/\s+/)[0] ?? '';
  return p ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : null;
};

async function enviarBrevo(cfg: Config, para: string, nome: string | null, e: { assunto: string; html: string; texto: string }, sair: string | null) {
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': env('BREVO_API_KEY'), 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender: { email: cfg.remetente_email, name: cfg.remetente_nome || EMPRESA },
      to: [nome ? { email: para, name: nome } : { email: para }],
      ...(cfg.responder_para ? { replyTo: { email: cfg.responder_para } } : {}),
      subject: e.assunto,
      htmlContent: e.html,
      textContent: e.texto,
      tags: ['sucesso-cliente'],
      ...(sair ? { headers: { 'List-Unsubscribe': `<${sair}>` } } : {}),
    }),
  });
  const corpo = await res.text();
  if (!res.ok) throw new Error(`Brevo respondeu ${res.status}: ${corpo.slice(0, 300)}`);
  const id = (() => { try { return JSON.parse(corpo).messageId as string; } catch { return null; } })();
  return id;
}

type Resultado = 'enviada' | 'cancelada' | 'falha' | 'ignorada';

/** Manda uma mensagem da fila. A trava otimista em `tentativas` evita envio duplo entre execuções simultâneas. */
async function enviarMensagem(db: any, cfg: Config, m: Mensagem): Promise<Resultado> {
  const { data: travada } = await db.from('sc_mensagens').update({ tentativas: m.tentativas + 1 })
    .eq('id', m.id).eq('status', 'pendente').eq('tentativas', m.tentativas).select('id');
  if (!travada?.length) return 'ignorada';

  const cancelar = async (motivo: string) => {
    await db.from('sc_mensagens').update({ status: 'cancelada', erro: motivo }).eq('id', m.id);
    return 'cancelada' as const;
  };

  try {
    const { data: c, error: eC } = await db.from('sc_convites')
      .select('id, token, teste, nome_teste, idpessoa_cv, idreserva_cv, expira_em, respondido_em, cancelado_em, versao_id')
      .eq('id', m.convite_id).single();
    if (eC || !c) throw new Error('Convite não encontrado');
    const { data: v } = await db.from('sc_pesquisa_versoes').select('mensagens, visual').eq('id', c.versao_id).single();

    if (c.cancelado_em) return await cancelar('Convite cancelado');
    if (new Date(c.expira_em).getTime() < Date.now()) return await cancelar('Link expirado');
    if (m.tipo === 'lembrete' && c.respondido_em) return await cancelar('Já respondeu');

    let vars = { nome: c.nome_teste as string | null, empreendimento: 'Residencial Exemplo', unidade: 'Bloco A · 101' };
    let nomeDestino: string | null = null;
    if (!c.teste) {
      if (cfg.modo !== 'envio' && !m.manual) return await cancelar('Modo simulação');
      const { data: pe } = await db.from('sc_pessoas').select('nome, bloqueado, descadastrado_em').eq('idpessoa_cv', c.idpessoa_cv).single();
      if (!pe) throw new Error('Cliente não encontrado');
      if (pe.descadastrado_em) return await cancelar('Cliente descadastrado');
      if (pe.bloqueado) return await cancelar('Contato bloqueado');
      const { data: r } = await db.from('sc_reservas')
        .select('distrato, data_cancelamento, ativo_cv, bloco, unidade, empreendimento, idempreendimento_cv')
        .eq('idreserva_cv', c.idreserva_cv).single();
      if (!r || r.distrato || r.data_cancelamento || !r.ativo_cv) return await cancelar('Unidade com distrato ou cancelada');
      const { data: e } = await db.from('sc_empreendimentos').select('nome').eq('idempreendimento_cv', r.idempreendimento_cv).maybeSingle();
      vars = {
        nome: primeiroNome(pe.nome),
        empreendimento: e?.nome ?? r.empreendimento,
        unidade: [r.bloco, r.unidade].filter(Boolean).join(' · ') || null,
      } as typeof vars;
      nomeDestino = pe.nome;
    }

    const site = cfg.site_url!.replace(/\/+$/, '');
    const sair = c.teste ? null : `${site}/pesquisa/sair/${c.token}`;
    const email = montarEmail({
      tipo: m.tipo,
      mensagens: v?.mensagens ?? {},
      cor: v?.visual?.cor ?? null,
      vars,
      link: `${site}/pesquisa/${c.token}`,
      sair,
      expiraEm: c.expira_em,
      empresa: EMPRESA,
      logoUrl: `${site}/Logo_Primaria.png`,
      teste: !!c.teste,
    });
    const provedorId = await enviarBrevo(cfg, m.destino, nomeDestino, email, sair);
    await db.from('sc_mensagens').update({ status: 'enviada', enviada_em: new Date().toISOString(), provedor_id: provedorId, erro: null })
      .eq('id', m.id);
    return 'enviada';
  } catch (err) {
    const erro = String((err as Error)?.message ?? err).slice(0, 500);
    const falhou = m.tentativas + 1 >= MAX_TENTATIVAS;
    await db.from('sc_mensagens').update(falhou
      ? { status: 'falhou', erro, falha_em: new Date().toISOString() }
      : { erro }).eq('id', m.id);
    return 'falha';
  }
}

async function enviadasHoje(db: any): Promise<number> {
  const { count } = await db.from('sc_mensagens').select('id', { count: 'exact', head: true })
    .gte('enviada_em', inicioDoDiaBrasilia(new Date()));
  return count ?? 0;
}

async function processarFila(db: any, cfg: Config) {
  const contagem = { enviadas: 0, canceladas: 0, falhas: 0, ignoradas: 0, restantes: 0 };
  const livre = cfg.limite_diario - await enviadasHoje(db);
  if (livre <= 0) return { ...contagem, motivo: 'Limite diário atingido.' };
  const automaticos = cfg.modo === 'envio' && dentroDoHorario(new Date(), cfg.envio_inicio, cfg.envio_fim);

  let q = db.from('sc_mensagens').select('id, convite_id, tipo, destino, manual, tentativas')
    .eq('status', 'pendente').order('manual', { ascending: false }).order('criada_em').limit(Math.min(livre, LOTE));
  if (!automaticos) q = q.eq('manual', true);
  const { data: fila, error } = await q;
  if (error) throw new Error(error.message);

  for (const m of (fila ?? []) as Mensagem[]) {
    const r = await enviarMensagem(db, cfg, m);
    if (r === 'enviada') contagem.enviadas++;
    else if (r === 'cancelada') contagem.canceladas++;
    else if (r === 'falha') contagem.falhas++;
    else contagem.ignoradas++;
  }
  const { count } = await db.from('sc_mensagens').select('id', { count: 'exact', head: true }).eq('status', 'pendente');
  contagem.restantes = count ?? 0;
  return { ...contagem, motivo: automaticos ? null : 'Fora do horário ou em simulação: só os envios manuais saíram.' };
}

async function enviarTeste(db: any, cfg: Config, usuario: string, pesquisaId: string, email: string) {
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ ok: false, erro: 'E-mail inválido.' }, 400);
  // E-mails de teste de hoje: mensagens cujo convite é de teste.
  const { count } = await db.from('sc_mensagens').select('id, sc_convites!inner(teste)', { count: 'exact', head: true })
    .eq('sc_convites.teste', true).gte('criada_em', inicioDoDiaBrasilia(new Date()));
  if ((count ?? 0) >= TESTES_POR_DIA) return json({ ok: false, erro: `Limite de ${TESTES_POR_DIA} e-mails de teste por dia.` }, 429);
  if (await enviadasHoje(db) >= cfg.limite_diario) return json({ ok: false, erro: 'Limite diário de envios atingido.' }, 429);

  const { data: p } = await db.from('sc_pesquisas').select('versao_atual').eq('id', pesquisaId).single();
  if (!p) return json({ ok: false, erro: 'Pesquisa não encontrada.' }, 404);
  const { data: perfil } = await db.from('users_profile').select('name').eq('id', usuario).maybeSingle();
  const { data: conv, error: eConv } = await db.from('sc_convites').insert({
    pesquisa_id: pesquisaId, versao_id: p.versao_atual, evento: 'teste', teste: true, origem: 'teste',
    nome_teste: primeiroNome(perfil?.name) ?? 'Cliente', criado_por: usuario,
  }).select('id').single();
  if (eConv) throw new Error(eConv.message);
  const { data: msg, error: eMsg } = await db.from('sc_mensagens').insert({
    convite_id: conv.id, tipo: 'convite', destino: email.trim().toLowerCase(), manual: true,
  }).select('id, convite_id, tipo, destino, manual, tentativas').single();
  if (eMsg) throw new Error(eMsg.message);

  const r = await enviarMensagem(db, cfg, msg as Mensagem);
  if (r === 'enviada') return json({ ok: true });
  const { data: m2 } = await db.from('sc_mensagens').select('erro').eq('id', msg.id).single();
  return json({ ok: false, erro: m2?.erro ?? 'Não foi possível enviar.' }, 502);
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ erro: 'Method not allowed' }, 405);
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'));

  const { usuario, negado } = await quemChamou(req);
  if (negado) return json({ ok: false, erro: 'Seu perfil não pode enviar pesquisas.' }, 403);
  if (!env('BREVO_API_KEY')) return json({ ok: false, erro: 'BREVO_API_KEY não configurada na Edge Function.' }, 500);

  const { data: cfg } = await db.from('sc_config')
    .select('modo, remetente_email, remetente_nome, responder_para, site_url, envio_inicio, envio_fim, limite_diario')
    .eq('id', 'default').single();
  if (!cfg?.remetente_email || !cfg?.site_url) {
    return json({ ok: false, erro: 'Configure o remetente e o endereço do site na aba Envios.' }, 400);
  }

  const corpo = await req.json().catch(() => ({}));
  try {
    if (corpo?.teste) {
      if (!usuario) return json({ ok: false, erro: 'Entre no Orbit para mandar o e-mail de teste.' }, 401);
      return await enviarTeste(db, cfg as Config, usuario, String(corpo.teste.pesquisa_id ?? ''), String(corpo.teste.email ?? ''));
    }
    return json({ ok: true, ...(await processarFila(db, cfg as Config)) });
  } catch (err) {
    return json({ ok: false, erro: String((err as Error)?.message ?? err) }, 500);
  }
});
