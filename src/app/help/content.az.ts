import type { HelpContent } from "./content";
import { API_TOKENS_URL, MCP_SNIPPETS } from "./mcp-snippets";

// Machine-translated help content (az); structure mirrors content.ts.
export const contentAz: HelpContent = {
  "pageTitle": "Yardım",
  "pageSubtitle": "Xoş gəlmisiniz: OpenPairing — şahmat turnirlərinin idarəetmə sistemi. Burada bütün funksiyaların icmalını tapacaqsınız.",
  "tocTitle": "Mündəricat",
  "playerSectionTitle": "Oyunçular, valideynlər və məşqçilər üçün",
  "arbiterSectionTitle": "Hakimlər və turnir direktorları üçün",
  "adminSectionTitle": "Administratorlar üçün",
  "developerSectionTitle": "Tərtibatçılar üçün",
  "playerSection": [
    {
      "id": "public-tournament-view",
      "title": "İctimai turnir səhifəsi",
      "icon": "🌐",
      "items": [
        {
          "title": "Canlı turnir cədvəli və sıralamalar",
          "content": "Hər hansı bir turniri öz ictimai sayına malikdir. Heç bir vaxtda xidmət olmadan heç bir vaxtda xüsusiyyət və qarşılıq puanları ilə cari duranları görə bilərsiniz."
        },
        {
          "title": "Cütləşmələr",
          "content": "cüt səhifə mövcud və son turları göstərir - kim oynayır, board növləri və nəticələr."
        },
        {
          "title": "Çarpaz cədvəl",
          "content": "crosstable oyunçular arasında bir baxış arasında bütün müxtəlif nəticələri göstərir. Xüsusi təhlükəsiz kampaniyalar üçün faydalıdır."
        },
        {
          "title": "Oyunçu siyahısı",
          "content": "Bütün qeydiyyat oyunçuların tam siyahısı (Elo, DWZ) və klub koniliation."
        },
        {
          "title": "Tədbirlər və əlaqəli turnirlər",
          "content": "Bir hadisə (e.g., Open + U18 + eyni fəaliyyətdə başçıları, və ya eyni festivalda standart + Blitz).. /public/events/[slug] for the shared hub with an overview and links into every sub-tournament. Hər bir turnir səhifəsində, naviqasiyanın üzərindən bir hap barı qoşulmaq qarşısını almaq üçün - bir basın şəkilləri arasında yerləşdirir.",
          "badges": [
            "Events",
            "Hub",
            "Sibling switcher"
          ]
        },
        {
          "title": "Yeni tur barədə bildirişlər",
          "content": "İctimai turnir səhifəsində “Mənə bildirin” düyməsinə toxunun, bildirişlərə icazə verin, adınızı (və ya start nömrənizi) axtarın və yadda saxlayın — hesabsız, e-poçtsuz. Hər turnirdə 20-yə qədər oyunçu (məs. valideyn və ya məşqçi kimi), komanda turnirlərində komandalar və ya “Bütün turnir” seçə bilərsiniz. Yadda saxladıqdan dərhal sonra təsdiq gəlir; gəlməsə, cihazınız bildirişləri bloklayır. Hakim turu cütləşdirən kimi hər oyunçu üçün lövhə, rəng və rəqiblə (və ya “oyunsuz tur”) bir bildiriş alırsınız; komandalar üçün görüş və — heyət daxil edildikdən sonra — lövhə və rəng. Hakim cütləşmələri dəyişsə, “dəyişiklik” bildirişi əvvəlkini əvəz edir, amma yalnız aid olan oyunçular üçün; tur silinərsə, bildirişdə “geri götürüldü” yazılır. Dairəvi sistemli turnirlərdə birinci tur dərhal, hər növbəti tur isə əvvəlki tur başa çatdıqdan sonra gəlir. Nəticələr və turnir cədvəli göndərilmir; 2 saatdan köhnə bildiriş atılır.",
          "badges": [
            "Push",
            "No account"
          ]
        },
        {
          "title": "Bildirişlər: iPhone, dayandırma, cihaz üzrə",
          "content": "iPhone və iPad-də (iOS 16.4 və ya daha yeni) bildirişlər yalnız əsas ekrandakı saytlar üçün işləyir: Safari-də Paylaş düyməsinə toxunun, “Əsas ekrana əlavə et” seçin, yeni ikonu açın və orada “Mənə bildirin” düyməsinə toxunun. Dayandırmaq üçün “Mənə bildirin” bölməsini yenidən açın və adları silin və ya “Bütün bildirişləri dayandır” seçin; bildirişləri brauzerdə də bloklaya bilərsiniz. Hər şey turnirdən 14 gün sonra öz-özünə bitir. Seçiminiz yalnız onu yadda saxladığınız cihaza aiddir — ikinci telefonda onu orada quraşdırın. Hakim turnirin ehtiyat nüsxəsini bərpa etsə, seçimlər itir və onları yenidən yadda saxlamalısınız.",
          "badges": [
            "iPhone",
            "Per device"
          ]
        }
      ]
    },
    {
      "id": "kiosk-display",
      "title": "Oyun zalında kiosk ekranı",
      "icon": "📺",
      "items": [
        {
          "title": "Kiosk nədir?",
          "content": "kiosk oyun salonunda TVs və ya printerlər üçün bir xarici tam ekran görünüşüdür. Bu cütlər, dayanıqlar, son nəticələr, crosstable, KO kəs və komanda duran - heç bir naviqa bar, heç bir çap banner. Açıq /public/kiosk/<slug> birbaşa, və ya arbiter quraşdırma sayını istifadə etdi.",
          "badges": [
            "Full-screen",
            "Auto-rotate"
          ]
        },
        {
          "title": "Kioskdan nəticə göndərin",
          "content": "arbiter nəticə giriş imkan verir zaman (böyük URL-də = 1), ad tapa bilərsiniz, cüt görmək və nəticə (White / Take / Black). Əməliyyat arbiter panelində 'Pending' kimi göstərir və orada təsdiq edilir.",
          "badges": [
            "Tap-to-search",
            "Teams: no"
          ]
        },
        {
          "title": "Xarici səhifələr",
          "content": "kiosk da xarici web pages (sponsor sites, proqramlar, Federasiyalar) iframe ilə turniri views arasında. Some..... frame.."
        }
      ]
    },
    {
      "id": "online-registration",
      "title": "Onlayn qeydiyyat",
      "icon": "📝",
      "items": [
        {
          "title": "Özünüqeydiyyat",
          "content": "Kampaniya direktoru onlayn qeydiyyat etdiyiniz zaman, ictimai turniri səhifə dəyişikliklə birbaşa imzalaya bilərsiniz. Adınızı, klubunu və isteğe bağlı FIDE ID və ya milli reytinq sayınızı daxil edin."
        },
        {
          "title": "DSB oyunçu axtarışı",
          "content": "Qeydiyyat vasitəsində Alman Satran Federasiyası bazasında adınızı axtarabilirsiniz. Sizin DWZ reytinq və klub data sonra avtomatik olaraq doludur.",
          "badges": [
            "DSB"
          ]
        },
        {
          "title": "Qeydiyyat statusu",
          "content": "Hesablamalara qarşı, qeydiyyatdan keçirilmiş və turnir direktoru ilə təsdiq olunacaq, və ya dərhal qəbul edilir."
        }
      ]
    },
    {
      "id": "player-portal",
      "title": "Oyunçu portalı və hesab",
      "icon": "🔑",
      "items": [
        {
          "title": "Sehrli link ilə giriş",
          "content": "Player Portal vasitəsilə, şəxsi turniri məlumatları görə bilərsiniz. Access e-poçtınıza göndərilən bir sehrli link vasitəsilə - heç bir şəkil lazımdır."
        },
        {
          "title": "Şəxsi icmal",
          "content": "Portalda, cütlərinizi, nəticələri və cari dayanıqlarınızı görə bilərsiniz. Qeydiyyatdan keçmək."
        },
        {
          "title": "Oyunçu hesabı (PLAYER)",
          "content": "Qeydiyyatdan keçirt » E-poçt ünvanı",
          "badges": [
            "Passwordless"
          ]
        },
        {
          "title": "/me — Sizin paneliniz",
          "content": "/me qeydiyyatdan keçdiyiniz bütün turnirləri canlı turnir cədvəli və növbəti cütləşmənizlə birlikdə göstərir. Bir neçə qeydiyyatlı oyunçusu olan valideynlər və məşqçilər hər oyunçu üçün ayrıca kart göstərən çoxoyunçulu görünüş əldə edirlər.",
          "badges": [
            "Single",
            "Multi"
          ]
        },
        {
          "title": "Bir neçə oyunçunun qeydiyyatı",
          "content": "Parents trainer........ Əməkdaşlıq ( özünü, uşaq, əvvəl) qarşılaşdırılmışdır - 'milli', ictimai profil avtomatikdir; Uşaqlar üçün, profil almaq daha sonra oğlan üçün saxlanılır.",
          "badges": [
            "Parents",
            "Trainers"
          ]
        },
        {
          "title": "Uşağın öz hesabına ayrılması",
          "content": "Bir uşaq kiçik olduqda, bölmə axtarış onları öz PLAYER hesabına uşaqdan keçirir. Bütün oyunçu rekordları və ictimai profil transferi; bir audit log həyata keçirir.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "player-profile",
      "title": "İctimai oyunçu profili",
      "icon": "🪪",
      "items": [
        {
          "title": "Profil səhifəsi /public/players/…",
          "content": "Hər bir oyunçu karyera DWZ chart, ömür boyu stats (kreditasiya band, rəng balans, üst müqayisələr), və oynayıb turnir tam siyahısı var."
        },
        {
          "title": "Profili mənimsəmək",
          "content": "Qeydiyyatdan keçmiş profil bir 'Claim' düyməsini yalnız bir səhifədir. Arbiter tərəfindən verilmiş bir walk-in kodunu istifadə etmək üçün e-poçt bağlantısı və ya sağ iddia edə bilərsiniz.",
          "badges": [
            "Email-Claim",
            "Walk-In"
          ]
        },
        {
          "title": "Nişanlar və nailiyyətlər",
          "content": "Profillər haqqında per-tournament badges toplamaq (e.g. board qadın, dev slayer, club derby) və bütün hadisələrdə kümük qazanmaq."
        },
        {
          "title": "Qayıdan oyunçunun tanınması",
          "content": "Bir e-poçt ilə qeydiyyatdan keçdiyiniz zaman, bu sizi geri dönen bir oyunçu və mövcud məlumat kimi tanıyır, artıq bir 'konstruktur profili' istəyir."
        }
      ]
    },
    {
      "id": "player-highlights",
      "title": "Məqamlar, xatırlatmalar və hesabatlar",
      "icon": "✨",
      "items": [
        {
          "title": "Məqamlar və paylaşım kartları",
          "content": "Xüsusi nəticələr təsdiq edilir, sistem mövcuddur (giant-slayer, win line, club derby, board qadın) və 1200 ×630 (feed) və 1080 ×1920 (hikaye).",
          "badges": [
            "Giant-Slayer",
            "Streak",
            "Club-Derby",
            "Board-Hero"
          ]
        },
        {
          "title": "Tur dərc edildikdə e-poçtlar",
          "content": "Bir dəyişiklik yayımlanır zaman, siz cüt ilə bir e-poçt axtarırsınız - board sayı, rəng, və qazanmaq məlumat sizin box."
        },
        {
          "title": "T-7 / T-1 xatırlatmaları",
          "content": "Cron turnirdən bir həftə və bir gün əvvəl xatırlatma göndərir ki, heç kim gəlməyi unutmasın.",
          "badges": [
            "Cron"
          ]
        },
        {
          "title": "Turnirin yekun hesabatı",
          "content": "Komissiyanın bitdikdən sonra məlumatlar, DWZ önizleme, final yerləşdirilməsi, və hər hansı siz qazandıq."
        },
        {
          "title": "Turnirdən çıxmaq və ya oyunsuz tur istəmək",
          "content": "Qeydiyyatdan əlavə edə bilərsiniz. Kampaniya direkt daxil olmaq istəyir.",
          "badges": [
            "Withdrawal",
            "Bye Request"
          ]
        },
        {
          "title": "Nəticəyə etiraz",
          "content": "təsdiqlənmiş nəticələr yanlışsa, portaldan mübahisə edə bilərsiniz. arbiter onların panel mübahisə görür və qəbul edir.",
          "badges": [
            "Dispute"
          ]
        }
      ]
    },
    {
      "id": "player-data-rights",
      "title": "Məlumatlarınız və hüquqlarınız (GDPR)",
      "icon": "🔒",
      "items": [
        {
          "title": "Məlumatların ixracı",
          "content": "Portaldan siz bütün saxlanılmış data daxil olan imzalanmış JSON faylını yükləyə bilərsiniz - GDPR Art altında data portability. 20.",
          "badges": [
            "Art. 20"
          ]
        },
        {
          "title": "7 günlük gözləmə müddəti ilə silinmə",
          "content": "Deletion istəyə bilərsiniz. 7 gün əvvəllik dövründən sonra məlumat anonimdir və qeydiyyatdan qeyd edilir (registrations, results) düzgün cascaded edilir - tarixli turnirlər səvviyyətsizdir.",
          "badges": [
            "Anonymisation"
          ]
        }
      ]
    },
    {
      "id": "check-in-en",
      "title": "Gəliş qeydi",
      "icon": "✅",
      "items": [
        {
          "title": "QR kod ilə gəliş qeydi",
          "content": "Kampaniyanın direktoru check-in ehtiyacı varsa, QR kodu ilə yerdə kontrol edə bilərsiniz. Bu, təşkilatçıların kim olduğunu bilir."
        }
      ]
    },
    {
      "id": "result-submission",
      "title": "Nəticə göndərişi",
      "icon": "📊",
      "items": [
        {
          "title": "Nəticələrin göndərilməsi",
          "content": "Qeydiyyat ayarlarına qarşı, oyun sonra özünüzü göndərmək edə bilərsiniz. Üç rejimi var:"
        },
        {
          "title": "Rejim: hakim təsdiqi",
          "content": "Siz nəticəni göndərirsiniz, arbitr isə onu yoxlayıb təsdiqləyir. Təsdiqlənənədək nəticə təklif kimi saxlanılır.",
          "badges": [
            "Arbiter Approve"
          ]
        },
        {
          "title": "Rejim: hər iki tərəfin təsdiqi",
          "content": "Her iki oyunçu daxil olmalıdır. tətbiqlər uyğun deyilsə, mübahisə müvafiq arbiter üçün yaradılır.",
          "badges": [
            "Both Confirm"
          ]
        },
        {
          "title": "Rejim: birbaşa göndəriş",
          "content": "Qeyd olunan nəticə dərhal qəbul edilir - əlavə təhlükəsiz.",
          "badges": [
            "Direct Submit"
          ]
        }
      ]
    },
    {
      "id": "standings-tiebreaks",
      "title": "Turnir cədvəli və əlavə göstəricilər",
      "icon": "🏆",
      "items": [
        {
          "title": "Sıralama necə işləyir?",
          "content": "Oyunçular ilk xüsusiyyətlə qeyd edilir. Oyunçular xüsusiyyətə qarşılaşdırılır zaman, tiebreak puanları final sıralamasını təyin edir."
        },
        {
          "title": "Buchholz",
          "content": "Buchholz hesab bütün müqavilələrin xüsusiyyətlərinin növləridir. Buchholz daha güclü sizin qarşısını almaq. Avtomobil Cut 1 zəngin tərəfdaşın puanını düşür.",
          "badges": [
            "Swiss"
          ]
        },
        {
          "title": "Sonneborn-Berger (SB)",
          "content": "Sonneborn-Berger hesabları dövründə qarşıyanların tam xüsusiyyətlərini dəyişdirir və sizə qarşılanan qarşıları yarım. Xüsusi ümumi turşuları.",
          "badges": [
            "Round Robin"
          ]
        },
        {
          "title": "Digər əlavə göstəricilər",
          "content": "OpenPairing, Progressive Score, Performance Rating, FIDE Fine, Koya Sistemi, Direct Encounter, və daha çox daxil olmaqla 25 müxtəlif tiebreak sistemləri üzrə dəstəkləyir."
        },
        {
          "title": "DWZ önizləməsi (qeyri-rəsmi)",
          "content": "'DWZ önizləmə' sütunu tamamlanmış oyunlar əsasında hər turdan sonra hər oyunçunun təxmini yeni Alman DWZ reytinqini göstərir. O, DSB Wertungsordnung-u tətbiq edir (Anhang 1.2: 20 yaşdan kiçik oyunçular üçün gənclik sürətləndirməsi və mənfi nəticələri olan DWZ 1300-dən aşağı oyunçular üçün tormozlama ilə inkişaf əmsalı). Texniki məğlubiyyətlər və bye-lar nəzərə alınmır. Rəsmi DWZ yalnız DSB qiymətləndirməsi ilə müəyyən edilir — bu önizləmə məcburi deyil. Turlar üzrə qrafiki görmək üçün turnir cədvəlində oyunçunun adına klikləyin.",
          "badges": [
            "DSB",
            "Preview"
          ]
        },
        {
          "title": "Cari və başlanğıc reytinqi",
          "content": "Uzun kampaniyalarda (e.g., yarım illik klubu çempionatları) DWZ və ya Elo turlar arasında dəyişiklik edə bilər. Oxunublar sonra turnirin başlanğıcda dondurulmuş reytinqini göstərir (ürək və qarşılaşdırma üçün istifadə olunur) və cari canlı reytinq, yan tərəfindən, onlar ayrı. Pairings və FIDE-compliant tiebreaks start reytindən istifadə edir; yalnız ekran canlı dəyəri izler.",
          "badges": [
            "Start",
            "Live"
          ]
        }
      ]
    },
    {
      "id": "reading-crosstable",
      "title": "Çarpaz cədvəlin oxunması",
      "icon": "📋",
      "items": [
        {
          "title": "Çarpaz cədvəl nəyi göstərir?",
          "content": "Çarpaz cədvəl oyunçular arasındakı bütün nəticələri matris şəklində göstərir. Hər xanada müvafiq rəqibə qarşı nəticə yer alır (1 = qələbə, ½ = heç-heçə, 0 = məğlubiyyət). Xüsusilə dairəvi turnirlərdə bu, əsas ümumi baxışdır."
        }
      ]
    },
    {
      "id": "multi-stage-tournaments",
      "title": "Çoxmərhələli Turnirlər",
      "icon": "🔗",
      "items": [
        {
          "title": "Bir turnirdə seçmə və final",
          "content": "Bəzi turnirlər bir neçə mərhələdə keçirilir: əvvəlcə təsnifat mərhələsi (İsveçrə və ya dairəvi qruplar), sonra nokaut və ya yerləşdirmə mötərizəsi kimi final mərhələsi. O, hələ də tək ümumi ünvanı olan tək turnir olaraq qalır – siz heç vaxt iki turnir səhifəsi arasında keçid etməli deyilsiniz.",
          "badges": [
            "1 tournament",
            "several stages"
          ]
        },
        {
          "title": "Mərhələ nişanları",
          "content": "Hər mərhələnin siyahısını əks etdirən nişan zolağı sıralamaların, cütləşmələrin və çarpaz masanın üstündədir. Hər mərhələnin öz cədvəli var; tur nömrələri bütün turnir boyunca davamlı olaraq davam edir. Mərhələlərin dəyişdirilməsi cari görünüşünüzü və kateqoriya filtrinizi saxlayır və yalnız dəyirmi seçimi sıfırlayır. Nakaut mərhələsində çarpaz masa yoxdur - bunun əvəzinə mötərizəni göstərir."
        },
        {
          "title": "Bütün mərhələlər üzrə yekun sıralama",
          "content": "Son mərhələ başa çatdıqdan sonra 'Yekun sıralama' nişanı görünür. O, hər mərhələni bir yekun cədvəlində birləşdirir: daha əvvəl məğlub olan hər kəsi qabaqlayan finişə çatır və mərhələnin içərisində orada duranlar qərar verir. Bundan əvvəl, bir qeyd izah edir ki, yekun reytinq yalnız son mərhələdən sonra müəyyən edilir.",
          "badges": [
            "Final ranking"
          ]
        },
        {
          "title": "Pley-off və yerlər uğrunda tur",
          "content": "İştirakçılar xallar və kvalifikasiya kəsilməsində hər taybrekdə bərabərdirlərsə, arbitr pley-offa daxil ola bilər - yalnız mübahisəli yerləri müəyyən edən öz qısa mərhələ; tab zolağında pley-off kimi qeyd olunur. Yerləşdirmə turunda heç kim mübarizədən kənarlaşdırılmır: oyun məğlubiyyətdən sonra hər yer oynanılana qədər davam edir.",
          "badges": [
            "Playoff",
            "Placement round"
          ]
        }
      ]
    },
    {
      "id": "player-rankings",
      "title": "Reytinq siyahıları və oyunçu statistikası",
      "icon": "🧮",
      "items": [
        {
          "title": "DWZ və Elo üzrə reytinq siyahıları",
          "content": "/public/players/rankings idxal edilmiş Alman DWZ və FIDE siyahılarından tərtib edilmiş, reytinq növü, federasiya, əyalət, şəhər, klub, yaş mötərizəsi və cinsinə görə süzülə bilən reytinq siyahılarını təklif edir. Hazır açılış səhifələri Almaniya, hər bir federal əyalət, qadınlar, U8-dən U25-ə qədər, yaşlılar 50+/65+ və Elo standartı/rapid/blits üçün mövcuddur. Qeyri-aktiv oyunçular default olaraq gizlədilir; ilk 10.000 yerə çatmaq mümkündür (hər səhifədə 50).",
          "badges": [
            "DWZ",
            "Elo",
            "Filters"
          ]
        },
        {
          "title": "İstedad axtaran",
          "content": "İstedad axtaran gənc oyunçuları 1, 3, 6 və ya 12 ay ərzində doğum ili üzrə ən böyük qazanc əldə edən oyunçuları sadalayır - mütləq reytinqdən əvvəl yüksələn əyrilər önə çıxır. Kifayət qədər reytinq tarixi olmayan oyunçular sadəcə görünmür."
        },
        {
          "title": "Yaşa uyğunlaşdırılmış reytinq (istedad indeksi)",
          "content": "Yaşa uyğunlaşdırılmış reytinq, eyni ildə doğulan hər kəsin median reytinqi çıxılmaqla oyunçunun reytinqidir: müsbət o yaşda olan tipik oyunçudan daha güclü deməkdir. Siyahı yaş faizinə görə sıralanır, belə ki, güclü gənclər daha güclü böyüklərin altında basdırılmır. 30-dan az reytinqli oyunçunun olduğu doğum illəri nəzərə alınmır.",
          "badges": [
            "Cohort median"
          ]
        },
        {
          "title": "Faiz xəritəsi",
          "content": "Persentil xəritəsi, hər doğum ili üçün 5-ci, 10-cu, 25-ci, 50-ci, 75-ci, 90-cı və 95-ci persentildə olan reytinqi göstərir - \"yaşımda nə qədər yaxşıdır?\". Bu, bu gün mövcud olan oyunçuları təsvir edir və reytinqin yaşla necə inkişaf edəcəyini açıq şəkildə proqnozlaşdırmır."
        },
        {
          "title": "Az qiymətləndirilən oyunçular",
          "content": "Bu siyahı bu platformada turnir performansını dərc edilmiş DWZ ilə müqayisə edir: performans reytinqi (orta rəqib reytinqi + 400 × (qalibiyyət - məğlubiyyət) / oyunlar) mənfi DWZ, 12 aylıq bir pəncərədə, yalnız standart vaxta nəzarət, ən azı 10 reytinqli oyun. Məğlubiyyətlər, baylar və qiymətləndirilməmiş rəqiblər nəzərə alınmır.",
          "badges": [
            "Perf gap",
            "min. 10 games"
          ]
        },
        {
          "title": "Rekord nailiyyətlər",
          "content": "\"1200 / 1400 / 1600 / 1800 / 2000 / 2200-ə çatan ən gənc\" lövhələr reytinq həddini kimin daha tez keçdiyini göstərir. Tutma yalnız 2026-cı ilin iyul ayında başladı, buna görə də lövhələr zamanla doldurulur; yaşlar doğum ilindən götürülür (mənbələrdə doğum tarixi yoxdur) və tutma başlayanda artıq həddi aşan hər kəs default olaraq gizlədilir.",
          "badges": [
            "since July 2026"
          ]
        },
        {
          "title": "Rəqəmlər haradan gəlir",
          "content": "Hər bir siyahı idxal edilmiş DWZ və FIDE reytinq siyahılarından əldə edilir və hər bir siyahı idxalından sonra yenidən hesablanır — reytinq portalı dəyişmiş məlumat çatdırdıqda DWZ gündəlik, FIDE aylıq. Bu qeyri-rəsmi təqdimatdır; Almaniya Şahmat Federasiyasının və FİDE-nin nəşrləri nüfuzlu olaraq qalır. Yüzdələr, yaşa uyğunlaşdırılmış dəyərlər və mərhələ müqayisələri üçün doğum ilində ən azı 30 oyunçu lazımdır, əks halda sahə boş qalır. Region və klub DWZ klub açarından gəlir, ona görə də yalnız FİDE oyunçuları heç bir bölgə daşımır."
        }
      ]
    },
    {
      "id": "clubs-and-overall-stats",
      "title": "Klublar və ümumi statistika",
      "icon": "🏛️",
      "items": [
        {
          "title": "Klub kataloqu",
          "content": "/public/clubs sizə klubları ad, poçt kodu və ya şəhər üzrə axtarmaq və üzvlərin sayı, orta DWZ, orta Elo və ya ada görə çeşidləmək imkanı verir. Hər bir klub səhifəsində üzvlərin sayı, DWZ/Elo ortalamaları və ən yaxşı reytinqlər, yer xəritəsi və üzvlər siyahısı göstərilir."
        },
        {
          "title": "Gənclərin inkişaf indeksi",
          "content": "Gənclərin inkişafı indeksi klubları yüksək səviyyəli gücə görə deyil, yeniyetmələrin irəliləyişinə görə sıralayır: 12 ay ərzində U25 üzvlərinin orta faiz artımı, U25 işçi sayı, ən yaxşı 10% yeniyetmələrin sayı və orta yaşa uyğunlaşdırılmış xal. Yalnız kifayət qədər aktiv U25 üzvü olan klublar siyahıya salınıb; rəqəmlər DWZ siyahısından gəlir.",
          "badges": [
            "U25",
            "DWZ"
          ]
        },
        {
          "title": "Statistika səhifəsi",
          "content": "/public/stats hər idxal edilmiş reytinq siyahısını ümumiləşdirir: klubların sayı, DWZ reytinqli və Elo reytinqli oyunçular, iki reytinq paylama histoqramı və orta DWZ və orta Elo ilə ən yaxşı klublar."
        },
        {
          "title": "İxrac və çap",
          "content": "Bu siyahıların hər biri JSON kimi ixrac edilə bilər və öz çap görünüşünə malikdir - klub hesabatları və gənclərin maliyyələşdirilməsi proqramları üçün əlverişlidir.",
          "badges": [
            "JSON",
            "Print"
          ]
        }
      ]
    },
    {
      "id": "more-features",
      "title": "Oyunçular üçün daha çox xüsusiyyət",
      "icon": "✨",
      "items": [
        {
          "title": "Uduzan çıxır turnirləri",
          "content": "Sərgi kampaniyaları bir top ağacı kimi göstərilir. Bir oyun Lose və siz çıxarırsınız (yaxarıcı yan qarşısını iki-elimination). Seeding tipik olaraq reytinqdir. Ən çox hadisələr 3rd-place playoff daxildir.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "WAM turnirləri",
          "content": "WAM (Viennese Equalizing Mode) oyunçuları özlər arasında səvəl-robin oynayan qruplara bölünür. Hər bir qrup öz sabitliyi var. Hər bir WAM hadisələri qrup kazananları arasında bir çıxış fazası ilə izləyir.",
          "badges": [
            "WAM"
          ]
        },
        {
          "title": "Yalnız dəvətlə qeydiyyat",
          "content": "Bəzi turnirlər yalnız dəvətlə iştirak üçün işarələnir. Bu halda qeydiyyat yalnız təşkilatçının sizə şəxsən göndərdiyi dəvət linki ilə mümkündür. Turnir yenə də hamıya açıq görünür, lakin token olmadan qeydiyyatdan keçə bilməzsiniz.",
          "badges": [
            "Invite-Only"
          ]
        },
        {
          "title": "Tətbiqin quraşdırılması və oflayn giriş",
          "content": "OpenPairing bir PWA: Sizin browser bir app kimi yükləyə bilərsiniz (səhifə bar masaüstü, 'Ev Screen' mobil). İctimai turnir səhifələr — durğular, cütlər, crosstable, oyunçu siyahısı - onları yüklədiyiniz zaman oxuyun.",
          "badges": [
            "PWA",
            "Offline"
          ]
        },
        {
          "title": "Sehrli linkin müddəti bitib",
          "content": "Player Portal sehrli bağlantılar mövcuddur. Əgər sizin link artıq işləyir, yalnız portal yeni bir istəyir - e-poçt tərəfindən göndərilir."
        },
        {
          "title": "Mobil və çapa uyğun",
          "content": "Public.................."
        },
        {
          "title": "Çap əvəzinə paylaşın",
          "content": "A 'Save-Paper' təsdiq diqqqəti hər hansı bir çapdan əvvəl görünür, canlı URL, bir nümunə düymə, və bir QR kodu: gözəllər telefonda tarayır və duranları görür, cütlər, və crosstable canlı heç bir kağız lazımdır. Print siz həyata ehtiyac varsa bir basın. Hər bir çap səhifə də gizli 'Live:...' URL ilə banner.",
          "badges": [
            "Save paper",
            "Confirm dialog"
          ]
        },
        {
          "title": "Axtarış və filtrlərlə ana səhifə",
          "content": "ictimai açılış səhifə canlı bir məhsul, döymə, debounced axtarış və filtreler (format, status, sıra) URL-sened state ilə. yanbar bir fəaliyyət feed, cross-tournament liderboards və iCal / fəaliyyət meneceri widget daxildir.",
          "badges": [
            "Search",
            "Filter",
            "iCal",
            "RSS"
          ]
        },
        {
          "title": "Turnirləri yadda saxlamaq",
          "content": "Bir cookie (op2 saved, max 50 IDs) anonim olaraq kampaniyaları saxlamaq üçün ⭐ tapın. Açıq səhifənin bir sıra onları geri gəlir."
        },
        {
          "title": "Rejim keçidi (ictimai ↔ redaktə)",
          "content": "Daxil olduqda Eye/Wrench (göz/açar) düyməsi həmişə görünür — o, cari turnirin ictimai görünüşü ilə redaktə səhifəsi arasında keçid edir. İctimai turnir səhifələrində sahiblər və adminlər üçün 'Redaktə et' nişanı da göstərilir.",
          "badges": [
            "Eye",
            "Wrench"
          ]
        },
        {
          "title": "Impressum və məxfilik",
          "content": "Dövlət və /datenschutz-da yaşayır Her ikisi giriş olmadan daxildir."
        }
      ]
    }
  ],
  "arbiterSection": [
    {
      "id": "tournament-creation",
      "title": "Turnirin yaradılması",
      "icon": "🏗️",
      "items": [
        {
          "title": "Turnir formatları",
          "content": "OpenPairing 7 formatları dəstəkləyir: İsveçrə Sistemi, Round Robin, Komissiyalar üçün İsveç Sistemi (İtaliya Komissiyası), Komissiyalar üçün Round Robin (RR komanda), WAM (Viennese Equalizing Mode), sərgi və sərgisi. Hər bir format öz cütlük və puanlama qaydaları var.",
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
          "title": "Vaxt nəzarəti",
          "content": "Standart, Rapid və Blitz arasında seçin. Elo hesablamaları dəstəkləndirilən vaxt nəzarət edir.",
          "badges": [
            "Standard",
            "Rapid",
            "Blitz"
          ]
        },
        {
          "title": "Əsas parametrlər",
          "content": "Turların sayı, yer, tarixlər, təşkilçi, baş arbiter və turniri direktoru. Festivalın FIDE-rated və / ya milli qiymətləndirilməsi olduğunu da göstərirsiniz."
        },
        {
          "title": "İctimai Slug",
          "content": "İctimai turnir URL üçün istifadəçi dostu slug (e.g., 'club-championship-2026') qorunur."
        }
      ]
    },
    {
      "id": "events",
      "title": "Tədbirlər",
      "icon": "📅",
      "items": [
        {
          "title": "Tədbir nədir?",
          "content": "Tədbir bir neçə turniri bir çətir altında birləşdirir (məsələn, eyni həftəsonu Open + U18 + Veteranlar və ya eyni festivalda Standart + Blitz). Bu əlaqə könüllüdür — tədbirə aid olmayan müstəqil turnirlər əvvəlki kimi işləyir.",
          "badges": [
            "0..1:N",
            "Opt-in"
          ]
        },
        {
          "title": "İctimai tədbir mərkəzi",
          "content": "Həmçinin öz ictimai səhifəsi var / ümumi/events/[slug] bir ümumi, əsas tarixləri və bütün sub-tournaments siyahısı ilə. Bir yerdə oyunçular və axtarış və sağ sub-tournament."
        },
        {
          "title": "Naviqasiya yolu və əlaqəli turnir paneli",
          "content": "Bir turniri bir hadisə aid olduqda, ifadə adı və qız barı ilə bir şəxs barı ilə qoşulmaq üçün şəxslər quraşdırmaq - hub yeniləndirilməsi olmadan sub-tournaments arasında sürətli çıxış.",
          "badges": [
            "Breadcrumb",
            "Pill switcher"
          ]
        },
        {
          "title": "Başqa sahibin turnirlərinə qarşı qoruma",
          "content": "Siz həmçinin sahibi olmaq və ya bir turnir yaratmaq. Bir test yardımçısı (assertEventAttachable) hər yolu örtür - POST/PUT /api /tournaments və əsaslanan PUT /api/tournaments/[id]/event - bir arbiter ona əlavə etməklə digər arbiter hadis iddia edə bilər.",
          "badges": [
            "Owner check"
          ]
        }
      ]
    },
    {
      "id": "player-management",
      "title": "Oyunçuların idarə edilməsi",
      "icon": "👥",
      "items": [
        {
          "title": "Oyunçuların əlavə edilməsi",
          "content": "Oyunçuları ad, reytinq, klub, FIDE ID və digər sahələrlə tək-tək əlavə edin. Və ya çoxlu oyunçunu birdəfəyə əlavə etmək üçün toplu idxaldan istifadə edin."
        },
        {
          "title": "Oyunçu axtarışı",
          "content": "DSB bazasının axtarışı və idarə edilmiş reytinq siyahısı (FIDE və ya milli) düzgün DWZ/Elo ratings ilə oyunçular əlavə etmək üçün. Addan başlanğıcdan axtarış oyunları. * adı daxil olan yerdə axtarış.",
          "badges": [
            "DSB",
            "FIDE"
          ]
        },
        {
          "title": "Sıralama və nömrələmə",
          "content": "Oyunçular müxtəlif ölçütlər (e.g., reytinq, adı və ya fizidenti tərəfindən) tərəfindən yenilənir və yenilənir. Ekran növü modu configurable: milli reytinq, beynəlxalq reytinq, ya maksimum.",
          "badges": [
            "Resort",
            "Renumber"
          ]
        },
        {
          "title": "Toplu idxal",
          "content": "CSV və ya məhsul faylları olan avtomatik oyunçu siyahısı. Sütun xidməti çevikdir.",
          "badges": [
            "Bulk Import"
          ]
        }
      ]
    },
    {
      "id": "rating-lists",
      "title": "Reytinq siyahıları",
      "icon": "📊",
      "items": [
        {
          "title": "FIDE siyahıları",
          "content": "Standart, Rapid və Blitz üçün İqtisadi FIDE reytinq siyahısı. Kateqoriyalar sistemdə saxlanılır və oyunçu axtarış və reytinq üçün istifadə olunur.",
          "badges": [
            "FIDE Standard",
            "FIDE Rapid",
            "FIDE Blitz"
          ]
        },
        {
          "title": "Milli siyahılar",
          "content": "İctimai reytinq siyahısı (e.g., DWZ). Bu oyunçu axtarış və reytinq üçün istifadə olunur.",
          "badges": [
            "National"
          ]
        }
      ]
    },
    {
      "id": "mid-tournament-ratings",
      "title": "Turnir zamanı reytinqlərin yenilənməsi",
      "icon": "🪜",
      "items": [
        {
          "title": "Dondurulmuş başlanğıc reytinqi (turnir DWZ-si)",
          "content": "1 dəyişdirilməsi zaman, sistem hər bir oyunçunun cari DWZ və Elo reytinq üçün NationalAtStart / reytinq Pairings, FIDE-compliant tiebreaks, və DSB turne qiymətləndirilməsi sonra yalnız bu snapshot oxumaq - daha sonra reytinq-list yeniləndirilməsi cütlər və ya bitməyi planlaşdırır.",
          "badges": [
            "atStart",
            "Frozen"
          ]
        },
        {
          "title": "Turnir ortasında reytinq siyahısının yenilənməsi",
          "content": "Yarım illik klubu çempionatları bir 409 kilidi bir dəfə 1 başladı. Bu blok getdi — yenilənmə DWZ / Elo siyahısı orta-tournament. Yalnız canlı ratings dəyişiklik; Başdan başlayır, və hər bir yeniləşdirilməsi kimi qeyd edilir (RATING UPDATED VIA LIST).",
          "badges": [
            "DWZ Sync",
            "Audit"
          ]
        },
        {
          "title": "Oyunçunun əl ilə redaktəsi",
          "content": "Edit Player diqqəti ilə doğrudan dəyişdirilməsi orta səyahət işləyir: milli və beynəlxalq reytinqlər dəyişdirilir, əvvəl verilir. Bu açıq diqqət bayrağı daxili bir məlumat banner. RATING UPDATED MANUALLY kimi hər hansı bir sifariş dəyişiklik edilib.",
          "badges": [
            "Audit"
          ]
        },
        {
          "title": "İkili sütunlar və sıralama xəbərdarlığı nişanı",
          "content": "Oyunçu masa iki sütunu göstərir - Baş və cari - bir delta göstərici ilə. Bu növlük FIDE-kompliant deyil ki, cari reytinq bir amber çip sifarişi göstərir. Dövlətlərində, cari reytin ümumiyi onlar müxtəlif olaraq donmuş dəyərində görünür.",
          "badges": [
            "Dual display",
            "Warning chip"
          ]
        },
        {
          "title": "Başlanğıc nömrələrinin yenidən yaradılması — təhlükəli zona",
          "content": "1-ci turdan əvvəl /players/resort maneəsiz işləyir. Turnirin ortasında bu əməliyyat artıq slug təsdiqi tələb edir (publicSlug-u yazın) — bu, qəsdən qoyulmuş əyləcdir, çünki başlanğıc nömrələrinin yenidən təyini artıq oynanmış turların masa və rəng bölgüsünü dolayısı ilə poza bilər. Cədvələ bağlı formatlarda (Round Robin, RR Team, WAM, Knockout, Knockout Team) sistem əməliyyatı birbaşa 409 ilə rədd edir — daxili təhlükəsizlik köməkçisi (lib/resort-policy) yeni turnir tiplərini standart olaraq BLOCKED edir, belə ki, unudulmuş hal heç vaxt səssizcə turnir sxemini korlaya bilməz.",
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
      "title": "Cütləşdirmə proqramları",
      "icon": "🔀",
      "items": [
        {
          "title": "bbpPairings",
          "content": "default cütlü motor. Respublika FIDE Hollandiya Sisteminin (FIDE Handbook C.04) mövcuddur. Bir xarici ikili kimi çalışır və TRF faylları ilə kontrol edilir. Bütün FIDE-rated kampaniyalar üçün tələb olunur.",
          "badges": [
            "FIDE Dutch",
            "Default"
          ]
        },
        {
          "title": "JaVaFo",
          "content": "Alternat kommersiyası. bbpPairings mövcud deyil bir düşmə kimi istifadə edilə bilər.",
          "badges": [
            "Alternative"
          ]
        }
      ]
    },
    {
      "id": "tiebreak-systems",
      "title": "Əlavə göstərici sistemləri",
      "icon": "⚖️",
      "items": [
        {
          "title": "Konfiqurasiya",
          "content": "\"Tiebreaks\" qeydiyyatdan sonra, tercih edilən sifarişlərində tiebreak ölçülərini müəyyən edə bilərsiniz. Oyunçular xüsusiyyətlə bağlı olduğu zaman sifariş təmin edir."
        },
        {
          "title": "Fərdi əlavə göstəricilər (25+)",
          "content": "Points, Buchholz, Buchholz Cut 1, Sonneborn-Berger, Progressive Score, FIDE Fine, Direct Encounter, Match Points, Rating Sum of Opponents, Rating Ortalama Opponents, Performans, Playoff Points, Game Points + Qualifying, Ən çox Oyunlar Black, Victories, Koya Sistemi, Manually Giriş, Arranz Sistemi, Oyunlar Descending, Recursive Rating Performans, Ortalama Recursive Performance, 2 olmadan, Sum Buchholz dəyişiklik, eyni Point Group."
        },
        {
          "title": "Komanda əlavə göstəriciləri",
          "content": "Team Match Points, Team Game Points, Team Buchholz, Team Sonneborn-Berger, Team Direct Encounter.",
          "badges": [
            "Team"
          ]
        }
      ]
    },
    {
      "id": "round-management",
      "title": "Turların idarə edilməsi",
      "icon": "🔄",
      "items": [
        {
          "title": "Turların yaradılması və cütləşmə",
          "content": "Yeni turlar yaradın və cütlüyənin avtomatik cüt yaratmaq. Mühərrik xüsusiyyətlərini, rəng bölüşməsini və qarşısını alır."
        },
        {
          "title": "Nəticələrin daxil edilməsi",
          "content": "the:::::::::::::::::::::::::"
        },
        {
          "title": "Turların tamamlanması və yenidən açılması",
          "content": "Turu tamamlayın ki, növbəti tur cütləşmə üçün açılsın. Lazım gələrsə, nəticələri düzəltmək üçün tamamlanmış turu yenidən aça bilərsiniz."
        },
        {
          "title": "Cütləşmələrin yenidən yaradılması",
          "content": "Bir cüt yanlışsa, tamamilə yenilənir. Qeydiyyatdan keçmək lazımdır."
        },
        {
          "title": "Qalan oyunçuların avtomatik cütləşdirilməsi",
          "content": "İsveçrə sistemi: əvvəlcə redaktorda bir neçə taxtanı əl ilə cütləşdirin (məs. 'Pair manually' ilə yaradılmış turda), sonra 'Qalanları avtomatik cütləşdir' düyməsinə basın. Hər tam taxta olduğu kimi saxlanılır; proqram qalan bütün oyunçuları adi qaydalarla cütləşdirir (qadağan olunmuş cütlər, klub qorunması, sürətləndirmə). İstənilən boş turlar nəzərə alınır və tək qalan oyunçu boş tur alır. Saxlanmamış dəyişikliklər əvvəlcə saxlanılır."
        },
        {
          "title": "Turdan kənarlaşdırmalar",
          "content": "Xüsusi oyunçular xüsusi turlardan istisna ola bilər (e.g., məhdud olmadan). Onlar bir tərəf almaq və ya sadə cüt olacaq.",
          "badges": [
            "Exclusions"
          ]
        },
        {
          "title": "Turların cədvəli",
          "content": "Hər tur üçün tarix və vaxtı planlaşdırın. Cədvəl ictimai turnir səhifəsində və turnirin icmalında göstərilir.",
          "badges": [
            "Schedule"
          ]
        }
      ]
    },
    {
      "id": "result-entry-modes",
      "title": "Nəticə daxiletmə rejimləri",
      "icon": "📝",
      "items": [
        {
          "title": "Hakim təsdiqi",
          "content": "Oyunçular göstərir, arbiter baxışlar və onları təsdiq. Respublika kampaniyaları üçün ən yaxşı rejimi.",
          "badges": [
            "Recommended"
          ]
        },
        {
          "title": "Hər iki tərəfin təsdiqi",
          "content": "Hər iki oyunçu nəticəni təsdiqləməlidir. Göndərilən nəticələr ziddiyyət təşkil edərsə, arbitrin həll etməsi üçün mübahisə yaradılır."
        },
        {
          "title": "Birbaşa göndəriş",
          "content": "Qeyd olunan nəticə dərhal qəbul edilir. Daxili kampaniyalar və ya klublar üçün uyğundur."
        },
        {
          "title": "Göndərişlərin idarə edilməsi",
          "content": "'Result Submissions' altında, bütün təqdim edilmiş nəticələri, razılıqları və mübahisələri görə bilərsiniz. Müəllifliklər arbiter tərəfindən birbaşa müvafiq ola bilər."
        }
      ]
    },
    {
      "id": "team-tournaments",
      "title": "Komanda turnirləri",
      "icon": "🏅",
      "items": [
        {
          "title": "Komandaların idarə edilməsi",
          "content": "komandalar yaradın və oyunçular axtarın. board sifariş oyunçu o board oynayır.",
          "badges": [
            "Swiss Team",
            "RR Team"
          ]
        },
        {
          "title": "Lövhə cütləşmələri",
          "content": "komanda oyunçular, hər komanda cütlərində boardlar avtomatlaşdırılır. Hesablar həmçinin və komandanın nəticəsi kimi (oyun xüsusiyyəti və oyun xüsusiyyəti)."
        },
        {
          "title": "Komanda xallarının hesablanması",
          "content": "Komanda duranlar döyüş növləri ilə sıralanılır (2/1/0 və ya 3/1/0) və oyun xüsusiyyətləri. Domen adı qeydiyyatdan keçirt »"
        }
      ]
    },
    {
      "id": "categories-prizes",
      "title": "Kateqoriyalar və mükafatlar",
      "icon": "🎖️",
      "items": [
        {
          "title": "Yaş kateqoriyaları (gənclər)",
          "content": "Gənc reytinq üçün yaş kateqoriyaları yaradır (e.g., U8, U10, U12). Oyunçular avtomatik olaraq onların doğum ilinə əsaslanır.",
          "badges": [
            "AGE"
          ]
        },
        {
          "title": "Yaş kateqoriyaları (veteranlar)",
          "content": "Baş reytinqlər üçün (e.g., O50, O65), minimum səhifə kateqoriyaları təşkil edə bilərsiniz.",
          "badges": [
            "AGE_MIN"
          ]
        },
        {
          "title": "Reytinq kateqoriyaları",
          "content": "Kateqoriyalar üzrə ayrıca cədvəllər üçün oyunçuları reytinq aralıqlarına görə qruplaşdırın (məsələn, U1400, U1800).",
          "badges": [
            "RATING"
          ]
        },
        {
          "title": "Məktəb sinfi kateqoriyaları",
          "content": "Məktəb turnirlərində oyunçuları sinfə görə qruplaşdırın (məsələn, 1–4 və ya 5–7-ci siniflər): sinif kateqoriyası ən aşağı sinifdən ən yuxarı sinfə qədər aralığı əhatə edir (13-ə qədər). Oyunçular onlar üçün daxil edilmiş sinfə görə bölünür (məsələn, 5, 5a, Kl. 5 və ya 3/4 kimi aralıq); tanınan sinfi olmayan oyunçu heç bir sinif kateqoriyasına daxil deyil.",
          "badges": [
            "GRADE"
          ]
        },
        {
          "title": "Mükafat konfiqurasiyası",
          "content": "Ümumi sıralamanın hər yeri üçün mükafatları təyin edin — məbləği və eyni yeri tutanların onu necə bölüşdüyünü; mükafat siyahısı onları verir (nokaut turniri öz cədvəlinə, çoxmərhələli turnir yekun sıralamasına görə). Kateqoriya mükafatları: 'Kateqoriya mükafatları' bölməsində hər kateqoriya (Kateqoriyalar bölməsi) öz 1-ci, 2-ci, … mükafatını alır; mükafat eyni sıralamada kateqoriyanın ən yaxşı oyunçularına verilir və bölünmür (əlavə göstəricilər həll edir). 'İkiqat mükafat yoxdur' (standart): oyunçu yalnız bir mükafat alır, daha böyüyünü, məbləğlər bərabər olduqda yer mükafatını; digər mükafat növbəti oyunçuya keçir. 'Tam vahidlərə yuvarlaqlaşdırma' bölünən mükafatları aşağı yuvarlaqlaşdırır və artıq qalan vahidləri daha yüksək yer tutan oyunçulara hərəyə bir verir. Komanda turnirlərində kateqoriya mükafatı verilmir."
        }
      ]
    },
    {
      "id": "registration-management",
      "title": "Qeydiyyatın idarə edilməsi",
      "icon": "📋",
      "items": [
        {
          "title": "Onlayn qeydiyyatların idarə edilməsi",
          "content": "'Registrations' altında, bütün gəlmiş online qeydiyyatları görə bilərsiniz. Siz onları müxtəlif və ya böyük redaktə bilərsiniz.",
          "badges": [
            "Approve",
            "Reject",
            "Bulk"
          ]
        },
        {
          "title": "Qeydiyyatın açılması/bağlanması",
          "content": "Kampaniya quraşdırılmasında, online qeydiyyatdan keçirə bilərsiniz. Daha sonra, qeydiyyat linki ictimai turnirində görünür."
        }
      ]
    },
    {
      "id": "publishing",
      "title": "Dərc etmə",
      "icon": "🌐",
      "items": [
        {
          "title": "Turnirin dərc edilməsi",
          "content": "Kampaniyanızı ümumi görünür etmək üçün Publish toggle istifadə edin. Bir turnir yayımı kimi uzun olduğu kimi, yalnız giriş-in istifadəçiləri görünür."
        },
        {
          "title": "İctimai slug",
          "content": "Əgər bir URL üçün oxuyun (e.g., /public/tournaments/club-championship-2026) Çox olmadan, daxili ID istifadə olunur."
        },
        {
          "title": "Nə ictimai olur?",
          "content": "Daxili, cüt, crosstable, oyunçu siyahısı, və sərgisi. Əsasən online qeydiyyat və oyunçu portalı."
        },
        {
          "title": "Oyunçular üçün push bildirişləri",
          "content": "Oyunçular, valideynlər və məşqçilər ictimai turnir səhifəsində “Mənə bildirin” vasitəsilə tur cütləşdirildikdə xəbər almaq üçün abunə ola bilərlər. Sizdən heç nə tələb olunmur: ayrıca dərc addımı yoxdur, bildirişlər tur yadda saxlanıldıqdan bir neçə saniyə sonra göndərilir. Cütləşmə önizləməsi heç nə göndərmir; dərc olunmamış turnirlər və test nüsxələri heç vaxt heç nə göndərmir. Cütləşmələri dəyişdikdə yalnız aid olan oyunçular “dəyişiklik” bildirişi alır; turu sildikdə onun oyunçuları “geri götürüldü” bildirişi alır. Kimin izlədiyini görmürsünüz — abunələr anonimdir. Ehtiyat nüsxə bərpa edildikdən sonra hamı yenidən abunə olmalıdır. Düymə yalnız sayt operatoru push-u quraşdırıbsa görünür."
        }
      ]
    },
    {
      "id": "reports-exports",
      "title": "Hesabatlar və ixrac",
      "icon": "🖨️",
      "items": [
        {
          "title": "Çarpaz cədvəl",
          "content": "Bütün nəticələr ilə Genrate print-ready crosstables. Oteldə və klub saytlarında yayımlamaq üçün ideal."
        },
        {
          "title": "Statistika",
          "content": "Əməliyyat, reytinq inkişafı və digər metriklərin iclası ilə turniri statistika."
        },
        {
          "title": "Fərdi hesabat tərtibatları",
          "content": "Hesablar üçün xüsusi sütun strategiyalarını yaradın və saxlayın. Bu sütunları seçin (isim, klub, puan, qarşıqlar, və s.) sifariş görünür.",
          "badges": [
            "Custom Layouts"
          ]
        },
        {
          "title": "Excel ixracı",
          "content": "İqtisadi oyunçu siyahısı, dayanıqları və Excel faylı kimi nəticələr."
        }
      ]
    },
    {
      "id": "kiosk-setup",
      "title": "Kioskun qurulması (zal ekranı)",
      "icon": "📺",
      "items": [
        {
          "title": "Quraşdırma səhifəsi",
          "content": "At /public/kiosk/<slug>/setup kiosk URL inşa ictimai form var: Baxışlar üçün checkboxes (yaxışlar, dayanıqlar, son nəticələr, crosstable, KO braket, komanda duran), / səyahət, intervalında (5–600 s), xüsusi ünvan, və xarici URLs yerləşdirmək. 'Launch kiosk' URL'yi tam ekran ala bilərsiniz yeni bir sekme açar.",
          "badges": [
            "Setup",
            "Stateless"
          ]
        },
        {
          "title": "URL parametrləri",
          "content": "Konfiqurasiya tamamilə sorğu parametrlərində saxlanılır — verilənlər bazasında sətir lazım deyil. Nümunə: /public/kiosk/<slug>?views=pairings,standings,latest&rotate=1&interval=30&submit=1. Hər televizor üçün bir URL saxlaya bilərsiniz (məsələn, A zalı: cütləşmələr + turnir cədvəli; B zalı: KO sxemi + sponsor iframe).",
          "badges": [
            "Query params"
          ]
        },
        {
          "title": "Oyunçuların nəticə daxil etməsi (submit=1)",
          "content": "\"submit=1\" müxtəlif kampaniyalar üçün bir tap-to-search diqqqoriya imkan verir. Oyunçular adını tapın, onların cüt görmək, və nəticə bildir. The /tournaments/<id>/results with a 'Kiosk' badge, approval. Kompüter kampaniyaları yalnız oxumaq.",
          "badges": [
            "Tap-to-submit",
            "Pending"
          ]
        },
        {
          "title": "Xarici səhifələrin yerləşdirilməsi",
          "content": "Seçki baxışları arasında sponsor pages, proqramlar, Federasiyalar arasında keyfiyyət web pages çevirə bilərsiniz. X-Frame-Options/CSP vasitəsilə bu bəzi saytlar bloklar iframes kimi əlavə olunur, ki, səvvəl səviyyələr runtime visibly."
        },
        {
          "title": "Yeniləmə",
          "content": "ki.. Yeni cütlər və nəticələr bir manual yeniləmə olmadan avtomatik görünür."
        }
      ]
    },
    {
      "id": "dwz-trf-export",
      "title": "DWZ, TRF və SWT İxracı",
      "icon": "📤",
      "items": [
        {
          "title": "DWZ İxracı (Wertungsportal XML)",
          "content": "Turniri Alman Şahmat Federasiyasının (DSB) Wertungsportal-ına göndərmək üçün DWZ turnir faylı (DSB_DWZ_TournamentReport 2.5 sxemi) kimi ixrac edin. Fayl bütün oyunçu məlumatlarını və partiyaları rəsmi formatda ehtiva edir və bütün turnir növləri üçün mövcuddur.",
          "badges": [
            "DSB",
            "Wertungsportal"
          ]
        },
        {
          "title": "TRF ixracı",
          "content": "FIDE reytinq üçün TRF formatında (Tournament Report File) çıxış. Beynəlxalq kampaniyalar üçün standart format.",
          "badges": [
            "FIDE",
            "TRF"
          ]
        },
        {
          "title": "SWT ixracı (SwissChess, eksperimental)",
          "content": "Turniri SwissChess-də davam etdirmək və ya oradan təqdim etmək üçün SwissChess .SWT faylı kimi ixrac edin: fərdi və komanda İsveçrə və dairəvi turnirləri; WAM hər qrup üçün bir .SWT faylı olan ZIP kimi endirilir, mərhələli turnir isə hər İsveçrə və ya dairəvi mərhələ üçün bir fayl təklif edir. Uduzan çıxır turnirləri ixrac edilmir. İxrac eksperimentaldır: indiyə qədər yalnız yenidən idxal edilməklə yoxlanılıb, hələ SwissChess-in özündə yox. Endirmədən əvvəl dialoq nəyin qısaldıldığını və ya buraxıldığını göstərir — ona etibar etməzdən əvvəl faylı SwissChess-də açın və siyahıları, çarpaz cədvəli və nəticələri yoxlayın.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        }
      ]
    },
    {
      "id": "backup-utilities",
      "title": "Ehtiyat nüsxə və alətlər",
      "icon": "🛠️",
      "items": [
        {
          "title": "Turnirin ehtiyat nüsxəsi",
          "content": "Bir fayl kimi turniri tam bir backup yaradın. Bütün oyunçular, səyahətlər, cütlər, və nəticələr."
        },
        {
          "title": "Turniri dublikat et",
          "content": "Mövcud turnirin bütün parametrləri və oyunçuları ilə, lakin turlar olmadan surətini yaradın. Təkrarlanan turnirlər üçün idealdır. Test surəti turları və nəticələri də götürə bilər — orijinala toxunmadan nəyisə sınamaq üçün."
        },
        {
          "title": "Turnir formatını çevir",
          "content": "Turniri öz ailəsinin başqa formatına çevirin — fərdi və ya komanda (məsələn, Swiss → Round Robin). 1-ci turdan əvvəl bütün turnir çevrilir. Turlar oynanıldıqdan sonra oynanılan turlar saxlanılır və növbəti tur yeni sistemlə cütləşdirilir; nokaut seçimdən sonra yeni mərhələ kimi əlavə olunur. Mümkün olmayan çevirmələr (məsələn, nokautdan və ya WAM-a) izahat və alternativ yolla rədd edilir."
        },
        {
          "title": "Turniri böl",
          "content": "Bir çox kampaniya daxil ol - e.g., kateqoriya və ya qruplar. Ayrı reytinq kursları ilə kampaniyalar üçün faydalı.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "wam-tournaments",
      "title": "WAM turnirləri",
      "icon": "🎯",
      "items": [
        {
          "title": "Qruplara bölgü",
          "content": "WAM rejimi siz ilk qruplar daxildir. 'Assign Qrupları' diqqqoriyası fəaliyyət göstərir, sequential, və random paylama. Qrup ölçüləri avtomatlaşdırılır.",
          "badges": [
            "Serpentine",
            "Sequential",
            "Random"
          ]
        },
        {
          "title": "Mərhələlər",
          "content": "WAM mərhələlərlə keçir: qrupların bölüşdürülməsi → qruplar daxilində dairəvi turnirlər (bütün cədvəl birdən) → istəyə görə nokaut mərhələsi → yekun sıralama. Nokaut ayrıca mərhələdir: öz cütləşmələri, nəticələri və cədvəl tabı var."
        },
        {
          "title": "Qrup cədvəlləri",
          "content": "Hər bir qrup xüsusiyyətləri və qarşıqları ilə öz mövcuddur. İctimai turnir səhifənin bütün qrup masaları yan tərəfindən təşkil edir və son sıralama onları konfiqurasiya qaydaları ilə birləşdirir."
        },
        {
          "title": "WAM-da uduzan çıxır fazası",
          "content": "Qrup turları oynanandan sonra icmal səhifəsində WAM-ı nokauta çevirin; hələ oynanmamış qrup turları təsdiqinizdən sonra silinir. Hər qrupdan eyni sayda oyunçu keçir (ən kiçik qrupun aktiv oyunçularından çox olmamaqla), əvvəlcə qrup qalibləri, qruplar arasında çarpaz yerləşdirilir: iki qrupda A1 B2 ilə, B1 A2 ilə görüşür. Cüt sayda qrupda eyni qrupdan iki oyunçu birinci nokaut turunda görüşmür, tək sayda isə görüşə bilər. Cədvəl istənilən nokaut kimi cütləşdirilir (tək və ya ikiqat eliminasiya); keçə bilməyən oyunçular yekun sıralamada qrupdakı yerlərinə görə düzülür."
        }
      ]
    },
    {
      "id": "knockout-tournaments",
      "title": "Uduzan çıxır turnirləri",
      "icon": "🥇",
      "items": [
        {
          "title": "Yerləşdirmə və turnir şəbəkəsinin yaradılması",
          "content": "Bir qazanma turniri üçün fidan metodu seçirsiniz (kreditasiya, random və ya manual). Qablaşdırma ağacı oradan yaranılır - elektrik-of-iki sahəsi üçün, tərəfindən 1. Knock (KNOCKOUT TEAM)",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "Növbəti mərhələyə keçid",
          "content": "Hər bir turdan sonra kazananlar avtomatik olaraq nömrəsindən keçirilir. Çapout komandası üçün komanda məsləhəti (board məlumat və ya oyun xüsusiyyəti, konfiqurasiyaya qarşısına qarşı)."
        },
        {
          "title": "Üçüncü yer uğrunda görüş",
          "content": "Yarım final itkirlər arasında üçüncü yer playoff aktiv ola bilər. Sonuncu ilə paralel olaraq və final sıralamasında sayılır.",
          "badges": [
            "Optional"
          ]
        }
      ]
    },
    {
      "id": "collaborator-permissions",
      "title": "Əməkdaşlar və icazələr",
      "icon": "🤝",
      "items": [
        {
          "title": "Əməkdaşların dəvət edilməsi",
          "content": "Siz digər arbiters sizin turnir əməkdaşlar ola bilərsiniz. quraşdırma ekran rol badges ilə əməkdaş siyahısı göstərir. Axtar daha böyük Federasiyalarda bütün arbiters pagination dəstəyir.",
          "badges": [
            "Collaborators"
          ]
        },
        {
          "title": "FULL icazəsi",
          "content": "FULL əməliyyat yoldaşı ilə sizə bilərsiniz hər şeyi edə bilər: turne parametrlərini dəyişdirin, konfiqurasiyasını konfiqurasiya edin, daha əməkdaşları əlavə edin.",
          "badges": [
            "FULL"
          ]
        },
        {
          "title": "OPERATIONS icazəsi",
          "content": "OPERATIONS şirkəti canlı turniri run edə bilər - turnirlər yaratmaq, məsələn, oyunçular daxil edin, qeydiyyatları idarə etdirin, turnirinin əsas ayarları dəyişdirilməsi olmadan. Oyun günü yardımçı arbiters üçün ideal.",
          "badges": [
            "OPERATIONS"
          ]
        }
      ]
    },
    {
      "id": "swt-import-update",
      "title": "SwissChess faylından idxal və yeniləmə",
      "icon": "🔄",
      "items": [
        {
          "title": "Hansı fayl?",
          "content": "SwissChess-in turnir qovluğunda saxladığı kimi turnir faylı (.SWT) — .SWK, .TMP və ya .BAK faylı yox. Tur ehtiyat nüsxəsi (.R01, .R02, …) .SWT adlandırıldıqda işləyir. Fərdi və komanda İsveçrə və dairəvi turnirlər; uduzan çıxır faylları yoxdur; ən çoxu 2 MiB. SwissChess 8 faylları tanınır; başqa quruluşlu fayl izahatla (nə tapıldı, harada — tur, lövhə, oyunçu —, hansı fayl gözlənilir və nə etməli) rədd edilir, heç vaxt yanlış oxunmur.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        },
        {
          "title": "Turniri öz faylından yeniləyin",
          "content": "Turniri SwissChess-də idarə edirsinizsə, hər cütləşdirmədən və ya nəticə daxil etməkdən sonra onun .SWT faylını “SWT-dən yenilə” ilə yükləyin (turnirə baxış və ya cütləşmələrin üstündə): turnir faylın güzgüsünə çevrilir. Heç nə yazılmazdan əvvəl dialoq bütün dəyişiklikləri göstərir — tanınan, əlavə edilən, silinən, yarışdan çəkilən oyunçular, dəyişən turlar və nəticələr. Oyunçular bir-bir uyğunlaşdırılır: FIDE ID, DSB şəxs ID-si (PKZ), ZPS və üzv nömrəsi, ad və doğum tarixi, unikal ad — heç vaxt təxmin edilmir. Tanınan oyunçular profil əlaqəsini, yoxlanışını və qeydiyyatını saxlayır; turnirin ayarları (ad, əlavə göstəricilər, görünürlük, tədbir) qalır. Əvvəlcə “SWT yenilənməsindən əvvəl” ehtiyat nüsxəsi saxlanılır və hər şeyi geri qaytarır.",
          "badges": [
            "SwissChess",
            "Mirror"
          ]
        },
        {
          "title": "Yeniləmə rədd etdikdə və ya soruşduqda",
          "content": "Rədd edilir (heç nə dəyişmir, mesajda sətirlər göstərilir): FIDE ID, PKZ və ya doğum tarixi olmayan eyni adlı iki oyunçu, bir ID iki dəfə, eyni adlı iki komanda, başqa növ fayl (komanda əvəzinə fərdi, başqa lövhə sayı), uduzan çıxır, WAM və ya çoxmərhələli turnir. Soruşulur (bir dəfə təsdiq edin): fayldan yaradılmamış turnirin ilk yenilənməsi, bitmiş turnir, az oyunçunun tanındığı fayl, burada daxil edilmişdən köhnə fayl və hesabı, qeydiyyatı və ya yoxlanışı olan oyunçuların silinməsi. Məsləhət: SwissChess-də oyunçulara FIDE ID, PKZ və ya doğum tarixi verin — onda hər yükləmə onları dəqiq tanıyır.",
          "badges": [
            "Explained"
          ]
        }
      ]
    },
    {
      "id": "trf-import-tournament",
      "title": "TRF-dən turnir yaratmaq",
      "icon": "📥",
      "items": [
        {
          "title": "FIDE TRF idxalı",
          "content": "TRF səyahət diqqqəti bir FIDE TRF (Tournament Report File) tam turniri yaratmaq imkan verir - oyunçular, səyahət, cütlər və nəticələr daxil olmaqla. Daxil olmaq üçün istifadə etmək lazımdır. SwissChess .SWT faylları turnirlər səhifəsindəki 'SWT idxal et' düyməsi ilə birbaşa da idxal edilə bilər: fərdi və komanda İsveçrə sistemi və dairəvi sistem turnirləri (WAM qrup faylı dairəvi turnir kimi idxal olunur), uduzan çıxır faylları olmadan; əlavə göstəricilərin ayarları fayldan götürülmür, komanda xal sistemi isə faylda göstərildiyi halda fayldan oxunur, əks halda 2-1-0 matç xalları qəbul edilir.",
          "badges": [
            "FIDE",
            "TRF",
            "Import"
          ]
        },
        {
          "title": "Statusun turlara görə müəyyən edilməsi",
          "content": "İndi avtomatlaşdırılmış kampaniyalar hər zaman 'SETUP' yerine doğru status almaq: bütün turlar → COMPLETED, bir → IN PROGRESS, none → SETUP. Bir bitim turniri son tarixi varsa, start tarixindən geri doludur - aksiyada TRF-imported bitmiş hadisələr ictimai açılışdan çıxarırdı.",
          "badges": [
            "Auto-status"
          ]
        },
        {
          "title": "Alman tarix formatı (DD.MM.YYYY)",
          "content": "İndi səyahət Alman dotted formatını tanıyır 'DDD.MM.YYYY' İsveçrə-Chess tərəfindən istifadə edib - yalnız ISO tarixləri deyil.",
          "badges": [
            "Swiss-Chess"
          ]
        }
      ]
    },
    {
      "id": "arbiter-profile",
      "title": "İctimai hakim profili",
      "icon": "🪪",
      "items": [
        {
          "title": "Profil səhifəsi /public/arbiters/…",
          "content": "Seçki, statistika, markalaşma və sosial bağlantılar idarə edirik. Viability defaults to private — Siz diqqətdən /account / profildən seçirsiniz.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "TRF aliaslarının mənimsənilməsi",
          "content": "TRF sənayesi ArbiterAlias girişləri kimi baş-arbiter adlarını toplayır - hər hansı bir variant. Profiliniz üzərində və bütün kompüter kampaniyaları kimlikiniz altında toplanır.",
          "badges": [
            "Hybrid identity"
          ]
        },
        {
          "title": "Mənimsənilməmiş adlar üçün şablon səhifələr",
          "content": "Unclaimed aliases haqqında bir 'Claim profil' CTA ilə parlaq ümumi stub səhifə almaq, belə sistem profillər fakültəsindən əvvvəl gözlənir."
        },
        {
          "title": "Profil ayarları (/account/profile)",
          "content": "/account/ profile görünürlüyü idarə etdiyiniz yer, slug, ID, markalıq (logo, aksanlıq), sosial bağlantılar və ArbiterAliases siyahısı. Slugs unikaldır - 409 'slug Taken' kimi çatışmaların sənayesi."
        },
        {
          "title": "İctimai API-lər və lentlər",
          "content": "Hər bir arbiter ictimai APIs (tournaments, stats) plus iCal və RSS feeds göstərir, klub saytlarında yerləşdirmək və ya sertifikatlarda abone olunmaq üçün hazır.",
          "badges": [
            "iCal",
            "RSS"
          ]
        }
      ]
    },
    {
      "id": "danger-zone",
      "title": "Təhlükəli zona (sıfırlama və silmə)",
      "icon": "💣",
      "items": [
        {
          "title": "Kim nə edə bilər",
          "content": "Yeniləndirilmiş və Delete /edit səhifəsində oturur və yalnız OWNER-ə görünür - FULL ilə əməkdaşlar onları tetikləyir. Her iki fəaliyyət tam şəxs yazmaq istəyir; server köçürməyə əvvəl arxa.",
          "badges": [
            "OWNER-only",
            "Slug-confirm"
          ]
        },
        {
          "title": "Sıfırlama: oyunların silinməsi",
          "content": "Yenilik ilk avtomatik geri yazmaq, sonra əməliyyat bütün səyahət (kəsmi cütlər, board cütlər, istisnalar, əməliyyatlar), mövcud cütlər, qeydiyyatlar, çek-ins və sehr-link tonları düşür. Oyunçular, komandalar, üzvlər və hər config masa saxlanılır. Status SETUP-a geri düşür.",
          "badges": [
            "Reset",
            "Backup"
          ]
        },
        {
          "title": "Silmə: hər şeyin silinməsi",
          "content": "Silmə əməliyyatı turniri tamamilə ləğv edir. Təsdiqləmədən əvvəl JSON ehtiyat nüsxəsini yükləməlisiniz — TournamentBackup turnirə bağlıdır və əks halda onunla birlikdə kaskad şəklində silinərdi. Dialoq konkret təsir xülasəsini göstərir ('7 tur, 224 oyun, 64 oyunçu silinəcək').",
          "badges": [
            "Delete"
          ]
        },
        {
          "title": "Avtomatik ehtiyat nüsxə söndürülüb xəbərdarlığı",
          "content": "auto-backup qarşılaşdırılırsa, Yeniləndirilmiş diqqqət onu açıq çağırır - Siz həyata keçirə bilərsiniz, lakin seçim bilinçlidir."
        }
      ]
    },
    {
      "id": "stage-pipeline",
      "title": "Çoxmərhələli turnirlər: mərhələlər ardıcıllığının qurulması",
      "icon": "🔗",
      "items": [
        {
          "title": "Mərhələ nədir?",
          "content": "Turnir bir neçə ardıcıl mərhələdən ibarət ola bilər - məsələn, İsveçrənin seçmə mərhələsi və ardından nokaut finalı. Bir ümumi ünvanı olan bir turnirdə qalır; raundlar, cütləşmələr və sıralamalar öz səhnəsindən asılır. Klassik turnirlər təsirsizdir: daxili olaraq onların tam bir mərhələsi var. Səkkiz mərhələyə qədər mümkündür.",
          "badges": [
            "1 tournament",
            "max. 8 stages"
          ]
        },
        {
          "title": "Sehrbazda mərhələlər ardıcıllığının tərtibi",
          "content": "Sehrbazın növü addımı \"Çoxmərhələli\" kartı təklif edir. Sonra səhnə qurucusu görünür: adı, sistemi, raundların sayı və yıxılan konfiqurasiya bloku ilə hər mərhələ üçün bir kart, sürüklə və buraxmaqla yenidən sıralana bilər. Sonuncudan başqa hər bir kart keçid zolağı daşıyır; sonuncusu yekun reytinq kimi qeyd olunur.",
          "badges": [
            "Wizard",
            "Drag and drop"
          ]
        },
        {
          "title": "Şablonlar",
          "content": "Üç şablon inşaatçını bir kliklə doldurur: 'Təslim + final' (İsveçrə seçmə, sonra nokaut), 'Qruplar + nokaut' (dairəvi qruplar, qrup liderləri nokautla irəliləyir) və 'Yerləşdirmə turniri' (İsveçrə, sonra hər yeri tutan mötərizə). Bundan sonra hər şey redaktə edilə bilər.",
          "badges": [
            "3 templates"
          ]
        },
        {
          "title": "Təklif köməkçisi",
          "content": "Oyunçuların və ya komandaların gözlənilən sayını daxil edin - istəyə görə büdcə kimi mövcud turlar - və köməkçi uyğun bölünmələri təklif edir, məsələn. 'x İsveçrə raundları, sonra üst n ilə nokaut'. 'Tətbiq et' təklifi mərhələlərə çevirir; \"Rədd et\" onu rədd edir."
        },
        {
          "title": "Mərhələ başına sistemlər",
          "content": "Hər mərhələ üçün: İsveçrə sistemi, dairəvi sistem (istəyə görə 2–26 qrupa bölünmüş, istəyə görə iki dövrəli), nokaut, yer müəyyənləşdirmə cədvəli, həmçinin komanda variantları: komanda İsveçrə, komanda dairəvi və komanda nokautu. Qaydalar: komanda və fərdi mərhələlər bir-birinin ardınca gələ bilməz, yer müəyyənləşdirmə cədvəli birinci mərhələ ola bilməz və hazırda yalnız fərdi turnirlər üçündür. WAM burada təklif olunmur: WAM turniri qrup turları oynanandan sonra nokauta çevrilməklə nokaut mərhələsi alır (bax: WAM turnirləri).",
          "badges": [
            "Individual",
            "Team"
          ]
        },
        {
          "title": "Hər mərhələdə keçid qaydası",
          "content": "Sonuncudan başqa hər mərhələyə keçid qaydası lazımdır: neçə nəfər keçir ('ən yaxşı K', ən azı 2, və ya 'hər qrupdan ən yaxşı K', hər qrupdan ən azı 1) və növbəti mərhələdə necə yerləşdirilir — 'yeri saxla', 'qrupları çarpazla (ilan)', 'sabit yerləşdirmə xəritəsi' və ya 'bağlanışda əl ilə'. Qruplara bölünmüş mərhələ 'hər qrupdan ən yaxşı K' istifadə etməlidir. Nokaut mərhələsi istənilən sayda keçəni qəbul edir: yuxarı yerlər 2-nin növbəti qüvvətinə qədər boş tur alır. Yalnız 'rədd et və bildir' ilə qurulmuş yer müəyyənləşdirmə cədvəli 2-nin qüvvətini tələb edir — bərabərlik qaydası 'bütün bərabərlər keçir' olmadıqda.",
          "badges": [
            "Top K",
            "Seeding"
          ]
        },
        {
          "title": "1-ci tur yarandıqdan sonra mərhələlər ardıcıllığı kilidlənir",
          "content": "Turnir qurularkən və heç bir raund yaradılmadıqda mərhələlər yaradıla, sıralana və silinə bilər; bundan sonra boru kəməri bağlanır. Mərhələnin cütləşdirmə sistemi istənilən halda dəyişməzdir və sonuncu qalan mərhələ silinə bilməz. Qurucu davamlı olaraq doğrulayır və onlara səbəb olan problemləri kartda qeyd edir.",
          "badges": [
            "Setup lock"
          ]
        }
      ]
    },
    {
      "id": "stage-transitions",
      "title": "Çoxmərhələli turnirlər: keçidlər və yekun sıralama",
      "icon": "🏁",
      "items": [
        {
          "title": "Mərhələ addımları",
          "content": "Cütləşmələr səhifəsində hər mərhələ ilə bir pilləkən, onun statusu (gözlənilən, aktiv, tamamlanıb), oynanılan raundların sayı və mümkün olduqda pley-off nişanı göstərilir. Dairələr yalnız aktiv mərhələdə yaradılır; nəsil nəzarətləri digər mərhələlərin nişanlarında gizlidir."
        },
        {
          "title": "Keçənlərin təsdiqlənməsi",
          "content": "Mərhələ oynanıldıqdan sonra \"Səhnəni bağla → irəliləməni nəzərdən keçir\" görünür. Dialoqda kəsmə xətti ilə cədvəl, seçmələr və ləğv edilmiş iştirakçılar, qərar verilmiş taybreyk, üstəgəl növbəti mərhələnin səpilməsi və ya birinci raund mötərizəsi göstərilir. Yalnız \"İrəliləməni təsdiq et\"dən sonra növbəti tur yaradıla bilər. Bu arada reytinqlər dəyişərsə, önizləmə yenidən yüklənir və yenidən təsdiqlənməlidir.",
          "badges": [
            "Preview",
            "Confirmation"
          ]
        },
        {
          "title": "Kəsim həddində bərabərlik",
          "content": "Üç konfiqurasiya edilə bilən siyasət: 'taybreyk qərar verir' (standart — hər tay-breyk də bərabərdirsə, seçmələri özünüz seçirsiniz), 'pley-off' (pley-off mərhələsi daxil edilir) və 'bütün bağlanmış iştirakçılar irəliləyir' (mötərizə ikinin növbəti gücünə qədər byes ilə doldurulur). Çıxarılan abituriyentlər heç vaxt irəliləmirlər; növbəti aktiv abituriyentlər yuxarı qalxır və dialoq belə deyir.",
          "badges": [
            "Tiebreak",
            "Playoff",
            "All advance"
          ]
        },
        {
          "title": "Pley-off mərhələləri",
          "content": "Tam olaraq iki iştirakçı arasında pley-off nokaut mərhələsi kimi yaradılır və buna görə də heç-heçə edilərsə, konfiqurasiya edilmiş nokaut taybreyk zəncirinə düşür; üç və ya daha çox abituriyent tək raund-robin oynayır. Artıq həll edilmiş seçmələr dərhal növbəti mərhələyə yazılır və pley-off qalibləri daha sonra əlavə olunur. Bir neçə qrup bir anda öz sərhədində bağlanarsa, yalnız əl ilə seçim mümkündür; komanda pley-offları tam olaraq iki komanda ilə işləyir.",
          "badges": [
            "2 = knockout",
            "3+ = round-robin"
          ]
        },
        {
          "title": "Əl ilə seçim, yenidən açma, audit izi",
          "content": "Növbəti mərhələyə keçənləri dialoqda əl ilə də təyin edə bilərsiniz; hesablanmış sıradan fərqlənən seçim bir daha təsdiqlənir və adınızla qeydə alınır. 'Mərhələni yenidən aç' bağlanmanı ləğv edir — təsdiqlənmiş iştirakçılar silinir və növbəti mərhələ öz heyətini itirir. Bu, yalnız növbəti mərhələdə (və ya əlavə edilmiş pley-offda) hələ tur olmadıqda işləyir. Hər iki əməliyyat fəaliyyət jurnalında 'mərhələ bağlandı' / 'mərhələ yenidən açıldı' kimi görünür.",
          "badges": [
            "Audit",
            "Reopen"
          ]
        },
        {
          "title": "Yerlər uğrunda tur",
          "content": "Yerləşdirmə mötərizəsi yalnız qalibin əvəzinə hər yeri oynayır: məğlub olanlar aşağı yerlər üçün oynamağa davam edir, raundlar \"yerləşdirmə raund n\" kimi etiketlənir və fərdi matçlar \"5-ci yer üçün matç\" kimi oxunur. O, ikinin gücünə malik bir sahəyə ehtiyac duyur – qurucuda siz “bayramlar” və “rədd et və bildir” arasında seçim edirsiniz. Əlvida ən yaxşı toxumlara gedin."
        },
        {
          "title": "Mərhələ görünüşləri, yekun sıralama və ixrac",
          "content": "İctimai turnir səhifəsi, cütləşmələr və çarpaz stolun hamısı mərhələ nişanı zolağı qazanır; nokaut mərhələsi çarpaz masa əvəzinə mötərizəni göstərir. Sonuncu mərhələ başa çatdıqdan sonra, \"Yekun sıralama\" sekmesi hər mərhələni birləşdirir: kim daha əvvəl silinən hər kəsi qabaqlayır. Excel ixracı hər mərhələyə bir vərəq və ümumi vərəq (turnir davam edərkən qismən sıralama banneri ilə) yazır. TRF16 hər fayl üçün yalnız bir mərhələ daşıya bilər, buna görə də turnirin icmalı hər ixrac edilə bilən mərhələ üçün bir TRF düyməsini göstərir (yalnız İsveçrə və dairəvi mərhələlər - nokaut, yerləşdirmə və ya pley-off mərhələləri yoxdur). DWZ ixracı, əksinə, bütün mərhələlər üzrə bütün turniri əhatə edir.",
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
      "title": "Uduzan çıxır variantları: iki məğlubiyyətə qədər sistem və tay-breyklər",
      "icon": "🌳",
      "items": [
        {
          "title": "Bir və iki məğlubiyyətə qədər uduzan çıxır",
          "content": "'Nakavt Parametrləri' altında mötərizə formatını seçirsiniz: tək və ya ikiqat aradan qaldırılması. İkiqat eliminasiyada qaliblər mötərizəsindən bir uduzan uduzanlar mötərizəsinə düşür və yalnız ikinci məğlubiyyətdən sonra çıxır; qaliblər raundunun uduzanları, uyğun gələn uduzanlar raundunun qalibləri ilə qarşılaşır, buna görə də dərhal revanş yoxdur. Komanda nokautları üçün ikiqat eliminasiya hələ mövcud deyil — parametr yadda saxlanıla bilər, lakin sonra 1-ci raund yaratmaq rədd edilir.",
          "badges": [
            "Single",
            "Double",
            "Team: single only"
          ]
        },
        {
          "title": "Böyük final rejimi",
          "content": "Yalnız ikiqat eliminasiya: 'tək final (reset yoxdur)' ilə böyük finalın qalibi məğlublar mötərizəsindən gəlsə belə, turniri qazanır. \"Mötərizədə sıfırlama (ədalətli ikiqat final)\" ilə məğlub olan mötərizə oyunçusu ilk böyük finalda qalib gələrsə, tək sıfırlama oyunu təyin olunur - o zaman hər ikisi tam olaraq bir məğlubiyyətə malikdir. Böyük final həmişə əl ilə həll edilməlidir.",
          "badges": [
            "Single final",
            "Bracket reset"
          ]
        },
        {
          "title": "Heç-heçə bitmiş görüşlər üçün tay-breyk qaydası",
          "content": "Dörd rejim: “manual” (arbitr qalibi seçir), “yalnız armageddon”, “blits playoff → armageddon” və “FIDE zənciri: sürətli → blits → armageddon”. Rapid və blits mərhələləri hər biri iki oyun, armageddon bir oyundur. Armageddon asimmetrikdir: Ağ qalib gəlməlidir, heç-heçə Qara qələbə sayılır – buna görə də zəncir həmişə orada sona çatır. Sürətli, blits və armageddon (Ağ/Qara) üçün vaxt nəzarətləri yanaşı konfiqurasiya edilmişdir.",
          "badges": [
            "MANUAL",
            "ARMAGEDDON",
            "BLITZ",
            "FIDE"
          ]
        },
        {
          "title": "Tay-breyk turu necə keçir",
          "content": "Növbəti raund yaratdığınız zaman sistem yalnız heç-heçə edilmiş matçlar üçün ayrıca taybreyk raundu yaradır - yalnız təsirə məruz qalan cütləşmələri ehtiva edir və onun mərhələsi ilə işarələnir (sürətli pley-off, blits-pley-off, armageddon). Həmin raundda oynayın, sonra növbəti raundu yenidən yaradın. Komandalar üçün sürətli və blits bütün lövhələri təkrar oynayır, armageddon isə yalnız lövhə 1-dir, heç-heçə əmsalı qonaq komandaya gedir."
        },
        {
          "title": "Heç-heçə bitmiş görüşlərin əl ilə həlli",
          "content": "\"Əllə\" rejimində - və ya zəncir tükəndikdən sonra - sistem ən azı bir matçın heç-heçə bitdiyini bildirir. 'Heç-heçə nokaut matçlarını həll et' dialoqu sizə hər matçda qalib seçməyə və oradan növbəti raund yaratmağa imkan verir. Qərar yoxlanılır və yenidən seçilməklə üzərinə yazıla bilər."
        },
        {
          "title": "1-ci turdan sonra nə kilidlənir",
          "content": "1-ci raund qoşalaşan kimi mötərizə formatı, hər matç üçün oyunlar və əkmə üsulu kilidlənir (HTTP 409); tay-breyk siyasəti və onun vaxt nəzarəti redaktə edilə bilən qalır. Çək və buraxma üsulu ilə əl ilə səpmə redaktoru yalnız \"əl ilə\" əkmə üsulu ilə və birinci raunddan əvvəl fərdi nokautlar üçün əlçatandır. Çoxmərhələli boru kəmərinin içərisində pley-off mərhələsi öz seçmələrini keçiddən çıxarır, ona görə də turnirin səpmə üsulu orada tətbiq edilmir.",
          "badges": [
            "Lock",
            "409"
          ]
        },
        {
          "title": "Görünüşlər və tur adları",
          "content": "Cütləşmələr səhifəsində siz mötərizə ağacı və dəyirmi siyahı arasında keçid edə bilərsiniz; ikiqat seçmədə qaliblər mötərizəsi, məğlublar mötərizəsi və böyük final ayrılıqda göstərilir. İctimai mötərizə /public/tournaments/<slug>/bracket-də yaşayır. Dəyirmi etiketlər əldə edilir: final, yarımfinal, 1/4 final, əks halda \"16/32/... raund\", üstəgəl \"uduzanlar R n\", \"böyük final\", \"böyük final (sıfırlama)\" və \"3-cü yer uğrunda matç\"."
        }
      ]
    },
    {
      "id": "dwz-reports",
      "title": "DWZ: siyahı, önizləmə və hesabat faylı",
      "icon": "🧾",
      "items": [
        {
          "title": "DWZ siyahısı haradan gəlir",
          "content": "DWZ siyahısı yüklənmir, lakin Alman federasiyasının reytinq portalının REST interfeysi vasitəsilə avtomatik olaraq sinxronlaşdırılır. /reytinq siyahılarında DWZ siyahısı etibarlılıq müddəti, oyunçu sayı və idxal tarixi ilə görünür; oradakı yükləmə və yenidən sinxronizasiya düymələri yalnız FİDE siyahılarına aiddir.",
          "badges": [
            "REST",
            "Sync-only"
          ]
        },
        {
          "title": "Gündəlik sinxronizasiya",
          "content": "DWZ sinxronizasiyası hər gün saat 03:00-da və mövcud siyahı yeddi gündən artıqdırsa, server başlanğıcında işləyir. Əgər reytinq portalının məlumatları son idxaldan bəri dəyişməyibsə, idxal atlanır - \"yenilənməyən\" kimi görünən siyahı pozulmaq əvəzinə düzgündür. Məcburi yenidən idxal yalnız admin işinin tetikleyicisi vasitəsilə mümkündür. Hər qaçış bir iş girişi yaradır; DWZ və FIDE idxalı bir-birini bloklayır ki, server heç vaxt eyni anda iki böyük idxalı daşımasın.",
          "badges": [
            "Daily 03:00",
            "Skip-if-unchanged"
          ]
        },
        {
          "title": "Turnir daxilində DWZ önizləməsi",
          "content": "\"DWZ önizləməsi\" sütunu Almaniya reytinq qaydalarına uyğun olaraq hər turdan sonra yeni DWZ-ni təxmin edir (gənclərin sürətlənməsi 20-dən aşağı olan inkişaf əmsalı və mənfi hesabla DWZ 1300-dən aşağı əyləc). Qətiyyənlər və vidalar nəzərə alınmır. Qiymətləndirilməmiş oyunçular yalnız reytinqli rəqiblərə qarşı ən azı beş oyundan sonra ilk DWZ əldə edirlər. Əsas turnirin başlanğıcında dondurulmuş reytinqdir. Ön baxış açıq şəkildə qeyri-rəsmidir - federasiyanın öz qiymətləndirməsi etibarlıdır.",
          "badges": [
            "Unofficial",
            "First DWZ after 5 games"
          ]
        },
        {
          "title": "DWZ indeksi vacibdir",
          "content": "DWZ \"reytinq - indeks\" kimi göstərilir (məsələn, 1900 - 65). İndeks reytinqin nə qədər hərəkət edə biləcəyini əhatə edir və avtomatik olaraq DWZ siyahısından gəlir. İndeksi olmayan əl ilə daxil edilmiş oyunçu üçün önizləmə çox sıx başlanğıc qapağından daha çox müəyyən edilmiş oyunçular üçün başlıqdan istifadə edir. DWZ 0 \"milli reytinq yoxdur\" deməkdir - DWZ olmayan federasiya üzvləri siyahıda belə görünür."
        },
        {
          "title": "DWZ hesabat faylının hazırlanması",
          "content": "Turnirin icmalındakı 'DWZ-ni ixrac et' hər bir turnir növü üçün reytinq portalı üçün XML faylı yaradır (DSB_DWZ_TournamentReport 2.5 sxemi). Yalnız tamamlanmış turlar daxildir; nokaut taybreyk raundları (rapid, blits, armageddon) istisna edilir, pley-off mərhələləri isə daxil edilir. Komanda hadisələri fərdi oyunlar kimi lövhədən-board məlumat verilir. Turnir identifikatoru təkrar ixraclarda sabit qalır ki, düzəlişlər uyğunlaşdırılsın.",
          "badges": [
            "Schema 2.5",
            "Rating portal"
          ]
        },
        {
          "title": "İxrac nə tələb edir",
          "content": "Məcburi məlumat yoxdursa, ixrac yararsız fayl yaratmaq əvəzinə qüsurların konkret siyahısı ilə dayandırılır: yer, vaxta nəzarət, başlama tarixi, etibarlı raund sayı, ən azı iki iştirakçı, ən azı bir qiymətləndirmə oyunu, üstəgəl doğum ili və hər bir oyunçu üçün unikal başlanğıc rütbəsi. Mesaj maraqlı oyunçuların adlarını verir - məlumatları doldurun və yenidən ixrac edin.",
          "badges": [
            "Pre-flight check"
          ]
        },
        {
          "title": "İctimai federasiya oyunçu axtarışı",
          "content": "DWZ siyahısının axtarışı daxil olmadan da işləyir (özünü qeydiyyat, oyunçu axtarışı): ən azı iki simvol, dəqiqədə IP başına 30 sorğu ilə məhdudlaşır. Federasiya oyunçusunun hər klub üçün bir rekordu var - aktiv olan nüfuzludur və göstərilən klubu müəyyənləşdirir."
        }
      ]
    },
    {
      "id": "wizard-and-expert",
      "title": "Sehrbaz & Ekspert rejimi",
      "icon": "🧭",
      "items": [
        {
          "title": "Addım-addım sehrbaz",
          "content": "Yeni turnirlər /turnirlər/new saytında beş addımda yaradılır: növ, əsaslar, format & turları, & reytinqi, &-nun yaradılmasını nəzərdən keçirin. Növ pilləsində 'Çoxmərhələli' kartın seçilməsi mərhələ boru kəməri addımını əlavə edir. Baxış addımı nəyin yadda saxlanılacağını dəqiq göstərir.",
          "badges": [
            "5 steps"
          ]
        },
        {
          "title": "Tur sayı təklifi",
          "content": "Gözlənilən oyunçu sayını daxil edin və sehrbaz dəyirmi sayı təklif edir (məsələn, 8 oyunçuya qədər 5 raund, 7-dən 32-yə qədər, 9-dan 64-ə qədər). Şəkil məsləhət xarakteri daşıyır və saxlanmır. Dəyirmi sistemli və nokautlu turnirlər üçün hər halda raund sayı oyunçu siyahısından alınır."
        },
        {
          "title": "Ekspert rejimi",
          "content": "'Ekspert rejiminə keç' /turnirləri/yeni/eksperti turnir parametrləri ilə eyni formada açır — addım-addım təlimat olmadan hər tab bir ekranda. Eyni yolda qənaət edir, buna görə də nəticə eynidir.",
          "badges": [
            "All tabs"
          ]
        }
      ]
    },
    {
      "id": "live-broadcast",
      "title": "Canlı Oyun Yayımı",
      "icon": "🎥",
      "items": [
        {
          "title": "Üç mənbə növü",
          "content": "'Yayım' tabı canlı mənbə qurduğunuz yerdir: 'PGN URL' (DGT LiveChess, LiveChess Cloud və ya Lichess yayımları tərəfindən dərc edilən davamlı yenilənən PGN faylı), 'PGN yükləmə' (2 MB-a qədər fayl; yenidən yükləmə əvvəlki oyunları əvəz edir) və ya 'DGT LiveChess'lə LiveChess serverinə birbaşa bağlantı, veChess ilə şəbəkə 'test bağlantısı' düyməsi). Səsvermə intervalı konfiqurasiya edilə bilər.",
          "badges": [
            "PGN URL",
            "PGN upload",
            "DGT"
          ]
        },
        {
          "title": "Bulud qurğuları üçün relay",
          "content": "OpenPairing buludda işləyirsə, o, məkan şəbəkəsinə daxil ola bilməz. Bu halda, turnir noutbukunda LiveChess ünvanı, qəbul edilmiş URL və mənbə yaradılarkən göstərilən işarə ilə birləşdirilmiş relay skriptini (scripts/broadcast-relay.ts) işə salın; oyunları kənara itələyir.",
          "badges": [
            "Relay",
            "Token"
          ]
        },
        {
          "title": "Oyunların cütləşmələrə uyğunlaşdırılması",
          "content": "Oyunlar bu ardıcıllıqla cütləşmələrə uyğunlaşdırılır: əl ilə xəritəçəkmə, sonra PGN-dən lövhə nömrəsi (konfiqurasiya edilə bilən lövhə nömrəsi ofset ilə) və nəhayət ad uyğunluğu. Əgər o, qeyri-müəyyən qalırsa, oyun bənzərsiz olaraq qeyd olunur və heç vaxt təxmin edilmir - onu dialoqda özünüz təyin edirsiniz.",
          "badges": [
            "Offset",
            "Manual"
          ]
        },
        {
          "title": "Yayımdan nəticələr",
          "content": "İstəyə görə yayım nəticələri təklif edə bilər. Təkliflər oyunçu təqdimatları ilə eyni növbəyə düşür və heç vaxt avtomatik tətbiq edilmir – təsdiq sizinlə qalır.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "İctimai oyunlar səhifəsi",
          "content": "Tamaşaçılar /public/tournaments/<slug>/games-də lövhələrə baxırlar: diaqram, saatlar, nəticə və hərəkətləri keçmək üçün oyuna baxıcı; canlı oyunlar əvvəlcə sıralanır və səhifə özünü yeniləyir. Turnirin və ya bütün turnirin PGN-ni yükləmək olar. Chess960 oyunları düzgün təhlil edilib.",
          "badges": [
            "PGN download"
          ]
        }
      ]
    },
    {
      "id": "media-and-description",
      "title": "Şəkillər, fotolar və turnir mətni",
      "icon": "🖼️",
      "items": [
        {
          "title": "Banner & foto qalereyası",
          "content": "'Media' nişanı açıq turnir səhifəsinin yuxarı hissəsi üçün banner və 20-yə qədər qalereya şəklini yüklədiyiniz yerdir (hər biri 5 MB, JPEG/PNG/WebP; onların ölçüsü server tərəfində dəyişdirilir və WebP kimi saxlanılır). sürükləməklə onları yenidən sıralayın; başlıqlar isteğe bağlıdır.",
          "badges": [
            "max. 20 photos",
            "5 MB"
          ]
        },
        {
          "title": "Oyunçu şəkilləri təsdiqlənir",
          "content": "Oyunçular portal vasitəsilə öz fotolarını təqdim edə bilərlər. Onlar yalnız sizin təsdiqinizdən sonra \"təsdiqi gözləyirik\" altında görünür; yalnız təsdiqlənmiş qalereya şəkilləri həmişə açıqdır. Subtitrlər HTML server tərəfdən silinib.",
          "badges": [
            "Moderation"
          ]
        },
        {
          "title": "Turnirin təsviri",
          "content": "\"Təsvir\" nişanı açıq səhifədə göstərilən sərbəst formada turnir mətni üçün zəngin mətn redaktorunu (başlıqlar, siyahılar, sitatlar, keçidlər, cədvəllər) saxlayır. Mətn həm alman, həm də ingilis dillərində saxlanıla bilər."
        },
        {
          "title": "Mövcud elanın idxalı",
          "content": "Yenidən yazmaq əvəzinə, mövcud elanı.docx,.odt,.pdf və ya.rtf (maks. 10 MB) kimi yükləyin. Mətn çevrilir və redaktorda redaktə edilə bilir; şəkillər daşınmır. Saxlamadan əvvəl onu yoxlayın — idxal cari mətni əvəz edir.",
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
      "title": "Fəaliyyət jurnalı və nəticə etirazları",
      "icon": "📜",
      "items": [
        {
          "title": "Turnirin tarixi",
          "content": "'Fəaliyyət' tabı turnirdəki hər dəyişikliyi qeyd edir - cütləşmənin yaradılmasından nəticə düzəlişlərindən mərhələnin bağlanmasına qədər. Ciddilik (məlumat, bildiriş, tənqidi), aktyor (arbitr, sistem, portaldakı oyunçu), obyekt və vaxt diapazonuna görə süzün; hər bir giriş müqayisədən əvvəl/sonraya qədər genişlənir. Sahib jurnalı CSV olaraq ixrac edə bilər.",
          "badges": [
            "Filters",
            "Diff",
            "CSV"
          ]
        },
        {
          "title": "İctimai tarix",
          "content": "Tədbirlərin alt dəsti /public/tournaments/<slug>/activity ünvanında da görünür. Şəxsi sahələr (e-poçt, telefon, doğum tarixi, ünvan, üzvlük və FİDE nömrələri) silinir və daxili hadisələr ümumiyyətlə gizli qalır.",
          "badges": [
            "Redacted"
          ]
        },
        {
          "title": "Nəticə etirazları",
          "content": "Oyunçu təsdiqlənmiş nəticəyə etiraz etdikdə mübahisə yaranır. /turnirlər/<id>/disputes hər bir halı raund, oyunçular, iddia edilən nəticə, səbəb və status (gözlənilən, həll edilmiş, rədd edilmiş) ilə sadalayır. Səhifə hazırda tab zolağından əlaqələndirilməyib və ünvanı vasitəsilə açılır. Mübahisənin həlli düzəldilmiş nəticə verə bilər - o, cütləşməyə, şuranın nəticəsinə və dəyirmi hesaba yenidən yazılır və yoxlanılır.",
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
      "title": "Ehtiyat nüsxələr, bərpa və idxal",
      "icon": "💾",
      "items": [
        {
          "title": "Avtomatik bərpa nöqtələri",
          "content": "Riskli əməliyyatlardan əvvəl sistem özü tərəfindən ehtiyat nüsxəsini alır. Tətiklə yanaşı sadalanır: cütləşdirmə yaratma, cütləşmə bərpa olundu, cütləşmə redaktə edildi, nəticə ləğv edildi, dəyirmi silinmə, toplu oyunçu idxalı, növün dəyişdirilməsi, bərpadan əvvəl - üstəlik özünüz yaratdığınız ballar üçün \"manual\".",
          "badges": [
            "Auto",
            "Manual"
          ]
        },
        {
          "title": "Bərpa və endirmə",
          "content": "\"Yedəkləmələr\" sekmesinde hər bir nöqtə endirilə, silinə və ya bərpa edilə bilər. Bərpa bütün cari turnir məlumatlarını ehtiyat nüsxə məlumatları ilə əvəz edir — dialoqda bunun geri qaytarıla bilməyəcəyi bildirilir və əvvəlcə avtomatik olaraq \"bərpa etmədən əvvəl\" nöqtəsi götürülür."
        },
        {
          "title": "Ehtiyat nüsxə faylından turnir yaratmaq",
          "content": "Turnir siyahısı 'İdxal ehtiyat nüsxəsini' təklif edir: JSON ehtiyat faylı yeni turnirə çevrilir — turniri başqa quraşdırmadan götürmək və ya arxivləşdirilmiş tədbiri yenidən oxunaqlı etmək üçün faydalıdır.",
          "badges": [
            "JSON"
          ]
        },
        {
          "title": "TRF URL-dən idxal",
          "content": "'URL-dən idxal' birbaşa ictimai ünvandan (məsələn, Lichess Swiss TRF ixracı və ya SwissChess, JaVaFo və ya bbpPairings tərəfindən hazırlanmış link) FIDE TRF faylını gətirir və oyunçular, turlar və nəticələrlə yeni turnir yaradır. Yalnız TRF faylları qəbul edilir; daxili ünvanlar bloklanır və ölçü və müddət məhdudlaşdırılır.",
          "badges": [
            "TRF",
            "URL"
          ]
        }
      ]
    },
    {
      "id": "chess960",
      "title": "Chess960 (Fischer Random)",
      "icon": "♟️",
      "items": [
        {
          "title": "Onu aktivləşdirmək və rejimi seçmək",
          "content": "'Chess960 (Fischer Random)' açarı hər oyunu heç-heçə mövqedən başlamağa imkan verir; cütləşmə, rənglər və reytinq dəyişməzdir. Mövqe rejimi yeni mövqenin nə qədər tez-tez çəkiləcəyinə qərar verir: bütün turnir üçün bir mövqe, hər tur üçün bir mövqe (adi seçim) və ya oyun/board üçün bir mövqe.",
          "badges": [
            "Tournament",
            "Round",
            "Game"
          ]
        },
        {
          "title": "Mövqe nömrələri",
          "content": "Vəzifələr 0-dan 959-a qədər Scharnagl nömrəsi ilə müəyyən edilir; 518 rəqəmi klassik başlanğıc mövqeyidir. 'Bütün turnir üçün bir mövqe' rejimi üçün siz sabit nömrə qoya bilərsiniz; raund 1 yaradılan zaman sahəni boş qoyaraq təsadüfi çəkir."
        },
        {
          "title": "Dəyişdirmə və yenidən püşk",
          "content": "'Mövqeyi dəyişdir' sizə raund və ya tək oyun üçün başqa nömrə təyin etməyə, etibarlı Chess960 FEN daxil etməyə, raundun hər oyununu yenidən cızmağa və ya yenidən çəkməyə imkan verir; FEN lövhələr və displeylər üçün kopyalana bilər. Chess960 açarının özü 1-ci raund qoşalaşdıqdan sonra kilidlənir - hər turda mövqelər dəyişkən qalır.",
          "badges": [
            "FEN",
            "Redraw"
          ]
        }
      ]
    },
    {
      "id": "arbiter-tools",
      "title": "Turnir Günü üçün Əlavə Alətlər",
      "icon": "🧰",
      "items": [
        {
          "title": "Digər hakimlərin turnirlərinə baxış",
          "content": "Arbitr olaraq siz platformada hər bir turniri oxuya bilərsiniz - icmal, oyunçular, komandalar, cütləşmələr, sıralamalar, hesabatlar və yalnız baxılan səth kimi parametrlər, üstəgəl TRF, DWZ və Excel məlumatlarının ixracı. Şəxsi və ya həssas məlumatların olduğu sahələr gizli qalır: fəaliyyət jurnalı, əməkdaş siyahısı, ehtiyat nüsxələr, qeydiyyatlar, qeydiyyat, media və mübahisələr. Siz heç nəyi dəyişə bilməzsiniz - bu, sahiblik və ya əməkdaşlıq tələb edir.",
          "badges": [
            "Read-only"
          ]
        },
        {
          "title": "Gəliş qeydi paneli və QR",
          "content": "Qeydiyyat aktiv olduqda, tablosuna daxil olan, gözləyən və ümumi oyunçuları hesablayır və hər giriş üçün metodu göstərir. 'QR kodunu skan edin' oyunçuları kamera vasitəsilə yoxlayır (kodlar server tərəfində imzalanır və təsdiqlənir). \"Qeydiyyatdan keçənləri qeyri-aktiv olaraq qeyd et\" bir gedişdə qeydiyyatdan keçməmiş hər bir oyunçunu qeyri-aktiv olaraq qeyd edir, beləliklə, onlar qoşalaşmırlar.",
          "badges": [
            "QR",
            "Absentees"
          ]
        },
        {
          "title": "Əvvəlcədən cütləşmə yoxlama siyahısı",
          "content": "Cütləşmələr səhifəsində \"Yoxlama siyahısı\" xal, bütün raundlar üzrə rəng tarixçəsi, xalları da daxil olmaqla əvvəlki rəqiblər və üzmə statusu (yuxarı və ya aşağı üzən) ilə hər oyunçuya baxış açır. Bu, cütləşmə dərc edilməzdən əvvəl klassik yoxlamadır.",
          "badges": [
            "Colours",
            "Floats"
          ]
        },
        {
          "title": "Cədvəlin avtomatik doldurulması",
          "content": "\"Cədvəl\" tabında \"Avtomatik doldurma\" hər dövr tarixini başlanğıc tarixindən, başlanğıc vaxtından və intervaldan (gündəlik, hər 2 gündən bir, həftəlik və ya pulsuz saat sayından) əldə edir. Fərdi tarixlər sonradan üzərinə yazıla bilər; 'Clear' hər şeyi sıfırlayır."
        },
        {
          "title": "Oyunçuların əlaqəli turnirə köçürülməsi",
          "content": "Əgər kimsə səhv bölmədə qeydiyyatdan keçibsə, \"Köçür\" onu eyni tədbirin başqa turnirinə köçürür. Bu, yalnız heç bir turnirin raundu başlamadığı halda işləyir; başlanğıc rütbəsi, şuranın təyinatı və dondurulmuş başlanğıc reytinqi təyinat yerində yenidən hesablanır və hərəkət yoxlanılır.",
          "badges": [
            "before round 1",
            "same event"
          ]
        }
      ]
    },
    {
      "id": "pre-round-one-and-ux",
      "title": "1-ci turdan əvvəl yoxlamalar və UX köməkçiləri",
      "icon": "⚠️",
      "items": [
        {
          "title": "1-ci turdan əvvəl sıralama xəbərdarlığı",
          "content": "1 nömrəsindən əvvəl, sistem iştirakçıların reytinq tərəfindən sıralaşdırılır (ve, komandalar üçün board sifariş doğrudur). Aksi halde, bir uyarı istifadəçi oyunçuları və ya boardları listelənir - və audible toast da fire, belə ki, cue diqqqoriya qarşılanır. Siz hər hansı birləşdirə bilər və ya ilk növ dəyişə bilərsiniz.",
          "badges": [
            "Pre-R1",
            "Toast"
          ]
        },
        {
          "title": "Parametrlərdə daxili yardım",
          "content": "Bağırma, kateqoriyalar və mükafatlar üçün konfiqurasiya ekranları hər hansı bir vaxtın qarşı inline izahları keçirir. Nadir istifadə edilən variantlar daha uzun sürətli sifarişə geri çevirməlidir.",
          "badges": [
            "Tooltips"
          ]
        },
        {
          "title": "İki onluq rəqəmli əlavə göstəricilər",
          "content": "2 decimal yerlər (e.g., 12.50 əvvəl 12.5 əvvəl). Bu xüsusiyyət qarşısını alır və DSB-style hesabatı çıxarır."
        },
        {
          "title": "Yalnız dəvətlə qeydiyyat",
          "content": "Qeydiyyatdan keçə bilərsiniz. Sistem gizli qeydiyyatdan keçirir; qeydiyyatdan keçmək yalnız token URL vasitəsilə mümkündür. Kampaniya ümumi görünür, lakin iştirak edir.",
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
      "title": "Admin panelinin icmalı",
      "icon": "🛡️",
      "items": [
        {
          "title": "/admin vasitəsilə giriş",
          "content": "ADMIN və ya SUPER ADMIN rolu ilə istifadəçilər üç kağız ilə /admin altında xüsusi bir hissə edin: İşlər, Sistem və istifadəçilər. ARBITER, PLAYER və Bakı rolları girə bilər və /tournaments (or / PLAYER üçün).",
          "badges": [
            "ADMIN",
            "SUPER_ADMIN"
          ]
        },
        {
          "title": "Rollar və icazələr",
          "content": "Beş rol, ən aşağıdan ən yüksək girişə doğru: VIEWER (gələcəkdə arbitrin verəcəyi yalnız oxuma rolu üçün ayrılıb; bu buraxılışda təyin edilə bilməz). PLAYER (öz oyunçu məlumatları + oxuma girişi; uşaqlar və ya şagirdlər adından bir neçə əlaqəli oyunçu qeydinə sahib ola bilər). ARBITER (öz turnirləri + qəbul edilmiş əməkdaşlıqlar). ADMIN (bütün turnirlər/tədbirlər/reytinq siyahıları, admin səviyyəsindən aşağı rollar üçün istifadəçi idarəetməsi). SUPER_ADMIN (yuxarıdakı hər şey, üstəlik başqalarını admin səviyyəsinə yüksəltmək, /api/admin/system-ə giriş və backup-purge kimi dağıdıcı işlər). ADMIN və ya SUPER_ADMIN rolunu yalnız mövcud SUPER_ADMIN verə bilər.",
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
      "title": "Başqa istifadəçi adından daxil olma",
      "icon": "🎭",
      "items": [
        {
          "title": "Başqa istifadəçi kimi daxil olmaq",
          "content": "İstifadəçilər sekmesindən, bir ADMIN digər istifadəçi edə bilər - dəstək və yeni istehsal hadisələr üçün faydalıdır. Orijinal admin fonda bağlı olar.",
          "badges": [
            "Support"
          ]
        },
        {
          "title": "Banner və təhlükəsizlik",
          "content": "Müsabiqə aktiv deyil, hər səhifəçinin adı və orijinal adminin adı ilə bir banner göstərir. banner normal səhifə axtarır (çək deyil), belə navbar ilə birləşm deyil."
        },
        {
          "title": "Başqa istifadəçi adından sessiyanın bitirilməsi",
          "content": "POST /api/auth/end-impersonation seansı bitirir və orijinal hesabı yeniləyir. Anonim axtarışlar axtarır 401, aktiv impersonasiya olmadan reallaşdırılmış callers 400 - monitorinq üçün təmiz status kodları.",
          "badges": [
            "401 vs 400"
          ]
        }
      ]
    },
    {
      "id": "admin-users",
      "title": "İstifadəçilərin idarə edilməsi",
      "icon": "👤",
      "items": [
        {
          "title": "İstifadəçilərin siyahısı və yaradılması",
          "content": "İstifadəçilər sekmesi e-poçt, rol və yaradılması tarixi ilə hər hansı bir hesab edir. 'Yeni' müəyyən bir istifadəçi yaratmaq - o şəkil birdə göstərilir."
        },
        {
          "title": "Rolun dəyişdirilməsi",
          "content": "Bir basın istifadəçinin rolunu dəyişdirir. Avtobustrap sistemi admin demotion qarşı qaldırılır - ARBITER və ya PLAYER aşağı ola bilər.",
          "badges": [
            "Bootstrap protection"
          ]
        },
        {
          "title": "Parolun sıfırlanması",
          "content": "'Reset şəkil' istifadəçi üçün yeni müsabiqə şifre yaradır. İstifadəçi birbaşa giriş onu dəyişdirmək istədi."
        },
        {
          "title": "İstifadəçinin silinməsi",
          "content": "Müxtəlif kampaniyalar vasitəsilə istifadəçi cascades çıxarılması; bu kasten alınmalıdır."
        }
      ]
    },
    {
      "id": "admin-jobs",
      "title": "Fon işləri və əl ilə işə salma",
      "icon": "⚙️",
      "items": [
        {
          "title": "Tapşırıqların işə salınması",
          "content": "İşlər sekmesindərdən üç fon işi elan edə bilərsiniz: DWZ sync (kreditasiya siyahısı), DB backup (PostgreSQL dump), və backup purge (zarar siyasəti başına yaşlı backups). Hər bir start İşRun sıra.",
          "badges": [
            "DWZ",
            "DB Backup",
            "Purge"
          ]
        },
        {
          "title": "Canlı Çıxış (SSE)",
          "content": "Bir iş Server-Sent Events ilə browser onun çıxış axtarış çalışır. Siz inkişaf, səviyyə və son status görəm."
        },
        {
          "title": "Tapşırıq tarixçəsi",
          "content": "İşRuns start/end timestamps ilə davam edir, vaxt, çıxış statusu, və bir çıxış parça. tarixi təklif etmək üçün istifadə edin, e.g., son gecənin backup cron həyata keçirdi."
        },
        {
          "title": "DWZ-nin məcburi yenidən sinxronlaşdırılması",
          "content": "klassik DWZ sənayesi tam DSB siyahısını qeyd edir. Bir siyahısı dəyişiklik sonra stale data lingers faydalı.",
          "badges": [
            "Force resync"
          ]
        }
      ]
    },
    {
      "id": "admin-system",
      "title": "Sistem statusu",
      "icon": "📈",
      "items": [
        {
          "title": "Verilənlər bazası və miqrasiyalar",
          "content": "Sistem sekmesi məlumatları DB bağlantısı və son tətbiq edilmiş sürət göstərir. Bütün çalışan pods / komponentlərin eyni memarda olduğunu doğrulamaq üçün kömək edir."
        },
        {
          "title": "Cron statusu",
          "content": "Hər daxili cron üçün (DWZ sinxronizasiyası, ehtiyat nüsxə, ehtiyat nüsxələrin təmizlənməsi, gündəlik xülasə) son uğurlu işə salınma vaxtı göstərilir. Qeydin olmaması işin icra olunmadığını və ya söndürüldüyünü bildirir."
        },
        {
          "title": "Mühit dəyişənləri",
          "content": "E-poçt ünvanı Sizin açıq konfiqurasiya boşluğu çıxış olmadan.",
          "badges": [
            "Masked"
          ]
        },
        {
          "title": "İş vaxtı məlumatı",
          "content": "Node version, server vaxt, və konteyner Node heap cap (1536 MB) göstərilir. cap istəyədir: bu klassik OOM-killer prosesi sona erməyə əvvəl səviyyəli hallar."
        }
      ]
    },
    {
      "id": "admin-notifications",
      "title": "Xəta bildirişləri",
      "icon": "📧",
      "items": [
        {
          "title": "Alıcı",
          "content": "ADMIN NOTIFICATION EMAIL-da konfiqurasiya edilmiş kimsə e-poçt e-poçtları alır. Əgər məsləhət varsa, sifarişlər səyahətli azaldır - təyin."
        },
        {
          "title": "Xəbərdarlığı nə yaradır",
          "content": "Alerts fire on: HTTP 5xx cavabları, izləyir 4xx kodları (403/409/413), başarısız səyahət (çıxış siyahısı, TRF), uğursuz backups, qeyd istisnalar, və OOM aborts.",
          "badges": [
            "5xx",
            "Import",
            "Backup",
            "OOM"
          ]
        },
        {
          "title": "Təkrarların aradan qaldırılması",
          "content": "Identical qurğular sürüşlü bir pencere (fingerprint + kateqoriya) üzrə 5xx fırtına yüz e-poçt yaratmaq deyil. Windows uzunluğu ADMIN NOTIFICATION DEDUP MINUTES ilə konfiqurasiya edilir."
        },
        {
          "title": "OOM Watcher (Sidecar)",
          "content": "Bir ayrı Docker konteyner proqramı OOM/abort nümunələri və e-poçt üçün app konteynerin loglarını işləyir və app prosesi daha funksional deyil ki, admin e-poçt edir. Ağır qurğular haqqında məlumat verirsiniz.",
          "badges": [
            "Docker",
            "Sidecar"
          ]
        },
        {
          "title": "Gündəlik xülasə",
          "content": "İstəyə görə cron son 24 saatdakı bütün xəbərdarlıqların gündəlik xülasəsini göndərir — deduplikasiya ilə susdurulanlar da daxil olmaqla. Radardan yayınan halları aşkar etmək üçün faydalıdır.",
          "badges": [
            "Daily summary"
          ]
        }
      ]
    },
    {
      "id": "admin-directories",
      "title": "Kataloqlar, reytinq siyahıları və audit jurnalı",
      "icon": "🗂️",
      "items": [
        {
          "title": "Əlavə admin nişanları",
          "content": "İş, Sistem və İstifadəçilərdən başqa 'Klublar' tabı və — yalnız SUPER_ADMIN üçün — 'Audit jurnalı' var. Audit jurnalında istifadəçi hadisələri (yaradılmış, yenilənmiş, rol dəyişdirilmiş, silinmiş, təqlid edilmiş, parol sıfırlanmış) və vaxt möhürü, aktyor və təsirə məruz qalan hesab ilə sistem parametrlərində dəyişikliklər, hər səhifədə 50 giriş göstərilir.",
          "badges": [
            "Clubs",
            "Audit log"
          ]
        },
        {
          "title": "Klub kataloqunun və reytinq siyahılarının yenidən qurulması",
          "content": "İctimai klub kataloqu və oyunçu sıralaması reytinq siyahılarından əldə edilir və hər uğurlu DWZ və ya FIDE idxalından sonra yenidən qurulur (iş növləri \"klub kataloqunun yenidən qurulması\" və \"reytinqin yenidən qurulması\"). Uğursuz yenidən qurma idxalın özünü etibarlı edir; yenidən qurma əl ilə də işə salına bilər və çatışmayan hər şey server başlanğıcında tutulur.",
          "badges": [
            "After import",
            "Manual"
          ]
        },
        {
          "title": "Klub koordinatları",
          "content": "'Klublar' sekmesi klub xəritəsi üçün koordinatların saxlanıldığı yerdir; yığılmış yer kataloqu çatışmayan yerləri avtomatik olaraq doldurur. Artıq heç bir siyahıda görünməyən klublar silinmək əvəzinə sıfırlanır, beləliklə bir dəfə daxil edilmiş koordinatlar qorunur.",
          "badges": [
            "Map"
          ]
        }
      ]
    },
    {
      "id": "admin-rating-lists",
      "title": "Reytinq siyahısının idxalı (idempotent)",
      "icon": "🔁",
      "items": [
        {
          "title": "Qismən xətada davam etmə",
          "content": "Yadda saxla Xüsusi unikal indekslər ilə uyğunlaşdırılmışdır ( DWZ üçün pkz, FIDE üçün fideId) və Klounlar."
        },
        {
          "title": "Atomar əvəzləmə",
          "content": "Bir siyahısı yeniləşdirməz - axtarış istehsal boyunca mövcuddur. Yalnız sonunda sistemi yeni siyahısı atomla dəyişiklik edir, belə boş axtarış penceresi yoxdur.",
          "badges": [
            "No-downtime"
          ]
        },
        {
          "title": "Natamam məlumatların gizlədilməsi",
          "content": "İndi başa çatmayan bir səfər ictimai axtarışda mövcud deyil. Oyunçular heç bir 'on-loaded' siyahısı orta-import görməz."
        }
      ]
    }
  ],
  "developerSection": [
    {
      "id": "mcp",
      "title": "Süni intellekt köməkçiləri (MCP)",
      "icon": "🔌",
      "items": [
        {
          "title": "MCP serverinin təklif etdikləri",
          "content": "OpenPairing /api/mcp ünvanında Model Context Protocol serveri (Streamable HTTP) işlədir ki, Claude kimi süni intellekt köməkçiləri şahmat məlumatlarına birbaşa baxa bilsin. İctimai alətlər üçün hesab tələb olunmur: turnir cədvəlləri, cütləşmələr, çarpaz cədvəllər, nokaut sxemləri, təqvimlər və oyunların PGN faylları ilə dərc olunmuş turnirlər, DWZ/FIDE oyunçu axtarışı və reytinq tarixçəsi, klublar, reytinq siyahıları və köhnə DWZ arxivi.",
          "badges": ["MCP", "Streamable HTTP"],
          "code": MCP_SNIPPETS.endpoint
        },
        {
          "title": "HTTP müştəriləri üçün konfiqurasiya faylı",
          "content": "Uzaq MCP serverlərini mcpServers JSON konfiqurasiyasında qəbul edən müştərilərə (məsələn, Cursor) yalnız bu qeyd lazımdır, hesab tələb olunmur. Claude Desktop-da və ya claude.ai-da isə yuxarıdakı ünvanı fərdi konnektor kimi əlavə edin (Settings → Connectors).",
          "badges": ["JSON"],
          "code": MCP_SNIPPETS.httpConfig
        },
        {
          "title": "Claude Code (komanda sətri)",
          "content": "Serveri Claude Code-da qeydiyyatdan keçirmək üçün bu əmri layihənizdə icra edin; onu bütün layihələrdə əlçatan etmək üçün --scope user əlavə edin. Claude Code daxilində /mcp əmri bağlantının işləyib-işləmədiyini göstərir.",
          "badges": ["Claude Code"],
          "code": MCP_SNIPPETS.claudeCode
        },
        {
          "title": "Yalnız stdio dəstəkləyən müştərilər",
          "content": "Yalnız lokal proqramları (stdio) işə sala bilən müştərilər, məsələn Claude Desktop-dakı claude_desktop_config.json, mcp-remote körpüsü vasitəsilə qoşulur. Bunun üçün Node.js lazımdır; npx onu ilk işə salınmada yükləyir.",
          "badges": ["stdio", "mcp-remote"],
          "code": MCP_SNIPPETS.stdioConfig
        },
        {
          "title": "Hakimlər və adminlər: şəxsi API tokeni",
          "content": "Authorization başlığı kimi göndərilən şəxsi API tokeni ilə hakimlər və adminlər tam kataloqu əldə edir: turnirin qurulması, oyunçular, turlar, nəticələr, ixraclar və idarəetmə. Token rolunuzun icazə verdiyi işləri ya yalnız oxuma, ya da oxuma-yazma rejimində yerinə yetirə bilər; silmə və ya sıfırlama kimi geri qaytarılmaz əməliyyatlar üçün əlavə olaraq ayrıca 'Allow destructive actions' (dağıdıcı əməliyyatlara icazə ver) bayrağı da tələb olunur. Alət dəstini seçmək üçün URL-ə ?profile=lean (90 alət), core (154, standart) və ya full (187) əlavə edin.",
          "badges": ["Bearer"],
          "code": MCP_SNIPPETS.httpConfigToken,
          "href": { "label": "API tokeni yaradın", "url": API_TOKENS_URL }
        },
        {
          "title": "Claude Code və stdio müştərilərində token",
          "content": "Claude Code-da tokeni göstərildiyi kimi --header ilə ötürün. mcp-remote üçün args siyahısına \"--header\", \"Authorization:${OPENPAIRING_AUTH}\" əlavə edin və env bölməsində OPENPAIRING_AUTH dəyişəninə \"Bearer opk_…\" dəyərini verin; bu, tokeni proses siyahılarından kənarda saxlayır.",
          "badges": ["Claude Code", "mcp-remote"],
          "code": MCP_SNIPPETS.claudeCodeToken
        }
      ]
    },
    {
      "id": "dev-project-layout",
      "title": "Layihə strukturu və konvensiyalar",
      "icon": "📁",
      "items": [
        {
          "title": "Qovluqlar",
          "content": "src/app/ (Next.js App Router), src/lib/ (business logic), src/components/ (UI), prisma/ (schema, miqdar, fidan), e2e/ (Playwright testləri + qarşılamaq), bin/ (xarışıqlıq binaries). Yol alias '@/' xüsusiyyətləri 'src/'"
        },
        {
          "title": "CLAUDE.md və AGENTS.md-ni oxuyun",
          "content": "repo kök örtük layihələrində iki fayl. Onlar Next.js 16 pozulmuş dəyişikliklər var - node modules/ next/dist/docs / yeni səhifə kodu yazmadan əvvvəl."
        },
        {
          "title": "Texnologiya yığını",
          "content": "NextAuth v5 (JWT + Credentials, bcryptjs), Zod v4, React Hook Form, Tailwind v4, shadcn/ui (Base UI), Vitest, bbpPairings v6 (external)."
        }
      ]
    },
    {
      "id": "dev-scripts",
      "title": "NPM skriptləri",
      "icon": "📦",
      "items": [
        {
          "title": "Dev, Build, Lint",
          "content": "npm run dev (localhost:3000 ünvanında inkişaf serveri), npm run build (istehsal quruluşu), npm run lint (ESLint), npm test (Vitest bir dəfə), npm run test:watch (Vitest izləmə rejimində)."
        },
        {
          "title": "Xarici binar faylların yüklənməsi",
          "content": "npm run install-bbp bbpPairings icra faylını ./bin/ qovluğuna yükləyir. npm run install-javafo alternativ JaVaFo mühərrikini yükləyir. Onlar olmadan İsveçrə sistemi üzrə cütləşmə yaradıla bilmir."
        },
        {
          "title": "İlkin məlumatlar (seed)",
          "content": "npm run seed prisma/seed.ts faylını işə salır və yeddi turnir növünün hamısından (hər statusda) təxminən 70 demo turnir, həmçinin bir tədbir və iki reytinq siyahısı yaradır. Hamısında 'DEMO ' prefiksi var (slug-lar 'demo-…'); köhnə seed-in 'TEST ' sətirləri təmizlənir. Oflayn versiya eyni məlumatları boş turnir siyahısından ('Demo turnirləri yüklə') yükləyir və məhz bu məlumatları yenidən silir."
        },
        {
          "title": "End-to-end testlər",
          "content": "npm run test:e2e Playwright test dəstini ./e2e/run.sh vasitəsilə işə salır. test:e2e:api yalnız API drayverini, test:e2e:ui yalnız UI drayverini işlədir. Hər ikisi e2e/fixtures/ qovluğundakı eyni test verilənlərindən istifadə edir."
        }
      ]
    },
    {
      "id": "dev-prisma",
      "title": "Verilənlər bazası və Prisma",
      "icon": "🗄️",
      "items": [
        {
          "title": "Miqrasiya yaratmaq",
          "content": "npx prisma pass Dev - adı <name> dəyişdirilmiş prisma/schema-dan yeni bir miqdar yaradır. prisma və dev DB üçün tətbiq edir."
        },
        {
          "title": "Klientin yenidən yaradılması",
          "content": "npx prisma yaradılmış Prisma müştəri yaratmaq. Çıxış yolu: src / yaradılmış/prisma - müştəri orada yaşayır, node modules deyil."
        },
        {
          "title": "Sxem modelləri",
          "content": "Core: User, Tournament, Player, Team/TeamMember, Round, Pairing, TeamPairing/BoardPairing Conf: TiebreakConfig, CategoryConfig, PrizeConfig, ReportLayout. Admin/ops: İşRun, TournamentCollaborator, ErrorNotification, BackupHeartbeat, MagicLinkToken, PasswordResetToken."
        },
        {
          "title": "Lokal Postgres",
          "content": "docker forma -d PostgreSQL 16 konteyner plus backup və OOM-watcher sidecars başlayır. Caddy profili yalnız 'prod'da aktivləşdirir."
        }
      ]
    },
    {
      "id": "dev-tests",
      "title": "Testlər",
      "icon": "🧪",
      "items": [
        {
          "title": "Vitest quraşdırılması",
          "content": "Proqramlar qarşılaşdırılmışdır. Qeyd: src/test/setup-intl.ts (i18n qapıları)."
        },
        {
          "title": "Tək testin işə salınması",
          "content": "npxdrolt run src/lib/category - bütün kataloq. src/lib/tiebreak/koya.test.ts — bir fayl. Testlər mövcud olan tests / qruplarda yaşayır."
        },
        {
          "title": "Real TRF fiksturları",
          "content": "e2e/fixtures / duman istifadəsi üçün 11 real SwissChess TRF faylları tutur. fak-format I/O dəyişdirilməsi zaman, real istehsal faylları qarşı test, yalnız el-crafted variantları deyil.",
          "badges": [
            "TRF",
            "Real-world"
          ]
        },
        {
          "title": "Playwright (E2E)",
          "content": "e2e/run.sh 'api' və 'ui' sürücüləri bilir. Strategiya model bir HTTP tələb və ya UI vasitəsi ilə eyni test haluna imkan verir - bir suitdə sürət və real regresyon."
        }
      ]
    },
    {
      "id": "dev-extending",
      "title": "Genişləndirmə nöqtələri",
      "icon": "🧩",
      "items": [
        {
          "title": "Cütləşdirmə proqramının əlavə edilməsi",
          "content": "src/lib / yaxşılaşdırma / və zavod mühəndisliyinin istifadə etdiyi yeni bir motor yaradır. E-poçt ünvanı"
        },
        {
          "title": "Əlavə göstəricinin əlavə edilməsi",
          "content": "src/lib/tiebreak / imza ilə saf funksiya yazın (kontext: TiebreakContext) => nömrəsi [] və oxumaq.ts. komanda variantları üçün komanda-registry.ts/team-saytator.ts. kolocated tests /."
        },
        {
          "title": "Kateqoriya filtrləri",
          "content": "src/lib/category/ dörd filtr növünü təyin edir: AGE (gənclər), AGE_MIN (veteranlar), RATING və GRADE (məktəb sinfi aralığı). Yeni filtrlər eyni nümunəyə əməl edir: təmiz funksiya + src/lib/validations/ içində Zod sxemi."
        }
      ]
    },
    {
      "id": "dev-i18n",
      "title": "Beynəlmiləlləşdirmə",
      "icon": "🌍",
      "items": [
        {
          "title": "next-intl quraşdırılması",
          "content": "default yerlie Alman, cookie-based, heç bir URL əvvəl. Translation/de.json və mesajlar /en.json. Yadda saxla"
        },
        {
          "title": "Yardım səhifəsi ayrıdır",
          "content": "Bu Yardım səhifəsi (src/app/help/content.ts) tərəfindən öz məlumatları (contentDe və contentEn), mesajda deyil /. Bu, məhsullara kömək edir və xidmət src/i18n/ tests /tournament-help-keys.test.ts həyata keçirir."
        }
      ]
    },
    {
      "id": "dev-instrumentation",
      "title": "İnstrumentasiya və autentifikasiya",
      "icon": "🔬",
      "items": [
        {
          "title": "Server başlanğıc hook-ları",
          "content": "src/instrumentation.ts Next.js' register() (env validation, admin botlartrap, DWZ + backup-purge crons, unhandledRejection/uncaughtException handlers) və admin notifier."
        },
        {
          "title": "Auth köməkçiləri",
          "content": "src/lib/auth-helpers.ts Auth() tələb edir, TournamentAccess() (müəlliflik + əməkdaşlıq çek) və admin() (ADMIN rolu). API marş-hoc çekləri daha çox bu yardımçılardan biri tövsiyə olunmalıdır."
        },
        {
          "title": "Admin bildirişçisi",
          "content": "src/lib/notify/notify-admin.ts sifariş üçün mərkəzi giriş növüdür. Bu, qablaşdırmaq, qaegory+window ilə deduplicates, və SMTP ilə teld edilir. Kateqoriyalar src/lib/notify/categories.ts (HTTP 5XX, BACKUP FAILURE, IMPORT FAILURE, UNCAUGHT EXCEPTION, OOM)."
        }
      ]
    }
  ]
};
