Atue como engenheiro de software no projeto Orbit. Abaixo está a especificação completa da gamificação de corretores. Leia tudo e depois leia o repositório.

========================================
COMO TRABALHAR
========================================
- Primeiro, salve este texto inteiro em docs/gamificacao.md, para consulta nas próximas etapas.
- [DEFINIDO] é requisito. [SUGESTÃO] precisa da minha confirmação antes de ser implementada. O que não tem marcação é o desenho proposto: siga e avise se tiver dúvida.
- Construa por etapas e espere minha aprovação entre elas.
- Reaproveite os cadastros de corretores e imobiliárias, o kanban, o login, o layout, as cores e os componentes existentes.
- Não altere o banco em produção sem aprovação. Teste mudanças em ambiente separado e com backup. Se precisar consultar o banco, peça minha autorização antes.
- Trabalhe em um branch separado e não publique.

========================================
ETAPA ATUAL: SOMENTE O MENU "GAMIFICAÇÃO"
========================================
Antes de escrever o código do menu, me mostre:
1. Como o Orbit organiza menu, rotas, permissões e componentes.
2. Os arquivos que pretende criar ou alterar.
3. Quais perfis devem ver o menu, usando as permissões atuais.
4. Suas dúvidas.
Espere minha aprovação.

Depois de aprovado, crie o menu com as telas: Painel, Campanhas e regras, Kanban e períodos, Participantes, Visibilidade, Prêmios e resgates, Inscrições, Notificações, Administrar a LP e Auditoria.
- Cada tela terá título, uma descrição curta baseada nesta especificação e o aviso "Em construção".
- Sem dados fictícios e sem botões que pareçam funcionar.
- Restrinja o acesso também na rota, não só escondendo o item do menu.
- Nesta etapa não há regra de pontuação. Não altere banco, políticas do Supabase, autenticação nem kanban. Não crie logins nem execute migrations.
- Em arquivos existentes, altere apenas o necessário para incluir o menu e as rotas.

Ao terminar:
- Rode o build, e os testes e o lint se existirem, e mostre o resultado.
- Liste os arquivos alterados e explique como testar.
- Faça um diagnóstico somente leitura, pelo código e pelas migrations, sem corrigir nada:
  a) o que um usuário apenas logado consegue acessar (políticas RLS, funções e arquivos);
  b) se o cadastro público está permitido, caso dê para saber pelo código;
  c) como o kanban grava o cadastro de visitas e a mudança de etapa, e quem pode fazer isso.

Tudo abaixo é o contexto do sistema completo, para as próximas etapas.

========================================
1. OBJETIVO E PERFIS
========================================
Premiar corretores por visitas, propostas e vendas. A gestão fica no Orbit, e o corretor acompanha tudo por uma landing page (LP).

[DEFINIDO] Só corretores ganham e resgatam prêmios. Quem não tem imobiliária é autônomo.

Perfis:
- Corretor autônomo ou de imobiliária: vê pontos, posição e extrato, troca a foto e resgata prêmios.
- Gerente: acompanha sua equipe.
- Dono de imobiliária: acompanha toda a imobiliária.
- Administrador: configura e publica tudo.

========================================
2. PONTUAÇÃO, KANBAN E CAMPANHAS
========================================
[DEFINIDO] Os pontos são atribuídos automaticamente conforme o card avança nos kanbans de visitas e propostas. Matheus (supervisor de vendas) aprova as visitas e Jailton aprova as propostas.
[DEFINIDO] A visita pontua quando é cadastrada, sem depender de aprovação.
[DEFINIDO] Os valores dos pontos são ajustáveis e serão configurados depois. Todos os números aqui são exemplos: visita 10, proposta 30, venda 200.

Etapas da tela Propostas do Orbit:
- Visitas: pontua a visita cadastrada [DEFINIDO]. Um card nesta etapa é uma visita já realizada [DEFINIDO].
- Propostas: não pontua.
- Propostas em análise: pontua a proposta.
- Contra proposta: não pontua.
- Venda: pontua a venda.
- Perdido/cancelado: não pontua e mantém o que já foi ganho.

[DEFINIDO] Quando Jailton aprova a proposta, o negócio se torna venda e os pontos de venda são creditados. A reserva (registrada depois no CV, com conexão por API) NÃO pontua.

Regras [DEFINIDO]:
- A mesma visita (cliente e empreendimento) conta uma vez a cada 30 dias.
- Cada card pontua uma única vez por etapa.
- Etapas puladas não pontuam. Um card criado direto como proposta, sem visita cadastrada, não recebe pontos de visita.
- Retorno por correção, venda cancelada ou distrato NÃO estornam pontos. Se o card avançar de novo, a etapa não pontua outra vez.
- Negócio perdido mantém a visita e a proposta realizadas.
- Card sem corretor, cliente ou empreendimento fica pendente.
- Etapas alcançadas antes do lançamento não pontuam.
- O administrador pode retirar pontos manualmente em caso de erro ou fraude, com motivo registrado.
[SUGESTÃO] Se os pontos retirados já tiverem sido gastos, o saldo de troca fica negativo até ser compensado.

Regras configuráveis: pontuação por empreendimento (sugerida pela Calculadora a partir do VGV), meta de frequência, bônus por período e limites.
Exemplo: 3 visitas na semana dão +30, e o empreendimento A vale 2x. Duas visitas comuns e uma no A somam 10 + 10 + 20 + 30 = 70 pontos.

Campanhas: cada uma tem nome, período, público, empreendimentos, regras, prêmios, imagens e regulamento. Ciclo: rascunho, ativa, apuração, contestação ([SUGESTÃO] 5 dias) e ganhadores publicados.

Treinamentos vão pontuar no futuro, mas ficam FORA desta versão.

========================================
3. RANKINGS E VISIBILIDADE
========================================
Rankings: corretores autônomos, corretores de imobiliárias e imobiliárias.
[DEFINIDO] Temporadas trimestrais, ranking apenas com login e imobiliárias classificadas pela soma dos pontos.
[DEFINIDO] No empate, vale mais vendas, depois propostas e quem chegou primeiro.
[DEFINIDO] Se o corretor mudar de imobiliária, os pontos antigos continuam contando para a anterior.

A visibilidade é configurável por perfil. [SUGESTÃO] de padrão:
- Ranking de autônomos: autônomo vê completo; corretor de imobiliária, gerente e dono não veem.
- Ranking de corretores de imobiliárias: autônomo não vê; corretor de imobiliária vê top 10 e a própria posição; gerente e dono veem completo.
- Ranking de imobiliárias: autônomo não vê; corretor de imobiliária, gerente e dono veem completo.

========================================
4. PRÊMIOS, TROCA E PERÍODOS
========================================
[DEFINIDO] A Construtora Uchoa paga os prêmios. Eles podem ser ganhos por posição na campanha ou por troca de pontos. Ganhar por posição não consome pontos.

Dois saldos:
- Ranking: serve para classificação e só diminui com ajuste manual.
- Troca: serve para resgate e diminui com resgate, fim do período ou ajuste manual.

Períodos de resgate:
- [DEFINIDO] Os pontos para troca acumulam durante um período (por exemplo, 3 meses) e depois são zerados.
- [DEFINIDO] Os períodos são configurados na ferramenta.
- [DEFINIDO] Cada período tem início, fim do acúmulo e data limite de resgate, 15 dias depois do fim. Só então o saldo é zerado. Exemplo: acúmulo de 01/01 a 31/03 e resgate até 15/04.
- [SUGESTÃO] O corretor também pode resgatar durante o acúmulo, e a LP mostra a contagem regressiva.
- [SUGESTÃO] Pontos de um período não se somam aos do seguinte, e o período coincide com a temporada do ranking.

Resgate: pedido, pontos reservados, aprovação, entrega e confirmação. Se recusado, os pontos voltam.

Catálogo:
[DEFINIDO] Prêmios são cadastrados e editados no Orbit. A lista e as imagens iniciais são provisórias.
[SUGESTÃO] Catálogo inicial (pontos de exemplo): copo personalizado 100; mochila 300; fone de ouvido 600; smartwatch 900; notebook 1.500 (troca ou campanha); smartphone, ex.: iPhone, 2.000 (troca ou campanha); viagem (posição em campanha); carro (campanha especial).
Os pontos de cada prêmio precisam ser alcançáveis dentro de um período. Se existirem imagens em docs/premios/, use-as como provisórias.

Valor do prêmio e do ponto:
- [DEFINIDO] Todo prêmio é cadastrado com o valor em reais, mesmo que o corretor não o veja.
- [DEFINIDO] O painel de administração mostra o valor de cada ponto, calculado a partir dos valores dos prêmios cadastrados.
- [DEFINIDO] O painel mostra quanto vale em reais cada pontuação (visita, proposta, venda).
- [SUGESTÃO] Valor do ponto = soma dos valores dos prêmios ÷ soma dos pontos desses prêmios. Valor de uma pontuação = pontos × valor do ponto.
  Exemplo: R$ 40 por 100 pontos, R$ 150 por 300 e R$ 310 por 600 somam R$ 500 por 1.000 pontos, ou R$ 0,50 por ponto. Visita de 10 = R$ 5; proposta de 30 = R$ 15; venda de 50 = R$ 25.
- [SUGESTÃO] Entram na média os prêmios ativos trocáveis por pontos, cada um uma vez, independentemente do estoque. Prêmios só de campanha entram à parte, como custo da campanha.
- [SUGESTÃO] O painel mostra o valor por ponto de cada prêmio, a soma dos valores e o custo estimado dos pontos não resgatados (saldo × valor do ponto).
- [SUGESTÃO] Cada prêmio tem a opção "mostrar valor ao corretor", desligada por padrão. O banco não entrega valores ocultos à área do corretor.

========================================
5. TELAS
========================================
LP do corretor, primeiro para celular.
[DEFINIDO] Começa com uma página pública que convence o corretor a se inscrever e participar das campanhas. Depois do login, ele acessa a área do corretor.
Toda a LP é configurável no Orbit: textos, imagens, links, slides e botões. Visual muito comercial.

Página pública, nesta ordem (as chamadas são [SUGESTÃO]):
1. Abertura: slide das campanhas ativas e botões "Quero participar" e "Entrar". Chamada: "Seja corretor Uchoa e transforme seu trabalho em prêmios".
2. Vantagens de ser corretor Uchoa: encontros e eventos exclusivos, estrutura de atendimento, sala imersiva e relacionamento próximo com a diretoria. Chamada: "Estrutura e proximidade para você vender mais".
3. Produtos: cards de Rivage, Flow e Gênova, com foto, breve resumo e botão para o site com mais detalhes. Mencionar opções MCMV, médio e alto padrão, SEM indicar o padrão de cada produto. Chamada: "Um produto para cada tipo de cliente".
4. Campanhas e prêmios: campanhas ativas, como pontuar e o que se pode ganhar. Chamada: "Visite, proponha, venda e ganhe".
5. Cadastro: regulamento, dúvidas e chamada final para se inscrever. Chamada: "Faça parte das nossas campanhas".

Área do corretor:
- Início: campanhas atuais, progresso e avisos novos.
- Campanhas: regras, prêmios e prazo.
- Rankings: pódio e lista, conforme o perfil.
- Notificações: avisos recebidos.
- Minha pontuação: foto, dois saldos, posição, metas, prazo de resgate, extrato e contestação. Ideia: prêmios como andares de um prédio que acendem conforme o saldo cresce (confirmar comigo).
- Loja: foto, custo em pontos, estoque e meus resgates.
- Regulamento: regras, dúvidas e ganhadores.
- Minha equipe: visão do gerente e do dono.

Notificações:
- [DEFINIDO] Por enquanto, por e-mail e dentro da área do corretor. WhatsApp no futuro.
- [SUGESTÃO] Avisar sobre nova campanha, pontos creditados, mudança de posição, andamento do resgate, prazo de resgate e eventos.
- [SUGESTÃO] Usar serviço de e-mail dimensionado para o volume (um aviso geral soma cerca de 980 mensagens). O corretor escolhe quais avisos não essenciais receber.

Painel no Orbit (menu Gamificação):
- Painel: ativações, eventos, resultados, pendências e custos.
- Campanhas e regras: cadastro e simulador de pontos, com o equivalente em reais.
- Kanban e períodos: etapas que pontuam, períodos de resgate e limites.
- Participantes: perfis, vínculos e bloqueios.
- Visibilidade: permissões por perfil.
- Administrar a LP: imagens, textos, links, botões, cards de produtos, ordem, pré-visualização e publicação.
- Inscrições: aprovar ou recusar novos corretores e definir quem recebe as solicitações.
- Notificações: criar avisos e escolher quem recebe.
- Prêmios e resgates: catálogo com valor em reais, valor do ponto, aprovações e entregas.
- Auditoria: quem alterou o quê e quando.

Administrar a LP [DEFINIDO]: área no menu Gamificação onde se adicionam imagens, textos e links; todos os textos são configuráveis. Campos por bloco:
- Abertura e slides: imagem, título, texto, botão, link, ordem e período.
- Vantagens: título, texto e imagem de cada uma.
- Cards de produtos: foto, nome, resumo, texto do botão e link do site.
- Campanhas e prêmios: títulos, textos, imagens e destaques.
- Cadastro: textos do formulário, regulamento e dúvidas.
- Área do corretor: títulos e textos de apoio.
[SUGESTÃO] Adicionar, ocultar e reordenar cards e blocos, ver a prévia antes de publicar e reduzir imagens automaticamente no envio.

========================================
6. LOGIN, SEGURANÇA E SUPABASE
========================================
[DEFINIDO] O Orbit usa React e Supabase Auth, no plano Pro. Os logins dos corretores precisam ser criados. Corretores e imobiliárias vêm da base atual.

[SUGESTÃO] Ativação: o corretor informa o CPF, recebe um link no e-mail cadastrado, cria a senha e aceita o regulamento. É preciso configurar um servidor de e-mail próprio, pois o embutido do Supabase tem limite muito baixo.

[DEFINIDO] Novos corretores podem se inscrever pela LP e solicitar validação. No Orbit, configura-se quem recebe a solicitação: uma ou mais pessoas, que podem ser trocadas.
[SUGESTÃO] Fluxo:
1. Informa nome, CPF, e-mail, telefone, CRECI e se é autônomo ou de uma imobiliária.
2. Se o CPF já estiver na base, segue para a ativação, sem duplicar cadastro.
3. Se for novo, os responsáveis recebem aviso no Orbit.
4. Basta um aprovar, ou recusar informando o motivo.
5. Aprovado, o cadastro entra na base e o corretor recebe o link para criar a senha.
Antes da aprovação não há acesso à área do corretor. O formulário precisa de proteção contra envios automáticos.

Segurança:
- Revisar as permissões do banco antes de criar qualquer login de corretor.
- Corretor não acessa o Orbit nem dados internos.
- Só pessoas autorizadas cadastram visitas e movem cards para etapas que pontuam.
- O banco aplica a visibilidade e impede gasto duplicado de pontos.
- Nome e foto no ranking dependem de autorização (LGPD).

Consumo (plano Pro: 100 mil usuários ativos por mês, 8 GB de banco, 250 GB de tráfego e 100 GB de arquivos, consulta em 26/11/2026). Estimativa: 980 corretores x 20 acessos x 1 MB = 19,6 GB por mês, cerca de 8% do tráfego. A cota é compartilhada: comprimir imagens e pré-calcular o ranking.

Dados novos: configurações, eventos, extrato, rankings, prêmios, resgates, conteúdo da LP, aceites e auditoria.

========================================
7. REQUISITOS TÉCNICOS [SUGESTÃO]
========================================
- Corretores e equipe compartilham o Supabase Auth: nenhuma permissão pode tratar "usuário logado" como equipe interna.
- Calcular a pontuação no banco ou no servidor, nunca na tela, usando o identificador da etapa e não o nome.
- Extrato em que cada lançamento é registrado sem sobrescrever, com bloqueio de duplicidade por card e etapa e identificação do período. Os saldos saem dele.
- Resgate em uma única operação: conferir saldo, baixar estoque e debitar pontos.
- LP em área separada do Orbit, lendo somente o conteúdo publicado.
- Projeto de testes separado e critérios de aceite por etapa.

========================================
8. ORDEM DE CONSTRUÇÃO [SUGESTÃO]
========================================
0. Menu Gamificação com telas vazias (etapa atual).
1. Estrutura de dados e permissões.
2. Login, ativação e inscrições.
3. Pontuação automática pelo kanban e extrato.
4. Campanhas, rankings, períodos de resgate e loja.
5. LP e administração da LP.
6. Avisos por e-mail, painel e auditoria.
Evolução futura: WhatsApp, QR Code, selos e bônus por sequência.

========================================
9. EM ABERTO (perguntar antes de implementar)
========================================
- Troca do corretor no card ou venda dividida entre corretores.
- Como identificar o mesmo cliente na regra de 30 dias.
- Se uma visita recusada pelo Matheus deve perder os pontos automaticamente. Hoje só sai por retirada manual.
- Se o bônus de campanha vale para o ranking, para a troca ou ambos.
- Resgate recusado depois do prazo, e como tratar os dois saldos entre o fim do acúmulo e a data limite.
- Confirmar os 980 corretores e como será o acesso de gerentes e donos.
- Conferir se CPF e e-mail estão preenchidos e sem repetição.
- Fotos, resumos e links do site de Rivage, Flow e Gênova.
- Catálogo final de prêmios, imagens reais e orçamento por período.
- Regulamento e tributação, com jurídico e contador (no Brasil, sorteios e concursos de propaganda exigem autorização prévia, Lei 5.768/71).
- Nome do programa.

========================================
DECISÕES REGISTRADAS (respostas de 28/11/2026)
========================================
- Menu: visível para administrador e master (isMaster). Sem módulo próprio na matriz de perfis por enquanto (entra na etapa 1, com mudança no banco).
- Formato: um item "Gamificação" no menu lateral; as 10 telas são abas dentro dele, como no Comercial.
- O menu interno não tem URL própria. A LP do corretor TERÁ URL própria, como a LP da Tabela de Vendas (/tabela/<slug>).
- A base de corretores e imobiliárias está no CVCRM e será lida por API. No banco do Orbit hoje, corretor e imobiliária são só texto livre.
- Prêmios: o cadastro exige a foto do prêmio, editável em Prêmios e resgates. Imagens geradas podem servir de provisórias quando o catálogo for construído (etapa 4).
