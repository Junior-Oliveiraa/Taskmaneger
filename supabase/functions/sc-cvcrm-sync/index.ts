// Sucesso do Cliente: copia do CV CRM os clientes com unidade vendida, os demais
// compradores de cada reserva, os contatos e os distratos para as tabelas sc_*.
//
// • Nunca apaga. Reserva que sai do CV fica com ativo_cv = false (ativo = 'N'
//   no CVDW); associado que some da reserva também.
// • Só escreve as colunas do CV. Contato manual, canal preferido, bloqueio,
//   "recebe pesquisa" e as datas de vistoria e chaves são do Orbit.
// • Documento (CPF/CNPJ) vira HMAC + 3 últimos dígitos; o número não é gravado.
//   A chave fica em sc_segredos (mesmo cálculo de public.sc_hash_documento).
// • Busca tudo antes de gravar: se o CV falhar no meio, nada muda.
//
// Chamada pelo pg_cron toda segunda (sem JWT), pela rotina de vendas da Tabela de
// Vendas ({ origem: 'venda' }, migração 20261212230000) e pelo botão "Sincronizar
// agora" (com o JWT do usuário, que precisa do módulo sucesso_cliente com
// edição). verify_jwt desligado no deploy, como as outras funções do CV; o
// intervalo mínimo limita chamadas repetidas e a resposta não traz dado pessoal.
//
// Secrets: CVCRM_DOMINIO, CVCRM_EMAIL, CVCRM_TOKEN (os mesmos da cvcrm-sync).
// Deploy: npx supabase functions deploy sc-cvcrm-sync --no-verify-jwt

// @ts-ignore
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
// @ts-ignore
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.42.0";
// @ts-ignore
import { montarCarga, type Raw } from "./transform.ts";

// @ts-ignore
const env = (k: string) => Deno.env.get(k) || '';

const INTERVALO_MINIMO_MS = 10 * 60 * 1000;
const PAUSA_CVDW_MS = 3200; // O CVDW aceita 20 chamadas por minuto.
const TIMEOUT_MS = 30_000;
const TENTATIVAS = 3;
const LOTE = 500;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function cvdwTudo(recurso: string): Promise<Raw[]> {
  const dados: Raw[] = [];
  for (let pagina = 1; pagina <= 200; pagina++) {
    const path = `/cvdw/${recurso}?pagina=${pagina}&registros_por_pagina=500`;
    let j: Raw | null = null;
    let ultimoErro = '';
    for (let t = 1; t <= TENTATIVAS && !j; t++) {
      try {
        const res = await fetch(`https://${env('CVCRM_DOMINIO')}.cvcrm.com.br/api/v1${path}`, {
          headers: { email: env('CVCRM_EMAIL'), token: env('CVCRM_TOKEN'), accept: 'application/json' },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (res.ok) { j = await res.json(); break; }
        await res.body?.cancel();
        ultimoErro = `HTTP ${res.status}`;
        // 429 bloqueia por um minuto; outros 4xx não mudam tentando de novo.
        if (res.status === 429) await sleep(61_000);
        else if (res.status < 500) break;
        else await sleep(PAUSA_CVDW_MS);
      } catch (e) {
        ultimoErro = (e as Error).name;
        await sleep(PAUSA_CVDW_MS);
      }
    }
    // O erro leva só o caminho: é gravado em tabela lida pelo app.
    if (!j) throw new Error(`/cvdw/${recurso}: ${ultimoErro}`);
    await sleep(PAUSA_CVDW_MS);
    dados.push(...((j.dados as Raw[]) ?? []));
    if (pagina >= Number(j.total_de_paginas ?? 1)) break;
  }
  return dados;
}

/** HMAC-SHA256 em hex, igual a encode(hmac(doc, chave, 'sha256'), 'hex') no Postgres. */
async function hmacHex(chave: string, valor: string): Promise<string> {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', enc.encode(chave), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(valor)));
  return [...sig].map(b => b.toString(16).padStart(2, '0')).join('');
}

// deno-lint-ignore no-explicit-any
async function emLotes(db: any, tabela: string, linhas: Raw[], onConflict: string) {
  for (let i = 0; i < linhas.length; i += LOTE) {
    const { error } = await db.from(tabela).upsert(linhas.slice(i, i + LOTE), { onConflict });
    if (error) throw new Error(`${tabela}: ${error.message}`);
  }
}

// deno-lint-ignore no-explicit-any
async function reservasExistentes(db: any): Promise<Set<string>> {
  const ids = new Set<string>();
  for (let de = 0; ; de += 1000) {
    const { data, error } = await db.from('sc_reservas').select('idreserva_cv').order('idreserva_cv').range(de, de + 999);
    if (error) throw new Error(`sc_reservas: ${error.message}`);
    (data ?? []).forEach((r: Raw) => ids.add(String(r.idreserva_cv)));
    if (!data || data.length < 1000) break;
  }
  return ids;
}

/** Usuário do botão "Sincronizar agora": precisa editar o módulo. Sem JWT de usuário = cron. */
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

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'));

  const { usuario, negado } = await quemChamou(req);
  if (negado) return json({ ok: false, erro: 'Seu perfil não pode sincronizar o Sucesso do Cliente.' }, 403);

  const { data: anterior } = await db.from('sc_sync').select('iniciado_em, desativada').eq('id', 'default').maybeSingle();
  // Integração desativada no Orbit (migração 20261213300000): não busca nada no CV.
  if (anterior?.desativada) {
    return json({ ignorado: true, motivo: 'A integração com o CV está desativada. Nada foi buscado no CV.' });
  }
  if (anterior?.iniciado_em && Date.now() - new Date(anterior.iniciado_em).getTime() < INTERVALO_MINIMO_MS) {
    return json({ ignorado: true, motivo: 'Uma sincronização começou há menos de 10 minutos. Aguarde e atualize a tela.' });
  }
  const iniciado_em = new Date().toISOString();
  // Sem usuário: cron semanal ({}) ou venda na Tabela de Vendas ({ origem: 'venda' }).
  const corpo = await req.json().catch(() => ({}));
  const origem = usuario ? 'manual' : corpo?.origem === 'venda' ? 'venda' : 'agendada';
  await db.from('sc_sync').upsert({ id: 'default', iniciado_em, status: 'em_andamento', erro: null, origem, solicitado_por: usuario });

  try {
    const reservasRaw = await cvdwTudo('reservas');
    const vendasRaw = await cvdwTudo('vendas');
    const distratosRaw = await cvdwTudo('distratos');
    const associadosRaw = await cvdwTudo('reservas/associados');
    const contatosRaw = await cvdwTudo('pessoas/contatos');

    // Resposta vazia com HTTP 200 marcaria a base inteira como fora do CV.
    if (reservasRaw.length === 0) throw new Error('CV CRM devolveu lista de reservas vazia');

    const carga = montarCarga(reservasRaw, vendasRaw, distratosRaw, associadosRaw, contatosRaw, await reservasExistentes(db));

    const { data: segredo, error: eSeg } = await db.from('sc_segredos').select('chave_documento').eq('id', 'default').single();
    if (eSeg || !segredo?.chave_documento) throw new Error('sc_segredos: chave ausente');

    const agora = new Date().toISOString();
    const pessoas: Raw[] = [];
    for (const p of carga.pessoas) {
      const { documento, ...resto } = p;
      pessoas.push({
        ...resto,
        documento_hash: documento ? await hmacHex(segredo.chave_documento, documento) : null,
        documento_final: documento ? documento.slice(-3) : null,
        atualizado_cv_em: agora,
      });
    }

    await emLotes(db, 'sc_empreendimentos', carga.empreendimentos.map(e => ({ ...e, atualizado_cv_em: agora })), 'idempreendimento_cv');
    await emLotes(db, 'sc_pessoas', pessoas, 'idpessoa_cv');
    await emLotes(db, 'sc_reservas', carga.reservas.map(r => ({ ...r, atualizado_cv_em: agora })), 'idreserva_cv');
    await emLotes(db, 'sc_reserva_pessoas', carga.vinculos.map(v => ({ ...v, visto_em: agora })), 'idreserva_cv,idpessoa_cv');

    const { error: ePos } = await db.rpc('sc_pos_sincronizacao', { p_inicio: iniciado_em });
    if (ePos) throw new Error(`sc_pos_sincronizacao: ${ePos.message}`);

    await db.from('sc_sync').upsert({
      id: 'default', iniciado_em, concluido_em: new Date().toISOString(), status: 'ok', erro: null,
      origem, solicitado_por: usuario, estatisticas: carga.estatisticas,
    });
    // Vendas marcadas antes do início foram cobertas por esta carga; as que
    // chegaram durante a execução continuam pendentes para a próxima.
    await db.from('sc_sync').update({ pendente_desde: null }).eq('id', 'default').lte('pendente_desde', iniciado_em);
    return json({ ok: true, estatisticas: carga.estatisticas });
  } catch (e) {
    const erro = (e as Error).message;
    console.error('sc-cvcrm-sync', erro);
    await db.from('sc_sync').upsert({ id: 'default', iniciado_em, status: 'erro', erro, origem, solicitado_por: usuario });
    return json({ ok: false, erro }, 500);
  }
});
