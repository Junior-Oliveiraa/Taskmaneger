# Gamificação — Etapa 1: estrutura de dados e permissões

Aprovada e aplicada em produção em 28/11/2026 (migrations 20261128120000 e 20261128130000). Especificação geral em `docs/gamificacao.md`.

## Objetivo da etapa

Criar as tabelas-base e as regras de acesso, de modo que, quando os logins dos corretores existirem (etapa 2), o banco já:

- separe equipe interna de corretor (um corretor logado não lê nada interno);
- registre pontos num extrato que não pode ser sobrescrito nem duplicado;
- saiba a imobiliária do corretor na data de cada ponto.

Fica para as etapas seguintes: campanhas, prêmios, resgates e conteúdo da LP (etapas 4 e 5), avisos (etapa 6) e o cálculo automático pelo kanban (etapa 3). A etapa 1 só deixa a estrutura pronta para eles.

## 1. Separar equipe de corretor

Hoje o banco trata "usuário logado" como equipe em várias regras. O diagnóstico de 28/11 encontrou leitura liberada a qualquer logado em `users_profile`, `whatsapp_outbox`, `whatsapp_config`, `projects`, `labels`, `kanban_times`, `kanban_time_membros`, `cv_comercial_unidades_fechamento` e `notifications` (esta também com escrita), além dos arquivos de `avatars` e `attachments`.

Proposta:

- Nova função `public.eh_equipe()`: verdadeira quando quem está logado tem `users_profile` com perfil diferente de `sem_acesso`.
- Cada regra acima que hoje diz `true` passa a dizer `eh_equipe()`. Para quem já usa o Orbit, nada muda.
- O corretor **não terá linha em `users_profile`**. Assim não aparece nas listas de usuários, de responsáveis etc. O trigger `handle_new_user` deixa de criar o perfil quando a conta é de corretor, marcada em `app_metadata.tipo = 'corretor'`. Só a service role grava `app_metadata`, então ninguém se declara corretor nem equipe pelo cadastro público.
- Arquivos: `avatars` e `attachments` passam a aceitar envio, troca e exclusão só de `eh_equipe()`. A foto do corretor fica num bucket próprio (`gam-fotos`), onde cada corretor só grava na própria pasta.

## 2. Tabelas novas (prefixo `gam_`)

| Tabela | Para quê | Campos principais |
|---|---|---|
| `gam_imobiliarias` | Imobiliárias vindas do CVCRM | `cv_id` (único), nome, CNPJ, ativa |
| `gam_participantes` | Corretores, gerentes e donos | `auth_user_id` (único, nulo até ativar), `cv_corretor_id`, CPF (único), nome, e-mail, telefone, CRECI, papel (corretor, gerente, dono), situação (pendente, ativo, bloqueado), autorizações LGPD (nome e foto no ranking), foto |
| `gam_vinculos` | Histórico de imobiliária do participante | participante, imobiliária (nula = autônomo), início, fim |
| `gam_config` | Configuração geral (uma linha) | data de lançamento (etapas anteriores não pontuam), janela da visita repetida (30 dias) |
| `gam_etapas_pontuacao` | Etapas que pontuam | `etapa` (o identificador do kanban: `visita`, `em_analise`, `venda`), pontos, ativa |
| `gam_periodos` | Períodos de resgate / temporadas | início, fim do acúmulo, data limite de resgate (padrão: fim + 15 dias) |
| `gam_lancamentos` | **Extrato**: a fonte dos saldos | participante, imobiliária na data, período, origem (etapa, bônus, ajuste, resgate, devolução de resgate, expiração), proposta e etapa (quando vier do kanban), pontos de ranking, pontos de troca, motivo, quem lançou, quando |
| `gam_auditoria` | Quem alterou o quê e quando | tabela, registro, ação, antes, depois, usuário, data |

Regras do extrato:

- Não aceita alteração nem exclusão por ninguém, nem pelo administrador. Correção é um lançamento novo, de ajuste, com motivo.
- Uma proposta pontua uma vez por etapa: índice único em (proposta, etapa) para a origem "etapa".
- A etapa é gravada pelo identificador (`em_analise`), nunca pelo nome exibido.
- Saldos: ranking = soma dos pontos de ranking; troca = soma dos pontos de troca no período. Ficam numa view, não numa coluna que alguém possa editar.
- Só funções do banco (`security definer`) gravam no extrato. A tela nunca grava direto.

## 3. Quem acessa o quê

- **Equipe:** novo módulo `gamificacao` na matriz de Perfis e acessos (ver/editar). Padrão: master com editar e os demais sem acesso. Administrador sempre. O menu passa a obedecer a esse módulo em vez da regra fixa "administrador ou master".
- **Retirada manual de pontos:** só o administrador (entra em "ações críticas").
- **Corretor:** lê o próprio cadastro e o próprio extrato. Não lê nada de outros participantes nem tabela interna. Rankings e visibilidade entram na etapa 4.
- **Gerente e dono:** o desenho prevê que leiam a equipe pelo vínculo, mas a regra só é ligada na etapa 4, junto com a visibilidade.

## 4. Testes

Sem aplicar em produção:

1. Um ambiente separado (ver pergunta abaixo).
2. Um script de testes SQL que simula equipe, corretor, gerente e conta sem perfil, e confere cada regra: corretor não lê `users_profile`, não grava no extrato, não vê o extrato de outro; extrato não aceita update nem delete; segunda pontuação da mesma etapa é recusada.
3. Só depois, com sua aprovação, a aplicação em produção, com backup antes.

## Decisões tomadas (28/11/2026)

1. Extrato único e imutável; os dois saldos saem dele. **Sim.**
2. Saldo negativo: **não.** Pontos usados são deduzidos, mas o saldo nunca fica negativo; no máximo zera. A retirada manual deduz até zerar, e o banco recusa qualquer lançamento que deixaria saldo negativo.
3. Período de resgate = temporada trimestral, sem levar pontos para o seguinte. **Confirmado.** Os dois saldos são por período.
4. Corretor com cadastro próprio (gam_participantes), sem users_profile; ele só vê a LP dele. **Sim.**
5. Ambiente de testes: **não será criado.** O usuário testa com npm run dev. Antes de aplicar, roda-se o script de testes com rollback (supabase/dados-teste/gamificacao_etapa1_teste.sql).

## Implementação

- Migrations: 20261128120000_perfil_sem_acesso.sql e 20261128130000_gamificacao_base.sql (aplicar nessa ordem).
- Tabelas novas do schema public que não forem gam_* precisam receber a política so_equipe (o laço da migração só cobre as que já existiam).
- Funções liberadas a logados que ainda não checam permissão (comercial_limite_desconto, impacto_exclusao_empreendimento, lp_corretor_payload, marketing_*): não mexidas; revisar antes da etapa 2.
