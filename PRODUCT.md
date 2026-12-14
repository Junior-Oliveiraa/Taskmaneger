# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Escopo deste arquivo, por enquanto: só a seção **Sucesso do Cliente** do Orbit, e
dentro dela só a **página Painel** (aba `painel`, `src/components/sucessoCliente/PainelAba.tsx`).

- **Usuário principal:** a equipe de atendimento da construtora e incorporadora. Abre o
  Painel para saber **como está a satisfação dos clientes**: NPS, CSAT, CES, taxa de
  resposta e tratativas no período.
- **Também vê o Painel (fato do código, não entrevistado):** quem tem só a permissão
  `sucesso_cliente_indicadores` (Diretoria). Essa pessoa vê apenas números agregados,
  sem comentários, sem a planilha de respostas e sem a fila de prioridades, porque
  esses têm dados pessoais.

## Product Purpose

O Orbit é o sistema interno da empresa (marketing, comercial, sucesso do cliente,
financeiro). O Sucesso do Cliente envia pesquisas de satisfação no pós-compra, ao longo
da jornada da unidade (compra, obra, vistoria, entrega), e abre tratativas para notas
baixas. Plano e decisões: `docs/sucesso-do-cliente.md`.

O Painel existe para responder, de relance, "como está a satisfação" no período e nos
recortes escolhidos. O sucesso é a equipe ler o estado geral e saber onde olhar
(empreendimento, pesquisa ou fase da jornada pior) sem montar planilha à mão.

## Operating Context

- Uso em computador, dentro do app logado, junto com as outras abas da seção (Clientes,
  Tratativas, Jornada, Pesquisas, Envios, Visitas, Vistorias, Pendências).
- Filtros: período (padrão 12 meses ou datas escolhidas), empreendimento, pesquisa e
  fase da jornada. Tudo no Painel respeita os filtros, inclusive os arquivos.
- Saídas usadas fora do app: Excel, PDF, CSV do comparativo e CSV das respostas (esta
  última só para quem vê dados pessoais).
- Há um modo de dados fictícios (chave na barra de abas) para demonstrar e testar.

## Capabilities and Constraints

- Indicadores: NPS (% promotores 9–10 − % detratores 0–6), CSAT (% de notas 4 e 5),
  CES (média de 1 a 7, maior é mais fácil), taxa de resposta (pelos convites do período)
  e tratativas (pela data de abertura; pendentes, vencidas, no prazo, horas médias).
- Gráficos: NPS por mês (com alternativa em tabela), distribuição das notas por escala,
  comparativo por empreendimento, pesquisa ou fase da jornada.
- Comentários dos clientes filtrados por leitura (negativas, neutras, positivas).
- Escalas nunca se misturam. Respostas de teste nunca entram. Abaixo de 10 respostas o
  indicador é marcado como "poucas respostas, leia com cuidado".
- A leitura da nota nunca depende só de cor: sempre há legenda e número escrito.
- Terminologia: "fase da jornada" (compra, obra, vistoria, entregue) nos comparativos,
  para não confundir com a etapa/torre do CV CRM. "Tratativa" é o caso aberto para uma
  nota baixa.
- Stack existente: React 19, Vite, Tailwind 4, TanStack Query, Supabase.

## Brand Commitments

- Pedido explícito do usuário: melhorar o visual **sem alterar muito a estética atual**
  do app. Refinamento, não redesenho.
- Interface e textos em português do Brasil.

## Evidence on Hand

- Dados reais vêm do banco (Supabase) via `carregarPainel` / `carregarRelatorio`
  (`src/lib/scPainelApi.ts`); há dados fictícios para teste. Não inventar números,
  depoimentos ou clientes.

## Product Principles

1. A satisfação geral vem primeiro: o estado do período deve ser legível antes de
   qualquer detalhe.
2. Todo número diz de onde vem e quão confiável é (base de respostas, critério do
   indicador).
3. Dados pessoais só para quem tem acesso; a Diretoria vê o mesmo painel sem eles.
4. Os filtros valem para tudo o que está na tela e para tudo o que é exportado.

## Accessibility & Inclusion

- Cor nunca é o único portador de significado nos gráficos (legenda e números ao lado).
- Gráficos têm descrição acessível e alternativa em tabela.
