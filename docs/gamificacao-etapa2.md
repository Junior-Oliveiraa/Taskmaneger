# Gamificação — Etapa 2: login, ativação e inscrições

Especificação geral em `docs/gamificacao.md`; base de dados em `docs/gamificacao-etapa1.md`.

## Já feito nesta etapa (requisitos [DEFINIDO])

- **Revisão das permissões antes do login de corretor** — migração `20261128140000_funcoes_so_equipe.sql` (aplicada em produção em 28/11/2026, depois do teste com rollback): `comercial_limite_desconto`, `impacto_exclusao_empreendimento`, `is_task_private` e as `marketing_*` passam a devolver nulo para quem não é da equipe; `lp_corretor_payload` deixa de ser chamável de fora (só as RPCs da LP da Tabela a usam). Teste em `supabase/dados-teste/gamificacao_etapa2_funcoes_teste.sql`. As demais funções liberadas são gatilhos (não podem ser chamadas direto) ou públicas de propósito (LP da Tabela de Vendas e formulário de visitas, por token).
- **Corretor não acessa o Orbit** — a tela de login do Orbit recusa conta sem perfil (corretor) e conta "Sem acesso", com mensagem própria, e encerra a sessão.

## Desenho original (substituído)

A primeira proposta (ativação por link no e-mail, inscrição com aprovação no Orbit, Brevo e Turnstile) foi substituída pelas respostas abaixo. O que foi construído está em "Implementação".

## Respostas de 28/11/2026

1. LP em **/programadeparceiros**.
2. A ativação parte do cadastro no CV. Se o corretor tem CPF no CV, valida por lá. Sem CPF no CV, a tela avisa para pedir a atualização do cadastro no CV. A conta só é criada quando o corretor entra e informa o CPF; não se criam contas antecipadamente.
3. E-mail: nada por enquanto. Perguntar ao final de todas as etapas.
4. Inscrição: segue a resposta do item 2.
5. Proteção contra robôs: pediu sugestão.
6. Todos entram como corretor; master e administrador ajustam o papel.
7. Sem CPF, não cadastra.

## Base do CV (leitura de 28/11/2026, só contagens)

- 980 corretores, todos ativos no CV; 841 com login do CV ativo.
- CPF: 959 com CPF válido, nenhum repetido. 21 têm CNPJ no lugar do CPF e, pela regra 7, recebem o aviso de atualizar o cadastro.
- E-mail: 977 preenchidos, nenhum repetido. Celular: 941. CRECI: 974. Data de nascimento: 656.
- Todos estão ligados a uma imobiliária no CV. Autônomos aparecem como as imobiliárias "Autônomo" (317) e "AUTONOMA" (45).
- 126 imobiliárias. 69 têm o CPF do gerente e 13 o CPF do diretor; 37 desses gerentes e 6 desses diretores também são corretores cadastrados.
- Endpoints: `/cvdw/corretores` e `/cvdw/imobiliarias`.

## Respostas de 28/11/2026 (segunda rodada)

- A. Ativação só pelo CPF, por enquanto (risco registrado: quem souber o CPF de um corretor ainda não ativado consegue criar a conta dele).
- B. Manter cópia da base do CV no Orbit, atualizada uma vez por dia; login só criado na ativação.
- C. Esqueceu a senha: aviso para falar com o suporte da construtora; nada automático.
- D. Aba Inscrições removida.
- E. Papel automático pelo CV (diretor = dono, gerente = gerente); master e administrador ajustam.
- Proteção: limite de tentativas por IP.

## Implementação

- Migração `20261128150000_gamificacao_acesso.sql`; teste em `supabase/dados-teste/gamificacao_etapa2_acesso_teste.sql`.
  - Colunas novas em gam_participantes: no_cv (está na carga do CV), papel_manual, ativado_em, atualizado_por. Em gam_imobiliarias: no_cv.
  - gam_meu_participante passa a exigir no_cv. O corretor lê a própria imobiliária (política corretor_vinculo).
  - Funções: gam_definir_papel e gam_redefinir_acesso (master/administrador), gam_login_orfao (só service role).
  - Tabelas: gam_tentativas (hash do IP; só service role) e gam_sync (situação da sincronização).
  - pg_cron `gam-cvcrm-sync` todo dia às 5h10 (Brasília).
- Edge functions (deploy com --no-verify-jwt):
  - `gam-cvcrm-sync`: copia corretores e imobiliárias do CV; só CPF válido; nunca apaga; grava só o que mudou.
  - `gam-corretor`: `ativar` (pública, 10 tentativas por IP a cada 15 min e 30 por dia) e `redefinir` (master/administrador).
  - Regras compartilhadas em `supabase/functions/_shared/gamCorretor.ts`, cópia de `src/lib/gamCorretor.ts` (que tem os testes).
- Login do corretor: CPF + senha. A conta usa o e-mail interno `<cpf>@parceiros.invalid`, que nunca recebe mensagem.
- Página `/programadeparceiros` (src/components/parceiros/ParceirosPage.tsx): Entrar, Primeiro acesso (com as autorizações LGPD de nome e foto no ranking) e área provisória. Cliente Supabase próprio (src/lib/supabaseParceiros.ts), com sessão separada da do Orbit.
- Orbit: aba Participantes (src/components/gamificacao/ParticipantesAba.tsx); aba Inscrições removida; tela de login recusa corretor e "Sem acesso".
- Aceite do regulamento: fica para quando houver regulamento (etapa 5).
