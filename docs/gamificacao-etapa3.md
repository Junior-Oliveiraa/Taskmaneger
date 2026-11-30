# Gamificação — Etapa 3: pontuação automática pelo kanban e extrato

Proposta para aprovação. Especificação em `docs/gamificacao.md`; etapas anteriores em `docs/gamificacao-etapa1.md` e `docs/gamificacao-etapa2.md`.

## O que existe hoje (leitura de 28/11/2026)

- A tabela de propostas (`comercial_propostas`) está vazia em produção: não há histórico para pontuar nem migrar.
- Etapas do kanban (identificadores): `visita`, `realizada` (Propostas), `em_analise`, `contra_proposta`, `venda`, `perdido`.
- Visitas entram pelo formulário interno e pelo link das recepcionistas (`registrar_visita_publica`). Propostas, pelo formulário interno.
- **O corretor é texto livre** nos três formulários (sugestões vindas das reservas do CV, com opção de digitar outro nome). Não há ligação com o cadastro do Programa.
- **O cliente é só o nome**, sem telefone nem CPF.
- Quem move: `venda` só o Diretor (master/administrador) ou o responsável aprovando a contra proposta; `em_analise` → venda/contra/perdido só o Diretor. Não há aprovação de visita no sistema.

## Desenho proposto

### Eventos do card
Nova tabela `gam_eventos`: a primeira vez que um card alcança uma etapa que pontua (`visita`, `em_analise`, `venda`), grava-se o evento com a data, o corretor do card naquele momento e a situação:
- **pontuado** — virou lançamento no extrato;
- **pendente** — falta algo corrigível (corretor não identificado, sem empreendimento, sem cliente, sem período cadastrado, corretor bloqueado);
- **não pontua** — regra definitiva (antes do lançamento, visita repetida em 30 dias, etapa desligada).

Um gatilho em `comercial_propostas` (depois de inserir/alterar) cria os eventos e tenta pontuar. Tudo no banco, pelo identificador da etapa. A tela nunca calcula.

Regras [DEFINIDO] cobertas:
- cada card pontua uma vez por etapa (índice único já existente no extrato);
- etapa pulada não pontua (card criado direto como proposta não tem evento de visita);
- voltar de etapa, perder ou cancelar não estorna, e reavançar não pontua de novo;
- card sem corretor, cliente ou empreendimento fica pendente;
- etapas alcançadas antes da data de lançamento não pontuam;
- a imobiliária gravada é a do corretor na data do evento.

### Corretor no card
Nova coluna `participante_id` em `comercial_propostas`. Nos três formulários, o campo corretor passa a buscar na base do Programa (nome e imobiliária, vindos do CV). O nome continua gravado no texto, como hoje.

### Aba "Kanban e períodos" (no Orbit)
- Pontos por etapa (visita, proposta em análise, venda), ligar/desligar cada uma.
- Data de lançamento e janela da visita repetida (30 dias).
- Períodos: início, fim do acúmulo e limite de resgate (padrão: fim + 15 dias).
- Pendências: lista dos eventos pendentes com o motivo, para corrigir o card.

### Extrato
- Aba Participantes ganha o extrato de cada corretor (lançamentos com etapa, card, pontos e data) e os saldos do período.
- O valor dos pontos é o configurado no momento em que o lançamento é feito.

## Decisões (28/11/2026)

1. O campo corretor continua aceitando nome digitado (corretor novo, ainda sem cadastro no CV), mas as opções vêm do CV. Só pontua o corretor do CV que já fez o primeiro acesso no Programa de Parceiros.
2. **Sem a regra da visita repetida em 30 dias**: identificar o cliente exigiria pedir dados demais. Se outro corretor trouxer o mesmo cliente, também pontua. O regulamento e a LP vão informar que é proibido cadastrar visitas repetidas (etapa 5).
3. Cada etapa pontua para o corretor do card no momento em que é alcançada; trocar depois não move os pontos; sem divisão.
4. Corretor que não tinha ativado a conta quando a etapa foi alcançada não pontua (nem depois).
5. Dois saldos: cada etapa credita o mesmo valor no ranking e na troca. Resgatar prêmios não muda a posição no ranking; só a retirada manual pelo **administrador ou master** diminui o ranking (antes era só administrador).
5b. **Ranking com datas próprias**: o ranking é por temporada ou pelo intervalo que o administrador definir, e pode cobrir mais de um período de resgate. Período de resgate e temporada do ranking deixam de ser a mesma coisa (muda a decisão 3 da etapa 1). O extrato já guarda a data de cada ponto, então o ranking soma os pontos de ranking dentro das datas dele, de qualquer período. Cadastro de rankings: etapa 4.
6. Pendência corrigida pontua com a data original, no período daquela data.
7. Etapa alcançada com o corretor bloqueado não pontua, nem depois do desbloqueio.
8. Visita recusada: sem aprovação no sistema; retirada manual pelo administrador.

## Implementação

- Migração `20261128160000_gamificacao_pontuacao.sql`; teste em `supabase/dados-teste/gamificacao_etapa3_pontuacao_teste.sql`.
  - `gam_eventos`: uma linha por card e etapa (visita, em_analise, venda), com situação pontuado / pendente / não pontua e o motivo.
  - Gatilho `gam_kanban_pontuar` em `comercial_propostas` (depois de inserir/alterar). Erros da gamificação nunca impedem a gravação do card.
  - O card é ligado ao participante pelo nome (`gam_identificar_corretor`, sem acentos e sem diferença de maiúsculas). Nome repetido na base deixa o evento pendente.
  - `gam_reprocessar_pendentes` roda ao cadastrar ou alterar período e pelo botão da aba.
  - `gam_corretores_cv`: lista nome + imobiliária para os formulários do Comercial (equipe sem o módulo Gamificação).
  - `get_form_visita` passa a sugerir os corretores do CV no link das recepcionistas.
  - `gam_config.janela_visita_dias` fica sem uso.
- Formulários de visita e proposta: os corretores do CV entram nas sugestões (sem remover as anteriores).
- Aba Kanban e períodos: lançamento, pontos por etapa, períodos e etapas alcançadas (com pendências e reprocessamento).
- Participantes: clicar no nome abre o extrato (saldos por período e lançamentos).
