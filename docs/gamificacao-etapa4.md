# Gamificação — Etapa 4: rankings, prêmios, loja e campanhas

Etapa 4a construída (aguardando aplicação); 4b a seguir. Especificação em `docs/gamificacao.md`; etapas anteriores em `docs/gamificacao-etapa1.md` a `-etapa3.md`.

## O que já existe

- Extrato imutável com os dois saldos por período (`gam_saldos`), pontuação automática pelo kanban e retirada manual (administrador ou master).
- Períodos de resgate cadastrados na aba Kanban e períodos.
- Área do corretor na LP com login, ainda só com "Olá, nome".

## Divisão proposta

A etapa é grande. Proposta: dividir em duas, cada uma com aprovação.

- **4a — Rankings, visibilidade, prêmios, loja e resgates.** Já dá ao corretor o que ver e o que trocar com os pontos do kanban.
- **4b — Campanhas e regras.** Bônus, pesos por empreendimento, metas de frequência, prêmios por posição, ciclo (rascunho → ativa → apuração → contestação → ganhadores) e simulador.

## 4a — Desenho

### Rankings (aba Visibilidade + Painel)
- Cadastro de ranking: nome, tipo (autônomos, corretores de imobiliárias ou imobiliárias), data de início e fim. Pode cobrir vários períodos de resgate.
- Soma os pontos de ranking do extrato com data dentro do intervalo.
- Imobiliárias: soma dos pontos lançados com aquela imobiliária (a do corretor na data do ponto). Quem mudou de imobiliária deixa os pontos antigos na anterior.
- Empate: mais vendas, depois mais propostas, depois quem chegou primeiro ao total.
- Só aparece no ranking quem já ativou a conta.
- Calculado no banco, por função que já aplica a visibilidade; a tela nunca calcula.

### Visibilidade
Uma tabela de permissões por ranking e perfil (autônomo, corretor de imobiliária, gerente, dono), com três opções: não vê, top 10 + própria posição, completo. O banco só entrega o que a regra permite.

### Prêmios e loja (aba Prêmios e resgates)
- Prêmio: nome, descrição, foto (obrigatória, reduzida no envio), valor em reais, pontos, estoque, forma (troca, campanha ou ambos), ativo, "mostrar valor ao corretor".
- O painel mostra o valor do ponto, o valor em reais de cada pontuação (visita, proposta, venda) e o custo estimado dos pontos não resgatados.
- O banco nunca entrega à área do corretor o valor em reais de um prêmio com o valor oculto.

### Resgate
- Fluxo: pedido → aprovado → entregue → confirmado pelo corretor. Recusado (com motivo) devolve os pontos e o estoque.
- O pedido é uma única operação no banco: confere saldo de troca e estoque, baixa o estoque e debita os pontos. Dois pedidos ao mesmo tempo não gastam o mesmo saldo.
- Aprovam e entregam: quem tem o módulo Gamificação com editar.
- Zerar no fim: no dia seguinte à data limite, um job lança "pontos expirados" no extrato para cada saldo de troca restante. Fica visível no extrato do corretor.

### Área do corretor (funcional e simples; o visual final é da etapa 5)
- Minha pontuação: dois saldos, posição, prazo de resgate com contagem regressiva e extrato.
- Rankings: pódio e lista, conforme a visibilidade.
- Loja: prêmios, custo, estoque, botão de resgate e meus resgates.
- Minha equipe (gerente e dono): pontos e posição dos corretores da equipe/imobiliária.

## Perguntas

1. **Dividir em 4a e 4b** como acima? [sugestão: sim]
2. **Gerente e dono pontuam e resgatam?** A especificação diz que só corretores ganham prêmios, mas gerente e dono também podem ser o corretor de um card. Hoje a etapa 3 pontua qualquer participante. [sugestão: pontuam e resgatam quando forem o corretor do card, e aparecem no ranking de corretores de imobiliárias]
3. **Visibilidade padrão** (a sugestão da especificação):
   - Autônomos: autônomo vê completo; os demais não veem.
   - Corretores de imobiliárias: autônomo não vê; corretor vê top 10 e a própria posição; gerente e dono veem completo.
   - Imobiliárias: autônomo não vê; corretor, gerente e dono veem completo.
4. **Nome e foto no ranking sem autorização LGPD:** [sugestão: mostra só as iniciais e um avatar genérico]
5. **Resgate durante o acúmulo** (não só depois do fim), com contagem regressiva na LP? [sugestão: sim]
6. **Resgate recusado depois da data limite:** [sugestão: os pontos voltam e o corretor tem 7 dias para um novo pedido; depois disso expiram]. Alternativa: voltam já expirados.
7. **Valor do ponto** = soma dos valores dos prêmios ativos trocáveis ÷ soma dos pontos deles, cada prêmio uma vez, sem olhar estoque. Prêmios só de campanha ficam fora, como custo da campanha. [sugestão da especificação]
8. **"Mostrar valor ao corretor"** desligado por padrão? [sugestão: sim]
9. **Catálogo inicial:** começar vazio (o administrador cadastra com foto) ou já cadastrar o catálogo sugerido (copo 100, mochila 300, fone 600, smartwatch 900, notebook 1.500, smartphone 2.000) com imagens provisórias geradas, inativos até você revisar? [sugestão: catálogo sugerido, inativo]
10. **Limite de resgates:** sem limite por corretor e por prêmio, só o estoque? [sugestão: sem limite]

## Decisões (28/11/2026)

1. Dividida em 4a e 4b.
2. Gerente e dono pontuam e resgatam quando forem o corretor do card, e entram no ranking de corretores de imobiliárias.
3. Visibilidade padrão como na especificação (ajustável na aba).
4. Sem autorização LGPD: iniciais e avatar genérico.
5. Resgate permitido durante o acúmulo.
6. Resgate recusado depois do limite: os pontos voltam e o corretor tem 7 dias para outro pedido; depois expiram.
7. **O corretor nunca vê valor em reais**, só o prêmio e os pontos. O valor do ponto fica só no painel da equipe. Na LP pública (etapa 5), cada prêmio pode exibir um valor estimado (opção do prêmio, desligada por padrão).
8. Opção de valor desligada por padrão.
9. Catálogo de exemplo cadastrado, inativo, editável e excluível (imagens provisórias em public/gamificacao/premios).
10. Sem limite de resgates por corretor (só o estoque). Não respondida; adotada a sugestão, ajustável depois.

## Implementação (4a)

- Migração `20261128170000_gamificacao_loja_rankings.sql`; teste em `supabase/dados-teste/gamificacao_etapa4_loja_rankings_teste.sql` (passou com rollback em produção).
  - Tabelas `gam_premios`, `gam_resgates`, `gam_rankings`, `gam_visibilidade`; bucket público `gam-premios` (só quem edita a Gamificação envia).
  - Extrato: nova origem `expiracao` e coluna `resgate_id`.
  - Corretor: `gam_loja`, `gam_resgatar`, `gam_meus_resgates`, `gam_confirmar_recebimento`, `gam_meus_saldos`, `gam_meu_extrato`, `gam_meus_rankings`, `gam_ranking`, `gam_minha_equipe`. O corretor não lê nenhuma dessas tabelas direto.
  - Equipe: `gam_resgate_atualizar` (aprovar, entregar, recusar), `gam_painel_premios`, `gam_ranking` completo.
  - Job diário `gam-expirar-pontos` (00:15 de Brasília) lança os pontos expirados.
  - O resgate debita primeiro do período com prazo mais próximo; a recusa devolve para os mesmos períodos.
  - Retirada manual entra no ranking na data em que é feita.
- Orbit: abas **Rankings e visibilidade** e **Prêmios e resgates**; extrato mostra "Pontos expirados".
- LP: área do corretor com Início (saldo e prazo), Rankings (pódio e lista), Loja (resgate e meus resgates), Extrato e Equipe (gerente e dono).
- Fora da 4a: foto do corretor (etapa 5), campanhas e bônus (4b).

## 4b — Campanhas e regras

### Desenho
- **Campanha**: nome, imagem de capa, período (início e fim), público, empreendimentos, regras, prêmios por posição e regulamento.
- **Público**: todos, só autônomos, só corretores de imobiliárias ou imobiliárias escolhidas.
- **Regras**, valendo só para eventos do público e dos empreendimentos da campanha, dentro do período:
  - **Pontuação por empreendimento** (substituiu o peso em 01/12/2026): cada empreendimento tem pontos próprios de visita, proposta e venda, sugeridos pela Calculadora a partir do VGV. A diferença para o ponto padrão entra como lançamento de bônus no extrato.
  - **Meta de frequência**: ex.: 3 visitas na semana dão +30. Janela por semana (seg–dom), por mês ou pela campanha toda. Credita uma vez por janela, no momento em que a meta é atingida.
  - **Limite**: teto de bônus por corretor na campanha (opcional).
- **Classificação da campanha**: soma dos pontos do período da campanha (base + bônus), só do público e empreendimentos dela. Reaproveita o cálculo dos rankings (mesmo desempate).
- **Prêmios por posição**: 1º, 2º, 3º… → prêmio do catálogo (forma campanha ou ambos). Não consomem pontos. Entram na lista de resgates (com 0 ponto) para aprovar e entregar como os outros.
- **Ciclo**: rascunho → ativa (automática na data de início) → apuração (automática no dia seguinte ao fim) → contestação (o administrador publica o resultado prévio; o prazo corre) → ganhadores publicados (manual, depois do prazo).
- **Contestação**: o corretor envia uma mensagem (opcionalmente ligada a um lançamento ou à campanha); a equipe responde. Fica disponível no extrato a qualquer momento e em destaque durante o prazo de contestação da campanha.
- **Simulador** (aba Campanhas): informe visitas, propostas e vendas por empreendimento e veja os pontos com as regras da campanha e o equivalente em reais.
- **Área do corretor**: aba Campanhas (regras, prêmios, prazo, sua posição e progresso nas metas) e ganhadores.

### Perguntas
1. **Bônus e pesos valem para ranking, troca ou ambos?** (em aberto na especificação) [sugestão: ambos, escolhido por regra]
2. **Campanhas ao mesmo tempo**: se duas campanhas cobrem o mesmo evento, as duas creditam bônus? [sugestão: sim, cada uma o seu]
3. **Alterar regras com a campanha ativa**: [sugestão: regras travam ao ativar; depois só textos, imagem e prorrogar o fim. Bônus já creditados não mudam]
4. **Campanha criada com início no passado**: [sugestão: ao ativar, processa os eventos já ocorridos no período]
5. **Prazo de contestação**: 5 dias corridos a partir da publicação do resultado prévio? [sugestão da especificação]
6. **Classificação da campanha por tipo**: uma campanha classifica um tipo só (autônomos, corretores de imobiliárias ou imobiliárias)? [sugestão: um tipo por campanha; para premiar dois tipos, criar duas campanhas]
7. **Prêmio por posição para imobiliária**: quem recebe? [sugestão: o dono da imobiliária]
8. **Regulamento**: o texto é cadastrado por campanha no Orbit, e o corretor aceita o regulamento ao abrir a campanha pela primeira vez? [sugestão: sim, com registro do aceite]

Lembrete da especificação: concursos e sorteios de propaganda podem exigir autorização prévia (Lei 5.768/71). Vale validar o regulamento com o jurídico antes da primeira campanha com prêmio por posição.

### Decisões 4b (28/11/2026)

1. Bônus e pesos: ranking, troca ou ambos, escolhido em cada regra.
2. Duas campanhas no mesmo evento: as duas creditam o seu bônus.
3. Regras travam ao ativar; depois só textos, imagem, regulamento, prêmios (até publicar ganhadores) e prorrogação do fim.
4. Campanha com início no passado: ao ativar, processa os pontos já lançados no período.
5. Contestação com prazo ajustável por campanha (padrão 5 dias), contado a partir do resultado prévio.
6. **Uma campanha pode premiar mais de um tipo**: cada tipo marcado tem a própria classificação e prêmios. Também pode ser só de um tipo.
7. Prêmio de imobiliária vai para o dono.
8. Regulamento por campanha, obrigatório para ativar; aceite registrado ao abrir a campanha. O aceite não bloqueia a pontuação.

### Implementação 4b

- Migração `20261128180000_gamificacao_campanhas.sql`; teste em `supabase/dados-teste/gamificacao_etapa4b_campanhas_teste.sql` (passou com rollback em produção).
  - Tabelas `gam_campanhas`, `gam_campanha_pesos`, `gam_campanha_metas`, `gam_campanha_premios`, `gam_campanha_aceites`, `gam_campanha_ganhadores`, `gam_contestacoes`.
  - Extrato ganha `campanha_id`, `chave` (bônus nunca em dobro) e `project_id` (empreendimento do ponto, gravado por `gam_processar_evento`).
  - Gatilho `gam_lancamentos_campanhas`: cada ponto de etapa passa pelas campanhas ativadas que cobrem a data. Erro na campanha nunca derruba o ponto (dá para reprocessar).
  - Fase calculada por `fase_campanha` (rascunho, agendada, ativa, apuração, contestação, aguardando publicação, encerrada); sem job.
  - Classificação da campanha: pontos de etapa dos empreendimentos dela + bônus dela + retiradas manuais, no período e no público. Mesmo desempate e mesma visibilidade dos rankings.
  - Meta de frequência: semana de segunda a domingo, mês do calendário ou campanha toda, cortadas pelas datas da campanha. Credita na data do ponto que completou a meta.
  - Publicar ganhadores exige o prazo de contestação vencido e todas as contestações da campanha respondidas; os prêmios entram em Resgates com 0 ponto (recusar não mexe em estoque).
  - Contestação também fora de campanha (pelo extrato); até 3 abertas por corretor.
- Orbit: aba **Campanhas e regras** (lista, editor, simulador, classificação, ganhadores e contestações).
- LP: aba **Campanhas** (regulamento com aceite, como pontuar, progresso das metas, prêmios, posição, classificação, ganhadores e pedido de revisão) e pedido de revisão no Extrato.

## Resgate na sede, responsável e conversa (02/12/2026)

Migração `20261202120000_gamificacao_resgate_sede_chat.sql`.

- **Retirada sempre na sede** da construtora (fotos e eventos com o corretor). Não há envio nem outros pontos de entrega. Endereço e horário ficam em Configurações › Resgates na sede.
- **Responsável pelos resgates**: usuário do Orbit escolhido em Configurações › Resgates na sede. Recebe notificação (caixa de entrada; WhatsApp se tiver celular) a cada pedido, mensagem do corretor e cancelamento. Cada resgate guarda o seu responsável, que pode ser trocado no detalhe.
- **Andamento**: pedido → aprovado (com previsão) → pronto para retirada (com data combinada opcional) → retirado. A retirada é confirmada no Orbit com o **código de 4 dígitos** que o corretor vê na área dele. Recusa (equipe) e cancelamento (corretor, só antes da aprovação) devolvem pontos e estoque.
- **Conversa** dentro de cada resgate, entre o corretor e a equipe, com os eventos do andamento. O corretor recebe as respostas por WhatsApp.
- **Variação** opcional do prêmio (ex.: Tamanho: P, M, G), escolhida no resgate.
- **Avisos ao corretor por WhatsApp**: aprovação, prêmio pronto, retirada combinada, recusa, mensagens da equipe e pontos perto de expirar (15, 7 e 1 dia, rotina diária `gam-resgates-rotina` às 9h). Resgates antigos "entregues" são confirmados sozinhos depois de 7 dias.
