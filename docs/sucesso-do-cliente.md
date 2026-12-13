# Sucesso do Cliente — plano aprovado

Pesquisas de satisfação no pós-compra (construtora e incorporadora), com NPS como
indicador principal. Plano apresentado em 2026-12-12 e aprovado com os ajustes
abaixo. Construção em 5 fases, com parada para teste ao fim de cada uma.

## Decisões do usuário (2026-12-12)

- **Vistoria e entrega das chaves não vêm do CV.** Desconsiderar tudo do CV sobre
  vistoria, chaves e agendamentos. As datas são preenchidas à mão no Orbit, por
  unidade (reserva). A sincronização nunca apaga data preenchida à mão.
- **Data prevista de entrega por empreendimento.** Cada empreendimento tem o campo
  "data prevista de entrega", configurado no Orbit.
- **Pendência das datas de vistoria e chaves:** só abre (com lembrete) a partir de
  30 dias antes da data prevista de entrega do empreendimento. Antes disso, nada.
- **Assistência técnica não se liga ao CV.** Os chamados ficam em outro app; o
  Orbit só controla e fornece o link da pesquisa. A pesquisa de assistência tem
  **gatilho manual** (escolher cliente e unidade → enviar ou copiar o link).
- **Compra:** além do contrato (CV), também dispara quando a situação da unidade
  muda para vendida na Tabela de Vendas do Orbit (`sienge_unidade_historico`).
  O que vier primeiro abre o evento; o outro não duplica (mesmo evento por
  unidade + reserva).
- **Obra:** dois gatilhos:
  1. acompanhamento da obra (ciclos de 180 dias até as chaves, cada ciclo um evento);
  2. visita à obra: visitas marcadas eventualmente e registradas à mão no Orbit
     (data, empreendimento, clientes que visitaram); cada visita é um evento.
  O intervalo de 30 dias vale para os dois.
- **WhatsApp desabilitado por enquanto.** A ideia é usar uma **nova instância** da
  Evolution (outro número), não a "Orbit" dos avisos internos. Até lá, só e-mail.
  O editor mostra o WhatsApp como indisponível; "WhatsApp e depois e-mail" cai
  direto para o e-mail enquanto o WhatsApp estiver desligado.
- **Todas as pesquisas nascem desativadas.** Quando ativada (e configurada para
  todos os empreendimentos ou para os escolhidos), **a base atual que atender às
  condições recebe**. Regra de corte: só entra o convite cuja **data de disparo**
  (fato-base + prazo) cai a partir da data de ativação da pesquisa. Nada que já
  devia ter saído antes da ativação é enviado de uma vez (sem fila retroativa).
- **Distrato é por unidade:** quem distratou uma unidade continua recebendo pelas
  outras. Com todas distratadas, não recebe nada.
- **E-mail (Brevo):** domínio autenticado. O remetente (e-mail e nome) é
  configurável na tela de configurações da seção.
- **Síndico / área comum:** não se aplica (nada de assistência vem do CV).
- **Sincronização com o CV (2026-12-12, depois da fase 1):** não precisa ser diária.
  Roda toda segunda às 06h40 e quando uma unidade de qualquer Tabela de Vendas muda
  para "vendida" (a venda marca pendência; a rotina de 15 em 15 minutos sincroniza).

## Mapeamento dos dados (CV CRM, CVDW — conferido em desenvolvedor.cvcrm.com.br)

Base: `https://{dominio}.cvcrm.com.br/api/v1/cvdw`, headers `email` e `token`
(secrets `CVCRM_DOMINIO`, `CVCRM_EMAIL`, `CVCRM_TOKEN`, os mesmos da `cvcrm-sync`).
Paginação `pagina` + `registros_por_pagina` (máx. 500); limite de 20 chamadas/min.

| Dado | Endpoint | Campos usados |
|---|---|---|
| Titular, unidade, empreendimento, situação | `GET /reservas` | `idreserva`, `idcliente`, `cliente`, `documento_cliente`, `email`, `idempreendimento`, `empreendimento`, `etapa`, `bloco`, `idunidade`, `unidade`, `situacao`, `data_venda`, `data_contrato`, `data_cancelamento`, `ativo` |
| Vendas (quais reservas viraram venda) | `GET /vendas` | `idreserva`, `data_venda` |
| Demais compradores | `GET /reservas/associados` | `idreserva`, `idpessoa`, `nome`, `documento`, `tipo_associacao`, `ativo` |
| Contatos | `GET /pessoas/contatos` | `idpessoa`, `email`, `celular`, `telefone` |
| Distratos | `GET /distratos` | `idreserva`, `situacao_data` |

**Não vem da API (fica no Orbit):** canal preferido, bloqueio de contato,
descadastro (SAIR / link do e-mail), data da vistoria, data da entrega das chaves,
data prevista de entrega do empreendimento, visitas à obra, chamados de
assistência, etapa da jornada (calculada). Os valores de `tipo_associacao` não são
documentados. As pesquisas antigas do CV **não** são importadas.

**Etapa da jornada** (calculada; nos comparativos chama-se "fase da jornada" para
não confundir com a etapa/torre do CV): Compra (até 30 dias do contrato) → Obra →
Vistoria (vistoria preenchida) → Entregue (chaves preenchidas) → Distrato.

## Modelo de dados (prefixo `sc_`)

- Fase 1: `sc_config`, `sc_sync`, `sc_empreendimentos` (data prevista de entrega),
  `sc_pessoas` (contatos do CV × manuais, canal preferido, bloqueio, descadastro;
  CPF só como hash + 3 últimos dígitos), `sc_reservas` (dados do CV × datas manuais
  de vistoria e chaves, distrato), `sc_reserva_pessoas` (titular/associado,
  "recebe pesquisa": titular sim, demais não, por padrão), `sc_pendencias`,
  `sc_auditoria`.
- Fase 2: `sc_pesquisas`, `sc_pesquisa_versoes` (perguntas, visual e regras;
  travada após a 1ª resposta — editar cria versão nova), `sc_convites` (token
  aleatório de 256 bits; chave única pessoa + unidade + pesquisa + evento),
  `sc_respostas`, `sc_indicacoes`, `sc_depoimentos`, `sc_visitas_obra`.
- Fase 3: `sc_mensagens` (cada tentativa por canal, status de entrega, abertura,
  clique e falha), `sc_optout`.
- Fase 4: `sc_tratativas`, `sc_tratativa_notas`, `sc_tratativa_regras`.
- Fase 5: RPCs de agregação.

A sincronização só escreve nas colunas do CV; nunca apaga linha nem toca nas
colunas manuais.

## Regras

- NPS = % promotores (9–10) − % detratores (0–6); neutros 7–8.
- CSAT = % de notas 4–5. CES = média de 1 a 7. Escalas nunca se misturam.
- Pesquisas prontas (editáveis, todas desativadas):
  1. Compra (NPS), 7 dias após o contrato ou a venda na Tabela de Vendas.
  2. Obra (NPS), ciclos de 180 dias até as chaves, e após visita à obra.
  3. Vistoria (CSAT 1–5), 2 dias após a vistoria (data manual).
  4. Chaves (NPS), 7 dias após a entrega (data manual).
  5. Pós-entrega (NPS), 90 dias após as chaves.
  6. Um ano (NPS), 365 dias após as chaves.
  7. Assistência técnica (CES 1–7 + CSAT 1–5), gatilho manual.
  Todas terminam com "Qual o principal motivo da sua nota?".
- Link expira em 15 dias, aceita uma resposta; um lembrete após 3 dias, com o
  mesmo link. Nunca a mesma pesquisa duas vezes para a mesma pessoa, evento e
  unidade.
- Intervalo de 30 dias para obra (acompanhamento e visita) e campanhas avulsas:
  se a pessoa recebeu qualquer pesquisa nos últimos 30 dias, o convite é adiado.
- Bloqueios: distrato da unidade, bloqueio de contato, descadastro.
- Modo simulação global: lista o que seria enviado, sem enviar, até o usuário ativar.
- Detrator abre tratativa (responsável, prazo de 48 h, anotações, status aberta /
  em andamento / resolvida); configuração de quem é avisado, canal, prazo e
  responsável por empreendimento ou fase.

## Canais

- **E-mail (Brevo):** reaproveita `BREVO_API_KEY` (já usada em `relatorio-vendas`).
  Modelo visual editável. Nova função `sc-brevo-webhook` registra entregue,
  aberto, clicado, falha e descadastro. Remetente configurável.
- **WhatsApp (Evolution):** desabilitado. Quando ligado: nova instância conectada
  por QR Code, fila própria (`sc_mensagens`) com intervalo aleatório, limite diário
  e horário comercial, aviso de queda de conexão e reenvio do pendente, "SAIR"
  descadastra.
- **Landing page:** `/pesquisa/<token>` fora do app interno (como `/reajuste`),
  sem login, `noindex`, com o visual da LP da gamificação (`estiloLp`) como base,
  importado sem alterar o original; logo, cores, fonte, capa e textos por pesquisa.
  Copiar link e QR code.
- **Link geral:** `/pesquisa/g/<código>` pede CPF e envia um código ao contato
  cadastrado, sem revelar contato nem se o CPF existe; limite por IP e por CPF.
- Variáveis `{nome}`, `{empreendimento}`, `{unidade}`, `{link}`. Saída fácil em
  toda mensagem.

## Segurança e LGPD

- Dados pessoais só em tabelas `sc_`, leitura liberada a quem tem o módulo
  `sucesso_cliente`; escrita só por RPCs com `exigir_permissao`.
- Módulos novos: `sucesso_cliente` (operação e dados pessoais) e
  `sucesso_cliente_indicadores` (só números agregados).
- Perfis novos: **Sucesso do cliente** (edita os dois módulos) e **Diretoria**
  (somente leitura, nunca edita, travado no banco como o de consultoria; só
  indicadores agregados, sem nomes nem contatos).
- Chaves do CV, da Evolution e do Brevo só nos secrets das Edge Functions.
- `sc_auditoria` registra quem alterou o quê (triggers).

## Fases

1. **Dados e sincronização com o CV CRM** — tabelas, perfis e módulos, função
   `sc-cvcrm-sync` (diária + "Sincronizar agora"), tela com Clientes (lista,
   perfil com contatos, canal, bloqueio, compradores e datas manuais),
   Empreendimentos (data prevista de entrega), Pendências e Sincronização.
2. **Editor, pesquisas prontas e landing page.**
3. **E-mail, WhatsApp (quando liberado) e automação**, link geral, simulação,
   gatilho da Tabela de Vendas e visitas à obra.
4. **Perfil do cliente completo e tratativas.**
5. **Dashboard e relatórios** (Excel/CSV e PDF respeitando os filtros).

Em cada fase: testes das regras (`npm test` e SQL com `begin/rollback`),
migrações e deploys só com autorização, nada de commit até o usuário pedir.

## Andamento

### Fase 1 — construída e aplicada em 2026-12-12; usuário mandou seguir para a fase 2

Arquivos:
- Migração `supabase/migrations/20261212220000_sucesso_cliente_base.sql` (aplicada).
- Edge function `supabase/functions/sc-cvcrm-sync/` (`index.ts` + `transform.ts`), publicada.
  Deploy: `npx supabase functions deploy sc-cvcrm-sync --no-verify-jwt`.
- `supabase/functions/admin-users/index.ts`: perfis novos atribuíveis (publicada; essa
  função tem verify_jwt ligado, deploy sem `--no-verify-jwt`).
- Tela: `src/components/sucessoCliente/` (abas Clientes, Pendências, Empreendimentos,
  Sincronização com o CV; painel do cliente), `src/lib/sucessoCliente.ts` (regras puras),
  `src/lib/sucessoClienteApi.ts`; menu "Sucesso do Cliente › Clientes".
- Testes: `src/lib/sucessoCliente.test.ts` e `src/lib/sucessoClienteSync.test.ts` no `npm test`.

Como funciona:
- Cron `sc-cvcrm-sync` às 06h40 (Brasília) e botão "Sincronizar agora" (exige editar o módulo).
- Cron `sc-pendencias` às 08h30: atualiza pendências e manda 1 notificação por dia
  (tipo `sc_pendencia`, só no Orbit; o gatilho de WhatsApp das notificações só age em
  `alcada_pending`) para quem estiver em "Lembrete diário".
- Data de vistoria/chaves não pode ser futura. Unidade com distrato ou cancelada não
  abre pendência e não recebe pesquisa; as outras unidades do cliente seguem normais.
- Diretoria: trava de escrita igual à de consultoria (`pode_algum` e `nao_e_consultoria`).

Aplicado em 2026-12-12: migração 20261212220000 (registrada), `sc-cvcrm-sync` e
`admin-users` publicadas. 1ª sincronização em 35 s: 315 reservas (296 ativas, 18
distratos), 288 titulares, 130 associados, 5 empreendimentos, 2 sem e-mail.
`tipo_associacao` real: Cônjuge, Fiador/Avalista, Sócio/Familiar.

Achado da 1ª carga: só 46 pessoas tinham o campo celular do CV preenchido, mas 306
tinham celular cadastrado no campo telefone. Corrigido em `transform.ts` (telefone com
formato 55 + DDD + 9 + 8 dígitos vale como celular quando o celular está vazio) e
republicado; os números entram na próxima sincronização.

Aplicado em 2026-12-12 (noite), com autorização: migração 20261212230000 (semanal +
venda na Tabela de Vendas) e `sc-cvcrm-sync` republicada. Sincronização refeita: pessoas
sem celular caíram de 368 para 62.

Pendente:
- Considerar: o Fiador/Avalista provavelmente não deveria nem aparecer como comprador
  que pode receber pesquisa (decisão do usuário).

### Fase 2 — construída em 2026-12-13, aguardando teste do usuário

Pedido do usuário: **tudo aparece desativado**; só se avança depois de testar e validar.
Nesta fase não há ativação nem envio: editor, prévia e links de teste.

Arquivos:
- Migração `supabase/migrations/20261213100000_sucesso_cliente_pesquisas.sql` (aplicada e
  registrada em 2026-12-13, com autorização, depois de testada com rollback).
  Tabelas `sc_pesquisas`, `sc_pesquisa_versoes`, `sc_convites`, `sc_respostas`,
  `sc_indicacoes`, `sc_depoimentos`; as 7 pesquisas prontas (desativadas); RPCs do editor
  (`sc_salvar_pesquisa`, `sc_gerar_link_teste`, `sc_apagar_testes`) e da página pública
  (`sc_pesquisa_publica`, `sc_responder_pesquisa`, `sc_acao_promotor_publica`, liberadas
  para anon). Sem edge function nova.
- Regras puras: `src/lib/scPesquisa.ts` (+ `scPesquisa.test.ts` no `npm test`); leitura e
  gravação: `src/lib/scPesquisaApi.ts` (Orbit) e `src/lib/scPesquisaPublica.ts` (página).
- Página: `src/components/pesquisa/PesquisaLp.tsx` (a mesma tela na prévia e no link) e
  `PesquisaPublicaPage.tsx`; rota `/pesquisa/<token>` em `src/main.tsx` (noindex, tema
  claro, tokens de `parceiros/estiloLp` só importados).
- Orbit: aba **Pesquisas** em Sucesso do Cliente (`PesquisasAba.tsx`, `PesquisaEditor.tsx`).

Decisões de construção:
- Escalas fixas por pesquisa (as prontas: NPS; Vistoria CSAT; Assistência CES + CSAT). O
  editor acrescenta só resposta escrita, uma opção, várias opções e sim/não; a pergunta do
  motivo é sempre a última. Cada escala tem a sua coluna em `sc_respostas`.
- Leitura da nota (`sentimento`): NPS 9–10 / 7–8 / 0–6; CSAT 4–5 / 3 / 1–2; CES 5–7 / 4 / 1–3.
  A ação para promotores (indicação de até 3 pessoas, depoimento com autorização ou botão
  com link) aparece só com leitura positiva, uma vez, até 24 h depois de responder.
- Versão: editar muda a versão atual enquanto ela não tiver resposta de cliente; depois
  disso, salvar cria a seguinte. Resposta de teste não trava e não entra em indicador.
- Link de teste: sem cliente, com o primeiro nome de quem gerou e unidade de exemplo.
- Ficou para a fase 3: ativação, envio de teste por e-mail (Brevo), QR code (pede uma
  biblioteca nova), link geral por CPF, envio manual da assistência e visitas à obra.

### Fase 3 — construída em 2026-12-13 (o usuário mandou seguir sem testar a fase 2)

Tudo continua desligado: `sc_config.modo = 'simulacao'`, sem remetente nem endereço do
site (sem eles o envio real nem liga), pesquisas desativadas.

Arquivos:
- Migração `supabase/migrations/20261213120000_sucesso_cliente_envios.sql` (aplicada e
  registrada em 2026-12-13, com autorização; antes testada com rollback e base fictícia).
- Edge functions `sc-enviar` (`index.ts` + `email.ts`, puro e testado em
  `src/lib/scEnvio.test.ts`) e `sc-brevo-webhook`, publicadas em 2026-12-13 com
  `--no-verify-jwt`. Usam o `BREVO_API_KEY` que já existe nos secrets.
- Orbit: botão Ativar/Desativar e parte "E-mail" (com prévia e e-mail de teste) no editor;
  abas **Envios** (`EnviosAba.tsx`) e **Visitas à obra** (`VisitasAba.tsx`); pesquisas no
  perfil do cliente com convite manual (`PesquisasCliente.tsx`).
- Página: `/pesquisa/sair/<token>` (descadastro com confirmação) e link no rodapé da pesquisa.

Como funciona:
- `sc_candidatos_interno(hoje)` calcula o que é devido: compra (o que vier primeiro entre
  venda e contrato + prazo), vistoria, chaves, pós-entrega e um ano (datas manuais + prazo),
  obra (ciclo mais recente vencido antes das chaves) e visita (dia seguinte). Só entra se a
  data de disparo cair a partir da ativação e no máximo 30 dias atrás; sem convite igual
  (pesquisa + pessoa + unidade + evento). Situações: enviar, adiado (obra, 30 dias),
  sem_email, bloqueado, descadastrado.
- Cron `sc-envios` (30 em 30 min) → `sc_processar_envios()`: em envio real, cria convites e
  a fila (`sc_mensagens`), o lembrete de 3 dias, e chama `sc-enviar`. Em simulação, nada.
- `sc-enviar`: automáticos só em dia útil, no horário (padrão 9h–18h de Brasília) e no
  limite diário (padrão 200); manuais e testes saem na hora. Confere de novo bloqueio,
  descadastro, distrato e resposta antes de mandar; até 3 tentativas.
- `sc-brevo-webhook?t=<segredo>`: entregue → aberto → clicado (só avança), falha,
  descadastro/spam (descadastra a pessoa e cancela a fila). O endereço aparece na aba Envios.
- Convite manual (`sc_convite_manual`): pesquisa ativa, comprador ativo da unidade, sem
  distrato/bloqueio/descadastro; referência opcional (ex.: chamado) evita repetir. E-mail
  só fora da simulação; em simulação, só o link.

Ficou para depois: link geral por CPF + código, QR code e WhatsApp (desligado).

### Fase 4 — construída em 2026-12-13 (o usuário mandou seguir sem testar a fase 3)

Tudo nasce desligado: `sc_config.tratativas_automaticas = false` (nenhuma resposta abre
tratativa sozinha) e a regra padrão nasce sem responsável e sem ninguém para avisar.

Arquivos:
- Migração `supabase/migrations/20261213140000_sucesso_cliente_tratativas.sql` (aplicada e registrada em 2026-12-13, com autorização; antes
  testada em produção com rollback e base fictícia: todas as verificações
  passaram e nada ficou gravado). Sem edge function nova.
- Regras puras: `src/lib/scTratativa.ts` (+ `scTratativa.test.ts` no `npm test`); leitura e
  gravação: `src/lib/scTratativaApi.ts`.
- Orbit: aba **Tratativas** (`TratativasAba.tsx`, `TratativaPainel.tsx`,
  `RegrasTratativas.tsx`); perfil do cliente em quatro partes — Resumo (`ResumoCliente.tsx`:
  indicadores e linha do tempo), Pesquisas (com "Abrir tratativa" em cada resposta),
  Tratativas (`TratativasCliente.tsx`) e Cadastro (contato e unidades); na lista de clientes,
  a última nota e os filtros "Última nota negativa" e "Com tratativa".
- Aviso novo `sc_tratativa` (sino e Caixa de entrada; leva à tratativa).

Como funciona:
- Tabelas `sc_tratativas` (uma por resposta, foto da nota, status aberta / em andamento /
  resolvida, responsável, prazo, desfecho), `sc_tratativa_notas` (anotações e cada mudança;
  só cresce) e `sc_tratativa_regras`.
- Abertura automática (quando ligada): trigger em `sc_respostas`, para nota negativa (e
  neutra, se marcado); resposta de teste nunca abre; falha aqui nunca perde a resposta.
  Abertura à mão: qualquer resposta de cliente, mesmo com o automático desligado.
- Regra que vale: empreendimento + fase > empreendimento > fase > padrão. A fase é a da
  jornada da unidade quando a tratativa abre (`sc_fase_reserva`, igual a `faseDaReserva`).
  Prazo de 1 h a 30 dias (padrão 48 h). Responsável precisa poder editar o módulo; avisados
  precisam ao menos ver.
- Resolver exige desfecho; reabrir limpa o desfecho (fica no histórico). Prazo novo só no
  futuro e libera um novo aviso de atraso.
- Avisos só no Orbit, sem nome nem contato do cliente (LGPD): ao abrir (responsável +
  avisados), ao passar para outro responsável e, uma vez, quando o prazo vence (cron
  `sc-tratativas`, de hora em hora).
- Perfil: indicadores do cliente com cada escala à parte (última nota, média, taxa de
  resposta, tratativas) e linha do tempo com convites, e-mails (enviado, aberto, clicado,
  falha), respostas com comentários e demais respostas, indicações, depoimentos, tratativas
  e anotações, visitas à obra, alterações no Orbit e descadastro.

Decisões de construção:
- Canal do aviso interno: só o Orbit. WhatsApp segue desligado e e-mail para a equipe ficou
  fora (como na gamificação); dá para acrescentar depois sem mudar as regras.
- A Diretoria continua sem ver tratativas (são dados pessoais); entram nos indicadores
  agregados da fase 5.

### Fase 5 — construída em 2026-12-13 (o usuário mandou seguir sem testar a fase 4)

Nada é ligado nesta fase: só leitura e a coluna `sc_convites.fase`.

Arquivos:
- Migração `supabase/migrations/20261213160000_sucesso_cliente_painel.sql` (aplicada e registrada em 2026-12-13, com autorização; antes
  testada em produção com rollback e base fictícia, inclusive o perfil Diretoria simulado
  dentro da transação: todas as verificações passaram e nada ficou gravado).
- Regras puras: `src/lib/scPainel.ts` (+ `scPainel.test.ts` no `npm test`); leitura e arquivos:
  `src/lib/scPainelApi.ts` (xlsx e jsPDF, já no projeto, carregados sob demanda).
- Orbit: aba **Painel** (`PainelAba.tsx`) e item de menu **Sucesso do Cliente › Indicadores**.

Como funciona:
- `sc_painel(filtros)`: só contagens agrupadas (geral, mês, empreendimento, pesquisa, fase),
  distribuição das notas e as listas de empreendimentos e pesquisas. Liberada para quem vê
  `sucesso_cliente` **ou** `sucesso_cliente_indicadores` (Diretoria). Nenhum nome, contato
  ou comentário sai daqui (o teste confere).
- `sc_relatorio_respostas(filtros)`: respostas linha a linha (cliente, unidade, comentários,
  outras respostas, tratativa); só com `sucesso_cliente`. Até 20.000 linhas.
- Filtros: período (30/90 dias, 12 meses, este ano, tudo ou datas), empreendimento, pesquisa e
  fase da jornada. Respostas pela data da resposta; taxa de resposta pelos convites do
  período; tratativas pela abertura. Testes nunca entram.
- Fase da jornada: gravada no convite quando ele nasce (trigger); os convites antigos
  receberam a fase do dia da migração.
- Tela: NPS (com detratores/neutros/promotores), CSAT, CES, taxa de resposta, tratativas
  (pendentes, vencidas, % no prazo, tempo médio); NPS por mês (com tabela), distribuição das
  notas por escala, comparativo por empreendimento/pesquisa/fase e, para quem tem os dados,
  "O que os clientes disseram". Aviso de "poucas respostas" abaixo de 5.
- Arquivos (respeitam os filtros): Excel (resumo, por mês, por empreendimento, por pesquisa,
  por fase e, só para quem tem os dados, as respostas), PDF (só números, pode ir à diretoria),
  CSV do comparativo e CSV das respostas (só com os dados).
- Diretoria: o menu mostra só Indicadores e a seção só a aba Painel, sem comentários nem a
  planilha de respostas.
