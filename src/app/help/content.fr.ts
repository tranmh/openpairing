import type { HelpContent } from "./content";
import { API_TOKENS_URL, MCP_SNIPPETS } from "./mcp-snippets";

// ─── French ─────────────────────────────────────────────

export const contentFr: HelpContent = {
  pageTitle: "Aide",
  pageSubtitle:
    "Bienvenue sur OpenPairing — le système de gestion de tournois d'échecs. Vous trouverez ici un aperçu de toutes les fonctionnalités.",
  tocTitle: "Sommaire",
  playerSectionTitle: "Pour les joueurs, parents et entraîneurs",
  arbiterSectionTitle: "Pour les arbitres et directeurs de tournoi",
  adminSectionTitle: "Pour les administrateurs",
  developerSectionTitle: "Pour les développeurs",
  playerSection: [
    {
      id: "public-tournament-view",
      title: "Page publique du tournoi",
      icon: "🌐",
      items: [
        {
          title: "Classement et rangs en direct",
          content:
            "Chaque tournoi publié dispose de sa propre page publique. Vous pouvez consulter à tout moment le classement actuel avec les points et les scores de départage, sans avoir à vous connecter.",
        },
        {
          title: "Appariements",
          content:
            "La page des appariements affiche les rondes actuelles et passées — qui joue contre qui, les numéros d'échiquier et les résultats.",
        },
        {
          title: "Tableau croisé",
          content:
            "Le tableau croisé présente d'un seul coup d'œil tous les résultats individuels entre les joueurs. Particulièrement utile pour les tournois à la ronde.",
        },
        {
          title: "Liste des joueurs",
          content:
            "Une liste complète de tous les joueurs inscrits avec leurs classements (Elo, DWZ) et leur appartenance à un club.",
        },
        {
          title: "Événements et tournois associés",
          content:
            "Plusieurs tournois peuvent être regroupés au sein d'un même événement (p. ex. Open + U18 + Seniors le même week-end, ou Standard + Blitz lors du même festival). Rendez-vous sur /public/events/[slug] pour accéder au hub commun avec un aperçu et des liens vers chaque sous-tournoi. Sur chaque page de tournoi, une barre de pastilles au-dessus de la navigation liste les tournois associés — un clic permet de passer de l'un à l'autre sans rouvrir le hub.",
          badges: ["Events", "Hub", "Sibling switcher"],
        },
        {
          title: "Notifications pour les nouvelles rondes",
          content:
            "Sur la page publique du tournoi, touchez « M'avertir », autorisez les notifications, recherchez votre nom (ou votre numéro de départ) et enregistrez — sans compte ni e-mail. Vous pouvez choisir jusqu'à 20 joueurs par tournoi (par ex. en tant que parent ou entraîneur), des équipes dans les tournois par équipes, ou « Tout le tournoi ». Une confirmation arrive juste après l'enregistrement ; si elle n'arrive pas, votre appareil bloque les notifications. Dès que l'arbitre apparie une ronde, vous recevez une notification par joueur avec l'échiquier, la couleur et l'adversaire (ou « exempt ») ; pour les équipes, la rencontre et — une fois la composition saisie — l'échiquier et la couleur. Si l'arbitre modifie les appariements, une notification « modification » remplace la précédente, mais seulement pour les joueurs concernés ; si la ronde est supprimée, elle indique « retirés ». Dans les tournois toutes rondes, la première ronde arrive immédiatement, chaque ronde suivante dès que la précédente est terminée. Les résultats et les classements ne sont pas envoyés ; une notification datant de plus de 2 heures est abandonnée.",
          badges: ["Push", "No account"],
        },
        {
          title: "Notifications : iPhone, arrêt, par appareil",
          content:
            "Sur iPhone et iPad (iOS 16.4 ou version ultérieure), les notifications ne fonctionnent que pour les sites ajoutés à l'écran d'accueil : dans Safari, touchez Partager, choisissez « Sur l'écran d'accueil », ouvrez la nouvelle icône et touchez-y « M'avertir ». Pour arrêter, ouvrez de nouveau « M'avertir » et retirez des noms ou choisissez « Arrêter toutes les notifications » ; vous pouvez aussi bloquer les notifications dans le navigateur. Tout s'arrête automatiquement 14 jours après le tournoi. Votre sélection ne s'applique qu'à l'appareil sur lequel vous l'avez enregistrée — sur un deuxième téléphone, configurez-la sur celui-ci. Si l'arbitre restaure une sauvegarde du tournoi, les sélections sont perdues et vous devez les enregistrer à nouveau.",
          badges: ["iPhone", "Per device"],
        },
      ],
    },
    {
      id: "kiosk-display",
      title: "Affichage kiosque dans la salle de jeu",
      icon: "📺",
      items: [
        {
          title: "Qu'est-ce que le kiosque ?",
          content:
            "Le kiosque est une vue plein écran épurée pour les téléviseurs ou vidéoprojecteurs de la salle de jeu. Il fait défiler automatiquement les appariements, le classement, les derniers résultats, le tableau croisé, le tableau KO et le classement par équipes — sans barre de navigation, sans bandeau d'impression. Ouvrez directement /public/kiosk/<slug>, ou laissez l'arbitre utiliser la page de configuration.",
          badges: ["Full-screen", "Auto-rotate"],
        },
        {
          title: "Saisir un résultat depuis le kiosque",
          content:
            "Lorsque l'arbitre active la saisie des résultats (submit=1 dans l'URL du kiosque), vous pouvez toucher votre nom, voir votre appariement et déclarer le résultat (Blancs / Nulle / Noirs). La déclaration apparaît comme « En attente » dans le tableau de bord de l'arbitre, qui la valide.",
          badges: ["Tap-to-search", "Teams: no"],
        },
        {
          title: "Pages externes",
          content:
            "Le kiosque peut aussi faire défiler des pages web externes (sites de sponsors, horaires, fédérations) entre les vues du tournoi, via iframe. Certains sites bloquent l'intégration en iframe — cela devient visible à l'exécution.",
        },
      ],
    },
    {
      id: "online-registration",
      title: "Inscription en ligne",
      icon: "📝",
      items: [
        {
          title: "Auto-inscription",
          content:
            "Si le directeur du tournoi a activé l'inscription en ligne, vous pouvez vous inscrire directement via la page publique du tournoi. Saisissez votre nom, votre club et, éventuellement, votre identifiant FIDE ou votre numéro de classement national.",
        },
        {
          title: "Recherche de joueur DSB",
          content:
            "Lors de l'inscription, vous pouvez rechercher votre nom dans la base de données de la Fédération allemande des échecs. Votre classement DWZ et vos données de club sont alors remplis automatiquement.",
          badges: ["DSB"],
        },
        {
          title: "Statut de l'inscription",
          content:
            "Selon les réglages, votre inscription sera examinée et approuvée par le directeur du tournoi, ou acceptée immédiatement.",
        },
      ],
    },
    {
      id: "player-portal",
      title: "Portail joueur et compte",
      icon: "🔑",
      items: [
        {
          title: "Accès par Magic Link",
          content:
            "Via le portail joueur, vous pouvez consulter vos données personnelles de tournoi. L'accès se fait par un magic link envoyé à votre adresse e-mail — aucun mot de passe nécessaire.",
        },
        {
          title: "Aperçu personnel",
          content:
            "Dans le portail, vous voyez vos appariements, vos résultats et votre classement actuel. Restez informé tout au long du tournoi.",
        },
        {
          title: "Compte joueur (PLAYER)",
          content:
            "L'inscription à un tournoi crée automatiquement pour vous un compte PLAYER sans mot de passe. Connectez-vous sur /login avec un magic link envoyé à votre e-mail — aucun mot de passe et aucune étape d'inscription séparée.",
          badges: ["Passwordless"],
        },
        {
          title: "/me — Votre tableau de bord",
          content:
            "/me liste tous les tournois auxquels vous êtes inscrit, avec le classement en direct et votre prochain appariement. Les parents et entraîneurs gérant plusieurs joueurs inscrits obtiennent une mise en page multi-joueurs qui affiche une carte par joueur.",
          badges: ["Single", "Multi"],
        },
        {
          title: "Inscrire plusieurs joueurs",
          content:
            "Les parents et entraîneurs peuvent inscrire plusieurs joueurs en une seule opération. La relation (soi-même, enfant, protégé) est enregistrée — pour « soi-même », le profil public est revendiqué automatiquement ; pour les enfants, la revendication du profil est conservée afin que l'enfant la fasse plus tard.",
          badges: ["Parents", "Trainers"],
        },
        {
          title: "Émanciper un enfant vers son propre compte",
          content:
            "Une fois qu'un enfant est assez grand, le flux de séparation le transfère du compte parent/entraîneur vers son propre compte PLAYER. Toutes les fiches joueur et le profil public sont transférés ; un journal d'audit enregistre l'opération.",
          badges: ["Split"],
        },
      ],
    },
    {
      id: "player-profile",
      title: "Profil public du joueur",
      icon: "🪪",
      items: [
        {
          title: "Page de profil /public/players/…",
          content:
            "Chaque joueur dispose d'une page de profil public avec un graphique de carrière DWZ, des statistiques à vie (taux de victoire par tranche de classement, équilibre des couleurs, principaux adversaires) et la liste complète des tournois disputés.",
        },
        {
          title: "Revendiquer un profil",
          content:
            "Un profil non revendiqué est une page légère en lecture seule avec un bouton « Revendiquer ». Vous pouvez le revendiquer par lien e-mail ou directement sur place à l'aide d'un code de présence délivré par l'arbitre.",
          badges: ["Email-Claim", "Walk-In"],
        },
        {
          title: "Badges et récompenses",
          content:
            "Les profils collectent des badges par tournoi (p. ex. héros de l'échiquier, tombeur de géant, derby de club) et des badges cumulatifs sur l'ensemble des événements.",
        },
        {
          title: "Reconnaissance du joueur de retour",
          content:
            "Si vous vous inscrivez avec une adresse e-mail que le système connaît déjà, il vous reconnaît comme joueur de retour et fait apparaître vos données existantes ainsi qu'une invitation à « revendiquer le profil ».",
        },
      ],
    },
    {
      id: "player-highlights",
      title: "Temps forts, rappels et rapports",
      icon: "✨",
      items: [
        {
          title: "Temps forts et cartes à partager",
          content:
            "Une fois les résultats notables confirmés, le système crée des temps forts (tombeur de géant, série de victoires, derby de club, héros de l'échiquier) ainsi que des cartes OG partageables en 1200×630 (fil d'actualité) et 1080×1920 (story).",
          badges: ["Giant-Slayer", "Streak", "Club-Derby", "Board-Hero"],
        },
        {
          title: "E-mails de publication de ronde",
          content:
            "Lorsqu'une ronde est publiée, vous recevez un e-mail avec votre appariement — numéro d'échiquier, couleur et informations sur l'adversaire, directement dans votre boîte de réception.",
        },
        {
          title: "Rappels J-7 / J-1",
          content:
            "Un cron envoie des rappels une semaine et un jour avant le tournoi pour que personne n'oublie de se présenter.",
          badges: ["Cron"],
        },
        {
          title: "Rapport de fin de tournoi",
          content:
            "Après la fin de l'événement, vous recevez un rapport personnel avec vos résultats, l'aperçu DWZ, votre classement final et tous les temps forts que vous avez obtenus.",
        },
        {
          title: "Se retirer ou demander un bye",
          content:
            "Depuis le portail, vous pouvez vous retirer ou demander un bye. Les demandes vont directement au directeur du tournoi.",
          badges: ["Withdrawal", "Bye Request"],
        },
        {
          title: "Contestation de résultat",
          content:
            "Si un résultat confirmé est erroné, vous pouvez le contester depuis le portail. L'arbitre voit la contestation sur son tableau de bord et tranche.",
          badges: ["Dispute"],
        },
      ],
    },
    {
      id: "player-data-rights",
      title: "Vos données et vos droits (RGPD)",
      icon: "🔒",
      items: [
        {
          title: "Export des données",
          content:
            "Depuis le portail, vous pouvez télécharger un fichier JSON signé contenant toutes vos données stockées — portabilité des données au titre de l'article 20 du RGPD.",
          badges: ["Art. 20"],
        },
        {
          title: "Effacement avec délai de grâce de 7 jours",
          content:
            "Vous pouvez demander la suppression. Après un délai de grâce de 7 jours, les données sont anonymisées et les enregistrements dépendants (inscriptions, résultats) sont traités en cascade correctement — les résultats historiques des tournois restent statistiquement intacts.",
          badges: ["Anonymisation"],
        },
      ],
    },
    {
      id: "check-in-en",
      title: "Pointage",
      icon: "✅",
      items: [
        {
          title: "Pointage par QR Code",
          content:
            "Si le directeur du tournoi a activé le pointage, vous pouvez vous enregistrer sur place via un QR code. Cela permet aux organisateurs de savoir qui est présent.",
        },
      ],
    },
    {
      id: "result-submission",
      title: "Saisie des résultats",
      icon: "📊",
      items: [
        {
          title: "Soumettre des résultats",
          content:
            "Selon les réglages du tournoi, vous pouvez soumettre vous-même le résultat de votre partie après celle-ci. Il existe trois modes :",
        },
        {
          title: "Mode : Validation par l'arbitre",
          content:
            "Vous soumettez le résultat et l'arbitre l'examine puis le confirme. Tant qu'il n'est pas confirmé, il reste enregistré comme proposition.",
          badges: ["Arbiter Approve"],
        },
        {
          title: "Mode : Double confirmation",
          content:
            "Les deux joueurs doivent confirmer le résultat. Si les déclarations ne concordent pas, une contestation est créée pour que l'arbitre la tranche.",
          badges: ["Both Confirm"],
        },
        {
          title: "Mode : Saisie directe",
          content:
            "Le résultat soumis est immédiatement accepté — aucune confirmation supplémentaire requise.",
          badges: ["Direct Submit"],
        },
      ],
    },
    {
      id: "standings-tiebreaks",
      title: "Classement et départages",
      icon: "🏆",
      items: [
        {
          title: "Comment fonctionne le classement ?",
          content:
            "Les joueurs sont d'abord triés selon les points. En cas d'égalité de points, les scores de départage déterminent le classement final.",
        },
        {
          title: "Buchholz",
          content:
            "Le score Buchholz est la somme des points de tous vos adversaires. Plus vos adversaires sont forts, plus votre Buchholz est élevé. Le Buchholz Cut 1 retire le score de l'adversaire le plus faible.",
          badges: ["Swiss"],
        },
        {
          title: "Sonneborn-Berger (SB)",
          content:
            "Le score Sonneborn-Berger compte la totalité des points des adversaires que vous avez battus et la moitié des points des adversaires avec qui vous avez fait nulle. Particulièrement courant dans les tournois à la ronde.",
          badges: ["Round Robin"],
        },
        {
          title: "Autres départages",
          content:
            "OpenPairing prend en charge plus de 25 systèmes de départage différents, dont le Score cumulatif (Progressive Score), la Performance, le FIDE Fine, le système Koya, la Confrontation directe et bien d'autres.",
        },
        {
          title: "Aperçu DWZ (non officiel)",
          content:
            "La colonne « Aperçu DWZ » affiche le nouveau classement DWZ allemand estimé de chaque joueur après chaque ronde, sur la base des parties terminées. Elle applique le DSB Wertungsordnung (Anhang 1.2 : coefficient de développement avec accélération pour les moins de 20 ans et freinage pour les joueurs en dessous de DWZ 1300 ayant un résultat négatif). Les forfaits et byes sont exclus. La DWZ officielle n'est fixée que par l'évaluation du DSB — cet aperçu n'a aucune valeur contraignante. Cliquez sur le nom d'un joueur dans le classement pour voir le graphique ronde par ronde.",
          badges: ["DSB", "Preview"],
        },
        {
          title: "Classement en direct vs. classement de départ",
          content:
            "Dans les longs tournois (p. ex. les championnats de club semestriels), le DWZ ou l'Elo peut changer entre les rondes. Le classement affiche alors à la fois le classement figé au début du tournoi (utilisé pour le tirage au sort et les départages) et le classement en direct actuel, côte à côte, lorsqu'ils divergent. Les appariements et les départages conformes à la FIDE continuent d'utiliser le classement de départ ; seul l'affichage suit la valeur en direct.",
          badges: ["Start", "Live"],
        },
      ],
    },
    {
      id: "reading-crosstable",
      title: "Lire le tableau croisé",
      icon: "📋",
      items: [
        {
          title: "Que montre le tableau croisé ?",
          content:
            "Le tableau croisé présente tous les résultats entre les joueurs sous forme de matrice. Chaque cellule contient le résultat contre l'adversaire concerné (1 = victoire, ½ = nulle, 0 = défaite). C'est l'aperçu central, en particulier dans les tournois à la ronde.",
        },
      ],
    },
    {
      id: "multi-stage-tournaments",
      title: "Tournois à plusieurs étapes",
      icon: "🔗",
      items: [
        {
          title: "Qualification et finale en un seul tournoi",
          content:
            "Certains tournois se déroulent en plusieurs étapes : d'abord une qualification (système suisse ou groupes toutes rondes), puis une étape finale à élimination directe ou sous forme de tableau de classement. Cela reste un seul tournoi avec une seule adresse publique : vous n'avez jamais à passer d'une page de tournoi à une autre.",
          badges: ["1 tournament", "several stages"],
        },
        {
          title: "Onglets d'étape",
          content:
            "Une barre d'onglets listant toutes les étapes se trouve au-dessus du classement, des appariements et du tableau croisé. Chaque étape a son propre tableau ; les numéros de ronde se suivent sur l'ensemble du tournoi. Changer d'étape conserve la vue et le filtre de catégorie actuels et ne réinitialise que la sélection de la ronde. Une étape à élimination directe n'a pas de tableau croisé : elle affiche le tableau du KO à la place.",
        },
        {
          title: "Classement final sur toutes les étapes",
          content:
            "Une fois la dernière étape terminée, l'onglet 'Classement final' apparaît. Il fusionne chaque étape en une seule table de clôture: celui qui est arrivé le plus loin termine devant tous ceux qui ont été éliminés plus tôt, et à l'intérieur d'une étape, le classement décide. Avant cela, une note explique que le classement final n'est arrêté qu'après la dernière étape.",
          badges: ["Final ranking"],
        },
        {
          title: "Barrage et ronde de classement",
          content:
            "Si des participants sont à égalité de points et sur tous les départages à la limite de qualification, l'arbitre peut insérer un barrage — une courte étape à part entière qui ne décide que des places disputées ; elle est signalée comme barrage dans la barre d'onglets. Dans une ronde de classement, personne n'est éliminé : on continue à jouer après une défaite jusqu'à ce que toutes les places soient attribuées.",
          badges: ["Playoff", "Placement round"],
        },
      ],
    },
    {
      id: "player-rankings",
      title: "Classements & Statistiques des joueurs",
      icon: "🧮",
      items: [
        {
          title: "Classements de DWZ et Elo",
          content:
            "/public/players/rankings propose des listes de classement construites à partir des listes allemandes importées du DWZ et de la FIDE, filtrables par type de classement, fédération, état, ville, club, tranche d'âge et sexe. Des pages de destination prêtes à l'emploi existent pour l'Allemagne, chaque État fédéral, les femmes, les U8 à U25, les seniors 50+/65+ et Elo standard/rapide/blitz. Les joueurs inactifs sont masqués par défaut; les 10 000 premières places sont accessibles (50 par page).",
          badges: ["DWZ", "Elo", "Filters"],
        },
        {
          title: "Chercheur de talents",
          content:
            "Le détecteur de talents liste les jeunes joueurs ayant le plus progressé dans le centile de leur année de naissance sur 1, 3, 6 ou 12 mois — les courbes ascendantes ressortent avant le classement absolu. Les joueurs sans historique de classement suffisant n'apparaissent tout simplement pas.",
        },
        {
          title: "Classement ajusté à l'âge (indice de talent)",
          content:
            "Le classement ajusté à l'âge est le classement d'un joueur moins le classement médian de toutes les personnes nées la même année : une valeur positive signifie plus fort qu'un joueur typique de cet âge. La liste est triée par centile d'âge afin que les jeunes forts ne soient pas noyés parmi des adultes plus forts. Les années de naissance comptant moins de 30 joueurs classés sont exclues.",
          badges: ["Cohort median"],
        },
        {
          title: "Carte centile",
          content:
            "La carte des centiles montre, pour chaque année de naissance, le classement aux 5e, 10e, 25e, 50e, 75e, 90e et 95e centiles — « qu'est-ce qu'être bon à mon âge ? ». Elle décrit les joueurs qui existent aujourd'hui et n'est explicitement pas une prévision de l'évolution d'un classement avec l'âge.",
        },
        {
          title: "Joueurs sous-estimés",
          content:
            "Cette liste compare la performance en tournoi sur cette plateforme avec la DWZ publiée : performance (classement moyen des adversaires + 400 × (victoires − défaites) / parties) moins DWZ, sur une fenêtre glissante de 12 mois, cadence classique uniquement, au moins 10 parties comptant pour le classement. Les forfaits, les exempts et les adversaires non classés ne comptent pas.",
          badges: ["Perf gap", "min. 10 games"],
        },
        {
          title: "Enregistrements jalons",
          content:
            "Les listes « les plus jeunes à atteindre 1 200 / 1 400 / 1 600 / 1 800 / 2 000 / 2 200 » montrent qui a franchi le plus tôt un seuil de classement. Le relevé n'a commencé qu'en juillet 2026, les listes se remplissent donc au fil du temps ; les âges sont calculés à partir de l'année de naissance (les sources n'indiquent pas la date de naissance) et toute personne déjà au-dessus du seuil au début du relevé est masquée par défaut.",
          badges: ["since July 2026"],
        },
        {
          title: "D'où viennent les chiffres",
          content:
            "Chaque liste est dérivée des listes de classement DWZ et FIDE importées et recalculée après chaque import : la DWZ chaque jour où le portail de classement livre des données modifiées, la FIDE chaque mois. Il s'agit d'une présentation non officielle ; seules les publications de la Fédération allemande des échecs et de la FIDE font foi. Les centiles, les valeurs ajustées à l'âge et les comparaisons de paliers nécessitent au moins 30 joueurs par année de naissance, sinon le champ reste vide. La région et le club proviennent de la clé de club DWZ ; les joueurs uniquement FIDE n'ont donc pas de région.",
        },
      ],
    },
    {
      id: "clubs-and-overall-stats",
      title: "Clubs & Statistiques Générales",
      icon: "🏛️",
      items: [
        {
          title: "Annuaire des clubs",
          content:
            "/public/clubs vous permet de rechercher des clubs par nom, code postal ou ville et de trier par nombre de membres, DWZ moyen, Elo moyen ou nom. Chaque page du club affiche le nombre de membres, les moyennes DWZ/Elo et les meilleures notes, une carte de localisation et la liste des membres.",
        },
        {
          title: "Indice de développement de la jeunesse",
          content:
            "L'indice de développement de la jeunesse classe les clubs en fonction de la progression des juniors plutôt que de la force du haut du conseil d'administration: centile médian de gain des membres U25 sur 12 mois, effectif U25, nombre des 10 % des juniors les plus performants et score médian ajusté en fonction de l'âge. Seuls les clubs comptant suffisamment de membres actifs U25 sont répertoriés; les chiffres proviennent de la liste DWZ.",
          badges: ["U25", "DWZ"],
        },
        {
          title: "Page de statistiques",
          content:
            "/public/stats résume chaque liste de classement importée: nombre de clubs, joueurs classés DWZ et Elo, deux histogrammes de répartition des classements et les meilleurs clubs par DWZ moyen et Elo moyen.",
        },
        {
          title: "Exporter l'impression &",
          content:
            "Chacune de ces listes peut être exportée au format JSON et possède sa propre vue d'impression, pratique pour les rapports de club et les demandes de financement pour la jeunesse.",
          badges: ["JSON", "Print"],
        },
      ],
    },
    {
      id: "more-features",
      title: "Autres fonctionnalités pour les joueurs",
      icon: "✨",
      items: [
        {
          title: "Tournois à élimination directe (Knockout)",
          content:
            "Les tournois à élimination directe sont affichés sous forme de tableau. Une défaite et vous êtes éliminé (ou vous passez dans le tableau des perdants en double élimination). Les têtes de série sont généralement désignées selon le classement. Certains événements prévoient aussi un match pour la 3e place.",
          badges: ["Knockout", "Knockout Team"],
        },
        {
          title: "Tournois WAM",
          content:
            "Le WAM (mode d'égalisation viennois) répartit les joueurs en groupes qui jouent en tournoi à la ronde entre eux. Chaque groupe possède sa propre table de classement. Certains événements WAM sont suivis d'une phase à élimination directe entre les vainqueurs de groupe.",
          badges: ["WAM"],
        },
        {
          title: "Inscription sur invitation uniquement",
          content:
            "Certains tournois sont marqués comme étant sur invitation uniquement. L'inscription ne fonctionne alors que via un lien d'invitation que l'organisateur vous envoie personnellement. Le tournoi reste visible publiquement, mais vous ne pouvez pas vous inscrire sans le jeton.",
          badges: ["Invite-Only"],
        },
        {
          title: "Installer l'application et accès hors ligne",
          content:
            "OpenPairing est une PWA : vous pouvez l'installer comme une application depuis votre navigateur (icône dans la barre d'adresse sur ordinateur, « Ajouter à l'écran d'accueil » sur mobile). Les pages publiques des tournois — classement, appariements, tableau croisé, liste des joueurs — restent consultables hors ligne une fois chargées.",
          badges: ["PWA", "Offline"],
        },
        {
          title: "Magic Link expiré",
          content:
            "Les magic links du portail joueur ont une validité limitée. Si votre lien ne fonctionne plus, demandez-en simplement un nouveau depuis le portail — il est envoyé immédiatement par e-mail.",
        },
        {
          title: "Adapté au mobile et à l'impression",
          content:
            "Les pages publiques des tournois sont optimisées pour les smartphones et embarquent une feuille de style d'impression dédiée, afin que les classements et appariements soient nets sur papier sur place.",
        },
        {
          title: "Partager plutôt qu'imprimer",
          content:
            "Une boîte de dialogue de confirmation « Économisez du papier » apparaît avant chaque impression, en affichant l'URL en direct, un bouton de copie et un QR code : les spectateurs le scannent sur leur téléphone et voient le classement, les appariements et le tableau croisé en direct — sans papier. L'impression reste à un clic si vous en avez vraiment besoin. Chaque page imprimée porte aussi un discret bandeau « Live : … » avec l'URL.",
          badges: ["Save paper", "Confirm dialog"],
        },
        {
          title: "Page d'accueil avec recherche et filtres",
          content:
            "La page d'accueil publique propose un temps fort en direct, quatre tuiles de statistiques, une recherche temporisée (debounced) et des filtres (format, statut, tri) avec un état synchronisé dans l'URL. La barre latérale comporte un fil d'activité, des classements inter-tournois et un widget d'abonnement iCal/RSS.",
          badges: ["Search", "Filter", "iCal", "RSS"],
        },
        {
          title: "Enregistrer des tournois",
          content:
            "Touchez l'étoile ⭐ sur n'importe quelle carte pour enregistrer des tournois de façon anonyme dans un cookie (op2_saved, max. 50 identifiants). Une rangée « Enregistrés » sur la page d'accueil les fait réapparaître.",
        },
        {
          title: "Bascule de mode (Public ↔ Édition)",
          content:
            "Lorsque vous êtes connecté, une bascule Œil/Clé est toujours visible — elle permet de passer de la vue publique à la page d'édition du tournoi actuel. Les pages publiques des tournois affichent aussi une pastille « Éditer » pour les propriétaires et les administrateurs.",
          badges: ["Eye", "Wrench"],
        },
        {
          title: "Mentions légales et confidentialité",
          content:
            "Les mentions légales se trouvent sur /impressum et /datenschutz (pages réglementaires allemandes). Toutes deux sont accessibles sans connexion.",
        },
      ],
    },
  ],
  arbiterSection: [
    {
      id: "tournament-creation",
      title: "Création de tournoi",
      icon: "🏗️",
      items: [
        {
          title: "Formats de tournoi",
          content:
            "OpenPairing prend en charge sept formats : système suisse, tournoi à la ronde, système suisse par équipes (Swiss Team), tournoi à la ronde par équipes (RR Team), WAM (mode d'égalisation viennois), élimination directe (Knockout) et élimination directe par équipes (Knockout Team). Chaque format possède ses propres règles d'appariement et de décompte des points.",
          badges: ["Swiss", "Round Robin", "Swiss Team", "RR Team", "WAM", "Knockout", "Knockout Team"],
        },
        {
          title: "Cadences",
          content:
            "Choisissez entre Standard, Rapide et Blitz. La cadence détermine quelles listes de classement et quels calculs Elo s'appliquent.",
          badges: ["Standard", "Rapid", "Blitz"],
        },
        {
          title: "Réglages de base",
          content:
            "Définissez le nombre de rondes, le lieu, les dates, l'organisateur, l'arbitre principal et le directeur du tournoi. Vous pouvez aussi préciser si le tournoi est homologué FIDE et/ou homologué au niveau national.",
        },
        {
          title: "Slug public",
          content:
            "Attribuez un slug convivial (p. ex. « championnat-de-club-2026 ») pour l'URL publique du tournoi.",
        },
      ],
    },
    {
      id: "events",
      title: "Événements",
      icon: "📅",
      items: [
        {
          title: "Qu'est-ce qu'un événement ?",
          content:
            "Un événement regroupe plusieurs tournois sous une même ombrelle (p. ex. Open + U18 + Seniors le même week-end, ou Standard + Blitz lors du même festival). La relation est optionnelle (opt-in) — les tournois autonomes sans événement se comportent exactement comme avant.",
          badges: ["0..1:N", "Opt-in"],
        },
        {
          title: "Hub public de l'événement",
          content:
            "Chaque événement possède sa propre page publique sur /public/events/[slug] avec un aperçu, les dates clés et la liste de tous les sous-tournois. Joueurs et spectateurs atterrissent au même endroit et accèdent de là au bon sous-tournoi.",
        },
        {
          title: "Fil d'Ariane et barre de pastilles associées",
          content:
            "Lorsqu'un tournoi appartient à un événement, un fil d'Ariane avec le nom de l'événement et une barre de pastilles avec les tournois associés apparaissent au-dessus de la navigation par onglets — passage rapide d'un sous-tournoi à l'autre sans rouvrir le hub.",
          badges: ["Breadcrumb", "Pill switcher"],
        },
        {
          title: "Protection inter-propriétaires",
          content:
            "Créer ou rattacher un tournoi à un événement vérifie que vous êtes aussi propriétaire de l'événement. Un unique assistant testé (assertEventAttachable) couvre tous les chemins — POST/PUT sur /api/tournaments et le PUT ciblé /api/tournaments/[id]/event — afin qu'un arbitre ne puisse pas s'approprier l'événement d'un autre arbitre en s'y rattachant.",
          badges: ["Owner check"],
        },
      ],
    },
    {
      id: "player-management",
      title: "Gestion des joueurs",
      icon: "👥",
      items: [
        {
          title: "Ajouter des joueurs",
          content:
            "Ajoutez des joueurs individuellement avec leur nom, leur classement, leur club, leur identifiant FIDE et d'autres champs. Ou utilisez l'import en masse pour ajouter de nombreux joueurs en une fois.",
        },
        {
          title: "Recherche de joueur",
          content:
            "Recherchez dans la base de données DSB et dans les listes de classement importées (FIDE ou nationales) pour ajouter des joueurs avec les classements DWZ/Elo corrects. Par défaut, la recherche correspond au début du nom. Préfixez avec * pour rechercher n'importe où dans le nom.",
          badges: ["DSB", "FIDE"],
        },
        {
          title: "Tri et numérotation",
          content:
            "Les joueurs peuvent être retriés et renumérotés selon différents critères (p. ex. par classement, par nom ou par tête de série). Le mode de tri à l'affichage est configurable : classement national, classement international, les deux ou le maximum.",
          badges: ["Resort", "Renumber"],
        },
        {
          title: "Import en masse",
          content:
            "Importez des listes de joueurs depuis des fichiers CSV ou texte. La correspondance des colonnes est flexible.",
          badges: ["Bulk Import"],
        },
      ],
    },
    {
      id: "rating-lists",
      title: "Listes de classement",
      icon: "📊",
      items: [
        {
          title: "Listes FIDE",
          content:
            "Importez les listes officielles de classement FIDE pour Standard, Rapide et Blitz. Les listes sont stockées dans le système et utilisées pour la recherche de joueur et l'attribution des classements.",
          badges: ["FIDE Standard", "FIDE Rapid", "FIDE Blitz"],
        },
        {
          title: "Listes nationales",
          content:
            "Importez des listes de classement nationales (p. ex. DWZ). Elles sont également utilisées pour la recherche de joueur et l'attribution des classements.",
          badges: ["National"],
        },
      ],
    },
    {
      id: "mid-tournament-ratings",
      title: "Maintenance des classements pendant le tournoi",
      icon: "🪜",
      items: [
        {
          title: "Classement de départ figé (DWZ de tournoi)",
          content:
            "Lors de la génération de la ronde 1, le système enregistre un instantané du DWZ et de l'Elo actuels de chaque joueur dans ratingNationalAtStart / ratingInternationalAtStart. Les appariements, les départages conformes à la FIDE et l'évaluation de tournoi du DSB ne lisent ensuite que cet instantané — une actualisation ultérieure de la liste de classement ne peut donc pas modifier rétroactivement les appariements ou les classements terminés.",
          badges: ["atStart", "Frozen"],
        },
        {
          title: "Actualiser la liste de classement en cours de tournoi",
          content:
            "Les championnats de club semestriels rencontraient autrefois un verrou 409 dès que la ronde 1 avait commencé. Ce blocage a disparu — vous pouvez actualiser la liste DWZ / Elo en cours de tournoi. Seuls les classements en direct changent ; atStart reste intact, et chaque mise à jour est enregistrée comme TournamentAuditEvent (RATING_UPDATED_VIA_LIST).",
          badges: ["DWZ Sync", "Audit"],
        },
        {
          title: "Édition manuelle du joueur",
          content:
            "Les modifications directes via la boîte de dialogue « Éditer le joueur » fonctionnent aussi en cours de tournoi : les classements national et international sont modifiables, atStart est préservé. Une bannière d'information dans la boîte de dialogue le signale explicitement. Chaque modification manuelle est journalisée comme RATING_UPDATED_MANUALLY.",
          badges: ["Audit"],
        },
        {
          title: "Doubles colonnes et pastille d'avertissement de tri",
          content:
            "La table des joueurs affiche deux colonnes — Départ et Actuel — avec un indicateur de delta. Le tri par classement actuel affiche une pastille ambre avertissant que cet ordre de tri n'est pas conforme à la FIDE. Dans le classement, le classement actuel apparaît en ligne à côté de la valeur figée dès qu'ils divergent.",
          badges: ["Dual display", "Warning chip"],
        },
        {
          title: "Régénérer la liste de départ — Zone de danger",
          content:
            "Avant la ronde 1, /players/resort fonctionne sans restriction. En cours de tournoi, l'action requiert désormais une confirmation par slug (saisir le publicSlug) — un frein volontaire, car une nouvelle désignation des têtes de série peut perturber indirectement la répartition des échiquiers et des couleurs des rondes déjà jouées. Pour les formats liés à un calendrier (toutes rondes, toutes rondes par équipes, WAM, élimination directe, élimination directe par équipes), le système refuse d'emblée l'action avec un 409 — un helper de sécurité intégré (lib/resort-policy) met par défaut les nouveaux types de tournoi à BLOCKED, afin qu'un cas oublié ne puisse jamais corrompre silencieusement un tableau.",
          badges: ["Slug confirm", "Fail-safe", "Audit"],
        },
      ],
    },
    {
      id: "pairing-engines",
      title: "Moteurs d'appariement",
      icon: "🔀",
      items: [
        {
          title: "bbpPairings",
          content:
            "Le moteur d'appariement par défaut. Il implémente le système néerlandais officiel de la FIDE (FIDE Handbook C.04). Il s'exécute comme un binaire externe et est piloté via des fichiers TRF. Recommandé pour tous les tournois homologués FIDE.",
          badges: ["FIDE Dutch", "Default"],
        },
        {
          title: "JaVaFo",
          content:
            "Moteur d'appariement alternatif. Peut être utilisé en repli si bbpPairings n'est pas disponible.",
          badges: ["Alternative"],
        },
      ],
    },
    {
      id: "tiebreak-systems",
      title: "Systèmes de départage",
      icon: "⚖️",
      items: [
        {
          title: "Configuration",
          content:
            "Sous « Tiebreaks » dans la configuration du tournoi, vous pouvez définir les critères de départage dans l'ordre de votre choix. L'ordre détermine la priorité en cas d'égalité de points.",
        },
        {
          title: "Départages individuels (25+)",
          content:
            "Points, Buchholz, Buchholz Cut 1, Sonneborn-Berger, Score cumulatif, FIDE Fine, Confrontation directe, Points de match, Somme des classements des adversaires, Moyenne des classements des adversaires, Performance, Points de play-off, Points de partie + qualification, Plus de parties avec les Noirs, Plus grand nombre de victoires, Système Koya, Saisie manuelle, Système Arranz, Parties par ordre décroissant, Performance récursive au classement, Performance récursive moyenne, Performance au classement sans 2, Somme Buchholz variable, Résultats dans le même groupe de points.",
        },
        {
          title: "Départages par équipes",
          content:
            "Pour les tournois par équipes : Points de match d'équipe, Points de partie d'équipe, Buchholz d'équipe, Sonneborn-Berger d'équipe, Confrontation directe d'équipe.",
          badges: ["Team"],
        },
      ],
    },
    {
      id: "round-management",
      title: "Gestion des rondes",
      icon: "🔄",
      items: [
        {
          title: "Créer des rondes et générer les appariements",
          content:
            "Créez de nouvelles rondes et laissez le moteur d'appariement générer automatiquement les appariements. Le moteur tient compte des points, de l'attribution des couleurs et des exigences réglementaires.",
        },
        {
          title: "Saisir les résultats",
          content:
            "Saisissez les résultats directement sur la page des appariements : victoire des Blancs, victoire des Noirs, nulle, forfait (Blancs ou Noirs), bye (1, ½ ou 0 point), double forfait ou non joué.",
        },
        {
          title: "Clôturer et rouvrir les rondes",
          content:
            "Clôturez une ronde pour débloquer l'appariement de la suivante. Si nécessaire, vous pouvez rouvrir une ronde clôturée pour corriger des résultats.",
        },
        {
          title: "Régénérer les appariements",
          content:
            "Si un appariement est incorrect, il peut être entièrement régénéré. Attention : tous les résultats saisis seront perdus.",
        },
        {
          title: "Apparier automatiquement les joueurs restants",
          content:
            "Système suisse : appariez d'abord quelques échiquiers à la main dans l'éditeur (p. ex. dans une ronde créée avec « Apparier manuellement »), puis cliquez sur « Apparier le reste automatiquement ». Chaque échiquier complet est conservé tel quel ; le moteur apparie tous les autres joueurs selon les règles habituelles (paires interdites, protection de club, accélération). Les byes demandés sont respectés et un joueur en surnombre reçoit le bye. Les modifications non enregistrées sont d'abord sauvegardées.",
        },
        {
          title: "Exclusions de ronde",
          content:
            "Des joueurs individuels peuvent être exclus de certaines rondes (p. ex. en cas d'absence). Ils reçoivent alors un bye ou ne sont tout simplement pas appariés.",
          badges: ["Exclusions"],
        },
        {
          title: "Planification des rondes",
          content:
            "Planifiez la date et l'heure de chaque ronde. Le calendrier est affiché sur la page publique du tournoi et dans l'aperçu du tournoi.",
          badges: ["Schedule"],
        },
      ],
    },
    {
      id: "result-entry-modes",
      title: "Modes de saisie des résultats",
      icon: "📝",
      items: [
        {
          title: "Validation par l'arbitre",
          content:
            "Les joueurs soumettent les résultats, l'arbitre les examine et les confirme. Le mode le plus sûr pour les tournois officiels.",
          badges: ["Recommended"],
        },
        {
          title: "Double confirmation",
          content:
            "Les deux joueurs doivent confirmer le résultat. Si les soumissions sont en conflit, une contestation est créée pour que l'arbitre la tranche.",
        },
        {
          title: "Saisie directe",
          content:
            "Le résultat soumis est immédiatement accepté. Convient aux tournois informels ou aux événements internes au club.",
        },
        {
          title: "Gérer les soumissions",
          content:
            "Sous « Result Submissions », vous pouvez voir tous les résultats soumis, les confirmations et les contestations. Les contestations peuvent être tranchées directement par l'arbitre.",
        },
      ],
    },
    {
      id: "team-tournaments",
      title: "Tournois par équipes",
      icon: "🏅",
      items: [
        {
          title: "Gestion des équipes",
          content:
            "Créez des équipes et affectez les joueurs. L'ordre des échiquiers (board order) détermine quel joueur joue sur quel échiquier.",
          badges: ["Swiss Team", "RR Team"],
        },
        {
          title: "Appariements par échiquier",
          content:
            "Dans les matchs par équipes, les échiquiers de chaque appariement d'équipe sont attribués automatiquement. Les résultats sont enregistrés à la fois par échiquier et comme résultat d'équipe (points de partie et points de match).",
        },
        {
          title: "Décompte par équipes",
          content:
            "Le classement par équipes peut être trié selon les points de match (2/1/0 ou 3/1/0) et les points de partie. Des départages d'équipe dédiés (Buchholz, Sonneborn-Berger, Confrontation directe) sont disponibles.",
        },
      ],
    },
    {
      id: "categories-prizes",
      title: "Catégories et prix",
      icon: "🎖️",
      items: [
        {
          title: "Catégories d'âge (jeunes)",
          content:
            "Créez des catégories d'âge pour les classements jeunes (p. ex. U8, U10, U12). Les joueurs sont automatiquement affectés selon leur année de naissance.",
          badges: ["AGE"],
        },
        {
          title: "Catégories d'âge (seniors)",
          content:
            "Pour les classements seniors (p. ex. O50, O65), vous pouvez configurer des catégories à âge minimum.",
          badges: ["AGE_MIN"],
        },
        {
          title: "Catégories de classement Elo",
          content:
            "Regroupez les joueurs par tranches de classement (p. ex. U1400, U1800) pour des classements par catégorie distincts.",
          badges: ["RATING"],
        },
        {
          title: "Catégories par niveau scolaire",
          content:
            "Pour les tournois scolaires, regroupez les joueurs par niveau scolaire (p. ex. classes 1 à 4 ou 5 à 7) : une catégorie de niveau couvre une plage allant d'un niveau minimal à un niveau maximal (jusqu'à 13). Les joueurs sont affectés selon le niveau saisi pour eux (p. ex. 5, 5a, Kl. 5 ou une plage comme 3/4) ; un joueur sans niveau reconnaissable n'appartient à aucune catégorie de niveau.",
          badges: ["GRADE"],
        },
        {
          title: "Configuration des prix",
          content:
            "Définissez des prix par place du classement général — le montant et la façon dont les ex aequo se le partagent ; la liste des prix les attribue (un tournoi à élimination directe selon son tableau, un tournoi en plusieurs étapes selon son classement final). Prix par catégorie : sous « Prix par catégorie », chaque catégorie (onglet Catégories) reçoit son 1er, 2e, … prix ; il revient aux meilleurs joueurs de la catégorie dans ce même classement et n'est pas partagé (les départages décident). « Pas de cumul de prix » (par défaut) : un joueur ne reçoit qu'un seul prix, le plus élevé, le prix par place à montant égal ; l'autre prix revient au joueur suivant. L'arrondi « Aux unités entières » arrondit les prix partagés à l'inférieur et donne les unités restantes une par une aux joueurs les mieux classés. Les tournois par équipes n'attribuent aucun prix par catégorie.",
        },
      ],
    },
    {
      id: "registration-management",
      title: "Gestion des inscriptions",
      icon: "📋",
      items: [
        {
          title: "Gérer les inscriptions en ligne",
          content:
            "Sous « Registrations », vous pouvez voir toutes les inscriptions en ligne entrantes. Vous pouvez les approuver ou les rejeter individuellement ou en masse.",
          badges: ["Approve", "Reject", "Bulk"],
        },
        {
          title: "Activer/désactiver l'inscription",
          content:
            "Dans la configuration du tournoi, vous pouvez activer ou désactiver l'inscription en ligne. Une fois activé, le lien d'inscription apparaît sur la page publique du tournoi.",
        },
      ],
    },
    {
      id: "publishing",
      title: "Publication",
      icon: "🌐",
      items: [
        {
          title: "Publier un tournoi",
          content:
            "Utilisez la bascule Publier pour rendre votre tournoi visible publiquement. Tant qu'un tournoi n'est pas publié, il n'est visible que par les utilisateurs connectés disposant d'un accès.",
        },
        {
          title: "Slug public",
          content:
            "Attribuez un slug lisible pour une URL propre (p. ex. /public/tournaments/championnat-de-club-2026). Sans slug, l'identifiant interne est utilisé.",
        },
        {
          title: "Qu'est-ce qui devient public ?",
          content:
            "Le classement, les appariements, le tableau croisé, la liste des joueurs et le calendrier des rondes. Optionnellement aussi l'inscription en ligne et le portail joueur.",
        },
        {
          title: "Notifications push pour les joueurs",
          content:
            "Les joueurs, parents et entraîneurs peuvent utiliser « M'avertir » sur la page publique du tournoi pour être avertis lorsqu'une ronde est appariée. Vous n'avez rien à faire : il n'y a pas d'étape de publication, les notifications partent quelques secondes après l'enregistrement de la ronde. L'aperçu des appariements n'envoie rien ; les tournois non publiés et les copies de test n'envoient jamais rien. Lorsque vous modifiez des appariements, seuls les joueurs concernés reçoivent une notification « modification » ; lorsque vous supprimez une ronde, ses joueurs reçoivent « retirés ». Vous ne voyez pas qui suit — les abonnements sont anonymes. Après la restauration d'une sauvegarde, tout le monde doit s'abonner à nouveau. Le bouton n'apparaît que si l'exploitant du site a configuré les notifications push.",
        },
      ],
    },
    {
      id: "reports-exports",
      title: "Rapports et exports",
      icon: "🖨️",
      items: [
        {
          title: "Tableau croisé",
          content:
            "Générez des tableaux croisés prêtes à imprimer avec tous les résultats. Idéal pour l'affichage sur place et pour les sites web de club.",
        },
        {
          title: "Statistiques",
          content:
            "Statistiques de tournoi avec un aperçu de la répartition des résultats, de l'évolution des classements et d'autres indicateurs.",
        },
        {
          title: "Mises en page de rapport personnalisées",
          content:
            "Créez et enregistrez des mises en page de colonnes personnalisées pour les rapports. Choisissez quelles colonnes (nom, club, classement, points, départages, etc.) apparaissent et dans quel ordre.",
          badges: ["Custom Layouts"],
        },
        {
          title: "Export Excel",
          content:
            "Exportez les listes de joueurs, les classements et les résultats sous forme de fichier Excel.",
        },
      ],
    },
    {
      id: "kiosk-setup",
      title: "Configuration du kiosque (affichage de salle)",
      icon: "📺",
      items: [
        {
          title: "Page de configuration",
          content:
            "Sur /public/kiosk/<slug>/setup, un formulaire public construit l'URL du kiosque : cases à cocher pour les vues (appariements, classement, derniers résultats, tableau croisé, tableau KO, classement par équipes), rotation activée/désactivée, intervalle (5–600 s), titre personnalisé et URL externes à intégrer. « Lancer le kiosque » ouvre l'URL dans un nouvel onglet que vous pouvez passer en plein écran.",
          badges: ["Setup", "Stateless"],
        },
        {
          title: "Paramètres d'URL",
          content:
            "La configuration réside entièrement dans les paramètres de requête — aucune ligne en base de données nécessaire. Exemple : /public/kiosk/<slug>?views=pairings,standings,latest&rotate=1&interval=30&submit=1. Vous pouvez enregistrer une URL par téléviseur (p. ex. Salle A : appariements + classement ; Salle B : tableau KO + iframe de sponsor).",
          badges: ["Query params"],
        },
        {
          title: "Saisie des résultats par les joueurs (submit=1)",
          content:
            "Pour les tournois individuels, `submit=1` active une boîte de dialogue de recherche tactile. Les joueurs touchent leur nom, voient leur appariement et déclarent le résultat. La soumission atterrit dans /tournaments/<id>/results avec un badge « Kiosk », en attente de votre validation. Les tournois par équipes restent en lecture seule sur le kiosque.",
          badges: ["Tap-to-submit", "Pending"],
        },
        {
          title: "Intégrer des pages externes",
          content:
            "Vous pouvez faire défiler des pages web arbitraires entre les vues du tournoi (pages de sponsors, horaires, fédérations). Elles sont intégrées comme iframes — certains sites le bloquent via X-Frame-Options/CSP, ce qui se manifeste visiblement à l'exécution.",
        },
        {
          title: "Actualisation",
          content:
            "Le kiosque interroge les données toutes les `interval` secondes en arrière-plan. Les nouveaux appariements et résultats apparaissent automatiquement sans actualisation manuelle.",
        },
      ],
    },
    {
      id: "dwz-trf-export",
      title: "Export DWZ, TRF et SWT",
      icon: "📤",
      items: [
        {
          title: "Export DWZ (XML Wertungsportal)",
          content:
            "Exportez le tournoi sous forme de fichier de tournoi DWZ (schéma DSB_DWZ_TournamentReport 2.5) pour le transmettre au Wertungsportal de la Fédération allemande des échecs (DSB). Le fichier contient toutes les données des joueurs et les parties au format officiel et est disponible pour tous les types de tournois.",
          badges: ["DSB", "Wertungsportal"],
        },
        {
          title: "Export TRF",
          content:
            "Exportez au format TRF (Tournament Report File) pour le calcul du classement FIDE. Le format standard pour les tournois internationaux.",
          badges: ["FIDE", "TRF"],
        },
        {
          title: "Export SWT (SwissChess, expérimental)",
          content:
            "Exportez le tournoi sous forme de fichier SwissChess .SWT pour le poursuivre dans SwissChess ou le transmettre depuis ce logiciel : tournois individuels et par équipes au système suisse et toutes rondes ; un WAM est téléchargé sous forme de ZIP avec un fichier .SWT par groupe, et un tournoi à plusieurs étapes propose un fichier par étape au système suisse ou toutes rondes. Les tournois à élimination directe ne sont pas exportés. L'export est expérimental : jusqu'à présent, il n'a été vérifié qu'en le réimportant, pas encore dans SwissChess lui-même. Avant le téléchargement, une boîte de dialogue indique ce qui a été raccourci ou omis — ouvrez le fichier dans SwissChess et vérifiez les listes, le tableau croisé et les résultats avant de vous y fier.",
          badges: ["SwissChess", "SWT"],
        },
      ],
    },
    {
      id: "backup-utilities",
      title: "Sauvegarde et outils",
      icon: "🛠️",
      items: [
        {
          title: "Sauvegarde du tournoi",
          content:
            "Créez une sauvegarde complète de votre tournoi sous forme de fichier. Contient tous les joueurs, rondes, appariements et résultats.",
        },
        {
          title: "Dupliquer un tournoi",
          content:
            "Créez une copie d'un tournoi existant avec tous les réglages et les joueurs, mais sans les rondes. Idéal pour les tournois récurrents. Une copie de test peut aussi reprendre les rondes et les résultats, pour essayer quelque chose sans toucher à l'original.",
        },
        {
          title: "Convertir le format du tournoi",
          content:
            "Convertissez un tournoi dans un autre format de sa famille — individuel ou par équipes (p. ex. suisse → toutes rondes). Avant la ronde 1, tout le tournoi est converti. Si des rondes ont été jouées, elles sont conservées et la ronde suivante est appariée selon le nouveau système ; une élimination directe est ajoutée comme nouvelle étape après une limite de qualification. Les conversions impossibles (p. ex. depuis une élimination directe ou vers WAM) sont refusées avec une explication et une solution de rechange.",
        },
        {
          title: "Scinder un tournoi",
          content:
            "Scindez un tournoi en plusieurs tournois — p. ex. par catégories ou par groupes. Utile pour les tournois avec des classes de classement distinctes.",
          badges: ["Split"],
        },
      ],
    },
    {
      id: "wam-tournaments",
      title: "Tournois WAM",
      icon: "🎯",
      items: [
        {
          title: "Affectation des groupes",
          content:
            "En mode WAM, vous répartissez d'abord le plateau en groupes. La boîte de dialogue « Affecter les groupes » propose une répartition en serpentin, séquentielle et aléatoire. Les tailles de groupes sont équilibrées automatiquement.",
          badges: ["Serpentine", "Sequential", "Random"],
        },
        {
          title: "Déroulement",
          content:
            "Un WAM se déroule en phases : affectation des groupes → tournois toutes rondes dans les groupes (tout le calendrier d'un coup) → en option une phase à élimination directe → classement final. L'élimination directe est une phase à part, avec ses propres appariements, résultats et onglet de classement.",
        },
        {
          title: "Classement par groupe",
          content:
            "Chaque groupe possède sa propre table de classement avec points et départages. La page publique du tournoi affiche toutes les tables de groupe côte à côte, et le classement final les fusionne selon les règles configurées.",
        },
        {
          title: "Phase à élimination directe dans le WAM",
          content:
            "Une fois les rondes de groupe jouées, convertissez le WAM en élimination directe depuis la vue d'ensemble ; les rondes de groupe pas encore jouées sont supprimées après votre confirmation. Le même nombre de joueurs se qualifie dans chaque groupe (au plus le nombre de joueurs actifs du plus petit groupe), les vainqueurs de groupe d'abord, placés en croisant les groupes : avec deux groupes, A1 rencontre B2 et B1 rencontre A2. Avec un nombre pair de groupes, deux joueurs d'un même groupe ne se rencontrent jamais au premier tour à élimination directe ; avec un nombre impair, cela peut arriver. Le tableau est apparié comme toute élimination directe (simple ou double élimination) ; les joueurs non qualifiés sont classés au classement final selon leur place dans le groupe.",
        },
      ],
    },
    {
      id: "knockout-tournaments",
      title: "Tournois à élimination directe",
      icon: "🥇",
      items: [
        {
          title: "Têtes de série et génération du tableau",
          content:
            "Pour un tournoi à élimination directe, vous choisissez la méthode de désignation des têtes de série (par classement, aléatoire ou manuelle). Le tableau est généré à partir de là — si le nombre de participants n'est pas une puissance de deux, des exempts sont placés à la ronde 1. L'élimination directe par équipes (KNOCKOUT_TEAM) est également prise en charge.",
          badges: ["Knockout", "Knockout Team"],
        },
        {
          title: "Qualification",
          content:
            "Après chaque ronde, les vainqueurs avancent automatiquement à la ronde suivante du tableau. Pour Knockout Team, le résultat d'équipe (somme des échiquiers ou points de match, selon la configuration) détermine la qualification.",
        },
        {
          title: "Match pour la 3e place",
          content:
            "Un match pour la 3e place entre les perdants des demi-finales peut être activé. Il est apparié en parallèle de la finale et compté dans le classement final.",
          badges: ["Optional"],
        },
      ],
    },
    {
      id: "collaborator-permissions",
      title: "Collaborateurs et autorisations",
      icon: "🤝",
      items: [
        {
          title: "Inviter des collaborateurs",
          content:
            "Vous pouvez inviter d'autres arbitres comme collaborateurs sur votre tournoi. L'écran de configuration affiche une liste de collaborateurs avec des badges de rôle. La recherche prend en charge la pagination afin que tous les arbitres soient repérables, même dans de grandes fédérations.",
          badges: ["Collaborators"],
        },
        {
          title: "Autorisation FULL",
          content:
            "Avec l'autorisation FULL, un collaborateur peut tout faire comme vous : modifier les réglages du tournoi, configurer les départages, inviter d'autres collaborateurs.",
          badges: ["FULL"],
        },
        {
          title: "Autorisation OPERATIONS",
          content:
            "OPERATIONS permet à un collaborateur de gérer le tournoi en direct — générer les rondes, saisir les résultats, ajouter des joueurs, gérer les inscriptions, assurer le pointage — sans modifier les réglages fondamentaux du tournoi. Idéal pour les arbitres adjoints le jour de la compétition.",
          badges: ["OPERATIONS"],
        },
      ],
    },
    {
      id: "swt-import-update",
      title: "Importer et mettre à jour depuis un fichier SwissChess",
      icon: "🔄",
      items: [
        {
          title: "Quel fichier ?",
          content:
            "Le fichier de tournoi (.SWT) tel que SwissChess l’enregistre dans le dossier du tournoi, et non le fichier .SWK, .TMP ou .BAK. Une sauvegarde de ronde (.R01, .R02, …) fonctionne si elle est renommée en .SWT. Tournois suisses et toutes rondes individuels, suisses et toutes rondes par équipes ; pas de fichiers à élimination directe ; 2 MiB au maximum. Les fichiers de SwissChess 8 sont pris en charge ; un fichier d’une autre structure est refusé avec une explication (ce qui a été trouvé, où — ronde, échiquier, joueur —, quel fichier est attendu et que faire), jamais mal interprété.",
          badges: ["SwissChess", "SWT"],
        },
        {
          title: "Mettre à jour un tournoi depuis son fichier",
          content:
            "Si vous menez le tournoi dans SwissChess, téléversez son fichier .SWT après chaque appariement ou saisie de résultats avec « Mettre à jour depuis SWT » (aperçu du tournoi, ou au-dessus des appariements) : le tournoi devient le miroir du fichier. Avant toute écriture, la boîte de dialogue montre chaque modification — joueurs reconnus, ajoutés, supprimés, retirés, rondes et résultats modifiés. Les joueurs sont associés un par un : ID FIDE, ID personne DSB (PKZ), ZPS et numéro de membre, nom avec date de naissance, nom unique — jamais deviné. Les joueurs reconnus conservent leur lien de profil, leur pointage et leur inscription ; les réglages du tournoi (nom, départages, visibilité, événement) sont conservés. Une sauvegarde « Avant la mise à jour SWT » est d’abord enregistrée et rétablit tout.",
          badges: ["SwissChess", "Mirror"],
        },
        {
          title: "Quand la mise à jour est refusée ou demande confirmation",
          content:
            "Refusé (rien ne change, le message indique les lignes concernées) : deux joueurs de même nom sans ID FIDE, PKZ ni date de naissance, un même ID en double, deux équipes de même nom, un fichier d’un autre type (individuel au lieu d’équipes, autre nombre d’échiquiers), un tournoi à élimination directe, WAM ou à plusieurs phases. Confirmation demandée (une seule fois) : la première mise à jour d’un tournoi non créé à partir du fichier, un tournoi terminé, un fichier où peu de joueurs sont reconnus, un fichier plus ancien que ce qui est saisi ici, et la suppression de joueurs ayant un compte, une inscription ou un pointage. Astuce : donnez aux joueurs un ID FIDE, un PKZ ou une date de naissance dans SwissChess — chaque téléversement les reconnaît alors à coup sûr.",
          badges: ["Explained"],
        },
      ],
    },
    {
      id: "trf-import-tournament",
      title: "Créer un tournoi depuis un TRF",
      icon: "📥",
      items: [
        {
          title: "Import TRF FIDE",
          content:
            "La boîte de dialogue d'import TRF vous permet de créer un tournoi complet à partir d'un TRF FIDE (Tournament Report File) — y compris les joueurs, rondes, appariements et résultats. Utile pour poursuivre un tournoi commencé dans un autre outil, ou pour importer un tournoi d'archive à des fins d'analyse. Les fichiers SwissChess .SWT peuvent aussi être importés directement avec « Importer SWT » sur la page des tournois : tournois individuels et par équipes au système suisse et toutes rondes (un fichier de groupe WAM est importé en toutes rondes), pas de fichiers à élimination directe ; les réglages de départage ne sont pas repris du fichier, et le système de points des équipes est lu dans le fichier lorsqu'il y figure, sinon des points de match 2-1-0 sont appliqués.",
          badges: ["FIDE", "TRF", "Import"],
        },
        {
          title: "Statut déduit des rondes",
          content:
            "Les tournois importés obtiennent désormais le bon statut au lieu de toujours « SETUP » : toutes les rondes jouées → COMPLETED, certaines → IN_PROGRESS, aucune → SETUP. Si un tournoi terminé n'a pas de date de fin, elle est renseignée à partir de la date de début — sinon les événements terminés importés par TRF disparaîtraient silencieusement de la page d'accueil publique.",
          badges: ["Auto-status"],
        },
        {
          title: "Format de date allemand (JJ.MM.AAAA)",
          content:
            "L'importateur reconnaît désormais aussi le format allemand à points « JJ.MM.AAAA » utilisé par Swiss-Chess dans ses fichiers TRF — pas seulement les dates ISO.",
          badges: ["Swiss-Chess"],
        },
      ],
    },
    {
      id: "arbiter-profile",
      title: "Profil public de l'arbitre",
      icon: "🪪",
      items: [
        {
          title: "Page de profil /public/arbiters/…",
          content:
            "Configurez optionnellement un profil public d'arbitre : liste filtrable et paginée des tournois que vous avez dirigés, statistiques, identité visuelle et liens sociaux. La visibilité est privée par défaut — vous choisissez délibérément de l'activer depuis /account/profile.",
          badges: ["Opt-in"],
        },
        {
          title: "Revendiquer des alias TRF",
          content:
            "Les imports TRF collectent les noms des arbitres principaux comme entrées ArbiterAlias — toutes les variantes de casse. Revendiquez les alias sur votre profil et tous les tournois correspondants sont regroupés sous votre identité.",
          badges: ["Hybrid identity"],
        },
        {
          title: "Pages stub pour les noms non revendiqués",
          content:
            "Les alias non revendiqués obtiennent tout de même une page stub publique légère avec un appel à l'action « Revendiquer le profil », afin que le système reste navigable même avant que des profils ne soient activement configurés.",
        },
        {
          title: "Réglages du profil (/account/profile)",
          content:
            "/account/profile est l'endroit où vous gérez la visibilité, le slug, l'identité, l'identité visuelle (logo, couleur d'accentuation), les liens sociaux et la liste de vos ArbiterAliases. Les slugs sont uniques — les conflits remontent sous forme de 409 « slugTaken ».",
        },
        {
          title: "API et flux publics",
          content:
            "Chaque arbitre expose des API publiques (tournois, statistiques) ainsi que des flux iCal et RSS, prêts à être intégrés sur des sites de club ou auxquels s'abonner dans des agendas.",
          badges: ["iCal", "RSS"],
        },
      ],
    },
    {
      id: "danger-zone",
      title: "Zone de danger (réinitialiser et supprimer)",
      icon: "💣",
      items: [
        {
          title: "Qui peut faire quoi",
          content:
            "Réinitialiser et Supprimer se trouvent au bas de la page /edit et ne sont visibles que pour le propriétaire (OWNER) — les collaborateurs avec FULL ne peuvent pas les déclencher. Les deux actions exigent de saisir le slug exactement ; le serveur revérifie le slug avant toute modification.",
          badges: ["OWNER-only", "Slug-confirm"],
        },
        {
          title: "Réinitialiser : abandonner le jeu",
          content:
            "Réinitialiser écrit d'abord une sauvegarde automatique, puis supprime de façon transactionnelle toutes les rondes (avec en cascade les appariements, appariements par échiquier, exclusions, soumissions de résultats), les paires interdites, les inscriptions, les pointages et les jetons de magic link. Les joueurs, équipes, membres et toutes les tables de configuration sont conservés. Le statut revient à SETUP.",
          badges: ["Reset", "Backup"],
        },
        {
          title: "Supprimer : tout effacer",
          content:
            "Supprimer retire entièrement le tournoi. Avant de pouvoir confirmer, vous devez télécharger une sauvegarde JSON — TournamentBackup est rattaché au tournoi et serait sinon supprimé en cascade avec lui. La boîte de dialogue affiche un résumé concret de l'impact (« 7 rondes, 224 parties, 64 joueurs seront supprimés »).",
          badges: ["Delete"],
        },
        {
          title: "Avertissement sauvegarde automatique désactivée",
          content:
            "Si la sauvegarde automatique est désactivée, la boîte de dialogue de réinitialisation le signale explicitement — vous pouvez tout de même continuer, mais le choix est conscient.",
        },
      ],
    },
    {
      id: "stage-pipeline",
      title: "Tournois à plusieurs étapes : construire l'enchaînement d'étapes",
      icon: "🔗",
      items: [
        {
          title: "Qu'est-ce qu'une étape ?",
          content:
            "Un tournoi peut comporter plusieurs étapes successives — par exemple une qualification au système suisse suivie d'une finale à élimination directe. Cela reste un seul tournoi avec une seule adresse publique ; les rondes, les appariements et les classements sont rattachés à leur propre étape. Les tournois classiques ne sont pas concernés : en interne, ils ont exactement une étape. Jusqu'à huit étapes sont possibles.",
          badges: ["1 tournament", "max. 8 stages"],
        },
        {
          title: "Créer l'enchaînement d'étapes dans l'assistant",
          content:
            "L'étape « type » de l'assistant propose une carte « Multi-étapes ». Le constructeur d'étapes apparaît alors : une carte par étape avec le nom, le système, le nombre de rondes et un bloc de configuration repliable, réorganisables par glisser-déposer. Chaque carte sauf la dernière porte une bande de transition ; la dernière est marquée comme classement final.",
          badges: ["Wizard", "Drag and drop"],
        },
        {
          title: "Modèles",
          content:
            "Trois modèles remplissent le constructeur en un clic : « Qualification + finale » (système suisse en qualification, puis élimination directe), « Groupes + élimination directe » (groupes toutes rondes, les premiers de chaque groupe passent en élimination directe) et « Tournoi de classement » (système suisse, puis un tableau qui attribue toutes les places). Tout reste modifiable par la suite.",
          badges: ["3 templates"],
        },
        {
          title: "Assistante de suggestions",
          content:
            "Saisissez le nombre prévu de joueurs ou d'équipes — éventuellement le nombre de rondes disponibles comme limite — et l'assistant propose des découpages adaptés, p. ex. « x rondes au système suisse, puis une élimination directe avec les n premiers ». « Appliquer » transforme la suggestion en étapes ; « Masquer » l'écarte.",
        },
        {
          title: "Systèmes par étape",
          content:
            "Disponibles par phase : système suisse, toutes rondes (éventuellement réparti en 2 à 26 groupes, éventuellement en aller-retour), élimination directe, tableau de classement, ainsi que les variantes par équipes : suisse par équipes, toutes rondes par équipes et élimination directe par équipes. Règles : une phase par équipes et une phase individuelle ne peuvent pas se suivre directement, un tableau de classement ne peut pas être la première phase et n'existe pour l'instant qu'en individuel. Le WAM n'est pas proposé ici : un tournoi WAM obtient sa phase à élimination directe quand vous le convertissez en élimination directe une fois les rondes de groupe jouées (voir Tournois WAM).",
          badges: ["Individual", "Team"],
        },
        {
          title: "Règle de transition par étape",
          content:
            "Chaque phase sauf la dernière a besoin d'une règle de passage : combien se qualifient (« top K », au moins 2, ou « top K par groupe », au moins 1 par groupe) et comment ils sont placés dans la phase suivante — « conserver le classement », « croiser les groupes (serpentin) », « table de placement fixe » ou « manuel à la clôture ». Une phase répartie en groupes doit utiliser « top K par groupe ». Une phase à élimination directe accepte n'importe quel nombre de qualifiés : les têtes de série reçoivent des exemptions jusqu'à la puissance de deux suivante. Seul un tableau de classement réglé sur « refuser et signaler » exige une puissance de deux — sauf avec la règle d'égalité « tous les ex æquo se qualifient ».",
          badges: ["Top K", "Seeding"],
        },
        {
          title: "L'enchaînement d'étapes est verrouillé dès que la ronde 1 existe",
          content:
            "Les étapes peuvent être créées, réordonnées et supprimées tant que le tournoi est en préparation et qu'aucune ronde n'a été générée ; ensuite, l'enchaînement d'étapes est verrouillé. Le système d'appariement d'une étape est de toute façon immuable, et la dernière étape restante ne peut pas être supprimée. Le constructeur valide en continu et signale les problèmes sur la carte qui les provoque.",
          badges: ["Setup lock"],
        },
      ],
    },
    {
      id: "stage-transitions",
      title: "Tournois à plusieurs étapes: classement final Transitions &",
      icon: "🏁",
      items: [
        {
          title: "Indicateur d'étapes",
          content:
            "La page des appariements affiche un indicateur avec chaque étape, son statut (en attente, en cours, terminée), le nombre de rondes jouées et, le cas échéant, un badge de barrage. Les rondes ne sont jamais générées que dans l'étape en cours ; les commandes de génération sont masquées dans les onglets des autres étapes.",
        },
        {
          title: "Confirmer les qualifiés",
          content:
            "Une fois une étape jouée, « Clôturer l'étape → vérifier les qualifiés » apparaît. La boîte de dialogue affiche le tableau avec la limite de qualification, les qualifiés et les éliminés, le départage qui a tranché, ainsi que les têtes de série de l'étape suivante ou le tableau de sa première ronde. Ce n'est qu'après « Confirmer les qualifiés » que la ronde suivante peut être générée. Si le classement change entre-temps, l'aperçu se recharge et doit être confirmé à nouveau.",
          badges: ["Preview", "Confirmation"],
        },
        {
          title: "Liens à la coupe",
          content:
            "Trois politiques configurables: « le bris d'égalité décide » (la valeur par défaut: si chaque bris d'égalité est également égal, vous choisissez vous-même les qualifications), « éliminatoires » (une étape éliminatoire est insérée) et « tous les participants à égalité avancent » (le tableau est complété par des byes jusqu'à la puissance de deux suivante). Les participants retirés n’avancent jamais; les prochains participants actifs montent et le dialogue le dit.",
          badges: ["Tiebreak", "Playoff", "All advance"],
        },
        {
          title: "Étapes de barrage",
          content:
            "Un barrage entre exactement deux participants est généré comme étape à élimination directe et passe donc, en cas de nulle, par la chaîne de départage à élimination directe configurée ; à partir de trois participants, ils jouent un seul tournoi toutes rondes. Les qualifiés déjà connus sont inscrits immédiatement dans l'étape suivante, et les vainqueurs du barrage y sont ajoutés plus tard. Si plusieurs groupes sont à égalité en même temps à leur propre limite, seule une sélection manuelle est possible ; les barrages par équipes fonctionnent avec exactement deux équipes.",
          badges: ["2 = knockout", "3+ = round-robin"],
        },
        {
          title: "Sélection manuelle, réouverture, piste d'audit",
          content:
            "Vous pouvez aussi désigner les qualifiés manuellement dans la boîte de dialogue ; une sélection qui s'écarte de l'ordre calculé doit être confirmée une fois de plus et est enregistrée avec votre nom. « Rouvrir l'étape » annule une clôture : les qualifiés confirmés sont écartés et l'étape suivante perd ses participants. Cela ne fonctionne que tant que l'étape suivante (ou un barrage inséré) n'a encore aucune ronde. Les deux actions apparaissent dans le journal d'activité comme « étape clôturée » / « étape rouverte ».",
          badges: ["Audit", "Reopen"],
        },
        {
          title: "Ronde de classement",
          content:
            "Un tableau de classement attribue toutes les places et pas seulement la victoire : les perdants continuent à jouer pour les places inférieures, les rondes s'appellent « ronde de classement n » et les matchs « match pour la 5e place ». Il faut un nombre de participants égal à une puissance de deux — dans le constructeur, vous choisissez entre « compléter avec des exempts » et « refuser et signaler ». Les exempts vont aux premières têtes de série.",
        },
        {
          title: "Vues par étape, classement final et exports",
          content:
            "La page publique du tournoi, les appariements et le tableau croisé reçoivent tous une barre d'onglets d'étapes ; une étape à élimination directe affiche le tableau du KO au lieu d'un tableau croisé. Une fois la dernière étape terminée, l'onglet « Classement final » fusionne toutes les étapes : qui est allé le plus loin est classé devant tous ceux éliminés plus tôt. L'export Excel écrit une feuille par étape plus une feuille globale (avec un bandeau de classement provisoire tant que le tournoi est en cours). Le TRF16 ne peut contenir qu'une étape par fichier ; l'aperçu du tournoi affiche donc un bouton TRF par étape exportable (étapes au système suisse et toutes rondes uniquement — pas d'étapes à élimination directe, de tableaux de classement ni de barrages). L'export DWZ, en revanche, couvre tout le tournoi sur toutes les étapes.",
          badges: ["Excel", "TRF16", "DWZ"],
        },
      ],
    },
    {
      id: "knockout-variants",
      title: "Variantes d'élimination directe : double élimination et départages",
      icon: "🌳",
      items: [
        {
          title: "Simple et double élimination",
          content:
            "Dans « Paramètres de l'élimination directe », vous choisissez le format du tableau : élimination simple ou double. En double élimination, un perdant du tableau des gagnants passe dans le tableau des perdants et n'est éliminé qu'après une deuxième défaite ; les perdants d'une ronde du tableau des gagnants rencontrent les gagnants de la ronde correspondante du tableau des perdants, il n'y a donc pas de revanche immédiate. La double élimination n'est pas encore disponible pour l'élimination directe par équipes : le réglage peut être enregistré, mais la génération de la ronde 1 est alors refusée.",
          badges: ["Single", "Double", "Team: single only"],
        },
        {
          title: "Mode grande finale",
          content:
            "Double élimination uniquement : avec « finale unique (pas de finale rejouée) », le vainqueur de la grande finale remporte le tournoi même s'il vient du tableau des perdants. Avec « grande finale rejouée (double finale équitable) », une seule partie supplémentaire est programmée si le joueur du tableau des perdants gagne la première grande finale — les deux ont alors exactement une défaite. Une grande finale nulle doit toujours être départagée manuellement.",
          badges: ["Single final", "Bracket reset"],
        },
        {
          title: "Politique de bris d'égalité pour les matchs nuls",
          content:
            "Quatre modes : « manuel » (l'arbitre choisit le vainqueur), « Armageddon uniquement », « départage blitz → Armageddon » et « chaîne FIDE : rapide → blitz → Armageddon ». Les phases rapide et blitz comptent deux parties chacune, l'Armageddon une seule. L'Armageddon est asymétrique : les Blancs doivent gagner, une nulle compte comme une victoire des Noirs — c'est pourquoi la chaîne s'y termine toujours. Les cadences du rapide, du blitz et de l'Armageddon (Blancs/Noirs) se configurent au même endroit.",
          badges: ["MANUAL", "ARMAGEDDON", "BLITZ", "FIDE"],
        },
        {
          title: "Déroulement d'une ronde de départage",
          content:
            "Lorsque vous générez la ronde suivante, le système crée d'abord une ronde de départage distincte pour les seuls matchs nuls — avec uniquement les appariements concernés et étiquetée selon sa phase (départage rapide, départage blitz, Armageddon). Jouez cette ronde, puis générez à nouveau la ronde suivante. Pour les équipes, le rapide et le blitz se rejouent sur tous les échiquiers, tandis que l'Armageddon ne se joue qu'au premier échiquier, l'avantage de la nulle allant à l'équipe visiteuse.",
        },
        {
          title: "Résoudre les matchs nuls à la main",
          content:
            "En mode « manuel » — ou une fois la chaîne épuisée — le système signale qu'au moins un match s'est terminé à égalité. La boîte de dialogue « Résoudre les matchs à égalité » vous permet de choisir un vainqueur par match et de générer la ronde suivante à partir de là. La décision est journalisée et peut être modifiée en choisissant à nouveau.",
        },
        {
          title: "Ce qui est verrouillé après la ronde 1",
          content:
            "Dès que la ronde 1 est appariée, le format du tableau, le nombre de parties par match et la méthode de désignation des têtes de série sont verrouillés (HTTP 409) ; la règle de départage et ses cadences restent modifiables. L'éditeur manuel des têtes de série par glisser-déposer n'est disponible que pour l'élimination directe individuelle avec la méthode « manuelle » et avant la première ronde. Dans un tournoi à plusieurs étapes, une étape à élimination directe reçoit les têtes de série de ses qualifiés depuis la transition ; la méthode du tournoi ne s'y applique donc pas.",
          badges: ["Lock", "409"],
        },
        {
          title: "Vues et étiquettes rondes",
          content:
            "Sur la page des appariements, vous pouvez basculer entre l'arbre du tableau et la liste des rondes ; en double élimination, le tableau des gagnants, celui des perdants et la grande finale sont affichés séparément. Le tableau public se trouve sur /public/tournaments/<slug>/bracket. Les noms de ronde sont déduits : finale, demi-finale, quart de finale, sinon « tour des 16/32/… », plus « perdants R n », « grande finale », « grande finale (rejouée) » et « match pour la 3e place ».",
        },
      ],
    },
    {
      id: "dwz-reports",
      title: "DWZ: liste, aperçu du fichier de rapport &",
      icon: "🧾",
      items: [
        {
          title: "D'où vient la liste DWZ",
          content:
            "La liste DWZ n'est pas téléversée mais synchronisée automatiquement via l'interface REST du portail de classement de la fédération allemande. Sur /rating-lists, la liste DWZ apparaît avec sa période de validité, son nombre de joueurs et sa date d'import ; les boutons de téléversement et de resynchronisation ne concernent que les listes FIDE.",
          badges: ["REST", "Sync-only"],
        },
        {
          title: "Synchronisation quotidienne",
          content:
            "La synchronisation DWZ s'exécute chaque jour à 03:00, ainsi qu'au démarrage du serveur si la liste existante a plus de sept jours. Si les données du portail de classement n'ont pas changé depuis le dernier import, l'import est ignoré — une liste qui semble « pas à jour » est donc généralement correcte et non défaillante. Une réimportation forcée n'est possible que via le déclencheur de tâches de l'administration. Chaque exécution produit une entrée de tâche ; les imports DWZ et FIDE s'excluent mutuellement afin que le serveur ne traite jamais deux gros imports à la fois.",
          badges: ["Daily 03:00", "Skip-if-unchanged"],
        },
        {
          title: "Aperçu DWZ dans un tournoi",
          content:
            "La colonne « Aperçu DWZ » estime la nouvelle DWZ après chaque ronde selon le règlement de classement allemand (coefficient de développement avec accélération des jeunes de moins de 20 ans et freinage sous DWZ 1300 en cas de résultat négatif). Les forfaits et les exempts sont ignorés. Les joueurs non classés n'obtiennent une première DWZ qu'après au moins cinq parties contre des adversaires classés. La base est le classement figé au début du tournoi. L'aperçu est explicitement non officiel — seule l'évaluation de la fédération fait foi.",
          badges: ["Unofficial", "First DWZ after 5 games"],
        },
        {
          title: "L’indice DWZ compte",
          content:
            "Une DWZ est affichée sous la forme « classement - indice » (p. ex. 1900 - 65). L'indice limite l'ampleur des variations du classement et provient automatiquement de la liste DWZ. Pour un joueur saisi à la main sans indice, l'aperçu utilise la limite des joueurs confirmés plutôt que la limite très serrée des débutants. Une DWZ de 0 signifie « pas de classement national » — les licenciés sans DWZ apparaissent ainsi dans la liste.",
        },
        {
          title: "Production du fichier de rapport DWZ",
          content:
            "« Exporter DWZ » dans l'aperçu du tournoi produit le fichier XML pour le portail de classement (schéma DSB_DWZ_TournamentReport 2.5), pour tous les types de tournoi. Seules les rondes terminées sont incluses ; les rondes de départage à élimination directe (rapide, blitz, Armageddon) sont exclues, alors que les étapes de barrage sont incluses. Les compétitions par équipes sont déclarées échiquier par échiquier comme parties individuelles. L'identifiant du tournoi reste stable d'un export à l'autre afin que les corrections puissent être rapprochées.",
          badges: ["Schema 2.5", "Rating portal"],
        },
        {
          title: "Ce que nécessite l'exportation",
          content:
            "S'il manque des données obligatoires, l'export s'interrompt avec une liste concrète des défauts au lieu de produire un fichier inutilisable : lieu, cadence, date de début, nombre de rondes valide, au moins deux participants, au moins une partie comptant pour le classement, ainsi qu'une année de naissance et un numéro de départ unique pour chaque joueur. Le message nomme les joueurs concernés — complétez les données et exportez à nouveau.",
          badges: ["Pre-flight check"],
        },
        {
          title: "Recherche d'acteurs de la fédération publique",
          content:
            "La recherche dans la liste DWZ fonctionne également sans connexion (auto-inscription, recherche de joueurs): au moins deux caractères, limité à 30 requêtes par IP et par minute. Un joueur de la fédération a un record par club – celui actif fait autorité et détermine le club affiché.",
        },
      ],
    },
    {
      id: "wizard-and-expert",
      title: "Assistant & Mode Expert",
      icon: "🧭",
      items: [
        {
          title: "Assistant guidé",
          content:
            "Les nouveaux tournois se créent sur /tournaments/new en cinq étapes : type, informations de base, format et rondes, score et classement, vérification et création. Choisir la carte « Multi-étapes » à l'étape « type » ajoute l'étape de l'enchaînement d'étapes. L'étape de vérification montre exactement ce qui sera enregistré.",
          badges: ["5 steps"],
        },
        {
          title: "Suggestion ronde",
          content:
            "Saisissez le nombre prévu de joueurs et l'assistant suggère un nombre de rondes (p. ex. 5 rondes jusqu'à 8 joueurs, 7 jusqu'à 32, 9 jusqu'à 64). Ce chiffre est indicatif et n'est pas enregistré. Pour les tournois toutes rondes et à élimination directe, le nombre de rondes découle de toute façon de la liste des joueurs.",
        },
        {
          title: "Mode expert",
          content:
            "« Passer en mode expert » ouvre /tournaments/new/expert avec le même formulaire que les paramètres du tournoi: chaque onglet sur un seul écran, sans guidage étape par étape. Il enregistre par le même chemin, le résultat est donc identique.",
          badges: ["All tabs"],
        },
      ],
    },
    {
      id: "live-broadcast",
      title: "Diffusion du jeu en direct",
      icon: "🎥",
      items: [
        {
          title: "Trois types de sources",
          content:
            "L'onglet \"Diffusion\" est l'endroit où vous configurez une source en direct: \"URL PGN\" (un fichier PGN mis à jour en permanence tel que publié par les diffusions DGT LiveChess, LiveChess Cloud ou Lichess), \"Téléchargement PGN\" (un fichier jusqu'à 2 Mo; le nouveau téléchargement remplace les jeux précédents) ou \"DGT LiveChess\" (une connexion directe au serveur LiveChess sur le réseau du site, avec un bouton \"Test de connexion\"). L'intervalle d'interrogation est configurable.",
          badges: ["PGN URL", "PGN upload", "DGT"],
        },
        {
          title: "Relais pour installations cloud",
          content:
            "Si OpenPairing fonctionne dans le cloud, il ne peut pas atteindre le réseau du site. Dans ce cas, exécutez le script de relais fourni (scripts/broadcast-relay.ts) sur l'ordinateur portable du tournoi avec l'adresse LiveChess, l'URL d'ingestion et le jeton affiché lors de la création de la source; cela pousse les jeux vers l’extérieur.",
          badges: ["Relay", "Token"],
        },
        {
          title: "Jeux d'association aux appariements",
          content:
            "Les jeux sont associés à des appariements dans cet ordre: un mappage manuel, puis le numéro de carte du PGN (avec un décalage de numéro de carte configurable) et enfin une correspondance de nom. S'il reste ambigu, le jeu est signalé comme inégalé et jamais deviné – vous l'attribuez vous-même dans la boîte de dialogue.",
          badges: ["Offset", "Manual"],
        },
        {
          title: "Résultats de l'émission",
          content:
            "En option, la diffusion peut suggérer des résultats. Les suggestions arrivent dans la même file d'attente que les soumissions des joueurs et ne sont jamais appliquées automatiquement: l'approbation reste avec vous.",
          badges: ["Opt-in"],
        },
        {
          title: "Page de jeux publics",
          content:
            "Les spectateurs suivent les échiquiers sur /public/tournaments/<slug>/games : diagramme, pendules, résultat et une visionneuse pour parcourir les coups ; les parties en direct apparaissent en premier et la page s'actualise d'elle-même. Le PGN d'une ronde ou de tout le tournoi peut être téléchargé. Les parties Chess960 sont lues correctement.",
          badges: ["PGN download"],
        },
      ],
    },
    {
      id: "media-and-description",
      title: "Images, Photos Texte du tournoi &",
      icon: "🖼️",
      items: [
        {
          title: "Galerie de photos de la bannière &",
          content:
            "L'onglet « Médias » est l'endroit où vous téléchargez une bannière pour le haut de la page publique du tournoi et jusqu'à 20 photos de galerie (5 Mo chacune, JPEG/PNG/WebP; elles sont redimensionnées côté serveur et stockées au format WebP). Réorganisez-les en les faisant glisser; les légendes sont facultatives.",
          badges: ["max. 20 photos", "5 MB"],
        },
        {
          title: "Approuver les photos des joueurs",
          content:
            "Les joueurs peuvent contribuer leurs propres photos via le portail. Ils n'apparaissent qu'après votre approbation sous « en attente d'approbation »; seules les images approuvées de la galerie sont publiques. Les légendes sont supprimées du côté serveur HTML.",
          badges: ["Moderation"],
        },
        {
          title: "Descriptif du tournoi",
          content:
            "L'onglet « Description » contient un éditeur de texte enrichi (titres, listes, citations, liens, tableaux) pour le texte du tournoi de forme libre affiché sur la page publique. Le texte peut être maintenu en allemand et en anglais.",
        },
        {
          title: "Importer une annonce existante",
          content:
            "Au lieu de retaper, téléchargez une annonce existante au format.docx,.odt,.pdf ou.rtf (max. 10 Mo). Le texte est converti et reste modifiable dans l'éditeur; les images ne sont pas reportées. Vérifiez-le avant de sauvegarder - l'importation remplace le texte actuel.",
          badges: ["docx", "odt", "pdf", "rtf"],
        },
      ],
    },
    {
      id: "activity-and-disputes",
      title: "Journal d'activité & Résultat Litiges",
      icon: "📜",
      items: [
        {
          title: "Historique du tournoi",
          content:
            "L'onglet « Activité » enregistre tous les changements apportés au tournoi, de la génération des paires aux corrections de résultats jusqu'à la clôture d'une étape. Filtrer par gravité (info, avis, critique), acteur (arbitre, système, acteur du portail), entité et plage horaire; chaque entrée se développe en une comparaison avant/après. Le propriétaire peut exporter le journal au format CSV.",
          badges: ["Filters", "Diff", "CSV"],
        },
        {
          title: "Histoire publique",
          content:
            "Un sous-ensemble des événements apparaît également dans /public/tournaments/<slug>/activity. Les champs personnels (e-mail, téléphone, date de naissance, adresse, numéro d'adhésion et numéros FIDE) sont supprimés et les événements internes restent totalement privés.",
          badges: ["Redacted"],
        },
        {
          title: "Contestations de résultats",
          content:
            "Lorsqu'un joueur conteste un résultat confirmé, une contestation est créée. /tournaments/<id>/disputes liste chaque cas avec la ronde, les joueurs, le résultat revendiqué, le motif et le statut (en attente, résolue, rejetée). La page n'est actuellement pas accessible depuis la barre d'onglets et s'ouvre via son adresse. La résolution d'une contestation peut comporter un résultat corrigé — il est reporté dans l'appariement, le résultat de l'échiquier et le score de la ronde, et journalisé.",
          badges: ["pending", "resolved", "rejected"],
        },
      ],
    },
    {
      id: "backups-and-restore",
      title: "Sauvegardes, restauration de l'importation &",
      icon: "💾",
      items: [
        {
          title: "Points de restauration automatiques",
          content:
            "Avant les opérations risquées, le système effectue lui-même une sauvegarde. Le déclencheur est répertorié à côté: génération d'appariement, appariement régénéré, appariement modifié, résultat remplacé, suppression de ronde, importation groupée de lecteur, conversion de type, avant restauration - plus \"manuel\" pour les points que vous créez vous-même.",
          badges: ["Auto", "Manual"],
        },
        {
          title: "Restauration et téléchargement",
          content:
            "Dans l'onglet 'Sauvegardes', chaque point peut être téléchargé, supprimé ou restauré. La restauration remplace toutes les données actuelles du tournoi par les données de la sauvegarde — la boîte de dialogue indique que cela ne peut pas être annulé et un point « avant restauration » est automatiquement pris en premier.",
        },
        {
          title: "Créer un tournoi à partir d'un fichier de sauvegarde",
          content:
            "La liste des tournois propose « Importer une sauvegarde »: un fichier de sauvegarde JSON devient un nouveau tournoi — utile pour reprendre un tournoi depuis une autre installation ou rendre à nouveau lisible un événement archivé.",
          badges: ["JSON"],
        },
        {
          title: "Importation à partir d'une URL TRF",
          content:
            "« Importer depuis une URL » récupère un fichier TRF FIDE directement depuis une adresse publique (p. ex. un export TRF d'un tournoi suisse Lichess ou un lien produit par SwissChess, JaVaFo ou bbpPairings) et crée un nouveau tournoi avec les joueurs, les rondes et les résultats. Seuls les fichiers TRF sont acceptés ; les adresses internes sont bloquées et la taille et la durée sont plafonnées.",
          badges: ["TRF", "URL"],
        },
      ],
    },
    {
      id: "chess960",
      title: "Échecs960 (Fischer aléatoire)",
      icon: "♟️",
      items: [
        {
          title: "L'activer et choisir le mode",
          content:
            "L'interrupteur « Chess960 (Fischer Random) » fait démarrer chaque partie depuis une position tirée au sort ; l'appariement, les couleurs et le classement ne changent pas. Le mode de position détermine la fréquence de tirage d'une nouvelle position : une position pour tout le tournoi, une par ronde (le choix habituel) ou une par partie/échiquier.",
          badges: ["Tournament", "Round", "Game"],
        },
        {
          title: "Numéros de position",
          content:
            "Les positions sont identifiées par leur numéro de Scharnagl, de 0 à 959 ; le numéro 518 est la position de départ classique. En mode « une position pour tout le tournoi », vous pouvez fixer un numéro ; si le champ reste vide, la position est tirée au sort lors de la génération de la ronde 1.",
        },
        {
          title: "Changer et refaire le tirage",
          content:
            "« Changer la position » permet de définir un autre numéro pour une ronde ou une seule partie, de saisir un FEN Chess960 valide, de refaire le tirage, ou de refaire le tirage pour toutes les parties d'une ronde ; le FEN peut être copié pour les échiquiers et les écrans. L'interrupteur Chess960 lui-même se verrouille dès que la ronde 1 est appariée — les positions par ronde restent modifiables.",
          badges: ["FEN", "Redraw"],
        },
      ],
    },
    {
      id: "arbiter-tools",
      title: "Plus d'outils pour le jour du tournoi",
      icon: "🧰",
      items: [
        {
          title: "Lire les tournois d'autres arbitres",
          content:
            "En tant qu'arbitre, vous pouvez lire chaque tournoi sur la plateforme: aperçu, joueurs, équipes, paires, classements, rapports et paramètres sous forme de surface en visualisation seule, ainsi que les exportations de données TRF, DWZ et Excel. Les zones contenant des données personnelles ou sensibles restent masquées: journal d'activité, liste de collaborateurs, sauvegardes, inscriptions, check-ins, médias et litiges. Vous ne pouvez rien changer – cela nécessite une appropriation ou une collaboration.",
          badges: ["Read-only"],
        },
        {
          title: "Tableau de bord d'enregistrement & QR",
          content:
            "Quand le pointage est activé, le tableau de bord compte les joueurs pointés, en attente et au total, et affiche la méthode de chaque pointage. « Scanner le code QR » pointe les joueurs via la caméra (les codes sont signés et vérifiés côté serveur). « Marquer les absents comme inactifs » rend inactifs en une seule fois tous les joueurs non pointés, afin qu'ils ne soient pas appariés.",
          badges: ["QR", "Absentees"],
        },
        {
          title: "Liste de contrôle de pré-appairage",
          content:
            "Sur la page des appariements, « Liste de contrôle » ouvre un aperçu par joueur avec le score, l'historique des couleurs sur toutes les rondes, les adversaires précédents avec leurs scores, et le statut de flottement (flotteur montant ou descendant). C'est la vérification classique avant de publier un appariement.",
          badges: ["Colours", "Floats"],
        },
        {
          title: "Remplissage automatique du planning",
          content:
            "Dans l'onglet « Calendrier », « Remplissage automatique » calcule la date de chaque ronde à partir de la date de début, de l'heure de début et de l'intervalle (chaque jour, tous les 2 jours, chaque semaine ou un nombre d'heures libre). Les dates individuelles peuvent être modifiées ensuite ; « Effacer » réinitialise tout.",
        },
        {
          title: "Déplacer des joueurs vers un tournoi frère",
          content:
            "Si quelqu'un s'est inscrit dans le mauvais tournoi, « Déplacer » le transfère vers un autre tournoi du même événement. Cela ne fonctionne que tant qu'aucun des deux tournois n'a commencé de ronde ; le numéro de départ, l'affectation aux échiquiers et le classement de départ figé sont recalculés dans le tournoi de destination, et le déplacement est journalisé.",
          badges: ["before round 1", "same event"],
        },
      ],
    },
    {
      id: "pre-round-one-and-ux",
      title: "Vérifications avant la ronde 1 et aides UX",
      icon: "⚠️",
      items: [
        {
          title: "Avertissement de tri avant la ronde 1",
          content:
            "Avant l'appariement de la ronde 1, le système vérifie si les participants sont triés par classement (et, pour les équipes, si l'ordre des échiquiers est correct). Si ce n'est pas le cas, un avertissement liste les joueurs ou échiquiers concernés — et un toast sonore se déclenche aussi, pour que le signal ne soit pas perdu si la boîte de dialogue est manquée. Vous pouvez apparier quand même ou corriger d'abord le tri.",
          badges: ["Pre-R1", "Toast"],
        },
        {
          title: "Aide en ligne dans les réglages",
          content:
            "Les écrans de configuration des départages, des catégories et des prix portent de courtes explications en ligne de chaque terme. Les options rarement utilisées ne nécessitent plus de revenir au manuel.",
          badges: ["Tooltips"],
        },
        {
          title: "Départages avec deux décimales",
          content:
            "Les valeurs de départage du classement sont affichées de façon cohérente avec deux décimales (p. ex. 12,50 au lieu de 12,5). Cela évite la confusion avec les points et correspond aux rapports de type DSB.",
        },
        {
          title: "Inscription sur invitation uniquement",
          content:
            "Dans la configuration du tournoi, vous pouvez marquer l'événement comme étant sur invitation uniquement. Le système génère un jeton d'inscription secret ; la page d'inscription n'est accessible que via l'URL avec jeton. Le tournoi reste visible publiquement, mais la participation est contrôlée.",
          badges: ["Invite-Only"],
        },
      ],
    },
  ],
  adminSection: [
    {
      id: "admin-overview",
      title: "Aperçu du panneau d'administration",
      icon: "🛡️",
      items: [
        {
          title: "Accès via /admin",
          content:
            "Les utilisateurs ayant le rôle ADMIN ou SUPER_ADMIN disposent d'une section dédiée sous /admin avec trois onglets : Jobs, System et Users. Les rôles ARBITER, PLAYER et VIEWER ne peuvent pas y entrer et sont redirigés vers /tournaments (ou /me pour PLAYER).",
          badges: ["ADMIN", "SUPER_ADMIN"],
        },
        {
          title: "Rôles et autorisations",
          content:
            "Cinq rôles, du plus bas au plus haut niveau d'accès : VIEWER (réservé à un futur rôle en lecture seule accordé par l'arbitre ; ne peut pas être attribué dans cette version). PLAYER (ses propres données joueur + accès en lecture ; peut détenir plusieurs fiches joueur liées pour le compte d'enfants ou de protégés). ARBITER (ses propres tournois + collaborations acceptées). ADMIN (tous les tournois/événements/listes de classement, gestion des utilisateurs pour les rôles non-admin). SUPER_ADMIN (tout ce qui précède, plus la promotion d'autres utilisateurs vers le niveau admin, l'accès à /api/admin/system et les jobs destructifs comme le backup-purge). Seul un SUPER_ADMIN existant peut accorder ADMIN ou SUPER_ADMIN.",
          badges: ["VIEWER", "PLAYER", "ARBITER", "ADMIN", "SUPER_ADMIN"],
        },
      ],
    },
    {
      id: "admin-impersonation",
      title: "Usurpation d'identité (Impersonation)",
      icon: "🎭",
      items: [
        {
          title: "Se connecter en tant qu'un autre utilisateur",
          content:
            "Depuis l'onglet Users, un ADMIN peut usurper l'identité d'un autre utilisateur — utile pour le support et la reproduction des problèmes signalés. L'administrateur d'origine reste lié en arrière-plan.",
          badges: ["Support"],
        },
        {
          title: "Bannière et sécurité",
          content:
            "Lorsque l'usurpation est active, chaque page affiche une bannière avec le nom de l'utilisateur usurpé et celui de l'administrateur d'origine. La bannière se place dans le flux normal du document (non collante), de sorte qu'elle ne chevauche pas la barre de navigation.",
        },
        {
          title: "Mettre fin à l'usurpation",
          content:
            "POST /api/auth/end-impersonation met fin à la session et restaure le compte d'origine. Les appelants anonymes obtiennent 401, les appelants authentifiés sans usurpation active obtiennent 400 — des codes de statut propres pour la surveillance.",
          badges: ["401 vs 400"],
        },
      ],
    },
    {
      id: "admin-users",
      title: "Gestion des utilisateurs",
      icon: "👤",
      items: [
        {
          title: "Lister et créer des utilisateurs",
          content:
            "L'onglet Users liste chaque compte avec son e-mail, son rôle et sa date de création. « Créer nouveau » provisionne un utilisateur avec un mot de passe temporaire — ce mot de passe est affiché une seule fois.",
        },
        {
          title: "Changer de rôle",
          content:
            "Un clic change le rôle d'un utilisateur. L'administrateur système d'amorçage (bootstrap) est protégé contre une rétrogradation accidentelle — il ne peut pas être abaissé à ARBITER ou PLAYER.",
          badges: ["Bootstrap protection"],
        },
        {
          title: "Réinitialiser le mot de passe",
          content:
            "« Réinitialiser le mot de passe » génère un nouveau mot de passe temporaire pour l'utilisateur. L'utilisateur est invité à le changer à la prochaine connexion.",
        },
        {
          title: "Supprimer un utilisateur",
          content:
            "La suppression d'un utilisateur se répercute en cascade sur ses tournois selon le schéma ; elle doit être effectuée délibérément.",
        },
      ],
    },
    {
      id: "admin-jobs",
      title: "Jobs et déclencheurs manuels",
      icon: "⚙️",
      items: [
        {
          title: "Exécuter des jobs",
          content:
            "Depuis l'onglet Jobs, vous pouvez déclencher manuellement trois jobs d'arrière-plan : DWZ sync (réimporter la liste de classement), DB backup (dump PostgreSQL) et backup purge (supprimer les anciennes sauvegardes selon la politique de rétention). Chaque démarrage enregistre une ligne JobRun.",
          badges: ["DWZ", "DB Backup", "Purge"],
        },
        {
          title: "Sortie en direct (SSE)",
          content:
            "Pendant qu'un job s'exécute, sa sortie est diffusée vers le navigateur via Server-Sent Events. Vous voyez la progression, les erreurs et le statut final sans recharger.",
        },
        {
          title: "Historique des jobs",
          content:
            "Les JobRuns sont conservés avec les horodatages de début/fin, la durée, le statut de sortie et un extrait de la sortie. Utilisez l'historique pour vérifier, p. ex., que le cron de sauvegarde de la nuit dernière a bien réussi.",
        },
        {
          title: "Resynchronisation forcée DWZ",
          content:
            "Le déclencheur DWZ manuel ignore les heuristiques de mise en cache et réimporte entièrement la liste DSB. Utile lorsque des données périmées subsistent après un changement de liste.",
          badges: ["Force resync"],
        },
      ],
    },
    {
      id: "admin-system",
      title: "État du système",
      icon: "📈",
      items: [
        {
          title: "Base de données et migrations",
          content:
            "L'onglet System sonde la connexion à la base de données et affiche la dernière migration Prisma appliquée. Utile pour confirmer que tous les pods/conteneurs en cours d'exécution sont sur le même schéma.",
        },
        {
          title: "État des crons",
          content:
            "Pour chaque cron intégré (DWZ sync, backup, backup purge, daily summary), l'horodatage de la dernière exécution réussie est affiché. Une entrée manquante signifie que le job ne s'est pas exécuté ou est désactivé.",
        },
        {
          title: "Variables d'environnement",
          content:
            "Les variables d'environnement critiques (DATABASE_URL, NEXTAUTH_URL, SMTP_*, ADMIN_NOTIFICATION_EMAIL, etc.) sont listées avec leur statut de présence — les valeurs ne sont PAS affichées, seulement « défini » / « manquant ». Vous permet de repérer les lacunes de configuration sans divulguer de secrets.",
          badges: ["Masked"],
        },
        {
          title: "Informations d'exécution",
          content:
            "La version de Node, l'heure du serveur et le plafond de heap Node du conteneur (1536 Mo) sont affichés. Ce plafond est intentionnel : il fait apparaître les situations de manque de mémoire avant que l'OOM-killer du noyau ne termine le processus.",
        },
      ],
    },
    {
      id: "admin-notifications",
      title: "Notifications de défaillance",
      icon: "📧",
      items: [
        {
          title: "Destinataire",
          content:
            "La personne configurée dans ADMIN_NOTIFICATION_EMAIL reçoit les e-mails d'incidents critiques. Si elle n'est pas définie, les alertes sont silencieusement abandonnées — définissez-la.",
        },
        {
          title: "Ce qui déclenche une alerte",
          content:
            "Les alertes se déclenchent sur : les réponses HTTP 5xx, les codes 4xx surveillés (403/409/413), les imports échoués (listes de classement, TRF), les sauvegardes échouées, les exceptions non interceptées et les arrêts OOM.",
          badges: ["5xx", "Import", "Backup", "OOM"],
        },
        {
          title: "Déduplication",
          content:
            "Les erreurs identiques sont regroupées sur une fenêtre glissante (empreinte + catégorie) afin qu'une tempête de 5xx ne génère pas des centaines d'e-mails. La durée de la fenêtre est configurable via ADMIN_NOTIFICATION_DEDUP_MINUTES.",
        },
        {
          title: "Veille OOM (Sidecar)",
          content:
            "Un conteneur Docker distinct surveille les journaux du conteneur de l'application à la recherche de motifs OOM/abort et envoie un e-mail à l'administrateur même si le processus de l'application n'est plus fonctionnel. Vous restez informé même en cas de plantages durs.",
          badges: ["Docker", "Sidecar"],
        },
        {
          title: "Récapitulatif quotidien",
          content:
            "Optionnellement, un cron envoie un récapitulatif quotidien de toutes les alertes des dernières 24 h — y compris celles supprimées par la déduplication. Utile pour repérer ce qui est passé sous le radar.",
          badges: ["Daily summary"],
        },
      ],
    },
    {
      id: "admin-directories",
      title: "Annuaires, classements Journal d'audit &",
      icon: "🗂️",
      items: [
        {
          title: "Autres onglets d'administration",
          content:
            "Outre les tâches, le système et les utilisateurs, il existe l'onglet « Clubs » et, pour SUPER_ADMIN uniquement, le « Journal d'audit ». Le journal d'audit répertorie les événements utilisateur (créés, mis à jour, rôle modifié, supprimé, usurpé, réinitialisation du mot de passe) et les modifications apportées aux paramètres système avec horodatage, acteur et compte concerné, 50 entrées par page.",
          badges: ["Clubs", "Audit log"],
        },
        {
          title: "Reconstruction de l'annuaire et des classements des clubs",
          content:
            "Le répertoire public des clubs et les classements des joueurs sont dérivés des listes de classement et sont reconstruits après chaque importation DWZ ou FIDE réussie (types de tâches « reconstruction du répertoire des clubs » et « reconstruction du classement »). Un échec de reconstruction laisse l'importation elle-même valide; la reconstruction peut également être déclenchée manuellement, et tout ce qui manque est rattrapé au démarrage du serveur.",
          badges: ["After import", "Manual"],
        },
        {
          title: "Coordonnées du club",
          content:
            "L'onglet « Clubs » est l'endroit où les coordonnées de la carte du club sont conservées; un répertoire de lieux groupé remplit automatiquement les emplacements manquants. Les clubs qui n'apparaissent plus dans aucune liste sont remis à zéro plutôt que supprimés, de sorte que les coordonnées saisies une fois sont conservées.",
          badges: ["Map"],
        },
      ],
    },
    {
      id: "admin-rating-lists",
      title: "Import de listes de classement (idempotent)",
      icon: "🔁",
      items: [
        {
          title: "Reprise après échec partiel",
          content:
            "Si un import de liste de classement s'interrompt en cours de route (p. ex. un hoquet réseau), l'exécution suivante reprend là où elle s'était arrêtée au lieu de tout recommencer. Réalisé via des index uniques partiels (pkz pour DWZ, fideId pour FIDE) et skipDuplicates.",
        },
        {
          title: "Échange atomique",
          content:
            "Le ré-import d'une liste ne vide pas d'abord l'ancienne table — la recherche reste disponible pendant tout l'import. Ce n'est qu'à la fin que le système bascule de façon atomique vers la nouvelle liste, de sorte qu'il n'y a pas de fenêtre de recherche vide.",
          badges: ["No-downtime"],
        },
        {
          title: "Données partielles masquées",
          content:
            "Un import qui n'est pas encore terminé n'est pas exposé dans la recherche publique. Les joueurs ne voient jamais une liste « à moitié chargée » en cours d'import.",
        },
      ],
    },
  ],
  developerSection: [
    {
      id: "mcp",
      title: "Assistants IA (MCP)",
      icon: "🔌",
      items: [
        {
          title: "Ce que propose le serveur MCP",
          content:
            "OpenPairing exploite un serveur Model Context Protocol à l'adresse /api/mcp (Streamable HTTP), afin que des assistants IA comme Claude puissent consulter directement les données d'échecs. Aucun compte n'est nécessaire pour les outils publics : tournois publiés avec classements, appariements, tableaux croisés, tableaux KO, calendriers et PGN des parties, recherche de joueurs DWZ/FIDE avec historique de classement, clubs, palmarès et ancienne archive DWZ.",
          badges: ["MCP", "Streamable HTTP"],
          code: MCP_SNIPPETS.endpoint,
        },
        {
          title: "Fichier de configuration pour les clients HTTP",
          content:
            "Les clients qui acceptent des serveurs MCP distants dans une configuration JSON mcpServers (par exemple Cursor) n'ont besoin que de cette entrée, sans compte. Dans Claude Desktop ou sur claude.ai, ajoutez plutôt l'adresse ci-dessus comme connecteur personnalisé (Settings → Connectors).",
          badges: ["JSON"],
          code: MCP_SNIPPETS.httpConfig,
        },
        {
          title: "Claude Code (ligne de commande)",
          content:
            "Exécutez cette commande dans votre projet pour enregistrer le serveur dans Claude Code ; ajoutez --scope user pour le rendre disponible dans tous vos projets. Dans Claude Code, /mcp indique si la connexion fonctionne.",
          badges: ["Claude Code"],
          code: MCP_SNIPPETS.claudeCode,
        },
        {
          title: "Clients limités à stdio",
          content:
            "Les clients qui ne peuvent lancer que des programmes locaux (stdio), comme claude_desktop_config.json dans Claude Desktop, se connectent via la passerelle mcp-remote. Elle nécessite Node.js ; npx la télécharge au premier démarrage.",
          badges: ["stdio", "mcp-remote"],
          code: MCP_SNIPPETS.stdioConfig,
        },
        {
          title: "Arbitres et administrateurs : jeton API personnel",
          content:
            "Avec un jeton API personnel, transmis dans un en-tête Authorization, les arbitres et administrateurs accèdent au catalogue complet : configuration des tournois, joueurs, rondes, résultats, exports et administration. Le jeton peut faire ce que votre rôle autorise, en lecture seule ou en lecture-écriture ; les actions irréversibles comme la suppression ou la réinitialisation nécessitent en plus l'option distincte 'Allow destructive actions' (autoriser les actions destructives). Ajoutez ?profile=lean (90 outils), core (154, par défaut) ou full (187) à l'URL pour choisir le jeu d'outils.",
          badges: ["Bearer"],
          code: MCP_SNIPPETS.httpConfigToken,
          href: { label: "Créer un jeton API", url: API_TOKENS_URL },
        },
        {
          title: "Jeton dans Claude Code et les clients stdio",
          content:
            "Dans Claude Code, transmettez le jeton avec --header comme indiqué. Pour mcp-remote, ajoutez \"--header\", \"Authorization:${OPENPAIRING_AUTH}\" à args et définissez OPENPAIRING_AUTH sur \"Bearer opk_…\" sous env, ce qui garde le jeton hors des listes de processus.",
          badges: ["Claude Code", "mcp-remote"],
          code: MCP_SNIPPETS.claudeCodeToken,
        },
      ],
    },
    {
      id: "dev-project-layout",
      title: "Structure du projet et conventions",
      icon: "📁",
      items: [
        {
          title: "Répertoires",
          content:
            "src/app/ (Next.js App Router), src/lib/ (logique métier), src/components/ (UI), prisma/ (schéma, migrations, seed), e2e/ (tests Playwright + fixtures), bin/ (binaires d'appariement externes). L'alias de chemin '@/' pointe vers 'src/'.",
        },
        {
          title: "Lire CLAUDE.md et AGENTS.md",
          content:
            "Les deux fichiers à la racine du dépôt couvrent les règles du projet. Ils signalent que Next.js 16 comporte des changements incompatibles — consultez node_modules/next/dist/docs/ avant d'écrire du nouveau code de framework.",
        },
        {
          title: "Pile technique",
          content:
            "Next.js 16 (App Router, Server Components), TypeScript, Prisma 7 + PostgreSQL 16, NextAuth v5 (JWT + Credentials, bcryptjs), Zod v4, React Hook Form, Tailwind v4, shadcn/ui (Base UI), Vitest, bbpPairings v6 (externe).",
        },
      ],
    },
    {
      id: "dev-scripts",
      title: "Scripts NPM",
      icon: "📦",
      items: [
        {
          title: "Dev, Build, Lint",
          content:
            "npm run dev (serveur de dev sur localhost:3000), npm run build (build de production), npm run lint (ESLint), npm test (Vitest en une fois), npm run test:watch (Vitest en mode watch).",
        },
        {
          title: "Récupérer les binaires externes",
          content:
            "npm run install-bbp télécharge le binaire bbpPairings dans ./bin/. npm run install-javafo récupère le moteur alternatif JaVaFo. Sans ceux-ci, la génération des appariements suisses échoue.",
        },
        {
          title: "Données de seed",
          content:
            "npm run seed exécute prisma/seed.ts et crée environ 70 tournois de démonstration des sept types de tournoi (tous les statuts), plus un événement et deux listes de classement. Tous portent le préfixe 'DEMO ' (slugs 'demo-…') ; les lignes 'TEST ' d’un ancien seed sont nettoyées. La version hors ligne charge les mêmes données depuis sa liste de tournois vide ('Charger les tournois de démonstration') et supprime ensuite exactement ces données.",
        },
        {
          title: "Tests de bout en bout",
          content:
            "npm run test:e2e lance la suite Playwright via ./e2e/run.sh. test:e2e:api n'exécute que le pilote API, test:e2e:ui uniquement le pilote UI. Tous deux utilisent les mêmes fixtures de e2e/fixtures/.",
        },
      ],
    },
    {
      id: "dev-prisma",
      title: "Base de données et Prisma",
      icon: "🗄️",
      items: [
        {
          title: "Créer une migration",
          content:
            "npx prisma migrate dev --name <name> génère une nouvelle migration à partir du prisma/schema.prisma modifié et l'applique à la base de données de dev.",
        },
        {
          title: "Régénérer le client",
          content:
            "npx prisma generate rafraîchit le client Prisma généré. Chemin de sortie : src/generated/prisma — par convention, le client réside là, pas dans node_modules.",
        },
        {
          title: "Modèles du schéma",
          content:
            "Modèles principaux : User, Tournament, Player, Team/TeamMember, Round, Pairing, TeamPairing/BoardPairing. Configuration : TiebreakConfig, CategoryConfig, PrizeConfig, ReportLayout. Admin/ops : JobRun, TournamentCollaborator, ErrorNotification, BackupHeartbeat, MagicLinkToken, PasswordResetToken.",
        },
        {
          title: "Postgres en local",
          content:
            "docker compose up -d démarre le conteneur PostgreSQL 16 ainsi que les sidecars de sauvegarde et de veille OOM. Le profil Caddy ne s'active qu'en 'prod'.",
        },
      ],
    },
    {
      id: "dev-tests",
      title: "Tests",
      icon: "🧪",
      items: [
        {
          title: "Configuration Vitest",
          content:
            "vitest.config.ts a les globals activés (aucun import de describe/it/expect nécessaire) et connaît l'alias '@/'. Fichier de configuration : src/test/setup-intl.ts (fixtures i18n).",
        },
        {
          title: "Exécuter un seul test",
          content:
            "npx vitest run src/lib/category — l'ensemble du répertoire. npx vitest run src/lib/tiebreak/koya.test.ts — un seul fichier. Les tests se trouvent dans des dossiers __tests__/ à côté du code source.",
        },
        {
          title: "Fixtures TRF réelles",
          content:
            "e2e/fixtures/ contient 11 fichiers TRF SwissChess réels pour le harnais de fumée (smoke). Lors de modifications d'E/S de format de fichier, testez toujours avec de vrais fichiers de producteurs, pas seulement avec des échantillons faits main.",
          badges: ["TRF", "Real-world"],
        },
        {
          title: "Playwright (E2E)",
          content:
            "e2e/run.sh connaît les pilotes 'api' et 'ui'. Le patron stratégie permet d'exécuter le même cas de test soit comme une requête HTTP, soit via l'UI — retour rapide et régression réaliste dans une seule suite.",
        },
      ],
    },
    {
      id: "dev-extending",
      title: "Points d'extension",
      icon: "🧩",
      items: [
        {
          title: "Ajouter un moteur d'appariement",
          content:
            "Créez un nouveau moteur implémentant l'interface Engine dans src/lib/pairing/ et enregistrez-le dans la factory engine.ts. La communication se fait via TRF (trf-writer.ts et output-parser.ts) — le Round-Robin utilise plutôt des tables de Berger et n'a besoin d'aucun binaire externe.",
        },
        {
          title: "Ajouter un départage",
          content:
            "Écrivez une fonction pure dans src/lib/tiebreak/ avec la signature (context: TiebreakContext) => number[] et enregistrez-la dans registry.ts. Pour les variantes par équipes, reproduisez-la dans team-registry.ts/team-calculator.ts. Les tests dans le __tests__/ co-localisé.",
        },
        {
          title: "Filtres de catégorie",
          content:
            "src/lib/category/ définit les quatre types de filtre : AGE (jeunes), AGE_MIN (seniors), RATING et GRADE (plage de niveaux scolaires). Les nouveaux filtres suivent le même patron : fonction pure + schéma Zod dans src/lib/validations/.",
        },
      ],
    },
    {
      id: "dev-i18n",
      title: "Internationalisation",
      icon: "🌍",
      items: [
        {
          title: "Configuration next-intl",
          content:
            "next-intl avec la locale par défaut allemand, basée sur les cookies, sans préfixe d'URL. Les traductions se trouvent dans messages/de.json et messages/en.json. Côté serveur via getTranslations() de next-intl/server.",
        },
        {
          title: "La page d'aide est séparée",
          content:
            "Cette page d'aide (src/app/help/content.ts) possède intentionnellement ses propres littéraux (contentDe et contentEn), pas dans messages/. Cela maintient les textes d'aide intégrés à l'application et l'aperçu de l'aide découplés — le test src/i18n/__tests__/tournament-help-keys.test.ts veille sur cette frontière.",
        },
      ],
    },
    {
      id: "dev-instrumentation",
      title: "Instrumentation et authentification",
      icon: "🔬",
      items: [
        {
          title: "Hooks de démarrage du serveur",
          content:
            "src/instrumentation.ts implémente register() de Next.js (validation des variables d'environnement, amorçage admin, crons DWZ + backup-purge, gestionnaires unhandledRejection/uncaughtException) et onRequestError(), qui transmet les erreurs des gestionnaires de route au notificateur admin.",
        },
        {
          title: "Assistants d'authentification",
          content:
            "src/lib/auth-helpers.ts fournit requireAuth(), requireTournamentAccess() (vérification propriété + collaborateur) et requireAdmin() (rôle ADMIN). Les routes API doivent toujours être protégées par l'un de ces assistants plutôt que par des vérifications ad hoc.",
        },
        {
          title: "Notificateur admin",
          content:
            "src/lib/notify/notify-admin.ts est le point d'entrée central des alertes. Il ne lève jamais d'exception, déduplique par empreinte+catégorie+fenêtre et est câblé via SMTP. Les catégories sont maintenues dans src/lib/notify/categories.ts (HTTP_5XX, BACKUP_FAILURE, IMPORT_FAILURE, UNCAUGHT_EXCEPTION, OOM).",
        },
      ],
    },
  ],
};
