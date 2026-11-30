// Programa de Parceiros (gamificação): copia corretores e imobiliárias do CV CRM
// para gam_participantes, gam_imobiliarias e gam_vinculos.
//
// • Só corretor com CPF válido entra (sem CPF não cadastra). Não cria login: a
//   conta nasce quando o corretor ativa em /programadeparceiros.
// • Nunca apaga. Quem some do CV fica com no_cv = false e perde o acesso à área.
// • "Autônomo" / "AUTONOMA" no CV viram vínculo sem imobiliária.
// • Papel pelo CV (CPF do diretor = dono, do gerente = gerente), exceto quando
//   master/administrador ajustou à mão (papel_manual).
// • Só grava o que mudou, para a auditoria não encher a cada execução.
//
// Chamada pelo pg_cron uma vez por dia e pelo botão "Sincronizar agora" em
// Participantes (verify_jwt desligado no deploy). Não recebe parâmetro nem
// devolve dados pessoais; o intervalo mínimo limita chamadas repetidas.
//
// Secrets: CVCRM_DOMINIO, CVCRM_EMAIL, CVCRM_TOKEN (os mesmos do cvcrm-sync).
// Deploy: npx supabase functions deploy gam-cvcrm-sync --no-verify-jwt

// @ts-ignore
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
// @ts-ignore
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.42.0";
// @ts-ignore
import { cpfValido, somenteDigitos, ehImobiliariaAutonomo, papelPeloCv, nomeProprio } from "../_shared/gamCorretor.ts";

// @ts-ignore
const env = (k: string) => Deno.env.get(k) || '';

const INTERVALO_MINIMO_MS = 10 * 60 * 1000;
const PAUSA_CVDW_MS = 3200; // O CVDW aceita 20 chamadas por minuto.
const TIMEOUT_MS = 30_000;
const LOTE = 500;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

type Linha = Record<string, unknown>;

async function cvdwTudo(recurso: string): Promise<Linha[]> {
  const dados: Linha[] = [];
  for (let pagina = 1; pagina <= 100; pagina++) {
    const url = `https://${env('CVCRM_DOMINIO')}.cvcrm.com.br/api/v1/cvdw/${recurso}?pagina=${pagina}&registros_por_pagina=500`;
    let j: Linha | null = null;
    for (let t = 1; t <= 3 && !j; t++) {
      try {
        const res = await fetch(url, {
          headers: { email: env('CVCRM_EMAIL'), token: env('CVCRM_TOKEN'), accept: 'application/json' },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (res.ok) j = await res.json();
        else {
          await res.body?.cancel();
          if (res.status === 429) await sleep(61_000);
          else if (res.status < 500) throw new Error(`/cvdw/${recurso}: HTTP ${res.status}`);
        }
      } catch (e) {
        if (t === 3) throw new Error(`/cvdw/${recurso}: ${(e as Error).message}`);
      }
      await sleep(PAUSA_CVDW_MS);
    }
    if (!j) throw new Error(`/cvdw/${recurso}: sem resposta`);
    dados.push(...((j.dados as Linha[]) ?? []));
    if (pagina >= Number(j.total_de_paginas ?? 1)) break;
  }
  return dados;
}

const texto = (v: unknown): string | null => {
  const s = String(v ?? '').trim();
  return s ? s : null;
};
const ativoNoCv = (v: unknown) => String(v ?? '').toUpperCase() === 'S';
const hojeSp = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

// deno-lint-ignore no-explicit-any
async function emLotes(linhas: Linha[], fn: (lote: Linha[]) => Promise<{ error: any }>, rotulo: string) {
  for (let i = 0; i < linhas.length; i += LOTE) {
    const { error } = await fn(linhas.slice(i, i + LOTE));
    if (error) throw new Error(`${rotulo}: ${error.message}`);
  }
}

const mudou = (atual: Linha, novo: Linha) => Object.keys(novo).some(k => (atual[k] ?? null) !== (novo[k] ?? null));

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'));

  const { data: anterior } = await db.from('gam_sync').select('iniciado_em').eq('id', 'default').maybeSingle();
  if (anterior?.iniciado_em && Date.now() - new Date(anterior.iniciado_em).getTime() < INTERVALO_MINIMO_MS) {
    return json({ ignorado: true, motivo: 'Sincronização feita há menos de 10 minutos.' });
  }
  const iniciado_em = new Date().toISOString();
  await db.from('gam_sync').upsert({ id: 'default', iniciado_em });

  try {
    // Busca tudo antes de gravar: se o CV falhar no meio, nada muda.
    const imobsCv = await cvdwTudo('imobiliarias');
    const corretoresCv = await cvdwTudo('corretores');
    if (corretoresCv.length === 0) throw new Error('CV devolveu lista de corretores vazia');

    // ── Imobiliárias ──────────────────────────────────────────────────────────
    const imobCvPorId = new Map<string, Linha>();
    for (const i of imobsCv) imobCvPorId.set(String(i.idimobiliaria), i);

    const { data: imobsDb, error: e1 } = await db.from('gam_imobiliarias').select('id, cv_id, nome, cnpj, ativa, no_cv');
    if (e1) throw new Error(`gam_imobiliarias: ${e1.message}`);
    const imobDbPorCv = new Map<string, Linha>((imobsDb ?? []).map((i: Linha) => [String(i.cv_id), i]));

    const imobsGravar: Linha[] = [];
    for (const i of imobsCv) {
      if (ehImobiliariaAutonomo(i.nome)) continue;
      const nome = texto(nomeProprio(i.nome));
      if (!nome) continue;
      const cnpj = somenteDigitos(i.cnpj);
      const novo = { cv_id: String(i.idimobiliaria), nome, cnpj: cnpj.length === 14 ? cnpj : null, ativa: ativoNoCv(i.ativo), no_cv: true };
      const atual = imobDbPorCv.get(novo.cv_id);
      if (!atual || mudou(atual, novo)) imobsGravar.push(novo);
    }
    await emLotes(imobsGravar, l => db.from('gam_imobiliarias').upsert(l, { onConflict: 'cv_id' }), 'gam_imobiliarias');

    const cvIdsImob = new Set(imobsCv.filter(i => !ehImobiliariaAutonomo(i.nome)).map(i => String(i.idimobiliaria)));
    const imobsSairam = (imobsDb ?? []).filter((i: Linha) => i.no_cv && i.cv_id && !cvIdsImob.has(String(i.cv_id))).map((i: Linha) => i.id);
    if (imobsSairam.length) {
      const { error } = await db.from('gam_imobiliarias').update({ no_cv: false }).in('id', imobsSairam);
      if (error) throw new Error(`gam_imobiliarias: ${error.message}`);
    }

    const { data: imobsAgora, error: e2 } = await db.from('gam_imobiliarias').select('id, cv_id');
    if (e2) throw new Error(`gam_imobiliarias: ${e2.message}`);
    const imobUuidPorCv = new Map<string, string>((imobsAgora ?? []).map((i: Linha) => [String(i.cv_id), String(i.id)]));

    // ── Participantes ─────────────────────────────────────────────────────────
    const { data: partsDb, error: e3 } = await db.from('gam_participantes')
      .select('id, cpf, cv_corretor_id, nome, email, telefone, creci, no_cv, papel_manual');
    if (e3) throw new Error(`gam_participantes: ${e3.message}`);
    const porCv = new Map<string, Linha>();
    const porCpf = new Map<string, Linha>();
    for (const p of partsDb ?? []) {
      if (p.cv_corretor_id) porCv.set(String(p.cv_corretor_id), p);
      porCpf.set(String(p.cpf), p);
    }

    let semCpf = 0;
    const emailsUsados = new Set<string>();
    const desejados: { cpf: string; cvImob: string; linha: Linha; existente?: Linha }[] = [];
    for (const c of corretoresCv) {
      const cpf = somenteDigitos(c.documento);
      if (!cpfValido(cpf)) { semCpf++; continue; }
      let email = texto(c.email)?.toLowerCase() ?? null;
      if (email && (!email.includes('@') || emailsUsados.has(email))) email = null;
      if (email) emailsUsados.add(email);
      const telefone = somenteDigitos(c.celular) || somenteDigitos(c.telefone);
      const linha: Linha = {
        cpf,
        cv_corretor_id: String(c.idcorretor),
        nome: texto(c.nome) ?? cpf,
        email,
        telefone: telefone || null,
        creci: texto(c.creci),
        no_cv: ativoNoCv(c.ativo),
      };
      desejados.push({ cpf, cvImob: String(c.idimobiliaria ?? ''), linha, existente: porCv.get(String(c.idcorretor)) ?? porCpf.get(cpf) });
    }

    const atualizar = desejados.filter(d => d.existente && mudou(d.existente, d.linha)).map(d => ({ id: d.existente!.id, ...d.linha }));
    const inserir = desejados.filter(d => !d.existente).map(d => d.linha);
    await emLotes(atualizar, l => db.from('gam_participantes').upsert(l, { onConflict: 'id' }), 'gam_participantes');
    await emLotes(inserir, l => db.from('gam_participantes').insert(l), 'gam_participantes');

    const cpfsNoCv = new Set(desejados.map(d => d.cpf));
    const sairam = (partsDb ?? []).filter((p: Linha) => p.no_cv && !cpfsNoCv.has(String(p.cpf))).map((p: Linha) => p.id);
    if (sairam.length) {
      const { error } = await db.from('gam_participantes').update({ no_cv: false }).in('id', sairam);
      if (error) throw new Error(`gam_participantes: ${error.message}`);
    }

    // ── Vínculos ──────────────────────────────────────────────────────────────
    const { data: partsAgora, error: e4 } = await db.from('gam_participantes').select('id, cpf, papel_manual');
    if (e4) throw new Error(`gam_participantes: ${e4.message}`);
    const partPorCpf = new Map<string, Linha>((partsAgora ?? []).map((p: Linha) => [String(p.cpf), p]));

    const { data: abertos, error: e5 } = await db.from('gam_vinculos').select('id, participante_id, imobiliaria_id, papel').is('fim', null);
    if (e5) throw new Error(`gam_vinculos: ${e5.message}`);
    const abertoPorPart = new Map<string, Linha>((abertos ?? []).map((v: Linha) => [String(v.participante_id), v]));

    const hoje = hojeSp();
    const fechar: string[] = [];
    const novosVinculos: Linha[] = [];
    const trocarPapel: { id: string; papel: string }[] = [];
    const desmarcarManual: string[] = [];

    for (const d of desejados) {
      const part = partPorCpf.get(d.cpf);
      if (!part) continue;
      const imobCv = imobCvPorId.get(d.cvImob) ?? null;
      const autonomo = !imobCv || ehImobiliariaAutonomo(imobCv.nome);
      const imobiliaria_id = autonomo ? null : (imobUuidPorCv.get(d.cvImob) ?? null);
      const papelCv = imobiliaria_id ? papelPeloCv(d.cpf, imobCv) : 'corretor';
      const aberto = abertoPorPart.get(String(part.id));

      if (!aberto) {
        novosVinculos.push({ participante_id: part.id, imobiliaria_id, papel: papelCv });
      } else if ((aberto.imobiliaria_id ?? null) !== imobiliaria_id) {
        // Trocou de imobiliária: fecha o vínculo e abre outro. O papel volta a vir do CV.
        fechar.push(String(aberto.id));
        novosVinculos.push({ participante_id: part.id, imobiliaria_id, papel: papelCv });
        if (part.papel_manual) desmarcarManual.push(String(part.id));
      } else if (!part.papel_manual && aberto.papel !== papelCv) {
        trocarPapel.push({ id: String(aberto.id), papel: papelCv });
      }
    }

    if (fechar.length) {
      const { error } = await db.from('gam_vinculos').update({ fim: hoje }).in('id', fechar);
      if (error) throw new Error(`gam_vinculos: ${error.message}`);
    }
    await emLotes(novosVinculos, l => db.from('gam_vinculos').insert(l), 'gam_vinculos');
    for (const t of trocarPapel) {
      const { error } = await db.from('gam_vinculos').update({ papel: t.papel }).eq('id', t.id);
      if (error) throw new Error(`gam_vinculos: ${error.message}`);
    }
    if (desmarcarManual.length) {
      const { error } = await db.from('gam_participantes').update({ papel_manual: false }).in('id', desmarcarManual);
      if (error) throw new Error(`gam_participantes: ${error.message}`);
    }

    const resumo = {
      corretores_cv: corretoresCv.length,
      sem_cpf: semCpf,
      participantes: desejados.length,
      imobiliarias: cvIdsImob.size,
    };
    await db.from('gam_sync').upsert({ id: 'default', iniciado_em, concluido_em: new Date().toISOString(), status: 'ok', erro: null, ...resumo });
    return json({ ok: true, ...resumo });
  } catch (e) {
    const erro = (e as Error).message;
    console.error('gam-cvcrm-sync', erro);
    await db.from('gam_sync').upsert({ id: 'default', iniciado_em, status: 'erro', erro });
    return json({ ok: false, erro }, 500);
  }
});
