// Sucesso do Cliente — montagem do e-mail do convite e do lembrete (puro, sem
// rede): usado pela edge function sc-enviar e testado em
// src/lib/scEnvio.test.ts. Visual simples em tabela (o que os clientes de e-mail
// aceitam), na linha da página da pesquisa: fundo cinza-claro, cartão branco,
// botão na cor de destaque da pesquisa.

export interface MensagensVersao {
  assunto?: string;
  texto?: string;
  lembrete_assunto?: string;
  lembrete_texto?: string;
  botao?: string;
}

export interface Variaveis { nome?: string | null; empreendimento?: string | null; unidade?: string | null }

export interface DadosEmail {
  tipo: 'convite' | 'lembrete';
  mensagens: MensagensVersao;
  cor?: string | null;
  vars: Variaveis;
  link: string;
  /** Link de descadastro; nulo no e-mail de teste. */
  sair: string | null;
  /** ISO; mostrado como "vale até dd/mm/aaaa". */
  expiraEm: string;
  empresa: string;
  logoUrl: string;
  teste: boolean;
}

/** Mesma regra de src/lib/scPesquisa.ts (aplicarVariaveis). */
export function aplicarVariaveis(texto: string | undefined, v: Variaveis): string {
  if (!texto) return '';
  return texto
    .replace(/\{(nome|empreendimento|unidade)\}/g, (_, k: keyof Variaveis) => (v[k] ?? '').trim())
    .replace(/ +([,.!?])/g, '$1')
    .replace(/,([.!?])/g, '$1')
    .replace(/ {2,}/g, ' ')
    .trim();
}

export const escaparHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const COR = /^#[0-9a-fA-F]{6}$/;

/** dd/mm/aaaa no fuso de Brasília. */
export function dataBrasilia(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' })
    .format(new Date(iso));
}

/** Seg. a sex., hora de Brasília em [inicio, fim). */
export function dentroDoHorario(agora: Date, inicio: number, fim: number): boolean {
  const partes = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', weekday: 'short', hour: 'numeric', hourCycle: 'h23' })
    .formatToParts(agora);
  const dia = partes.find(p => p.type === 'weekday')?.value;
  const hora = Number(partes.find(p => p.type === 'hour')?.value);
  if (dia === 'Sat' || dia === 'Sun') return false;
  return hora >= inicio && hora < fim;
}

/** Meia-noite de hoje em Brasília, em ISO (início da contagem do limite diário). */
export function inicioDoDiaBrasilia(agora: Date): string {
  const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(agora);
  return new Date(`${d}T00:00:00-03:00`).toISOString();
}

export function montarEmail(d: DadosEmail): { assunto: string; html: string; texto: string } {
  const lembrete = d.tipo === 'lembrete';
  const assuntoBase = aplicarVariaveis(lembrete ? d.mensagens.lembrete_assunto || `Lembrete: ${d.mensagens.assunto ?? ''}` : d.mensagens.assunto, d.vars)
    || 'Queremos ouvir você';
  const assunto = d.teste ? `[Teste] ${assuntoBase}` : assuntoBase;
  const corpo = aplicarVariaveis(lembrete ? d.mensagens.lembrete_texto || d.mensagens.texto : d.mensagens.texto, d.vars);
  const botao = d.mensagens.botao?.trim() || 'Responder pesquisa';
  const cor = d.cor && COR.test(d.cor) ? d.cor : '#0056B3';
  const validade = `O link vale até ${dataBrasilia(d.expiraEm)} e aceita uma resposta.`;

  const paragrafos = corpo.split(/\n{2,}/).map(p => p.trim()).filter(Boolean)
    .map(p => `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:#0A0A0A;">${escaparHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('');

  const aviso = d.teste
    ? '<tr><td style="background:#FEF3C7;color:#78350F;font-size:13px;padding:10px 24px;">E-mail de teste: a resposta não entra nos indicadores.</td></tr>'
    : '';
  const sairHtml = d.sair
    ? `<p style="margin:8px 0 0;">Não quer mais receber nossas pesquisas? <a href="${escaparHtml(d.sair)}" style="color:#4B5563;">Clique aqui</a>.</p>`
    : '';

  const html = `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escaparHtml(assunto)}</title></head>
<body style="margin:0;padding:0;background:#F5F5F5;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F5F5F5;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;border:1px solid #E5E7EB;">
${aviso}
<tr><td style="padding:24px;border-bottom:3px solid ${cor};"><img src="${escaparHtml(d.logoUrl)}" alt="${escaparHtml(d.empresa)}" height="36" style="display:block;height:36px;width:auto;border:0;"></td></tr>
<tr><td style="padding:32px 24px 8px;">${paragrafos}</td></tr>
<tr><td style="padding:0 24px 24px;">
<a href="${escaparHtml(d.link)}" style="display:inline-block;background:${cor};color:#FFFFFF;text-decoration:none;font-size:14px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;padding:16px 28px;">${escaparHtml(botao)}</a>
<p style="margin:16px 0 0;font-size:13px;color:#4B5563;">${escaparHtml(validade)}</p>
</td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #E5E7EB;font-size:12px;color:#9CA3AF;">
<p style="margin:0;">${escaparHtml(d.empresa)}</p>${sairHtml}
</td></tr>
</table>
</td></tr></table>
</body></html>`;

  const texto = [
    d.teste ? 'E-mail de teste: a resposta não entra nos indicadores.\n' : '',
    corpo,
    '',
    `${botao}: ${d.link}`,
    validade,
    '',
    d.empresa,
    d.sair ? `Não quer mais receber nossas pesquisas? ${d.sair}` : '',
  ].join('\n').replace(/\n{3,}/g, '\n\n').trim();

  return { assunto, html, texto };
}
