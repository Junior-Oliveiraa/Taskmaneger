# Gamificação — Etapa 6: avisos, e-mail, painel e auditoria

Proposta para aprovação. Especificação em `docs/gamificacao.md` (seções 5 e 8); etapas anteriores em `docs/gamificacao-etapa1.md` a `-etapa5.md`. É a última etapa: inclui a conversa sobre e-mail que ficou guardada desde a etapa 2.

## O que existe hoje

- A auditoria já grava, desde a etapa 1, as alterações de cadastros, períodos, prêmios, campanhas, rankings, resgates, contestações, publicações da LP e retiradas de pontos. Falta a tela.
- O Orbit já envia e-mail pelo Brevo (relatório de vendas), com remetente configurado.
- 956 dos 959 corretores da base têm e-mail válido no CV.

## Desenho

### Avisos na área do corretor
- Sino no topo da área, com contador de não lidos; lista com marcar como lido.
- **Automáticos** (o banco cria):
  - nova campanha para o público dele (ao ativar) e resultado/ganhadores publicados;
  - pontos creditados: **um resumo por dia** (não um aviso por ponto);
  - resgate aprovado, entregue ou recusado;
  - prazo de resgate: 7 dias e 1 dia antes do vencimento, se houver saldo;
  - resposta a um pedido de revisão.
- **Manuais** (aba Notificações do Orbit): título, texto, link opcional; público: todos, autônomos, corretores de imobiliárias, imobiliárias escolhidas, participantes de uma campanha ou pessoas escolhidas; envio imediato ou agendado. Mostra quantos vão receber e, depois, quantos leram.

### E-mail
- Os mesmos avisos, por e-mail, pelo Brevo (fila no banco, envio em lotes respeitando o limite do plano).
- **Essenciais** (sempre): resgate e prazo de resgate. **Não essenciais** (o corretor pode desligar em "Meu perfil"): nova campanha, resumo de pontos, ganhadores, avisos manuais.
- Link para parar de receber os não essenciais em todo e-mail.

### Painel (Orbit)
Indicadores no padrão do Início:
- Ativações: quantos ativaram / base, e nos últimos 30 dias.
- Etapas pontuadas no mês (visitas, propostas, vendas) e pendências do kanban.
- Pontos de troca em aberto e custo estimado em reais; resgates em andamento.
- Campanhas ativas e contestações abertas.
Abaixo: ativações e pontos por semana (últimas 12), top 10 imobiliárias e corretores do mês, e as pendências com atalho para cada aba.

### Auditoria (Orbit)
Lista no padrão da Caixa de entrada: quando, quem, o quê (tabela e registro em linguagem simples) e o antes/depois ao abrir a linha. Filtros por período, pessoa e tipo de registro.

## Perguntas

1. **Avisos automáticos**: os da lista acima estão bons? Mudança de posição no ranking fica de fora por ora (geraria muitos avisos)? [sugestão: sim, como listado; posição fora]
2. **E-mail pelo Brevo** já usado no relatório de vendas, com o mesmo remetente? Se não, qual remetente (nome e e-mail)? [sugestão: mesma conta; remetente "Programa de Parceiros Uchôa" com o e-mail já configurado]
3. **Plano do Brevo**: um aviso geral soma ~960 e-mails. Qual é o limite diário do plano atual? [sugestão: se for o gratuito (300/dia), avisos gerais saem em lotes ao longo de até 4 dias; ou contratar um plano maior]
4. **Preferências**: essenciais sempre, não essenciais com opção de desligar, como acima? [sugestão: sim]
5. **Quem envia avisos manuais**: quem tem editar no módulo Gamificação? [sugestão: sim]
6. **Auditoria**: quem vê? [sugestão: master e administrador]

## Decisões (28/11/2026)

1. Avisos (automáticos e manuais): o desenho está bom, mas **ficam para depois**. A aba Notificações continua "Em construção".
2. **Sem e-mail** por enquanto.
3. **Sem Brevo** por enquanto.
4–5. Não se aplicam (dependiam dos avisos).
6. **Auditoria só para master e administrador.**

A etapa 6 ficou com o Painel e a Auditoria.

## Implementação

- Migração `20261128200000_gamificacao_painel_auditoria.sql`; teste em `supabase/dados-teste/gamificacao_etapa6_painel_teste.sql` (passou com rollback em produção).
  - `gam_painel`: números prontos para o Painel (base, mês, pendências, pontos em aberto, resgates, campanhas, contestações, 12 semanas, top 10 do mês).
  - Leitura de `gam_auditoria` passa a ser só de master e administrador; `gam_auditoria_lista` com filtros e os nomes de quem alterou e de quem foi afetado.
- Orbit: **Painel** (indicadores no padrão do Início, pontos e ativações por semana, pendências com atalho, imobiliárias e corretores do mês) e **Auditoria** (histórico agrupado por dia, filtros de período, tipo e pessoa, antes/depois ao abrir). A aba Auditoria só aparece para master e administrador.
