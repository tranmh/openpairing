import type { HelpContent } from "./content";
import { API_TOKENS_URL, MCP_SNIPPETS } from "./mcp-snippets";

// Machine-translated help content (pt); structure mirrors content.ts.
export const contentPt: HelpContent = {
  "pageTitle": "Ajuda",
  "pageSubtitle": "Bem-vindo ao OpenPairing — o sistema de gestão de torneios de xadrez. Aqui você encontrará uma visão geral de todos os recursos.",
  "tocTitle": "Índice",
  "playerSectionTitle": "Para jogadores, pais e treinadores",
  "arbiterSectionTitle": "Para árbitros e diretores de torneio",
  "adminSectionTitle": "Para Administradores",
  "developerSectionTitle": "Para desenvolvedores",
  "playerSection": [
    {
      "id": "public-tournament-view",
      "title": "Página pública do torneio",
      "icon": "🌐",
      "items": [
        {
          "title": "Classificação ao vivo e rankings",
          "content": "Cada torneio publicado tem sua própria página pública. Você pode visualizar as posições atuais com pontos e desempates a qualquer momento sem precisar fazer login."
        },
        {
          "title": "Emparelhamentos",
          "content": "A página de emparelhamentos mostra rodadas atuais e passadas — quem joga quem, números de tabuleiro e resultados."
        },
        {
          "title": "Tabela cruzada",
          "content": "A tabela cruzada exibe todos os resultados individuais entre os jogadores de relance. Especialmente útil para torneios todos contra todos."
        },
        {
          "title": "Lista de Jogadores",
          "content": "Uma lista completa de todos os jogadores registrados com suas classificações (Elo, DWZ) e afiliação ao clube."
        },
        {
          "title": "Eventos e torneios irmãos",
          "content": "Vários torneios podem ser agrupados em um evento (por exemplo, Open + U18 + Seniors no mesmo fim de semana, ou Standard + Blitz no mesmo festival). Visite /public/events/[slug] para o hub compartilhado com uma visão geral e links para cada subtorneio. Em cada página do torneio, uma barra de comprimidos acima da navegação lista os torneios irmãos — um clique alterna entre eles sem reabrir o hub.",
          "badges": [
            "Events",
            "Hub",
            "Sibling switcher"
          ]
        },
        {
          "title": "Notificações de novas rodadas",
          "content": "Na página pública do torneio, toque em “Receber notificações”, permita as notificações, busque seu nome (ou número inicial) e salve — sem conta, sem e-mail. Você pode escolher até 20 jogadores por torneio (por exemplo, como pai, mãe ou treinador), equipes em torneios por equipes, ou “Torneio inteiro”. Uma confirmação chega logo após salvar; se ela não chegar, seu dispositivo está bloqueando as notificações. Assim que o árbitro emparelhar uma rodada, você recebe uma notificação por jogador com tabuleiro, cor e adversário (ou “folga”); para equipes, o confronto e — assim que a escalação for informada — tabuleiro e cor. Se o árbitro alterar os emparelhamentos, uma notificação de “alterada” substitui a anterior, mas apenas para os jogadores afetados; se a rodada for excluída, a mensagem diz “retirados”. Em torneios todos contra todos, a primeira rodada chega imediatamente e cada rodada seguinte quando a rodada anterior tiver sido concluída. Resultados e classificações não são enviados; uma notificação com mais de 2 horas é descartada.",
          "badges": [
            "Push",
            "No account"
          ]
        },
        {
          "title": "Notificações: iPhone, interrupção, por dispositivo",
          "content": "No iPhone e no iPad (iOS 16.4 ou posterior), as notificações só funcionam para sites na Tela de Início: no Safari, toque em Compartilhar, escolha “Adicionar à Tela de Início”, abra o novo ícone e toque ali em “Receber notificações”. Para parar, abra “Receber notificações” novamente e remova nomes ou escolha “Parar todas as notificações”; você também pode bloquear as notificações no navegador. Tudo termina sozinho 14 dias após o fim do torneio. Sua seleção vale apenas para o dispositivo em que você a salvou — em um segundo celular, configure lá. Se o árbitro restaurar um backup do torneio, as seleções são perdidas e você precisa salvá-las novamente.",
          "badges": [
            "iPhone",
            "Per device"
          ]
        }
      ]
    },
    {
      "id": "kiosk-display",
      "title": "Quiosque na sala de jogos",
      "icon": "📺",
      "items": [
        {
          "title": "O que é o quiosque?",
          "content": "O quiosque é uma visualização em tela cheia sem elementos de navegação para televisões ou projectores no salão de jogos. Ele gira automaticamente através de emparelhamentos, posições, resultados mais recentes, tabela cruzada, chave KO e classificação por equipes — sem barra de navegação, sem banner de impressão. Abra /public/kiosk/<slug> diretamente, ou faça com que o árbitro use a página de configuração.",
          "badges": [
            "Full-screen",
            "Auto-rotate"
          ]
        },
        {
          "title": "Enviar um resultado do quiosque",
          "content": "Quando o árbitro habilitar a entrada de resultado (submit=1 na URL do quiosque), você pode tocar em seu nome, ver seu emparelhamento e relatar o resultado (Brancas / Empate / Pretas). A submissão aparece como 'Pendente' no painel de árbitros e é aprovada lá.",
          "badges": [
            "Tap-to-search",
            "Teams: no"
          ]
        },
        {
          "title": "Páginas externas",
          "content": "O quiosque também pode rodar páginas web externas (sites patrocinadores, horários, federações) entre as vistas do torneio via iframe. Alguns sites bloqueiam a incorporação de iframe — que se torna visível em tempo de execução."
        }
      ]
    },
    {
      "id": "online-registration",
      "title": "Inscrição online",
      "icon": "📝",
      "items": [
        {
          "title": "Autoinscrição",
          "content": "Se o diretor do torneio habilitou a inscrição online, você pode se inscrever diretamente através da página pública do torneio. Digite seu nome, clube e opcionalmente seu ID FIDE ou número de classificação nacional."
        },
        {
          "title": "Pesquisa de Jogadores DSB",
          "content": "Durante a inscrição, você pode procurar seu nome na base de dados da Federação de Xadrez Alemã. A sua classificação DWZ e os dados do clube são automaticamente preenchidos.",
          "badges": [
            "DSB"
          ]
        },
        {
          "title": "Estado da inscrição",
          "content": "Dependendo das configurações, sua inscrição será analisada e aprovado pelo diretor do torneio, ou aceito imediatamente."
        }
      ]
    },
    {
      "id": "player-portal",
      "title": "Portal do jogador e conta",
      "icon": "🔑",
      "items": [
        {
          "title": "Acesso por link mágico",
          "content": "Através do Portal do Jogador, você pode visualizar seus dados pessoais do torneio. O acesso é através de um link mágico enviado para o seu e-mail — nenhuma senha necessária."
        },
        {
          "title": "Visão Geral",
          "content": "No portal, você pode ver seus pares, resultados e posição atual. Mantenha-se atualizado durante todo o torneio."
        },
        {
          "title": "Conta de Jogador (PLAYER)",
          "content": "A inscrição em um torneio cria automaticamente uma conta PLAYER sem senha para você. Entre no /login com um link mágico para o seu e-mail — sem senha e sem passo de inscrição separado.",
          "badges": [
            "Passwordless"
          ]
        },
        {
          "title": "/me — Seu Painel",
          "content": "/me lista todos os torneios que você está registrado, com posições ao vivo e sua próxima dupla. Pais e treinadores com vários jogadores registrados recebem um layout multi-jogador que mostra uma carta por jogador.",
          "badges": [
            "Single",
            "Multi"
          ]
        },
        {
          "title": "Registre vários jogadores",
          "content": "Pais e treinadores podem registrar vários jogadores em um único fluxo. A relação (eu, criança, enfermaria) é capturada — para 'eu', o perfil público é autodenominado; para as crianças, a reivindicação de perfil é preservada para a criança fazer mais tarde.",
          "badges": [
            "Parents",
            "Trainers"
          ]
        },
        {
          "title": "Passar um filho para a sua própria conta",
          "content": "Uma vez que uma criança tem idade suficiente, o fluxo dividido move-os para fora da conta pai / treinador em sua própria conta JOGADOR. Todos os registros do jogador e a transferência do perfil público; um registro de auditoria registra o movimento.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "player-profile",
      "title": "Perfil público do jogador",
      "icon": "🪪",
      "items": [
        {
          "title": "Página de perfil /public/players/…",
          "content": "Cada jogador tem uma página de perfil público com um gráfico DWZ carreira, estatísticas ao longo da vida (win-rate por faixa de classificação, equilíbrio de cores, adversários de topo), ea lista completa de torneios que eles jogaram."
        },
        {
          "title": "Reivindicar um perfil",
          "content": "Um perfil não reclamado é uma página leve somente leitura com um botão 'Claim'. Você pode reivindicar por e-mail link ou direito no local usando um código walk-in emitido pelo árbitro.",
          "badges": [
            "Email-Claim",
            "Walk-In"
          ]
        },
        {
          "title": "Selos e conquistas",
          "content": "Os perfis coletam crachás per-tournament (por exemplo, herói de tabuleiro, caçador gigante, clube derby) e crachás cumulativos em todos os eventos."
        },
        {
          "title": "Reconhecimento de jogadores que retornam",
          "content": "Se você se registrar com um e-mail que o sistema já sabe, ele reconhece você como um jogador retornando e aparece seus dados existentes, além de um prompt de \"perfil de reclamação\"."
        }
      ]
    },
    {
      "id": "player-highlights",
      "title": "Destaques, lembretes e relatórios",
      "icon": "✨",
      "items": [
        {
          "title": "Destaques e cartões para compartilhar",
          "content": "Uma vez confirmados os resultados notáveis, o sistema cria destaques (gigante-slayer, raia de vitória, club derby, board hero) e cartões OG compartilháveis em 1200×630 (feed) e 1080×1920 (story).",
          "badges": [
            "Giant-Slayer",
            "Streak",
            "Club-Derby",
            "Board-Hero"
          ]
        },
        {
          "title": "E-mails de rodada publicada",
          "content": "Quando uma rodada é publicada, você recebe um e-mail com seu emparelhamento — número do tabuleiro, cor e informações do oponente entregues em sua caixa de entrada."
        },
        {
          "title": "Lembretes T-7 / T-1",
          "content": "Um cron envia lembretes uma semana e um dia antes do torneio para que ninguém se esqueça de aparecer.",
          "badges": [
            "Cron"
          ]
        },
        {
          "title": "Relatório de Conclusão do Torneio",
          "content": "Depois que o evento terminar, você receberá um relatório pessoal com seus resultados, pré-visualização da DWZ, colocação final e cada destaque que ganhou."
        },
        {
          "title": "Retirar-se ou pedir uma folga",
          "content": "Do portal você pode retirar-se ou pedir uma folga. Os pedidos vão directamente para o director do torneio.",
          "badges": [
            "Withdrawal",
            "Bye Request"
          ]
        },
        {
          "title": "Contestação de resultado",
          "content": "Se um resultado confirmado estiver errado, você pode contestá-lo do portal. O árbitro vê a disputa em seu painel e decide.",
          "badges": [
            "Dispute"
          ]
        }
      ]
    },
    {
      "id": "player-data-rights",
      "title": "Seus dados e direitos (RGPD)",
      "icon": "🔒",
      "items": [
        {
          "title": "Exportação de Dados",
          "content": "No portal, você pode baixar um arquivo JSON assinado contendo todos os seus dados armazenados — portabilidade de dados sob o RGPD Art. 20.",
          "badges": [
            "Art. 20"
          ]
        },
        {
          "title": "Exclusão com 7 dias de carência",
          "content": "Você pode solicitar exclusão. Após um período de carência de 7 dias, os dados são anonimizados e registros dependentes (registros, resultados) são em cascata corretamente — os resultados históricos do torneio permanecem estatisticamente intactos.",
          "badges": [
            "Anonymisation"
          ]
        }
      ]
    },
    {
      "id": "check-in-en",
      "title": "Check-in",
      "icon": "✅",
      "items": [
        {
          "title": "Check-in por código QR",
          "content": "Se o diretor do torneio habilitou o check-in, você pode fazer check-in no local através do código QR. Isso permite que os organizadores saibam quem está presente."
        }
      ]
    },
    {
      "id": "result-submission",
      "title": "Envio de resultados",
      "icon": "📊",
      "items": [
        {
          "title": "Enviar Resultados",
          "content": "Dependendo das configurações do torneio, você pode enviar seu resultado do jogo você mesmo após o jogo. Existem três modos:"
        },
        {
          "title": "Modo: aprovação do árbitro",
          "content": "Você envia o resultado e as revisões do árbitro e confirma-o. Até ser confirmado, permanece salvo como proposta.",
          "badges": [
            "Arbiter Approve"
          ]
        },
        {
          "title": "Modo: ambos confirmam",
          "content": "Ambos os jogadores devem confirmar o resultado. Se as submissões não corresponderem, uma disputa é criada para o árbitro resolver.",
          "badges": [
            "Both Confirm"
          ]
        },
        {
          "title": "Modo: Envio Direto",
          "content": "O resultado apresentado é imediatamente aceito – nenhuma confirmação adicional necessária.",
          "badges": [
            "Direct Submit"
          ]
        }
      ]
    },
    {
      "id": "standings-tiebreaks",
      "title": "Classificação e desempates",
      "icon": "🏆",
      "items": [
        {
          "title": "Como funciona o Ranking?",
          "content": "Os jogadores são primeiro classificados por pontos. Quando os jogadores estão empatados em pontos, os desempates determinam a classificação final."
        },
        {
          "title": "Buchholz",
          "content": "A pontuação Buchholz é a soma de pontos de todos os seus adversários. Quanto mais fortes forem os seus adversários, mais alto será o seu Buchholz. Buchholz Cortar 1 diminui a pontuação do adversário mais fraco.",
          "badges": [
            "Swiss"
          ]
        },
        {
          "title": "Sonneborn-Berger (SB)",
          "content": "A pontuação Sonneborn-Berger conta os pontos completos de adversários que você vencer, e metade dos pontos de adversários com quem você empatou. Especialmente comum em torneios todos contra todos.",
          "badges": [
            "Round Robin"
          ]
        },
        {
          "title": "Outros desempates",
          "content": "O OpenPairing suporta mais de 25 sistemas de desempate diferentes, incluindo pontuação progressiva, classificação de desempenho, FIDE Fine, sistema Koya, encontro direto e muitos mais."
        },
        {
          "title": "Visualização do DWZ (não oficial)",
          "content": "A coluna 'DWZ preview' mostra a nova classificação alemã estimada de cada jogador após cada rodada, com base em jogos concluídos. Ele implementa o DSB Wertungsordnung (Anhang 1.2: coeficiente de desenvolvimento com aceleração da juventude para menores de 20 jogadores e frenagem para jogadores abaixo de DWZ 1300 com resultados negativos). Excluem-se W.O. e folgas. A DWZ oficial é definida apenas pela avaliação DSB — esta pré-visualização não é vinculativa. Clique no nome de um jogador na classificação para ver o gráfico rodada a rodada.",
          "badges": [
            "DSB",
            "Preview"
          ]
        },
        {
          "title": "Rating atual vs. rating inicial",
          "content": "Em torneios longos (por exemplo, semestral campeonatos de clubes) DWZ ou Elo pode mudar entre rodadas. A classificação então mostra tanto a classificação congelada no início do torneio (usado para a ordenação inicial e os desempates) e o rating atual, lado a lado, quando eles divergem. Emparelhamentos e desempates compatíveis com a FIDE continuam usando a classificação inicial; somente o display segue o valor ao vivo.",
          "badges": [
            "Start",
            "Live"
          ]
        }
      ]
    },
    {
      "id": "reading-crosstable",
      "title": "Ler a Tabela Cruzada",
      "icon": "📋",
      "items": [
        {
          "title": "O que mostra a tabela cruzada?",
          "content": "A tabela cruzada mostra todos os resultados entre os jogadores em uma matriz. Cada célula contém o resultado contra o respectivo oponente (1 = vitória, 1⁄2 = empate, 0 = perda). É a visão geral central, especialmente em torneios todos contra todos."
        }
      ]
    },
    {
      "id": "multi-stage-tournaments",
      "title": "Torneios em várias fases",
      "icon": "🔗",
      "items": [
        {
          "title": "Qualificatória e final em um torneio",
          "content": "Alguns torneios acontecem em várias etapas: primeiro uma eliminatória (grupos suíços ou todos contra todos), depois uma fase final como eliminatória ou chave de colocação. Continua sendo um torneio único com um único endereço público — você nunca precisa alternar entre duas páginas de torneio.",
          "badges": [
            "1 tournament",
            "several stages"
          ]
        },
        {
          "title": "Abas das fases",
          "content": "Uma aba listando cada fase fica acima da classificação, dos emparelhamentos e da tabela cruzada. Cada etapa possui sua própria tabela; os números das rodadas ocorrem continuamente durante todo o torneio. A troca de fases mantém a visualização atual e o filtro de categoria e apenas redefine a seleção da rodada. Uma fase eliminatória não tem tabela cruzada – em vez disso, mostra a chave."
        },
        {
          "title": "Classificação final de todas as fases",
          "content": "Concluída a última etapa, aparece a aba ‘Classificação final’. Ele mescla todas as etapas em uma tabela final: quem conseguiu mais finaliza à frente de todos os eliminados anteriormente, e dentro de uma etapa a posição decide. Antes disso, uma nota explica que a classificação final só é acertada após a última etapa.",
          "badges": [
            "Final ranking"
          ]
        },
        {
          "title": "Desempate e rodada de classificação",
          "content": "Se os participantes estiverem empatados em pontos e em cada desempate no corte de qualificação, o árbitro pode inserir um playoff – uma fase curta própria que decide apenas as vagas disputadas; está marcado como um playoff na barra de guias. Numa rodada de colocação ninguém é eliminado: o jogo continua após uma derrota até que todas as vagas tenham sido eliminadas.",
          "badges": [
            "Playoff",
            "Placement round"
          ]
        }
      ]
    },
    {
      "id": "player-rankings",
      "title": "Rankings e estatísticas de jogadores",
      "icon": "🧮",
      "items": [
        {
          "title": "Rankings de DWZ e Elo",
          "content": "/public/players/rankings oferece listas de classificação construídas a partir de listas alemãs importadas DWZ e FIDE, filtráveis por tipo de classificação, federação, estado, cidade, clube, faixa etária e sexo. Existem páginas de destino prontas para a Alemanha, cada estado federal, mulheres, U8 a U25, idosos 50+/65+ e Elo padrão/rápido/blitz. Os jogadores inativos ficam ocultos por padrão; os primeiros 10.000 lugares são acessíveis (50 por página).",
          "badges": [
            "DWZ",
            "Elo",
            "Filters"
          ]
        },
        {
          "title": "Localizador de talentos",
          "content": "O localizador de talentos lista os jovens jogadores com o maior ganho no percentil do ano de nascimento ao longo de 1, 3, 6 ou 12 meses – as curvas ascendentes se destacam antes da classificação absoluta. Jogadores sem histórico de classificação suficiente simplesmente não aparecem."
        },
        {
          "title": "Rating ajustado por idade (índice de talentos)",
          "content": "A classificação ajustada por idade é a classificação de um jogador menos a classificação mediana de todos os nascidos no mesmo ano: positivo significa mais forte do que um jogador típico dessa idade. A lista é classificada por percentil de idade para que os juniores fortes não sejam enterrados sob os adultos mais fortes. Os anos de nascimento com menos de 30 jogadores classificados são deixados de fora.",
          "badges": [
            "Cohort median"
          ]
        },
        {
          "title": "Mapa percentil",
          "content": "O mapa de percentis mostra, para cada ano de nascimento, a classificação nos percentis 5, 10, 25, 50, 75, 90 e 95 — 'quão bom é bom na minha idade?'. Descreve os jogadores que existem hoje e não é explicitamente uma previsão de como uma classificação se desenvolve com a idade."
        },
        {
          "title": "Jogadores subavaliados",
          "content": "Esta lista compara o desempenho do torneio nesta plataforma com o DWZ publicado: classificação de desempenho (classificação média do oponente + 400 × (vitórias - derrotas) / jogos) menos DWZ, ao longo de uma janela contínua de 12 meses, apenas controle de tempo padrão, pelo menos 10 partidas válidas para rating. Desistências, despedidas e oponentes sem classificação não contam.",
          "badges": [
            "Perf gap",
            "min. 10 games"
          ]
        },
        {
          "title": "Registros de marcos",
          "content": "Os painéis 'mais jovens a atingir 1200/1400/1600/1800/2000/2200' mostram quem cruzou o limite de classificação mais cedo. A captura só começou em julho de 2026, então os tabuleiros vão sendo preenchidos com o tempo; as idades são derivadas do ano de nascimento (as fontes não contêm data de nascimento) e qualquer pessoa que já esteja acima do limite quando a captura começou fica oculta por padrão.",
          "badges": [
            "since July 2026"
          ]
        },
        {
          "title": "De onde vêm os números",
          "content": "Cada lista é derivada das listas de classificação DWZ e FIDE importadas e é recalculada após cada importação de lista – DWZ diariamente sempre que o portal de classificação fornece dados alterados, FIDE mensalmente. Esta é uma apresentação não oficial; as publicações da Federação Alemã de Xadrez e da FIDE permanecem válidas. Percentis, valores ajustados por idade e comparações de marcos precisam de pelo menos 30 jogadores por ano de nascimento, caso contrário o campo permanecerá vazio. A região e o clube vêm da chave do clube DWZ, portanto, os jogadores exclusivos da FIDE não carregam nenhuma região."
        }
      ]
    },
    {
      "id": "clubs-and-overall-stats",
      "title": "Clubes e estatísticas gerais",
      "icon": "🏛️",
      "items": [
        {
          "title": "Diretório de clubes",
          "content": "/public/clubs permite pesquisar clubes por nome, código postal ou cidade e classificar por contagem de membros, DWZ médio, Elo médio ou nome. Cada página do clube mostra a contagem de membros, médias e classificações principais de DWZ/Elo, um mapa de localização e a lista de membros."
        },
        {
          "title": "Índice de formação de jovens",
          "content": "O índice de desenvolvimento juvenil classifica os clubes pelo progresso júnior em vez da força do conselho superior: ganho percentual médio de membros Sub-25 ao longo de 12 meses, número de funcionários Sub-25, número de juniores entre os 10% melhores e a pontuação mediana ajustada por idade. Apenas clubes com membros Sub-25 ativos suficientes são listados; os números vêm da lista DWZ.",
          "badges": [
            "U25",
            "DWZ"
          ]
        },
        {
          "title": "Página de estatísticas",
          "content": "/public/stats resume cada lista de classificação importada: número de clubes, jogadores com classificação DWZ e Elo, dois histogramas de distribuição de classificação e os melhores clubes por DWZ médio e Elo médio."
        },
        {
          "title": "Exportar e imprimir",
          "content": "Cada uma dessas listas pode ser exportada como JSON e tem sua própria visualização de impressão – útil para relatórios de clubes e solicitações de financiamento para jovens.",
          "badges": [
            "JSON",
            "Print"
          ]
        }
      ]
    },
    {
      "id": "more-features",
      "title": "Mais recursos para os jogadores",
      "icon": "✨",
      "items": [
        {
          "title": "Torneios eliminatórios",
          "content": "Os torneios eliminatórios são exibidos como uma chave. Perca uma partida e você está fora (ou cair no lado perdedor em dupla eliminação). Os cabeças de chave são tipicamente definidos pelo rating. Alguns eventos também incluem uma disputa do 3º lugar.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "Torneios WAM",
          "content": "WAM (Viennese Equalizing Mode) divide os jogadores em grupos que jogam todos contra todos. Cada grupo tem sua própria tabela de classificação. Alguns eventos da WAM seguem com uma fase eliminatória entre os vencedores dos grupos.",
          "badges": [
            "WAM"
          ]
        },
        {
          "title": "Inscrição apenas por convite",
          "content": "Alguns torneios são marcados como apenas convites. A inscrição então funciona apenas através de um link de convite que o organizador envia pessoalmente. O torneio ainda é publicamente visível, mas você não pode se inscrever sem o token.",
          "badges": [
            "Invite-Only"
          ]
        },
        {
          "title": "Instalar o app e acesso offline",
          "content": "OpenPairing é um PWA: você pode instalá-lo como um aplicativo do seu navegador (ícone na barra de endereço no desktop, 'Adicionar à Tela Inicial' no celular). Páginas públicas de torneios — classificação, emparelhamentos, tabela cruzada, lista de jogadores — permaneçam legíveis off-line uma vez carregados.",
          "badges": [
            "PWA",
            "Offline"
          ]
        },
        {
          "title": "Link mágico expirado",
          "content": "Os links mágicos do Portal do Jogador têm uma validade limitada. Se o seu link não funcionar mais, basta solicitar um novo do portal — ele é enviado imediatamente por e-mail."
        },
        {
          "title": "Adequado para celular e impressão",
          "content": "As páginas públicas de torneios são otimizadas para smartphones e enviam uma folha de estilo de impressão dedicada, de modo que a classificação e os emparelhamentos saem claramente no papel no local."
        },
        {
          "title": "Partilhar em vez de Imprimir",
          "content": "Uma janela de confirmação 'Save-Paper' aparece antes de cada impressão, aparecendo o URL ao vivo, um botão de cópia e um código QR: os espectadores verificam-no em seu telefone e veem a classificação, os emparelhamentos e a tabela cruzada ao vivo — nenhum papel necessário. Print ainda está a um clique de distância, se você realmente precisar. Cada página impressa também carrega um banner discreto 'Live:...' com o URL.",
          "badges": [
            "Save paper",
            "Confirm dialog"
          ]
        },
        {
          "title": "Página inicial com pesquisa e filtros",
          "content": "A landing page pública apresenta um realce ao vivo, quatro peças de estatísticas, pesquisa debotada e filtros (formato, status, classificação) com o estado sincronizado com URL. A barra lateral carrega um feed de atividade, leaderboards cross-tournament e um widget de assinatura iCal/RSS.",
          "badges": [
            "Search",
            "Filter",
            "iCal",
            "RSS"
          ]
        },
        {
          "title": "Salvar torneios",
          "content": "Toque no □ em qualquer carta para salvar torneios anonimamente em um cookie (op2 saved, max 50 IDs). Uma linha 'Saved' na landing page traz de volta."
        },
        {
          "title": "Alternar modo (público ↔ edição)",
          "content": "Quando você entra, um botão Eye/Wrench é sempre visível — ele alterna entre a vista pública e a página de edição do torneio atual. Páginas públicas de torneios também mostram uma pílula 'Editar' para proprietários e administradores.",
          "badges": [
            "Eye",
            "Wrench"
          ]
        },
        {
          "title": "Impressum e privacidade",
          "content": "Os avisos legais estão em /impressum e /datenschutz (páginas regulatórias alemãs). Ambos são acessíveis sem fazer login."
        }
      ]
    }
  ],
  "arbiterSection": [
    {
      "id": "tournament-creation",
      "title": "Criação do Torneio",
      "icon": "🏗️",
      "items": [
        {
          "title": "Formatos do Torneio",
          "content": "O OpenPairing suporta sete formatos: sistema suíço, todos contra todos, sistema suíço por equipes (Swiss Team), todos contra todos por equipes (RR Team), WAM (modo de equalização vienense), eliminatório e eliminatório por equipes. Cada formato tem suas próprias regras de emparelhamento e pontuação.",
          "badges": [
            "Swiss",
            "Round Robin",
            "Swiss Team",
            "RR Team",
            "WAM",
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "Ritmos de jogo",
          "content": "Escolha entre Standard, Rapid e Blitz. O controle de tempo afeta quais listas de classificação e cálculos Elo se aplicam.",
          "badges": [
            "Standard",
            "Rapid",
            "Blitz"
          ]
        },
        {
          "title": "Configuração Básica",
          "content": "Defina o número de rodadas, local, datas, organizador, árbitro principal, e diretor de torneios. Você também pode especificar se o torneio tem classificação FIDE e/ou classificação nacional."
        },
        {
          "title": "Slug Público",
          "content": "Atribuir uma lesma amigável (por exemplo, 'club-championship-2026') para o URL do torneio público."
        }
      ]
    },
    {
      "id": "events",
      "title": "Eventos",
      "icon": "📅",
      "items": [
        {
          "title": "O que é um evento?",
          "content": "Um evento agrupa vários torneios sob um guarda-chuva (por exemplo, Open + U18 + Seniors no mesmo fim de semana, ou Standard + Blitz no mesmo festival). A relação é opt-in - torneios autônomos sem um evento se comportar exatamente como antes.",
          "badges": [
            "0..1:N",
            "Opt-in"
          ]
        },
        {
          "title": "Hub de eventos públicos",
          "content": "Cada evento tem sua própria página pública em /public/events/[slug] com uma visão geral, datas chave e uma lista de todos os subtorneios. Jogadores e espectadores chegam a um só lugar e seguem de lá para o sub-turno direito."
        },
        {
          "title": "Breadcrumb & Sister-Pill Bar",
          "content": "Quando um torneio pertence a um evento, uma migalha de pão com o nome do evento e uma barra de pílula com os torneios irmãos aparece acima da navegação de tabulação — troca rápida entre sub-torneios sem reabrir o hub.",
          "badges": [
            "Breadcrumb",
            "Pill switcher"
          ]
        },
        {
          "title": "Proteção entre proprietários",
          "content": "Criar ou anexar um torneio a um evento verifica que você também é dono do evento. Um único auxiliar testado (assertEventAttachable) cobre todos os caminhos — POST/PUT em /api/tournaments e o PUT/api/tournaments/[id]/event focado — então um árbitro não pode reivindicar o evento de outro árbitro anexando-o.",
          "badges": [
            "Owner check"
          ]
        }
      ]
    },
    {
      "id": "player-management",
      "title": "Gerenciamento de Jogadores",
      "icon": "👥",
      "items": [
        {
          "title": "Adicionando Jogadores",
          "content": "Adicione jogadores individualmente com nome, classificação, clube, ID FIDE, e outros campos. Ou use a importação em massa para adicionar muitos jogadores ao mesmo tempo."
        },
        {
          "title": "Pesquisa de Jogadores",
          "content": "Procure na base de dados DSB e listas de classificação importadas (FIDE ou nacional) para adicionar jogadores com classificações DWZ/Elo corretas. Por padrão, a pesquisa corresponde desde o início do nome. Prefixo com * para procurar em qualquer lugar dentro do nome.",
          "badges": [
            "DSB",
            "FIDE"
          ]
        },
        {
          "title": "Ordenação e numeração",
          "content": "Os jogadores podem ser reordenados e renumerados por vários critérios (por exemplo, por classificação, nome ou ordenação inicial). O modo de ordenação de exibição é configurável: classificação nacional, classificação internacional, tanto, quanto máximo.",
          "badges": [
            "Resort",
            "Renumber"
          ]
        },
        {
          "title": "Importação em massa",
          "content": "Importar listas de jogadores de arquivos de texto ou CSV. O mapeamento das colunas é flexível.",
          "badges": [
            "Bulk Import"
          ]
        }
      ]
    },
    {
      "id": "rating-lists",
      "title": "Listas de rating",
      "icon": "📊",
      "items": [
        {
          "title": "Listas FIDE",
          "content": "Importar listas oficiais de classificação FIDE para Standard, Rapid e Blitz. As listas são armazenadas no sistema e usadas para busca de jogadores e atribuição de classificação.",
          "badges": [
            "FIDE Standard",
            "FIDE Rapid",
            "FIDE Blitz"
          ]
        },
        {
          "title": "Listas Nacionais",
          "content": "Importar listas de notação nacionais (por exemplo, DWZ). Estes também são usados para busca de jogadores e atribuição de classificação.",
          "badges": [
            "National"
          ]
        }
      ]
    },
    {
      "id": "mid-tournament-ratings",
      "title": "Manutenção de ratings durante o torneio",
      "icon": "🪜",
      "items": [
        {
          "title": "Rating inicial congelado (DWZ do torneio)",
          "content": "Quando a rodada 1 é gerada, o sistema instantâneos DWZ atual de cada jogador e Elo em classificaçãoNationalAtStart / ratingInternationalAtStart. Emparelhamentos, desempates compatíveis com a FIDE, e a avaliação do torneio DSB ler apenas este instantâneo depois — uma atualização posterior lista de classificação, portanto, não pode alterar retroactivamente emparelhamentos ou classificação final.",
          "badges": [
            "atStart",
            "Frozen"
          ]
        },
        {
          "title": "Atualizar a lista de rating durante o torneio",
          "content": "Campeonatos de meio ano clube costumava bater um 409 bloqueio uma vez que a primeira rodada tinha começado. Esse bloco desapareceu — você pode atualizar a lista DWZ / Elo no meio do tournament. Apenas mudanças de classificações ao vivo; atStart permanece intocada, e cada atualização é gravada como um TournamentAuditEvent (RATING UPDAted VIA LIST).",
          "badges": [
            "DWZ Sync",
            "Audit"
          ]
        },
        {
          "title": "Edição manual do jogador",
          "content": "Edições diretas através da janela Editar Jogador também funcionam no meio do torneio: as avaliações nacionais e internacionais são editáveis, o atStart está preservado. Um banner de informações dentro do diálogo sinaliza isso explicitamente. Cada mudança manual é registrada como RATING_UPDATED_MANUALLY.",
          "badges": [
            "Audit"
          ]
        },
        {
          "title": "Colunas duplas e aviso de ordenação",
          "content": "A tabela do jogador mostra duas colunas — Início e Corrente — com um indicador delta. A classificação por classificação atual exibe um aviso de chip de âmbar de que esta ordem de ordenação não está conforme com o FIDE. Na classificação, a classificação atual aparece em linha ao lado do valor congelado assim que divergem.",
          "badges": [
            "Dual display",
            "Warning chip"
          ]
        },
        {
          "title": "Regenerar o ranking inicial — zona de perigo",
          "content": "Antes da rodada 1 /jogadores/resort funciona sem fricção. Com o torneio em andamento, a ação requer agora uma confirmação de slug (digite o públicoSlug) — uma barreira intencional, porque reordenar pode perturbar indiretamente a distribuição de tabuleiro e cores das rodadas já jogadas. Para os formatos com calendário fixo (todos contra todos, RR Team, WAM, eliminatório, eliminatório por equipes) o sistema rejeita a ação diretamente com 409 — um ajudante de segurança de falhas incorporado (lib/resort-policy) padrão novos tipos de torneios para BLOCKED, para que um caso esquecido nunca possa corromper silenciosamente uma chave.",
          "badges": [
            "Slug confirm",
            "Fail-safe",
            "Audit"
          ]
        }
      ]
    },
    {
      "id": "pairing-engines",
      "title": "Motores de emparelhamento",
      "icon": "🔀",
      "items": [
        {
          "title": "bbpPairings",
          "content": "O motor de emparelhamento padrão. Aplica o sistema oficial FIDE Holandês (FIDE Handbook C.04). Funciona como um binário externo e é controlado através de arquivos TRF. Recomendado para todos os torneios com classificação FIDE.",
          "badges": [
            "FIDE Dutch",
            "Default"
          ]
        },
        {
          "title": "JaVaFo",
          "content": "Motor de emparelhamento alternativo. Pode ser usado como recurso se o bbpPairings não estiver disponível.",
          "badges": [
            "Alternative"
          ]
        }
      ]
    },
    {
      "id": "tiebreak-systems",
      "title": "Sistemas de desempate",
      "icon": "⚖️",
      "items": [
        {
          "title": "Configuração",
          "content": "Em 'Desempates' na configuração do torneio, você pode definir os critérios de desempate em sua ordem preferida. A ordem determina a prioridade quando os jogadores estão empatados em pontos."
        },
        {
          "title": "Desempates individuais (25+)",
          "content": "Pontos, Buchholz, Buchholz Cut 1, Sonneborn-Berger, Pontuação Progressiva, FIDE Fine, Encontro Direto, Pontos de Match, Soma de Classificação de Oponentes, Classificação Média de Oponentes, Desempenho, Pontos Playoff, Pontos de Jogo + Qualificação, A maioria dos Jogos como Preto, Maior Número de Vitórias, Sistema Koya, Entrada Manual, Sistema Arranz, Jogos Descendo, Desempenho de Avaliação Recursiva, Desempenho Recursivo Médio, Desempenho de Avaliação Sem 2, Soma Variável Buchholz, Resultados no mesmo Grupo de Ponto."
        },
        {
          "title": "Desempates por equipes",
          "content": "Para torneios em equipe: Team Match Points, Team Game Points, Team Buchholz, Team Sonneborn-Berger, Team Direct Encounter.",
          "badges": [
            "Team"
          ]
        }
      ]
    },
    {
      "id": "round-management",
      "title": "Gestão de rodadas",
      "icon": "🔄",
      "items": [
        {
          "title": "Criar rodadas e gerar emparelhamentos",
          "content": "Crie novas rodadas e deixe o motor de emparelhamento gerar emparelhamentos automaticamente. O motor considera pontos, alocação de cores e requisitos de regras."
        },
        {
          "title": "Entrada de Resultados",
          "content": "Digite resultados diretamente na página de emparelhamentos: vitórias brancas, vitórias pretas, empate, W.O. (brancas ou pretas), folga (1, ½ ou 0 pontos), duplo W.O., ou não jogado."
        },
        {
          "title": "Concluir e reabrir rodadas",
          "content": "Complete uma rodada para desbloquear a próxima rodada para emparelhamento. Se necessário, você pode reabrir uma rodada completa para corrigir os resultados."
        },
        {
          "title": "Regenerar emparelhamentos",
          "content": "Se um emparelhamento estiver incorreto, pode ser completamente regenerado. Aviso: quaisquer resultados inseridos serão perdidos."
        },
        {
          "title": "Emparelhar automaticamente os jogadores restantes",
          "content": "Sistema suíço: emparelhe primeiro alguns tabuleiros manualmente no editor (p. ex. numa rodada criada com 'Emparelhar manualmente') e depois clique em 'Emparelhar o resto automaticamente'. Cada tabuleiro completo é mantido; o motor emparelha todos os outros jogadores com as regras habituais (pares proibidos, proteção de clube, aceleração). As folgas pedidas são respeitadas e um jogador ímpar recebe a folga. As alterações não guardadas são guardadas primeiro."
        },
        {
          "title": "Exclusões da rodada",
          "content": "Os jogadores individuais podem ser excluídos de rodadas específicas (por exemplo, devido à ausência). Eles receberão uma folga ou simplesmente não serão emparelhados.",
          "badges": [
            "Exclusions"
          ]
        },
        {
          "title": "Calendário de rodadas",
          "content": "Marque a data e hora de cada rodada. A programação é exibida na página pública do torneio e na visão geral do torneio.",
          "badges": [
            "Schedule"
          ]
        }
      ]
    },
    {
      "id": "result-entry-modes",
      "title": "Modos de entrada de resultados",
      "icon": "📝",
      "items": [
        {
          "title": "Aprovação do árbitro",
          "content": "Os jogadores enviam resultados, as avaliações do árbitro e confirma-los. O modo mais seguro para torneios oficiais.",
          "badges": [
            "Recommended"
          ]
        },
        {
          "title": "Ambos confirmam",
          "content": "Ambos os jogadores devem confirmar o resultado. Se submissões em conflito, uma disputa é criada para o árbitro resolver."
        },
        {
          "title": "Submissão Direta",
          "content": "O resultado apresentado é imediatamente aceito. Adequado para torneios casuais ou eventos internos do clube."
        },
        {
          "title": "Gestão dos envios",
          "content": "Em 'Result Submissions', você pode ver todos os resultados apresentados, confirmações e disputas. As disputas podem ser resolvidas diretamente pelo árbitro."
        }
      ]
    },
    {
      "id": "team-tournaments",
      "title": "Torneios de Equipe",
      "icon": "🏅",
      "items": [
        {
          "title": "Gestão de equipes",
          "content": "Crie equipes e atribua jogadores. A ordem de tabuleiro determina qual jogador joga em qual tabuleiro.",
          "badges": [
            "Swiss Team",
            "RR Team"
          ]
        },
        {
          "title": "Emparelhamentos por tabuleiro",
          "content": "Nas partidas de equipe, os tabuleiros dentro de cada confronto de equipes são automaticamente atribuídas. Os resultados são registrados tanto por tabuleiro quanto como resultado em equipe (pontos de tabuleiro e pontos de match)."
        },
        {
          "title": "Pontuação da Equipe",
          "content": "As posições das equipes podem ser classificadas por pontos de match (2/1/0 ou 3/1/0) e pontos de tabuleiro. Desempates próprios para equipes (Buchholz, Sonneborn-Berger, Direct Encounter) estão disponíveis."
        }
      ]
    },
    {
      "id": "categories-prizes",
      "title": "Categorias e prémios",
      "icon": "🎖️",
      "items": [
        {
          "title": "Categorias de idade (Juventude)",
          "content": "Crie categorias de idade para classificações de jovens (por exemplo, U8, U10, U12). Os jogadores são automaticamente atribuídos com base em seu ano de nascimento.",
          "badges": [
            "AGE"
          ]
        },
        {
          "title": "Categorias etárias (seniores)",
          "content": "Para as classificações superiores (por exemplo, O50, O65), você pode configurar categorias de idade mínima.",
          "badges": [
            "AGE_MIN"
          ]
        },
        {
          "title": "Categorias de rating",
          "content": "Agrupe os jogadores por intervalos de rating (por exemplo, U1400, U1800) para classificações separadas por categoria.",
          "badges": [
            "RATING"
          ]
        },
        {
          "title": "Categorias por ano escolar",
          "content": "Em torneios escolares, agrupe os jogadores por ano escolar (por exemplo, 1.º–4.º ou 5.º–7.º ano): uma categoria de ano abrange um intervalo do ano mais baixo ao mais alto (até 13). Os jogadores são atribuídos pelo ano registado para eles (por exemplo, 5, 5a, Kl. 5 ou um intervalo como 3/4); um jogador sem ano reconhecível não pertence a nenhuma categoria de ano.",
          "badges": [
            "GRADE"
          ]
        },
        {
          "title": "Configuração de prémios",
          "content": "Defina prémios por lugar da classificação geral — o valor e como os jogadores empatados no mesmo lugar o dividem; a lista de prémios atribui-os (um torneio de eliminatórias segundo a sua chave, um torneio de várias fases segundo a classificação final). Prêmios por categoria: em «Prêmios por categoria» cada categoria (aba Categorias) recebe o seu 1º, 2º, … prêmio; ele vai para os melhores da categoria na mesma classificação e não é dividido (decidem os desempates). «Prêmios não cumulativos» (padrão): um jogador recebe apenas um prêmio, o maior, o prêmio por colocação em valores iguais; o outro prêmio passa ao próximo jogador. «Em unidades inteiras» arredonda os prêmios divididos para baixo e dá as unidades restantes, uma a uma, aos jogadores mais bem classificados. Torneios por equipes não atribuem prêmios por categoria."
        }
      ]
    },
    {
      "id": "registration-management",
      "title": "Gestão de inscrições",
      "icon": "📋",
      "items": [
        {
          "title": "Gerenciar inscrições online",
          "content": "Em 'Inscrições', você pode ver todas as inscrições online recebidas. Você pode aprová-los ou rejeitá-los individualmente ou a granel.",
          "badges": [
            "Approve",
            "Reject",
            "Bulk"
          ]
        },
        {
          "title": "Ativar/desativar inscrições",
          "content": "Na configuração do torneio, você pode ativar e desativar a inscrição online. Uma vez habilitado, o link de inscrição aparece na página pública do torneio."
        }
      ]
    },
    {
      "id": "publishing",
      "title": "Publicação",
      "icon": "🌐",
      "items": [
        {
          "title": "Publicar um Torneio",
          "content": "Use a opção Publicar para tornar seu torneio publicamente visível. Contanto que um torneio não seja publicado, ele só é visível para usuários logados com acesso."
        },
        {
          "title": "Slug Público",
          "content": "Atribuir um slug legível para uma URL limpa (por exemplo, /public/tournaments/club-championship-2026). Sem uma bala, a identificação interna é usada."
        },
        {
          "title": "O que se torna público?",
          "content": "Classificação, emparelhamentos, tabela cruzada, lista de jogadores e calendário das rodadas. Opcionalmente também a inscrição online e o portal do jogador."
        },
        {
          "title": "Notificações push para jogadores",
          "content": "Jogadores, pais e treinadores podem usar “Receber notificações” na página pública do torneio para serem avisados quando uma rodada for emparelhada. Você não precisa fazer nada: não há etapa de publicação, as notificações são enviadas segundos após a rodada ser salva. A prévia dos emparelhamentos não envia nada; torneios não publicados e cópias de teste nunca enviam nada. Quando você altera emparelhamentos, apenas os jogadores afetados recebem uma notificação de “alterada”; quando você exclui uma rodada, seus jogadores recebem “retirados”. Você não vê quem segue — as inscrições são anônimas. Depois que um backup é restaurado, todos precisam se inscrever novamente. O botão só aparece se o operador do site tiver configurado o push."
        }
      ]
    },
    {
      "id": "reports-exports",
      "title": "Relatórios e exportações",
      "icon": "🖨️",
      "items": [
        {
          "title": "Tabela cruzada",
          "content": "Gere tabelas cruzadas prontas para impressão com todos os resultados. Ideal para postagem no local e para sites de clubes."
        },
        {
          "title": "Estatísticas",
          "content": "Estatísticas de torneios com uma visão geral da distribuição de resultados, desenvolvimento de classificações e outras métricas."
        },
        {
          "title": "Layouts de relatório personalizados",
          "content": "Crie e salve layouts personalizados de colunas para relatórios. Escolha quais colunas (nome, clube, rating, pontos, desempates, etc.) aparecem em que ordem.",
          "badges": [
            "Custom Layouts"
          ]
        },
        {
          "title": "Exportar Excel",
          "content": "Exportar listas de jogadores, posições e resultados como um arquivo Excel."
        }
      ]
    },
    {
      "id": "kiosk-setup",
      "title": "Configuração do quiosque (tela da sala)",
      "icon": "📺",
      "items": [
        {
          "title": "Página de configuração",
          "content": "Em /public/kiosk/<slug>/setup há um formulário público que constrói o URL do quiosque: caixas de seleção para views (pares, tabelas, resultados mais recentes, tabela cruzada, chave KO, classificação por equipes), giro on/off, intervalo (5–600 s), título personalizado e URLs externas para incorporar. 'Launch kiosk' abre o URL em uma nova aba que você pode executar em tela cheia.",
          "badges": [
            "Setup",
            "Stateless"
          ]
        },
        {
          "title": "Parâmetros de URL",
          "content": "A configuração fica inteiramente nos parâmetros de consulta — não é necessária nenhuma linha na base de dados. Exemplo: /public/kiosk/<slug>?views=pairings,standings,latest&rotate=1&interval=30&submit=1. Você pode salvar uma URL por TV (por exemplo, Sala A: emparelhamentos + classificação; Sala B: quadro KO + iframe do patrocinador).",
          "badges": [
            "Query params"
          ]
        },
        {
          "title": "Entrada de resultados pelos jogadores (submit=1)",
          "content": "Para torneios individuais, `submit=1` permite uma janela de toque em pesquisa. Os jogadores tocam no seu nome, veem o seu emparelhamento e reportam o resultado. A submissão vai para /tournaments/<id>/results com um emblema 'Kiosk', aguardando sua aprovação. Os torneios por equipes ficam apenas para leitura no quiosque.",
          "badges": [
            "Tap-to-submit",
            "Pending"
          ]
        },
        {
          "title": "Incorporar páginas externas",
          "content": "Você pode girar páginas da web arbitrárias entre as vistas do torneio (páginas do patrocinador, horários, federações). Eles são incorporados como iframes — alguns sites bloqueiam isso via X-Frame-Options/CSP, que se manifesta visivelmente em tempo de execução."
        },
        {
          "title": "Atualizar",
          "content": "O quiosque pesquisa dados a cada 'intervalo' segundos no fundo. Novos pares e resultados aparecem automaticamente sem uma atualização manual."
        }
      ]
    },
    {
      "id": "dwz-trf-export",
      "title": "Exportação DWZ, TRF e SWT",
      "icon": "📤",
      "items": [
        {
          "title": "Exportação de DWZ (XML Wertungsportal)",
          "content": "Exporte o torneio como um arquivo de torneio DWZ (esquema DSB_DWZ_TournamentReport 2.5) para reportar ao Wertungsportal da Federação Alemã de Xadrez (DSB). O arquivo contém todos os dados dos jogadores e as partidas no formato oficial e está disponível para todos os tipos de torneio.",
          "badges": [
            "DSB",
            "Wertungsportal"
          ]
        },
        {
          "title": "Exportação TRF",
          "content": "Exportar em formato TRF (Tournament Report File) para cálculo da notação FIDE. O formato padrão para torneios internacionais.",
          "badges": [
            "FIDE",
            "TRF"
          ]
        },
        {
          "title": "Exportação SWT (SwissChess, experimental)",
          "content": "Exporte o torneio como um arquivo SwissChess .SWT para continuá-lo no SwissChess ou enviá-lo de lá: torneios individuais e por equipes em sistema suíço e todos contra todos; um WAM é baixado como ZIP com um arquivo .SWT por grupo, e um torneio com várias fases oferece um arquivo por fase suíça ou todos contra todos. Torneios eliminatórios não são exportados. A exportação é experimental: até agora só foi verificada importando-a de volta, ainda não no próprio SwissChess. Antes do download, uma janela mostra o que foi encurtado ou omitido — abra o arquivo no SwissChess e verifique as listas, a tabela cruzada e os resultados antes de confiar nele.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        }
      ]
    },
    {
      "id": "backup-utilities",
      "title": "Backup e utilitários",
      "icon": "🛠️",
      "items": [
        {
          "title": "Backup do Torneio",
          "content": "Crie um backup completo do seu torneio como um arquivo. Contém todos os jogadores, rodadas, emparelhamentos e resultados."
        },
        {
          "title": "Duplicar torneio",
          "content": "Crie uma cópia de um torneio existente com todas as configurações e jogadores, mas sem rodadas. Ideal para torneios recorrentes. Uma cópia de teste também pode levar as rodadas e os resultados, para experimentar algo sem tocar no original."
        },
        {
          "title": "Converter o formato do torneio",
          "content": "Converta um torneio noutro formato da mesma família — individual ou por equipes (por exemplo, suíço → todos contra todos). Antes da rodada 1, todo o torneio é convertido. Depois de rodadas jogadas, estas mantêm-se e a rodada seguinte é emparelhada pelo novo sistema; uma eliminatória é acrescentada como nova fase após um corte. As conversões impossíveis (por exemplo, a partir de uma eliminatória ou para WAM) são recusadas com uma explicação e uma alternativa."
        },
        {
          "title": "Dividir o Torneio",
          "content": "Dividir um torneio em vários torneios — por exemplo, por categorias ou grupos. Útil para torneios com classes de classificação separadas.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "wam-tournaments",
      "title": "Torneios WAM",
      "icon": "🎯",
      "items": [
        {
          "title": "Atribuição de Grupo",
          "content": "No modo WAM você primeiro divide o campo em grupos. A janela 'Atribuir Grupos' oferece distribuição serpentina, sequencial e aleatória. Os tamanhos dos grupos são equilibrados automaticamente.",
          "badges": [
            "Serpentine",
            "Sequential",
            "Random"
          ]
        },
        {
          "title": "Fases",
          "content": "Um WAM decorre em fases: distribuição pelos grupos → todos-contra-todos dentro dos grupos (o calendário inteiro de uma vez) → opcionalmente uma fase eliminatória → classificação final. A eliminatória é uma fase própria, com os seus emparelhamentos, resultados e separador de classificação."
        },
        {
          "title": "Classificação dos grupos",
          "content": "Cada grupo tem sua própria tabela de classificação com pontos e desempates. A página pública de torneios renderiza todas as tabelas de grupos lado a lado, e o ranking final as mescla pelas regras configuradas."
        },
        {
          "title": "Fase eliminatória no WAM",
          "content": "Depois de jogadas as rondas de grupo, converta o WAM em eliminatória na vista geral; as rondas de grupo ainda não jogadas são eliminadas após a sua confirmação. De cada grupo apura-se o mesmo número de jogadores (no máximo o número de jogadores ativos do grupo mais pequeno), primeiro os vencedores de grupo, colocados cruzando os grupos: com dois grupos, A1 defronta B2 e B1 defronta A2. Com um número par de grupos, dois jogadores do mesmo grupo nunca se encontram na primeira ronda eliminatória; com um número ímpar, isso pode acontecer. O quadro é emparelhado como qualquer eliminatória (eliminação simples ou dupla); os jogadores não apurados são ordenados na classificação final pela sua posição no grupo."
        }
      ]
    },
    {
      "id": "knockout-tournaments",
      "title": "Torneios eliminatórios",
      "icon": "🥇",
      "items": [
        {
          "title": "Cabeças de chave e geração da chave",
          "content": "Para um torneio eliminatório você escolhe o método de definição dos cabeças de chave (por rating, aleatório ou manual). A chave é gerada a partir daí — quando o número de participantes não é uma potência de dois, as folgas são colocadas na rodada 1. Knockout Team (KNOCKOUT TEAM) também é suportado.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "Avanço",
          "content": "Após cada rodada, os vencedores avançam automaticamente para a próxima rodada. Para o Knockout Team, o resultado da equipe (soma de tabuleiro ou pontos de partida, dependendo da configuração) impulsiona o avanço."
        },
        {
          "title": "Disputa do 3º lugar",
          "content": "Uma disputa do 3º lugar entre os perdedores semifinais pode ser ativado. É emparelhado em paralelo com a final e contado no ranking final.",
          "badges": [
            "Optional"
          ]
        }
      ]
    },
    {
      "id": "collaborator-permissions",
      "title": "Colaboradores e permissões",
      "icon": "🤝",
      "items": [
        {
          "title": "Convidar Colaboradores",
          "content": "Você pode convidar outros árbitros como colaboradores em seu torneio. A tela de configuração mostra uma lista de colaboradores com crachás de função. A busca suporta a paginação para que todos os árbitros sejam encontrados mesmo em federações maiores.",
          "badges": [
            "Collaborators"
          ]
        },
        {
          "title": "Permissão FULL",
          "content": "Com a permissão FULL, um colaborador pode fazer tudo o que puder: alterar as configurações do torneio, configurar desempates, convidar outros colaboradores.",
          "badges": [
            "FULL"
          ]
        },
        {
          "title": "Permissão OPERATIONS",
          "content": "OPERAÇÕES permite que um colaborador execute o torneio ao vivo – gerar rodadas, inserir resultados, adicionar jogadores, gerenciar inscrições, executar check-in – sem alterar as configurações fundamentais do torneio. Ideal para árbitros assistentes no dia do jogo.",
          "badges": [
            "OPERATIONS"
          ]
        }
      ]
    },
    {
      "id": "swt-import-update",
      "title": "Importar e atualizar a partir de um arquivo SwissChess",
      "icon": "🔄",
      "items": [
        {
          "title": "Qual arquivo?",
          "content": "O arquivo do torneio (.SWT) como o SwissChess o salva na pasta do torneio — não o arquivo .SWK, .TMP ou .BAK. Um backup de rodada (.R01, .R02, …) funciona se for renomeado para .SWT. Torneios suíços e todos contra todos individuais, suíços e todos contra todos por equipes; sem arquivos eliminatórios; no máximo 2 MiB. Arquivos do SwissChess 8 são conhecidos; um arquivo de outro formato é recusado com uma explicação (o que foi encontrado, onde — rodada, tabuleiro, jogador —, qual arquivo é esperado e o que fazer), nunca lido de forma errada.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        },
        {
          "title": "Atualizar um torneio a partir de seu arquivo",
          "content": "Se você conduz o torneio no SwissChess, envie o arquivo .SWT dele após cada emparceiramento ou inserção de resultados com “Atualizar do SWT” (visão geral do torneio ou acima dos emparceiramentos): o torneio passa a ser o espelho do arquivo. Antes que algo seja gravado, a janela mostra cada alteração — jogadores reconhecidos, adicionados, removidos, desistentes, rodadas e resultados alterados. Os jogadores são associados um a um: ID FIDE, ID de pessoa DSB (PKZ), ZPS e número de associado, nome com data de nascimento, nome único — nunca adivinhando. Os jogadores reconhecidos mantêm seu vínculo de perfil, check-in e inscrição; as configurações do torneio (nome, desempates, visibilidade, evento) permanecem. Um backup “Antes da atualização SWT” é salvo antes e restaura tudo.",
          "badges": [
            "SwissChess",
            "Mirror"
          ]
        },
        {
          "title": "Quando a atualização é recusada ou pede confirmação",
          "content": "Recusado (nada muda, a mensagem indica as linhas): dois jogadores com o mesmo nome e sem ID FIDE, PKZ ou data de nascimento, um mesmo ID duas vezes, duas equipes com o mesmo nome, um arquivo de outro tipo (individual em vez de equipes, outro número de tabuleiros), um torneio eliminatório, WAM ou de várias fases. Com pedido de confirmação (uma única vez): a primeira atualização de um torneio não criado a partir do arquivo, um torneio encerrado, um arquivo em que poucos jogadores são reconhecidos, um arquivo mais antigo do que o registrado aqui e a remoção de jogadores com conta, inscrição ou check-in. Dica: dê aos jogadores um ID FIDE, um PKZ ou uma data de nascimento no SwissChess — assim cada envio os reconhece com certeza.",
          "badges": [
            "Explained"
          ]
        }
      ]
    },
    {
      "id": "trf-import-tournament",
      "title": "Criar Torneio a partir de TRF",
      "icon": "📥",
      "items": [
        {
          "title": "Importação de FIDE TRF",
          "content": "A janela de importação TRF permite criar um torneio completo a partir de um FIDE TRF (Tournament Report File) — incluindo jogadores, rodadas, emparelhamentos e resultados. Útil para continuar um torneio iniciado em outra ferramenta, ou importar um torneio de arquivo para análise. Arquivos SwissChess .SWT também podem ser importados diretamente com 'Importar SWT' na página de torneios: torneios individuais e por equipes em sistema suíço e todos contra todos (um arquivo de grupo WAM é importado como todos contra todos), sem arquivos eliminatórios; as configurações de desempate não são lidas do arquivo, e a pontuação por equipes é lida do arquivo quando ele a mostra, caso contrário são assumidos pontos de match 2-1-0.",
          "badges": [
            "FIDE",
            "TRF",
            "Import"
          ]
        },
        {
          "title": "Estado Inferido nas Rodadas",
          "content": "Torneios importados agora obter o status certo em vez de sempre 'SETUP': todas as rodadas jogadas → COMPLETED, alguns → IN PROGRESS, nenhum → SETUP. Se um torneio finalizado não tiver data de término, ele é preenchido de volta a partir da data de início — caso contrário os eventos finais importados pelo TRF desapareceriam silenciosamente do desembarque público.",
          "badges": [
            "Auto-status"
          ]
        },
        {
          "title": "Formato alemão da data (DD.MM.AAAA)",
          "content": "O importador reconhece agora também o formato alemão pontilhado «DD.MM.YYYY» utilizado pela Swiss-Chess nos seus arquivos TRF — não apenas datas ISO.",
          "badges": [
            "Swiss-Chess"
          ]
        }
      ]
    },
    {
      "id": "arbiter-profile",
      "title": "Perfil público do árbitro",
      "icon": "🪪",
      "items": [
        {
          "title": "Página de perfil /public/arbiters/…",
          "content": "Opcionalmente, configure um perfil de árbitro público: lista filtrada e paginada de torneios que você dirigiu, estatísticas, marcas e links sociais. O padrão de visibilidade para privado — você opta deliberadamente por /account/profile.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Reivindicar nomes alternativos do TRF",
          "content": "As importações de TRF recolhem nomes principais-árbitros como entradas ArbiterAlias — cada variante de invólucro. Reclame aliases em seu perfil e todos os torneios correspondentes são agregados sob sua identidade.",
          "badges": [
            "Hybrid identity"
          ]
        },
        {
          "title": "Páginas provisórias para nomes não reivindicados",
          "content": "Aliases não reclamados ainda recebem uma página pública leve com um CTA de perfil 'Claim', então o sistema permanece pesquisável mesmo antes de perfis são ativamente configurados."
        },
        {
          "title": "Configuração do perfil (/account/profile)",
          "content": "/account/profile é onde você gerencia visibilidade, slug, identidade, branding (logo, cor de sotaque), links sociais e a lista de suas ArbiterAliases. Slugs são únicos — superfície de conflitos como 409 'slugTaken'."
        },
        {
          "title": "APIs públicas e feeds",
          "content": "Cada árbitro expõe APIs públicas (torneios, estatísticas) mais feeds iCal e RSS, prontos para incorporar em sites de clube ou se inscrever em calendários.",
          "badges": [
            "iCal",
            "RSS"
          ]
        }
      ]
    },
    {
      "id": "danger-zone",
      "title": "Zona de Perigo (Repor e Apagar)",
      "icon": "💣",
      "items": [
        {
          "title": "Quem pode fazer o quê?",
          "content": "Reiniciar e Excluir sentar na parte inferior da página /edit e são visíveis apenas para o PROPRIEDADE — colaboradores com FULL não podem atirá-los. Ambas as ações requerem digitar exatamente a lesma; o servidor verifica novamente a lesma antes de mutar.",
          "badges": [
            "OWNER-only",
            "Slug-confirm"
          ]
        },
        {
          "title": "Reiniciar: apagar as partidas",
          "content": "Reset escreve um backup automático primeiro, em seguida, transacionalmente deixa todas as rodadas (emparelhamentos em cascata, emparelhamentos de tabuleiro, exclusões, submissões de resultados), pares proibidos, registros, check-ins e fichas de links mágicos. Jogadores, equipes, membros e cada tabela de configuração são mantidos. A situação volta para o SETUP.",
          "badges": [
            "Reset",
            "Backup"
          ]
        },
        {
          "title": "Apagar: Limpar tudo",
          "content": "Excluir remove o torneio inteiramente. Antes que você possa confirmar que você deve baixar um backup JSON — TournamentBackup desliga o torneio e de outra forma em cascata com ele. O diálogo mostra um resumo de impacto concreto ('7 rodadas, 224 jogos, 64 jogadores serão excluídos').",
          "badges": [
            "Delete"
          ]
        },
        {
          "title": "Aviso de backup automático desligado",
          "content": "Se a cópia de segurança automática estiver desactivada, a janela de Reiniciar chama- a explicitamente — você ainda pode prosseguir, mas a escolha está consciente."
        }
      ]
    },
    {
      "id": "stage-pipeline",
      "title": "Torneios em várias fases: montar a sequência de fases",
      "icon": "🔗",
      "items": [
        {
          "title": "O que é uma fase?",
          "content": "Um torneio pode consistir em várias etapas consecutivas — por exemplo, uma qualificação suíça seguida de uma final eliminatória. Fica um torneio com um endereço público; rodadas, emparelhamentos e classificações ficam em sua própria fase. Os torneios clássicos não são afetados: internamente possuem exatamente uma etapa. São possíveis até oito etapas.",
          "badges": [
            "1 tournament",
            "max. 8 stages"
          ]
        },
        {
          "title": "Criar a sequência de fases no assistente",
          "content": "A etapa de tipo do assistente oferece um cartão de 'várias fases'. O construtor de fases então aparece: um cartão por fase com nome, sistema, número de rodadas e um bloco de configuração dobrável, reordenável arrastando e soltando. Cada carta, exceto a última, carrega uma faixa de transição; o último é considerado a classificação final.",
          "badges": [
            "Wizard",
            "Drag and drop"
          ]
        },
        {
          "title": "Modelos",
          "content": "Três modelos preenchem o construtor com um clique: 'Qualificatória + final' (Suíço como eliminatória, depois eliminatória), 'Grupos + eliminatória' (grupos todos contra todos, os líderes dos grupos avançam para uma eliminatória) e 'Torneio de colocação' (Suíça, depois uma chave que se desenrola em todos os lugares). Tudo permanece editável depois.",
          "badges": [
            "3 templates"
          ]
        },
        {
          "title": "Assistente de sugestões",
          "content": "Insira o número esperado de jogadores ou equipes – opcionalmente as rodadas disponíveis como orçamento – e o assistente propõe divisões correspondentes, por exemplo. 'x rodadas suíças, depois um eliminatório com os n primeiros'. ‘Aplicar’ transforma a sugestão em etapas; 'Dispensar' descarta-o."
        },
        {
          "title": "Sistemas por fase",
          "content": "Disponível por fase: sistema suíço, todos contra todos (opcionalmente dividido em 2 a 26 grupos, opcionalmente a duas voltas), eliminatória, quadro de classificação e as variantes por equipas: suíço por equipas, todos contra todos por equipas e eliminatória por equipas. Regras: fases por equipas e individuais não podem seguir-se diretamente, um quadro de classificação não pode ser a primeira fase e, por agora, é só individual. O WAM não é oferecido aqui: um torneio WAM obtém a sua fase eliminatória ao ser convertido em eliminatória depois de jogadas as rondas de grupo (ver Torneios WAM).",
          "badges": [
            "Individual",
            "Team"
          ]
        },
        {
          "title": "Regra de transição por fase",
          "content": "Cada fase, exceto a última, precisa de uma regra de transição: quantos se apuram ('top K', pelo menos 2, ou 'top K por grupo', pelo menos 1 por grupo) e como são colocados na fase seguinte — 'manter a posição', 'cruzar grupos (serpente)', 'mapa de cabeças de série fixo' ou 'manual no fecho'. Uma fase dividida em grupos tem de usar 'top K por grupo'. Uma fase eliminatória aceita qualquer número de apurados: os primeiros cabeças de série recebem isenções até à potência de dois seguinte. Só um quadro de classificação definido como 'recusar e comunicar' exige uma potência de dois — exceto com a regra de empate 'apuram-se todos os empatados'.",
          "badges": [
            "Top K",
            "Seeding"
          ]
        },
        {
          "title": "A sequência de fases é bloqueada quando a rodada 1 existe",
          "content": "As etapas podem ser criadas, reordenadas e excluídas enquanto o torneio está sendo configurado e nenhuma rodada foi gerada; depois disso, o pipeline está bloqueado. O sistema de emparelhamento de uma fase é imutável em qualquer caso, e a última fase restante não pode ser excluído. O construtor valida continuamente e sinaliza problemas no cartão que os causa.",
          "badges": [
            "Setup lock"
          ]
        }
      ]
    },
    {
      "id": "stage-transitions",
      "title": "Torneios em várias fases: transições e classificação final",
      "icon": "🏁",
      "items": [
        {
          "title": "Indicador de fases",
          "content": "A página de emparelhamentos mostra um stepper com cada etapa, seu status (pendente, ativo, concluído), o número de rodadas disputadas e um distintivo de playoff quando aplicável. As rodadas só são geradas na fase ativa; os controles de geração ficam ocultos nas abas das outras fases."
        },
        {
          "title": "Confirmar os classificados",
          "content": "Depois que uma fase termina, 'Fechar fase → revisar avanço' aparece. O diálogo mostra a tabela com a linha de corte, os classificados e os eliminados, o desempate que decidiu, além da classificação da próxima fase ou chave do primeiro turno. Somente após ‘Confirmar avanço’ a próxima rodada poderá ser gerada. Se a classificação mudar entretanto, a pré-visualização será recarregada e deverá ser confirmada novamente.",
          "badges": [
            "Preview",
            "Confirmation"
          ]
        },
        {
          "title": "Empates no corte",
          "content": "Três políticas configuráveis: 'o desempate decide' (o padrão - se todos os desempates também forem iguais, você mesmo escolhe os classificados), 'playoff' (uma fase de playoff é inserida) e 'todos os participantes empatados avançam' (a chave é preenchida com folgas até a próxima potência de dois). Os participantes retirados nunca avançam; os próximos participantes ativos sobem e a caixa de diálogo diz isso.",
          "badges": [
            "Tiebreak",
            "Playoff",
            "All advance"
          ]
        },
        {
          "title": "Fases de desempate",
          "content": "Um playoff entre exatamente dois participantes é gerado como uma fase eliminatória e, portanto, cai na cadeia de desempate eliminatória configurada se for empatado; três ou mais participantes jogam um único todos contra todos. As eliminatórias já resolvidas são inseridas na próxima fase imediatamente e os vencedores dos playoffs são anexados posteriormente. Se vários grupos estiverem vinculados em seus próprios limites ao mesmo tempo, somente a seleção manual será possível; os playoffs de equipes funcionam com exatamente duas equipes.",
          "badges": [
            "2 = knockout",
            "3+ = round-robin"
          ]
        },
        {
          "title": "Seleção manual, reabertura, trilha de auditoria",
          "content": "Você também pode definir os qualificadores manualmente na caixa de diálogo; uma seleção que se desvie da ordem calculada é confirmada mais uma vez e registrada com seu nome. 'Reabrir fase' desfaz um fechamento - as eliminatórias confirmadas são descartadas e a próxima fase perde sua escalação. Isso só funciona enquanto a próxima fase (ou um playoff inserido) ainda não tiver rodadas. Ambas as ações aparecem no log de atividades como 'fase fechada'/'fase reaberta'.",
          "badges": [
            "Audit",
            "Reopen"
          ]
        },
        {
          "title": "Rodada de classificação",
          "content": "Uma chave de colocação joga-se em todas as posições, em vez de apenas no vencedor: os perdedores continuam a jogar pelas posições inferiores, as rodadas são rotuladas como 'rodada de classificação n' e os jogos individuais são lidos como 'partida para o lugar 5'. Ele precisa de um campo de potência de dois - no construtor você escolhe entre 'preencher com folgas' e 'rejeitar e reportar'. As folgas vão para os primeiros cabeças de chave."
        },
        {
          "title": "Visualizações das fases, classificação final e exportações",
          "content": "A página pública do torneio, os emparelhamentos e a tabela cruzada ganham uma guia de fase; uma fase eliminatória mostra a chave em vez de uma tabela cruzada. Após a conclusão da última etapa, a aba 'Classificação final' mescla todas as etapas: quem obteve maior classificação à frente de todos os eliminados anteriormente. A exportação do Excel escreve uma planilha por etapa mais uma planilha geral (com um banner de classificação parcial enquanto o torneio ainda está acontecendo). O TRF16 só pode conter uma etapa por arquivo, portanto, a visão geral do torneio mostra um botão TRF por etapa exportável (somente fases suíças e todos contra todos - sem fases eliminatórias, de colocação ou de playoffs). A exportação DWZ, por outro lado, cobre todo o torneio em todas as fases.",
          "badges": [
            "Excel",
            "TRF16",
            "DWZ"
          ]
        }
      ]
    },
    {
      "id": "knockout-variants",
      "title": "Variantes do eliminatório: dupla eliminação e desempates",
      "icon": "🌳",
      "items": [
        {
          "title": "Eliminação simples e dupla",
          "content": "Em 'Configurações do eliminatório' você escolhe o formato da chave: eliminação simples ou dupla. Na dupla eliminação, um perdedor da chave dos vencedores cai para a chave dos perdedores e só é eliminado após uma segunda derrota; os perdedores de uma rodada de vencedores encontram os vencedores da rodada de perdedores correspondente, portanto não há revanche imediata. A eliminação dupla ainda não está disponível para eliminatórios por equipes — a configuração pode ser salva, mas gerar a primeira rodada é então rejeitado.",
          "badges": [
            "Single",
            "Double",
            "Team: single only"
          ]
        },
        {
          "title": "Modo grande final",
          "content": "Somente eliminação dupla: com 'final única (sem reset)', o vencedor da grande final vence o torneio mesmo vindo da chave dos perdedores. Com 'reinicialização da chave (final dupla justa)', um único jogo de reinicialização é agendado se o jogador da chave perdedora vencer a primeira grande final - então ambos terão exatamente uma derrota. Uma grande final empatada sempre deve ser decidida manualmente.",
          "badges": [
            "Single final",
            "Bracket reset"
          ]
        },
        {
          "title": "Modo de desempate para confrontos empatados",
          "content": "Quatro modos: 'manual' (o árbitro escolhe o vencedor), 'armageddon apenas', 'blitz playoff → armageddon' e a 'cadeia FIDE: rápido → blitz → armageddon'. As fases rápida e blitz têm dois jogos cada, o Armageddon é um. O Armagedom é assimétrico: as brancas devem vencer, um empate conta como uma vitória das pretas – e é por isso que a cadeia sempre termina aí. Os controles de tempo para rápido, blitz e armageddon (branco/preto) são configurados ao lado.",
          "badges": [
            "MANUAL",
            "ARMAGEDDON",
            "BLITZ",
            "FIDE"
          ]
        },
        {
          "title": "Como funciona uma rodada de desempate",
          "content": "Quando você gera a próxima rodada, o sistema cria uma rodada de desempate separada apenas para as partidas empatadas — contendo apenas os pares afetados e rotulados com a sua etapa (desempate rápido, desempate blitz, armageddon). Jogue essa rodada e gere a próxima rodada novamente. Para equipes, o rápido e o blitz repetem todos os tabuleiros, enquanto o armageddon é apenas o tabuleiro 1, com chances de empate indo para o time visitante."
        },
        {
          "title": "Resolver confrontos empatados manualmente",
          "content": "No modo ‘manual’ – ou quando a cadeia se esgota – o sistema informa que pelo menos uma partida terminou empatada. A caixa de diálogo 'Resolver partidas eliminatórias empatadas' permite escolher um vencedor por partida e gerar a próxima rodada a partir daí. A decisão é auditada e pode ser substituída selecionando novamente."
        },
        {
          "title": "O que trava após a primeira rodada",
          "content": "Assim que a primeira rodada for emparelhada, o formato da chave, as partidas por confronto e o método de classificação serão bloqueados (HTTP 409); a política de desempate e seus controles de tempo permanecem editáveis. O editor de propagação manual de arrastar e soltar está disponível apenas para eliminatórios individuais com método de distribuição 'manual' e antes da primeira rodada. Dentro de um torneio de várias fases, uma fase eliminatória define os seus cabeças de chave a partir da transição, portanto o método de distribuição do torneio não se aplica lá.",
          "badges": [
            "Lock",
            "409"
          ]
        },
        {
          "title": "Visualizações e rótulos das rodadas",
          "content": "Na página de emparelhamentos você pode alternar entre a chave e a lista por rodada; na dupla eliminação, a chave dos vencedores, a chave dos perdedores e a grande final são renderizadas separadamente. A chave pública fica em /public/tournaments/<slug>/bracket. Os rótulos das rodadas são derivados: final, semifinal, quartas de final, caso contrário 'rodada de 16/32/…', mais 'perdedores R n', 'grande final', 'grande final (redefinir)' e 'partida pelo 3º lugar'."
        }
      ]
    },
    {
      "id": "dwz-reports",
      "title": "DWZ: lista, pré-visualização e arquivo de relatório",
      "icon": "🧾",
      "items": [
        {
          "title": "De onde vem a lista DWZ",
          "content": "A lista DWZ não é carregada, mas sincronizada automaticamente por meio da interface REST do portal de classificação da federação alemã. Em /rating-lists aparece a lista DWZ com seu período de validade, contagem de jogadores e data de importação; os botões de upload e ressincronização aplicam-se apenas às listas FIDE.",
          "badges": [
            "REST",
            "Sync-only"
          ]
        },
        {
          "title": "Sincronização diária",
          "content": "A sincronização DWZ é executada diariamente às 03h00 e na inicialização do servidor se a lista existente tiver mais de sete dias. Se os dados do portal de classificação não tiverem mudado desde a última importação, a importação será ignorada — uma lista que parece “não atualizada” geralmente está correta e não quebrada. Uma reimportação forçada só está disponível por meio do gatilho de trabalho administrativo. Cada execução produz uma entrada de trabalho; As importações DWZ e FIDE bloqueiam-se mutuamente para que o servidor nunca carregue duas grandes importações ao mesmo tempo.",
          "badges": [
            "Daily 03:00",
            "Skip-if-unchanged"
          ]
        },
        {
          "title": "Prévia do DWZ dentro de um torneio",
          "content": "A coluna 'Prévia DWZ' estima o novo DWZ após cada rodada seguindo os regulamentos de classificação alemães (coeficiente de desenvolvimento com aceleração juvenil abaixo de 20 e frenagem abaixo de DWZ 1300 com pontuação negativa). Perdas e despedidas são ignoradas. Jogadores sem classificação só obtêm o primeiro DWZ após pelo menos cinco jogos contra adversários com rating. A base é a classificação congelada no início do torneio. A prévia é explicitamente não oficial – a avaliação da própria federação é oficial.",
          "badges": [
            "Unofficial",
            "First DWZ after 5 games"
          ]
        },
        {
          "title": "O índice DWZ é importante",
          "content": "Um DWZ é exibido como 'classificação - índice' (por exemplo, 1900 - 65). O índice limita o quão longe uma classificação pode se mover e vem automaticamente da lista DWZ. Para um jogador inscrito manualmente sem um índice, a visualização usa o limite para jogadores estabelecidos, em vez do limite muito restrito para iniciantes. Um DWZ de 0 significa 'sem classificação nacional' - os membros da federação sem DWZ aparecem assim na lista."
        },
        {
          "title": "Produzindo o arquivo de relatório DWZ",
          "content": "'Exportar DWZ' na visão geral do torneio produz o arquivo XML para o portal de classificação (esquema DSB_DWZ_TournamentReport 2.5), para cada tipo de torneio. Apenas rodadas concluídas estão incluídas; as rodadas eliminatórias de desempate (rápido, blitz, armageddon) estão excluídas, enquanto as fases de playoff estão incluídas. Os eventos de equipe são relatados tabuleiro por tabuleiro como jogos individuais. O identificador do torneio permanece estável durante exportações repetidas para que as correções possam ser correspondidas.",
          "badges": [
            "Schema 2.5",
            "Rating portal"
          ]
        },
        {
          "title": "O que a exportação exige",
          "content": "Se faltarem dados obrigatórios, a exportação é abortada com uma lista concreta de defeitos em vez de produzir um arquivo inutilizável: local, controle de tempo, data de início, um número válido de rodadas, pelo menos dois participantes, pelo menos uma partida válida para rating, além de um ano de nascimento e uma classificação inicial única para cada jogador. A mensagem nomeia os jogadores em questão – preencha os dados e exporte novamente.",
          "badges": [
            "Pre-flight check"
          ]
        },
        {
          "title": "Pesquisa pública de jogadores da federação",
          "content": "A busca na lista DWZ também funciona sem login (autoregistro, busca de jogadores): pelo menos dois caracteres, limitado a 30 solicitações por IP por minuto. Um jogador da federação tem um recorde por clube – o ativo tem autoridade e determina o clube mostrado."
        }
      ]
    },
    {
      "id": "wizard-and-expert",
      "title": "Assistente e modo especialista",
      "icon": "🧭",
      "items": [
        {
          "title": "Assistente guiado",
          "content": "Novos torneios são criados em /tournaments/new em cinco etapas: tipo, noções básicas, formato de rodadas &, pontuação, classificação &, revisão da criação de &. Escolher o cartão 'Multi-stage' na etapa de tipo adiciona a etapa stage-pipeline. A etapa de revisão mostra exatamente o que será salvo.",
          "badges": [
            "5 steps"
          ]
        },
        {
          "title": "Sugestão de rodadas",
          "content": "Insira o número esperado de jogadores e o assistente sugere uma contagem de rodadas (por exemplo, 5 rodadas até 8 jogadores, 7 até 32, 9 até 64). A figura é consultiva e não é armazenada. De qualquer forma, para torneios todos contra todos e eliminatórios, a contagem de rodadas é derivada da lista de jogadores."
        },
        {
          "title": "Modo especialista",
          "content": "'Mudar para o modo especialista' abre /tournaments/new/expert com o mesmo formato das configurações do torneio - todas as guias em uma tela, sem orientação passo a passo. Ele salva pelo mesmo caminho, então o resultado é idêntico.",
          "badges": [
            "All tabs"
          ]
        }
      ]
    },
    {
      "id": "live-broadcast",
      "title": "Transmissão de partidas ao vivo",
      "icon": "🎥",
      "items": [
        {
          "title": "Três tipos de fontes",
          "content": "A guia 'Broadcast' é onde você configura uma fonte ao vivo: 'PGN URL' (um arquivo PGN continuamente atualizado conforme publicado pelas transmissões DGT LiveChess, LiveChess Cloud ou Lichess), 'PGN upload' (um arquivo de até 2 MB; o re-upload substitui os jogos anteriores) ou 'DGT LiveChess' (uma conexão direta ao servidor LiveChess na rede do local, com um botão 'test connection'). O intervalo de pesquisa é configurável.",
          "badges": [
            "PGN URL",
            "PGN upload",
            "DGT"
          ]
        },
        {
          "title": "Relé para instalações em nuvem",
          "content": "Se o OpenPairing for executado na nuvem, ele não poderá alcançar a rede do local. Nesse caso, execute o script de retransmissão incluído (scripts/broadcast-relay.ts) no laptop do torneio com o endereço do LiveChess, a URL de ingestão e o token mostrado quando a fonte foi criada; isso empurra os jogos para fora.",
          "badges": [
            "Relay",
            "Token"
          ]
        },
        {
          "title": "Associar partidas aos emparelhamentos",
          "content": "Os jogos são combinados em pares nesta ordem: um mapeamento manual, depois o número do tabuleiro do PGN (com um deslocamento configurável do número do tabuleiro) e, finalmente, a correspondência de nomes. Se permanecer ambíguo, o jogo será sinalizado como incomparável e nunca adivinhado – você mesmo atribui na caixa de diálogo.",
          "badges": [
            "Offset",
            "Manual"
          ]
        },
        {
          "title": "Resultados da transmissão",
          "content": "Opcionalmente, a transmissão pode sugerir resultados. As sugestões vão para a mesma fila que os envios dos jogadores e nunca são aplicadas automaticamente – a aprovação fica com você.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Página pública de partidas",
          "content": "Os espectadores assistem aos tabuleiros em /public/tournaments/<slug>/games: diagrama, relógios, resultado e um visualizador de jogo para acompanhar os movimentos; as partidas ao vivo aparecem primeiro e a página é atualizada. O PGN de ​​uma rodada ou de todo o torneio pode ser baixado. Os jogos Chess960 são analisados ​​corretamente.",
          "badges": [
            "PGN download"
          ]
        }
      ]
    },
    {
      "id": "media-and-description",
      "title": "Imagens, fotos e texto do torneio",
      "icon": "🖼️",
      "items": [
        {
          "title": "Banner e galeria de fotos",
          "content": "A aba 'Mídia' é onde você carrega um banner para o topo da página pública do torneio e até 20 fotos da galeria (5 MB cada, JPEG/PNG/WebP; elas são redimensionadas no servidor e armazenadas como WebP). Reordene-os arrastando; legendas são opcionais.",
          "badges": [
            "max. 20 photos",
            "5 MB"
          ]
        },
        {
          "title": "Aprovando fotos de jogadores",
          "content": "Os jogadores podem contribuir com suas próprias fotos através do portal. Eles só aparecem após sua aprovação em ‘aguardando aprovação’; apenas as imagens aprovadas da galeria são públicas. As legendas são retiradas do HTML do lado do servidor.",
          "badges": [
            "Moderation"
          ]
        },
        {
          "title": "Descrição do torneio",
          "content": "A aba 'Descrição' contém um editor de rich text (títulos, listas, citações, links, tabelas) para texto de torneio de formato livre mostrado na página pública. O texto pode ser mantido em alemão e inglês."
        },
        {
          "title": "Importando um anúncio existente",
          "content": "Em vez de digitar novamente, carregue um anúncio existente como.docx,.odt,.pdf ou.rtf (máx. 10 MB). O texto é convertido e permanece editável no editor; as imagens não são transportadas. Verifique antes de salvar — a importação substitui o texto atual.",
          "badges": [
            "docx",
            "odt",
            "pdf",
            "rtf"
          ]
        }
      ]
    },
    {
      "id": "activity-and-disputes",
      "title": "Registro de atividades e contestações de resultados",
      "icon": "📜",
      "items": [
        {
          "title": "História do torneio",
          "content": "A aba 'Atividade' registra todas as alterações no torneio - desde a geração de pares, passando pelas correções de resultados até o encerramento de uma etapa. Filtrar por gravidade (informação, aviso, crítico), ator (árbitro, sistema, player no portal), entidade e intervalo de tempo; cada entrada se expande em uma comparação antes/depois. O proprietário pode exportar o log como CSV.",
          "badges": [
            "Filters",
            "Diff",
            "CSV"
          ]
        },
        {
          "title": "História pública",
          "content": "Um subconjunto dos eventos também aparece em /public/tournaments/<slug>/activity. Os campos pessoais (e-mail, telefone, data de nascimento, endereço, número de membro e FIDE) são eliminados e os eventos internos permanecem totalmente privados.",
          "badges": [
            "Redacted"
          ]
        },
        {
          "title": "Contestações de resultados",
          "content": "Quando um jogador desafia um resultado confirmado, uma disputa é criada. /tournaments/<id>/disputes lista todos os casos com rodada, jogadores, resultado reivindicado, motivo e status (pendente, resolvido, rejeitado). A página atualmente não está vinculada à faixa de guias e é aberta por meio de seu endereço. A resolução de uma disputa pode trazer um resultado corrigido – ele é anotado no emparelhamento, no resultado do tabuleiro e na pontuação da rodada, e auditado.",
          "badges": [
            "pending",
            "resolved",
            "rejected"
          ]
        }
      ]
    },
    {
      "id": "backups-and-restore",
      "title": "Backups, restauração e importação",
      "icon": "💾",
      "items": [
        {
          "title": "Pontos de restauração automática",
          "content": "Antes de operações arriscadas, o sistema faz um backup sozinho. O gatilho está listado ao lado de: geração de emparelhamento, emparelhamento regenerado, emparelhamento editado, resultado substituído, exclusão de rodada, importação de jogadores em massa, conversão de tipo, antes da restauração - além de 'manual' para pontos que você mesmo cria.",
          "badges": [
            "Auto",
            "Manual"
          ]
        },
        {
          "title": "Restaurando e baixando",
          "content": "Na aba ‘Backups’ todos os pontos podem ser baixados, excluídos ou restaurados. A restauração substitui todos os dados atuais do torneio pelos dados do backup — a caixa de diálogo informa que isso não pode ser desfeito e um ponto 'antes da restauração' é obtido automaticamente primeiro."
        },
        {
          "title": "Criando um torneio a partir de um arquivo de backup",
          "content": "A lista de torneios oferece 'Importar backup': um arquivo de backup JSON se torna um novo torneio - útil para assumir o controle de um torneio de outra instalação ou tornar um evento arquivado legível novamente.",
          "badges": [
            "JSON"
          ]
        },
        {
          "title": "Importando de um URL TRF",
          "content": "'Importar de URL' busca um arquivo FIDE TRF diretamente de um endereço público (por exemplo, uma exportação Lichess Swiss TRF ou um link produzido por SwissChess, JaVaFo ou bbpPairings) e cria um novo torneio com jogadores, rodadas e resultados. Somente arquivos TRF são aceitos; endereços internos são bloqueados e o tamanho e a duração são limitados.",
          "badges": [
            "TRF",
            "URL"
          ]
        }
      ]
    },
    {
      "id": "chess960",
      "title": "Xadrez960 (Fischer Random)",
      "icon": "♟️",
      "items": [
        {
          "title": "Ativando e escolhendo o modo",
          "content": "A opção 'Chess960 (Fischer Random)' faz com que cada jogo comece de uma posição sorteada; emparelhamento, cores e classificação permanecem inalterados. O modo de posição decide com que frequência uma nova posição é sorteada: uma posição para todo o torneio, uma por rodada (a escolha usual) ou uma por jogo/tabuleiro.",
          "badges": [
            "Tournament",
            "Round",
            "Game"
          ]
        },
        {
          "title": "Números de posição",
          "content": "As posições são identificadas pelo seu número Scharnagl de 0 a 959; o número 518 é a posição inicial clássica. Para o modo 'uma posição para todo o torneio' você pode fixar um número fixo; deixar o campo vazio empata aleatoriamente quando a rodada 1 é gerada."
        },
        {
          "title": "Alterar e sortear novamente",
          "content": "'Alterar posição' permite definir outro número para uma rodada ou um único jogo, inserir um Chess960 FEN válido, sortear uma nova posição ou sortear novamente as posições de todas as partidas de uma rodada; o FEN pode ser copiado para painéis e displays. A chave do Chess960 trava quando a rodada 1 é emparelhada – as posições por rodada permanecem alteráveis.",
          "badges": [
            "FEN",
            "Redraw"
          ]
        }
      ]
    },
    {
      "id": "arbiter-tools",
      "title": "Mais ferramentas para o dia do torneio",
      "icon": "🧰",
      "items": [
        {
          "title": "Lendo torneios de outros árbitros",
          "content": "Como árbitro, você pode ler todos os torneios na plataforma – visão geral, jogadores, equipes, pares, classificações, relatórios e configurações em uma superfície somente visualização, além das exportações de dados TRF, DWZ e Excel. Áreas com dados pessoais ou sensíveis ficam ocultas: registro de atividades, lista de colaboradores, backups, cadastros, check-ins, mídias e disputas. Você não pode mudar nada – isso requer propriedade ou colaboração.",
          "badges": [
            "Read-only"
          ]
        },
        {
          "title": "Painel de check-in e QR",
          "content": "Quando o check-in está ativado, o painel conta os jogadores com check-in, pendentes e o total de jogadores e mostra o método por entrada. 'Scan QR code' verifica os jogadores através da câmera (os códigos são assinados e verificados no servidor). 'Marcar ausentes como inativos' sinaliza todos os jogadores que não fizeram check-in como inativos de uma só vez, portanto, eles não estão emparelhados.",
          "badges": [
            "QR",
            "Absentees"
          ]
        },
        {
          "title": "Lista de verificação de pré-emparelhamento",
          "content": "Na página de emparelhamentos, a 'Lista de verificação' abre uma visão geral por jogador com pontuação, histórico de cores em todas as rodadas, oponentes anteriores incluindo suas pontuações e o status de flutuação (flutuado para cima ou para baixo). Esta é a verificação clássica antes da publicação de um emparelhamento.",
          "badges": [
            "Colours",
            "Floats"
          ]
        },
        {
          "title": "Preenchimento automático da programação",
          "content": "Na guia 'Programação', o 'Preenchimento automático' deriva cada data de rodada da data de início, hora de início e intervalo (diariamente, a cada 2 dias, semanalmente ou um número gratuito de horas). Datas individuais podem ser substituídas posteriormente; 'Limpar' redefine tudo."
        },
        {
          "title": "Movendo jogadores para um torneio irmão",
          "content": "Se alguém se inscreveu na seção errada, 'Mover' o transfere para outro torneio do mesmo evento. Isso só funciona enquanto nenhum dos torneios tiver iniciado uma rodada; a classificação inicial, a atribuição do tabuleiro e a classificação inicial congelada são recalculadas no destino e a movimentação é auditada.",
          "badges": [
            "before round 1",
            "same event"
          ]
        }
      ]
    },
    {
      "id": "pre-round-one-and-ux",
      "title": "Verificações antes da rodada 1 e ajudas de interface",
      "icon": "⚠️",
      "items": [
        {
          "title": "Aviso de ordenação antes da rodada 1",
          "content": "Antes da primeira rodada ser emparelhada, o sistema verifica se os participantes são classificados por classificação (e, para as equipes, a ordem do tabuleiro está correta). Se não, um aviso lista os jogadores ou tabuleiros afetados — e uma notificação (toast) também aparece, então a dica não é perdida se o diálogo for perdido. Você pode emparelhar de qualquer maneira ou consertar o tipo primeiro.",
          "badges": [
            "Pre-R1",
            "Toast"
          ]
        },
        {
          "title": "Ajuda em linha nas configurações",
          "content": "As telas de configuração para desempates, categorias e prêmios carregam explicações curtas em linha de cada termo. As opções raramente utilizadas já não requerem voltar ao manual.",
          "badges": [
            "Tooltips"
          ]
        },
        {
          "title": "Desempates com duas casas decimais",
          "content": "Os valores de desempate são renderizados de forma consistente com duas casas decimais (por exemplo, 12.50 em vez de 12.5). Isto evita confusão com pontos e correspondências DSB- estilo relatório saída."
        },
        {
          "title": "Inscrição apenas por convite",
          "content": "Na configuração do torneio você pode marcar o evento como apenas convite. O sistema gera um token de inscrição secreto; a página de inscrição é acessível apenas através da URL do token. O torneio permanece publicamente visível, mas a participação é controlada.",
          "badges": [
            "Invite-Only"
          ]
        }
      ]
    }
  ],
  "adminSection": [
    {
      "id": "admin-overview",
      "title": "Visão Geral do Painel de Administração",
      "icon": "🛡️",
      "items": [
        {
          "title": "Acesso via /admin",
          "content": "Usuários com o papel ADMIN ou SUPER ADMIN obter uma seção dedicada em /admin com três abas: Empregos, Sistema e Usuários. ARBITER, JOGADOR e VER papéis não podem entrar e são redirecionados para /tournaments (ou /me para JOGADOR).",
          "badges": [
            "ADMIN",
            "SUPER_ADMIN"
          ]
        },
        {
          "title": "Funções e permissões",
          "content": "Cinco papéis, de menor acesso ao mais alto: VERMELHO (reservado para um futuro papel de arbitragem apenas para leitura; não pode ser atribuído nesta versão). JOGADOR (dados próprios do jogador + acesso de leitura; pode manter várias linhas de jogadores ligados em nome de crianças ou estagiários). ARBITER ( torneios próprios + colaborações aceites). ADMIN (todos os torneios/eventos/listas de classificação, gestão de usuários para funções não-admin-tier). SUPER ADMIN (tudo acima, além de promover outros no nível de administração, acesso ao /api/admin/system e trabalhos destrutivos como backup-purge). Apenas um SUPER ADMIN existente pode conceder ADMIN ou SUPER ADMIN.",
          "badges": [
            "VIEWER",
            "PLAYER",
            "ARBITER",
            "ADMIN",
            "SUPER_ADMIN"
          ]
        }
      ]
    },
    {
      "id": "admin-impersonation",
      "title": "Personificação",
      "icon": "🎭",
      "items": [
        {
          "title": "Entrar como outro usuário",
          "content": "Na aba Usuários, um ADMIN pode personificar outro usuário — útil para suporte e reprodução de problemas relatados. O administrador original permanece ligado em segundo plano.",
          "badges": [
            "Support"
          ]
        },
        {
          "title": "Banner e segurança",
          "content": "Enquanto a representação está ativa, cada página mostra um banner com o nome do usuário representado e o nome do administrador original. O banner fica no fluxo normal do documento (não pegajoso), para que ele não se sobreponha com o navbar."
        },
        {
          "title": "Encerrar a personificação",
          "content": "POST /api/auth/end-ipersonation termina a sessão e restaura a conta original. Chamadores anônimos recebem 401, chamadas autenticadas sem uma representação ativa obter 400 — códigos de status limpo para monitoramento.",
          "badges": [
            "401 vs 400"
          ]
        }
      ]
    },
    {
      "id": "admin-users",
      "title": "Gestão de usuários",
      "icon": "👤",
      "items": [
        {
          "title": "Listar e criar usuários",
          "content": "A aba Usuários lista todas as contas com e-mail, função e data de criação. \"Criar novas\" provisões de um usuário com uma senha temporária - que senha é mostrado uma vez."
        },
        {
          "title": "Mudar a função",
          "content": "Um clique altera o papel de um usuário. O administrador do sistema bootstrap é protegido contra desmoção acidental — não pode ser rebaixado para ARBITER ou JOGADOR.",
          "badges": [
            "Bootstrap protection"
          ]
        },
        {
          "title": "Reiniciar senha",
          "content": "'Reset password' gera uma nova senha temporária para o usuário. O usuário é solicitado a alterá-lo no próximo login."
        },
        {
          "title": "Apagar usuário",
          "content": "Excluir um usuário cascatas através de seus torneios por o esquema; deve ser feito deliberadamente."
        }
      ]
    },
    {
      "id": "admin-jobs",
      "title": "Tarefas e acionamentos manuais",
      "icon": "⚙️",
      "items": [
        {
          "title": "Executar tarefas",
          "content": "Na aba Jobs, você pode ativar manualmente três tarefas de fundo: sincronização DWZ (reimportar a lista de classificação), backup DB (PostgreSQL dump) e purga de backup (deletar backups antigos por política de retenção). Cada início registra uma linha JobRun.",
          "badges": [
            "DWZ",
            "DB Backup",
            "Purge"
          ]
        },
        {
          "title": "Saída ao vivo (SSE)",
          "content": "Enquanto um trabalho executa seus fluxos de saída para o navegador através de Eventos Enviados pelo Servidor. Você vê progresso, erros e status final sem recarregar."
        },
        {
          "title": "Histórico de tarefas",
          "content": "JobRuns persistir com start/end timestamps, duração, status de saída e um trecho de saída. Use o histórico para verificar, por exemplo, o cron de backup de ontem à noite realmente conseguiu."
        },
        {
          "title": "DWZ Force Resync",
          "content": "O gatilho manual DWZ ignora heurísticas de cache e reimporta a lista DSB completamente. Útil quando os dados são obsoletos após uma alteração na lista.",
          "badges": [
            "Force resync"
          ]
        }
      ]
    },
    {
      "id": "admin-system",
      "title": "Estado do sistema",
      "icon": "📈",
      "items": [
        {
          "title": "Banco de dados e migrações",
          "content": "A aba Sistema sonda a conexão DB e mostra a última migração Prisma aplicada. Útil para confirmar que todos os pods/contentores em execução estão no mesmo esquema."
        },
        {
          "title": "Estado do Cron",
          "content": "Para cada cron incorporado (sincronização DWZ, backup, purga de backup, resumo diário) é mostrada a data da última execução bem sucedida. Um item em falta significa que o trabalho não foi executado ou está desativado."
        },
        {
          "title": "Variáveis de Ambiente",
          "content": "Variáveis env críticas (DATABASE URL, NEXTAUTH URL, SMTP *, ADMIN NOTIFICATION EMAIL, etc.) são listadas com seu status de presença — os valores NÃO são mostrados, apenas 'set' / 'falsing'. Permite- lhe detectar lacunas de configuração sem vazar segredos.",
          "badges": [
            "Masked"
          ]
        },
        {
          "title": "Informação em Tempo de Execução",
          "content": "Versão do nó, tempo do servidor, e tampa de Node heap do recipiente (1536 MB) são mostrados. A tampa é intencional: ela aparece em situações fora de memória antes que o kernel OOM-killer termine o processo."
        }
      ]
    },
    {
      "id": "admin-notifications",
      "title": "Notificações de Falha",
      "icon": "📧",
      "items": [
        {
          "title": "Destinatário",
          "content": "Quem estiver configurado no ADMIN NOTIFICATION EMAIL recebe e-mails críticos-incidentes. Em caso de desativação, as alertas são lançadas silenciosamente — defina - as."
        },
        {
          "title": "O que aciona um alerta",
          "content": "Alertas disparados em: Respostas HTTP 5xx, códigos 4xx monitorados (403/409/413), importações falhadas (rating lists, TRF), backups falhados, exceções não captadas e abortas OOM.",
          "badges": [
            "5xx",
            "Import",
            "Backup",
            "OOM"
          ]
        },
        {
          "title": "Desduplicação",
          "content": "Erros idênticos são coalescidos por uma janela deslizante (impressão digital + categoria) para que uma tempestade de 5xx não gere centenas de e-mails. O comprimento da janela é configurável via ADMIN NOTIFICATION DEDUP MINUTES."
        },
        {
          "title": "Observador OOM (Sidecar)",
          "content": "Um recipiente Docker separado observa os registros do recipiente do aplicativo para padrões OOM/abortar e e-mails do administrador, mesmo que o processo do aplicativo não seja mais funcional. Mantém-te informado sobre acidentes graves.",
          "badges": [
            "Docker",
            "Sidecar"
          ]
        },
        {
          "title": "Resumo diário",
          "content": "Opcionalmente, um cron envia uma digestão diária de cada alerta das últimas 24 h — incluindo as suprimidas por deduplicação. Útil para detectar coisas que voavam fora do radar.",
          "badges": [
            "Daily summary"
          ]
        }
      ]
    },
    {
      "id": "admin-directories",
      "title": "Diretórios, rankings e registro de auditoria",
      "icon": "🗂️",
      "items": [
        {
          "title": "Outras guias de administração",
          "content": "Além de Jobs, Sistema e Usuários, há a aba 'Clubes' e - somente para SUPER_ADMIN - 'Log de auditoria'. O log de auditoria lista eventos do usuário (criados, atualizados, função alterada, excluída, personificada, redefinição de senha) e alterações nas configurações do sistema com carimbo de data/hora, ator e conta afetada, 50 entradas por página.",
          "badges": [
            "Clubs",
            "Audit log"
          ]
        },
        {
          "title": "Reconstruir o diretório de clubes e os rankings",
          "content": "O diretório público de clubes e as classificações dos jogadores são derivados das listas de classificação e são reconstruídos após cada importação bem-sucedida de DWZ ou FIDE (tipos de trabalho 'reconstrução do diretório de clubes' e 'reconstrução de classificação'). Uma reconstrução com falha deixa a importação válida; a reconstrução também pode ser acionada manualmente, e o que estiver faltando será corrigido na inicialização do servidor.",
          "badges": [
            "After import",
            "Manual"
          ]
        },
        {
          "title": "Coordenadas do clube",
          "content": "A aba 'Clubes' é onde as coordenadas do mapa do clube são mantidas; um diretório de locais agrupados preenche os locais ausentes automaticamente. Os clubes que não aparecem mais em nenhuma lista são zerados em vez de excluídos, portanto, as coordenadas inseridas uma vez são preservadas.",
          "badges": [
            "Map"
          ]
        }
      ]
    },
    {
      "id": "admin-rating-lists",
      "title": "Importação de listas de rating (idempotente)",
      "icon": "🔁",
      "items": [
        {
          "title": "Retomar sobre Falha Parcial",
          "content": "Se uma importação de lista de classificação morre em partway através (por exemplo, soluço de rede), a próxima execução retoma de onde parou em vez de começar de novo. Implementado através de índices parciais únicos (pkz para DWZ, fideId para FIDE) e skipDuplicates."
        },
        {
          "title": "Troca Atômica",
          "content": "Re-carregar uma lista não limpa primeiro a tabela antiga — a pesquisa permanece disponível durante toda a importação. Somente no final o sistema troca atomicamente para a nova lista, então não há nenhuma janela de pesquisa vazia.",
          "badges": [
            "No-downtime"
          ]
        },
        {
          "title": "Dados parciais ocultos",
          "content": "Uma importação que ainda não tenha sido concluída não está exposta na pesquisa pública. Os jogadores nunca veem uma lista 'meio carregada' no meio da importação."
        }
      ]
    }
  ],
  "developerSection": [
    {
      "id": "mcp",
      "title": "Assistentes de IA (MCP)",
      "icon": "🔌",
      "items": [
        {
          "title": "O que o servidor MCP oferece",
          "content": "O OpenPairing executa um servidor Model Context Protocol em /api/mcp (Streamable HTTP), para que assistentes de IA como o Claude possam consultar dados de xadrez diretamente. Não é preciso conta para as ferramentas públicas: torneios publicados com classificações, emparelhamentos, tabelas cruzadas, chaves, calendários e partidas em PGN, busca de jogadores DWZ/FIDE e histórico de rating, clubes, rankings e o antigo arquivo DWZ.",
          "badges": ["MCP", "Streamable HTTP"],
          "code": MCP_SNIPPETS.endpoint
        },
        {
          "title": "Arquivo de configuração para clientes HTTP",
          "content": "Clientes que aceitam servidores MCP remotos em uma configuração JSON mcpServers (por exemplo, o Cursor) precisam apenas desta entrada, sem conta. No Claude Desktop ou no claude.ai, adicione, em vez disso, o endereço acima como conector personalizado (Settings → Connectors).",
          "badges": ["JSON"],
          "code": MCP_SNIPPETS.httpConfig
        },
        {
          "title": "Claude Code (linha de comando)",
          "content": "Execute este comando no seu projeto para registrar o servidor no Claude Code; adicione --scope user para disponibilizá-lo em todos os projetos. Dentro do Claude Code, /mcp mostra se a conexão funciona.",
          "badges": ["Claude Code"],
          "code": MCP_SNIPPETS.claudeCode
        },
        {
          "title": "Clientes somente com stdio",
          "content": "Clientes que só conseguem iniciar programas locais (stdio), como o claude_desktop_config.json do Claude Desktop, conectam-se pela ponte mcp-remote. Ela requer Node.js; o npx a baixa na primeira execução.",
          "badges": ["stdio", "mcp-remote"],
          "code": MCP_SNIPPETS.stdioConfig
        },
        {
          "title": "Árbitros e administradores: token de API pessoal",
          "content": "Com um token de API pessoal, enviado como cabeçalho Authorization, árbitros e administradores têm acesso ao catálogo completo: configuração de torneios, jogadores, rodadas, resultados, exportações e administração. O token pode fazer o que a sua função permite, seja somente leitura ou leitura e escrita; ações irreversíveis, como excluir ou redefinir, também exigem a opção separada 'Allow destructive actions' (permitir ações destrutivas). Adicione ?profile=lean (90 ferramentas), core (154, padrão) ou full (187) à URL para escolher o conjunto de ferramentas.",
          "badges": ["Bearer"],
          "code": MCP_SNIPPETS.httpConfigToken,
          "href": { "label": "Criar um token de API", "url": API_TOKENS_URL }
        },
        {
          "title": "Token no Claude Code e em clientes stdio",
          "content": "No Claude Code, passe o token com --header, como mostrado. Para o mcp-remote, acrescente \"--header\", \"Authorization:${OPENPAIRING_AUTH}\" em args e defina OPENPAIRING_AUTH como \"Bearer opk_…\" em env, o que mantém o token fora das listagens de processos.",
          "badges": ["Claude Code", "mcp-remote"],
          "code": MCP_SNIPPETS.claudeCodeToken
        }
      ]
    },
    {
      "id": "dev-project-layout",
      "title": "Estrutura do projeto e convenções",
      "icon": "📁",
      "items": [
        {
          "title": "Directórios",
          "content": "src/app/ (Next.js App Router), src/lib/ ( lógica de negócios), src/componentes/ (UI), prisma/ (schema, migrações, seed), e2e/ (testes Playwright + dispositivos), bin/ (binários externos de emparelhamento). A localização '@/' aponta para 'src/'."
        },
        {
          "title": "Leia CLAUDE.md e AGENTS.md",
          "content": "Ambos os arquivos nas regras do projeto repo root cover. Eles sinalizam que Next.js 16 tem quebrando alterações — consulte node modules/next/dist/docs/ antes de escrever novo código de framework."
        },
        {
          "title": "Pilha Técnica",
          "content": "Next.js 16 (App Router, Server Components), TypeScript, Prisma 7 + PostgreSQL 16, NextAuth v5 (JWT + Credentials, bcryptjs), Zod v4, React Hook Form, Tailwind v4, shadcn/ui (Base UI), Vitest, bbpPairings v6 (external)."
        }
      ]
    },
    {
      "id": "dev-scripts",
      "title": "Programas NPM",
      "icon": "📦",
      "items": [
        {
          "title": "Dev, Build, Lint",
          "content": "npm run dev (dev server on localhost:3000), npm run build (produção build), npm run lint (ESLint), npm test (Vitest run-once), npm run test:watch (Vitest watch)."
        },
        {
          "title": "Obter Binários Externos",
          "content": "npm run install-bbp baixa o binário do bbpPairings para ./bin/. npm run install-javafo baixa o programa alternativo JaVaFo. Sem eles, a geração de emparelhamentos do sistema suíço falha."
        },
        {
          "title": "Dados de exemplo (seed)",
          "content": "npm run seed executa prisma/seed.ts e cria cerca de 70 torneios de demonstração dos sete tipos de torneio (todos os estados), além de um evento e duas listas de rating. Todos têm o prefixo 'DEMO ' (slugs 'demo-…'); as linhas 'TEST ' de um seed antigo são limpas. A versão offline carrega os mesmos dados a partir da sua lista de torneios vazia ('Carregar torneios de demonstração') e remove depois exatamente esses dados."
        },
        {
          "title": "Testes de Fim a Fim",
          "content": "npm run test:e2e inicia a suíte Playwright via ./e2e/run.sh. test:e2e:api executa apenas o driver da API, test:e2e:ui apenas o driver da interface. Ambos usam as mesmas fixtures de e2e/fixtures/."
        }
      ]
    },
    {
      "id": "dev-prisma",
      "title": "Banco de dados e Prisma",
      "icon": "🗄️",
      "items": [
        {
          "title": "Criar uma Migração",
          "content": "npx prisma migrar dev --name <name> gera uma nova migração do prisma/schema modificado. prisma e aplica-o ao dev DB."
        },
        {
          "title": "Regenerar o Cliente",
          "content": "npx prisma gera atualizações do cliente Prisma gerado. Caminho de saída: src/generado/prisma — por convenção o cliente vive lá, não em nod modules."
        },
        {
          "title": "Modelos de Esquema",
          "content": "Modelos principais: Usuário, Torneio, Jogador, Equipe/Membro da equipe, Rodada, Emparelhamento, TeamPairing/BoardPairing. Configuração: TiebreakConfig, CategoryConfig, PrizeConfig, ReportLayout. Admin/ops: JobRun, Colaborador de Torneios, Notificação de Erro, BackupHeartbeat, MagicLinkToken, PasswordResetToken."
        },
        {
          "title": "Postgres locais",
          "content": "Docker compõe -d inicia o recipiente PostgreSQL 16 mais o backup e os sidecars OOM-watcher. O perfil do Caddy ativa-se apenas em 'prod'."
        }
      ]
    },
    {
      "id": "dev-tests",
      "title": "Testes",
      "icon": "🧪",
      "items": [
        {
          "title": "Configuração do Vitest",
          "content": "vitest.config.ts tem globals habilitados (sem descrição/it/expect importações necessárias) e conhece o alias '@/'. Arquivo de configuração: src/test/setup-intl.ts (dispositivos i18n)."
        },
        {
          "title": "Executar um teste único",
          "content": "npx vitest execute src/lib/category — todo o diretório. npx vitest run src/lib/tiebreak/koya.test.ts — um arquivo. Testes ao vivo em tests / pastas ao lado da fonte."
        },
        {
          "title": "Fixtures TRF do mundo real",
          "content": "e2e/fixtures/ detém 11 arquivos reais da SwissChess TRF para o arnês de fumaça. Ao alterar o formato de arquivo I/O, teste sempre contra arquivos de produtores reais, não apenas amostras artesanais.",
          "badges": [
            "TRF",
            "Real-world"
          ]
        },
        {
          "title": "Playwright (E2E)",
          "content": "e2e/run.sh conhece os drivers 'api' e 'ui'. O padrão de estratégia permite que o mesmo caso de teste seja executado como uma solicitação HTTP ou através da UI — feedback rápido e regressão realista em uma suíte."
        }
      ]
    },
    {
      "id": "dev-extending",
      "title": "Pontos de Extensão",
      "icon": "🧩",
      "items": [
        {
          "title": "Adicionar um motor de emparelhamento",
          "content": "Criar um novo motor que implemente a interface do motor em src/lib/pairing/ e registá-lo no engine.ts fábrica. Comunicação é via TRF (trf-writer.ts e output-parser.ts) — Round-Robin usa tabelas Berger em vez disso e não precisa de binário externo."
        },
        {
          "title": "Adicionar um desempate",
          "content": "Escreva uma função pura em src/lib/tiebreak/ com assinatura (contexto: TiebreakContext) => number[] e registre-a em registry.ts. Para variantes de equipe espelha-lo em team-registry.ts/team-calculator.ts. Testes no tests /."
        },
        {
          "title": "Categoria Filtros",
          "content": "src/lib/category/ define os quatro tipos de filtro: AGE (juventude), AGE_MIN (veteranos), RATING e GRADE (intervalo de anos escolares). Novos filtros seguem o mesmo padrão: função pura + esquema Zod em src/lib/validations/."
        }
      ]
    },
    {
      "id": "dev-i18n",
      "title": "Internacionalização",
      "icon": "🌍",
      "items": [
        {
          "title": "Configuração do next-intl",
          "content": "next-intl com local padrão alemão, baseado em cookies, sem prefixo de URL. Traduções vivem em mensagens/de.json e mensagens/en.json. Lado do servidor via getTranslations() de next-intl/server."
        },
        {
          "title": "A Página de Ajuda Está Separada",
          "content": "Esta página de Ajuda (src/app/help/content.ts) tem intencionalmente seus próprios literais (conteúdoDe e conteúdoEn), não em mensagens/. Isso mantém os textos de ajuda no aplicativo e a visão geral de ajuda dissociada — o teste src/i18n/ tests /tournament-help-keys.test.ts protege o limite."
        }
      ]
    },
    {
      "id": "dev-instrumentation",
      "title": "Instrumentação e autenticação",
      "icon": "🔬",
      "items": [
        {
          "title": "Ganchos de Inicialização do Servidor",
          "content": "src/instrumentation.ts implementa Next.js' register() (validation env, admin bootstrap, DWZ + backup-purge crons, unhandledRejection/uncaughtException handlers) e onRequestError(), que encaminha erros de route-handler para o notificador de administrador."
        },
        {
          "title": "Auth Helpers",
          "content": "src/lib/auth-helpers.ts fornece requireAuth(), requireTournamentAccess() (propriedade + verificação colaboradora) e requireAdmin() (papel ADMIN). As rotas API devem ser sempre vigiadas por um desses ajudantes em vez de verificações ad-hoc."
        },
        {
          "title": "Notificador de administração",
          "content": "O ponto de entrada central para as indicações é o src/lib/notify/notify-admin.ts. Ele nunca lança, deduplica por impressão digital+categoria+janela, e é conectado através de SMTP. As categorias são mantidas em src/lib/notify/categories.ts (HTTP 5XX, Backup FAILURE, IMPORT FAILURE, UNCAUTHT EXCEPTION, OOM)."
        }
      ]
    }
  ]
};
