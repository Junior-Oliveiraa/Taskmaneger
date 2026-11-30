# Gamificação — Etapa 5: LP pública e administração da LP

Proposta para aprovação. Especificação em `docs/gamificacao.md` (seção 5); etapas anteriores em `docs/gamificacao-etapa1.md` a `-etapa4.md`.

## O que existe hoje

- `/programadeparceiros` tem só a tela inicial simples (Entrar / Primeiro acesso) e a área do corretor (etapas 2 e 4).
- A LP da Tabela de Vendas (`/tabela/<slug>`) já tem, por empreendimento, banner, logo e imagens cadastrados no Orbit.
- Não há aba Inscrições: só entra quem está no CV com CPF (decisão da etapa 2).

## Desenho

### Conteúdo e publicação
- Todo o conteúdo da LP fica num único documento no banco, com duas versões: **rascunho** (o que o Orbit edita) e **publicado** (o que a LP mostra).
- "Publicar" copia o rascunho para o publicado. A LP pública lê só o publicado, por uma função sem login que devolve apenas esse conteúdo.
- Imagens reduzidas automaticamente no envio (como nos prêmios).

### Página pública (`/programadeparceiros`), primeiro para celular
1. **Abertura**: slides (imagem, título, texto, botão, link, ordem e período de exibição), botões "Quero participar" e "Entrar".
2. **Vantagens**: cards com título, texto e imagem.
3. **Produtos**: cards com foto, nome, resumo, texto do botão e link do site (sem indicar o padrão de cada produto).
4. **Campanhas e prêmios**: campanhas ativas (capa, nome, resumo, prazo), como pontuar e os prêmios da loja (foto e pontos; valor estimado só nos prêmios marcados).
5. **Cadastro**: regulamento geral do programa, dúvidas (perguntas e respostas) e chamada final.
- Cada bloco pode ser ocultado e reordenado; cards e slides podem ser adicionados, ocultados e reordenados.

### Aba "Administrar a LP" (Orbit)
- Um editor por bloco, com os campos acima, mais os textos de apoio da área do corretor.
- Pré-visualização do rascunho (a mesma página, em moldura de celular e de computador) antes de publicar.
- Indicação de "alterações não publicadas" e botão Publicar.

### Área do corretor
- **Foto do corretor**: enviar e trocar a foto; mudar as autorizações de nome e foto no ranking.
- Foto aparece nos rankings e campanhas só com autorização.

## Perguntas

1. **Textos iniciais**: usar as chamadas sugeridas na especificação como ponto de partida ("Seja corretor Uchôa e transforme seu trabalho em prêmios", "Estrutura e proximidade para você vender mais", "Um produto para cada tipo de cliente", "Visite, proponha, venda e ganhe", "Faça parte das nossas campanhas")? [sugestão: sim, editáveis]
2. **Cards de produtos**: começar com Rivage, Flow e Gênova usando o banner e o logo já cadastrados na LP da Tabela de Vendas, e o link do site da Uchôa, para você ajustar resumo e link? [sugestão: sim]
3. **"Quero participar"**: como só entra quem está no CV, o botão leva ao Primeiro acesso; quem não está no CV vê a orientação de pedir o cadastro e um botão de WhatsApp. Qual número? [sugestão: o comercial que já está no rodapé da LP da Tabela de Vendas, +55 82 98109-6793]. Esse mesmo número serviria para o "Esqueceu a senha?".
4. **Campanhas e prêmios na página pública**: mostrar automaticamente as campanhas ativas e os prêmios ativos da loja (com títulos e textos editáveis)? Isso deixa nome, capa, resumo, prazo e prêmios das campanhas visíveis para quem não tem login. [sugestão: sim; regras detalhadas, classificação e nomes de corretores continuam só com login]
5. **Fotos dos corretores**: guardar num local público com nome de arquivo aleatório (mais simples e leve) ou num privado com links temporários (mais protegido, um pouco mais pesado)? [sugestão: privado com links temporários, por ser dado pessoal]
6. **Prédio de prêmios** (ideia da especificação para confirmar): em "Minha pontuação", os prêmios da loja como andares de um prédio que acendem conforme o saldo de troca cresce? [sugestão: sim, versão simples]
7. **Visual**: mesmo tema escuro da área do corretor e do Orbit, com a logo da Uchôa e o azul atual, ou um visual claro, mais próximo do site da Uchôa? [sugestão: escuro, como hoje, com imagens grandes nos slides e produtos]
8. **Prévia e publicação**: só quem tem editar no módulo Gamificação publica? [sugestão: sim]

## Decisões (28/11/2026)

1 a 6 e 8: aprovadas como sugerido (textos iniciais da especificação; produtos com banner e resumo da LP da Tabela de Vendas; WhatsApp +55 82 98109-6793 em "Quero participar" para quem não está no CV e em "Esqueceu a senha?"; campanhas e prêmios automáticos na página pública; fotos em local privado com links temporários; prédio de prêmios; só quem edita a Gamificação publica).

7. **Visual**: todas as páginas da gamificação seguem a estrutura visual de Início, Minhas tarefas e Caixa de entrada (fundo #08080a, cards #121214 com borda zinc-900 e raio 2xl, cabeçalho do card separado por linha, linhas com hover, indicadores no padrão do KpiCard, filtros no controle segmentado, abas com sublinhado, estados vazios com ícone). Vale para o Orbit, a área do corretor e a LP pública.

## Implementação

- Migração `20261128190000_gamificacao_lp.sql`; teste em `supabase/dados-teste/gamificacao_etapa5_lp_teste.sql` (passou com rollback em produção).
  - `gam_lp` (rascunho e publicado, já com o conteúdo inicial), `gam_lp_publicar`, `gam_lp_publica` (sem login).
  - Bucket privado `gam-fotos` (2 MB, imagens), uma pasta por participante; `gam_foto_liberada` e `gam_atualizar_perfil`.
  - `gam_ranking` e `gam_campanha_classificacao` devolvem a foto (só a própria, a de quem autorizou ou para a equipe).
- Kit visual comum: `src/components/gamificacao/ui.tsx` (CARD, CARTAO, BOTAO, CAMPO, Indicador, Vazio, Aviso). Aplicado a todas as abas do menu Gamificação, à área do corretor e à LP.
- Conteúdo da LP: `src/lib/gamLp.ts` (formato, padrão, regras dos slides), com testes.
- LP pública: `src/components/parceiros/LpPublica.tsx`; usa container queries para a prévia de celular no Orbit ser fiel.
- Orbit: aba **Administrar a LP** (blocos com ordem e visibilidade, slides, vantagens, produtos, campanhas, regulamento e dúvidas, contato, textos da área do corretor; prévia celular/computador; salvar rascunho e publicar).
- Área do corretor reescrita no padrão: indicadores, prédio de prêmios, minha posição, rankings com pódio e fotos, loja, extrato, equipe e "Meu perfil" (foto e autorizações).
