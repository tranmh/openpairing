import type { HelpContent } from "./content";
import { API_TOKENS_URL, MCP_SNIPPETS } from "./mcp-snippets";

// Machine-translated help content (tr); structure mirrors content.ts.
export const contentTr: HelpContent = {
  "pageTitle": "Yardım",
  "pageSubtitle": "OpenPairing'ye hoş geldiniz — satranç turnuvası yönetim sistemi. Burada tüm özelliklere genel bir bakış bulacaksınız.",
  "tocTitle": "İçindekiler",
  "playerSectionTitle": "Oyuncular, Veliler ve Antrenörler İçin",
  "arbiterSectionTitle": "Hakemler ve Turnuva Direktörleri İçin",
  "adminSectionTitle": "Yöneticiler için",
  "developerSectionTitle": "Geliştiriciler için",
  "playerSection": [
    {
      "id": "public-tournament-view",
      "title": "Herkese Açık Turnuva Sayfası",
      "icon": "🌐",
      "items": [
        {
          "title": "Canlı Puan Durumu ve Sıralamalar",
          "content": "Her yayınlanan turnuvanın kendi kamu sayfası vardır. Güncel puan tablosunu puanlar ve eşitlik bozma değerleriyle, giriş yapmadan istediğiniz zaman görebilirsiniz."
        },
        {
          "title": "Eşlendirmeler",
          "content": "Eşlendirme sayfası mevcut ve geçmiş turları gösteriyor - kim oynar, masa sayıları ve sonuçları."
        },
        {
          "title": "Çapraz Tablo",
          "content": "Crosstable, oyuncular arasındaki tüm bireysel sonuçları bir bakışta gösterir. Özellikle lig usulü turnuvaları için faydalı."
        },
        {
          "title": "Oyuncu Listesi",
          "content": "Tüm kayıtlı oyuncuların tam bir listesi onların kuvvet puanları (Elo, DWZ) ve kulüp bağlılığı."
        },
        {
          "title": "Etkinlikler ve Kardeş Turnuvalar",
          "content": "Birden çok turnuva tek bir etkinlik altında gruplanabilir (örneğin, Açık + U18 + Aynı hafta sonu veya aynı Festivalde Standart + Blitz). Paylaşılan merkez için paylaşılan merkezi ziyaret / kamu / keşifler /[slug] her alt-turnamente genel bir bakış ve bağlantı ile ziyaret edin. Her turnuva sayfasında, navigasyonun üzerindeki bir hap barı, kız kardeşi turnuvaları listeler - bir merkezi yeniden açmadan aralarında bir tık anahtarları.",
          "badges": [
            "Events",
            "Hub",
            "Sibling switcher"
          ]
        },
        {
          "title": "Yeni Turlar İçin Bildirimler",
          "content": "Herkese açık turnuva sayfasında “Bana bildir”e dokunun, bildirimlere izin verin, adınızı (veya başlangıç numaranızı) arayın ve kaydedin — hesap yok, e-posta yok. Turnuva başına en fazla 20 oyuncu (ör. ebeveyn veya antrenör olarak), takım turnuvalarında takımlar ya da “Tüm turnuva” seçebilirsiniz. Kaydettikten hemen sonra bir onay gelir; gelmezse cihazınız bildirimleri engelliyordur. Hakem bir turu eşlendirir eşlendirmez her oyuncu için masa, renk ve rakip (veya “bay”) içeren bir bildirim alırsınız; takımlar için maç ve — kadro girildiğinde — masa ve renk. Hakem eşlendirmeleri değiştirirse, bir “değişti” bildirimi öncekinin yerini alır, ancak yalnızca etkilenen oyuncular için; tur silinirse eşlendirmelerin geri çekildiği bildirilir. Lig usulü turnuvalarda ilk tur hemen gelir, sonraki her tur bir önceki tur tamamlandığında. Sonuçlar ve puan tablosu gönderilmez; 2 saatten eski bir bildirim atılır.",
          "badges": [
            "Push",
            "No account"
          ]
        },
        {
          "title": "Bildirimler: iPhone, Durdurma, Cihaz Başına",
          "content": "iPhone ve iPad’de (iOS 16.4 veya üstü) bildirimler yalnızca ana ekrandaki siteler için çalışır: Safari’de Paylaş’a dokunun, “Ana Ekrana Ekle”yi seçin, yeni simgeyi açın ve orada “Bana bildir”e dokunun. Durdurmak için “Bana bildir”i tekrar açın ve adları kaldırın ya da “Tüm bildirimleri durdur”u seçin; bildirimleri tarayıcıda da engelleyebilirsiniz. Her şey turnuvadan 14 gün sonra kendiliğinden sona erer. Seçiminiz yalnızca kaydettiğiniz cihaz için geçerlidir — ikinci bir telefonda orada kurun. Hakem turnuvanın bir yedeğini geri yüklerse seçimler kaybolur ve bunları yeniden kaydetmeniz gerekir.",
          "badges": [
            "iPhone",
            "Per device"
          ]
        }
      ]
    },
    {
      "id": "kiosk-display",
      "title": "Oyun salonunda kiosk ekranı",
      "icon": "📺",
      "items": [
        {
          "title": "Kiosk nedir?",
          "content": "kiosk, oyun salonunda TV veya projektörler için sınırsız bir tam ekran görüntüsüdür. Eşlendirmeler, puan tablosu, son sonuçlar, çapraz tablo, KO eleme tablosu ve takım puan tablosu - hiçbir navigasyon bar, baskı bayrağı yok. Open /public/kiosk/<slug> doğrudan, ya da hakem kurulum sayfasını kullanır.",
          "badges": [
            "Full-screen",
            "Auto-rotate"
          ]
        },
        {
          "title": "Kiosktan sonuç bildirme",
          "content": "hakem sonuç girişine izin verdiğinde (kes=1, kiosk URL'de), adınızı dokunabilirsiniz, eşlendirmenizi görebilir ve sonucu bildirebilirsiniz (Beyaz / Beraberlik / Siyah). Teklif, hakem panelinde ‘Pending’ olarak ortaya çıkıyor ve orada onaylanmıştır.",
          "badges": [
            "Tap-to-search",
            "Teams: no"
          ]
        },
        {
          "title": "Dış sayfalar",
          "content": "kiosk ayrıca dış web sayfaları (sponsor siteleri, programlar, federasyonlar) iframe aracılığıyla turnuva görüşleri arasında da döndürebilir. Bazı siteler blok iframe gömmek - bu runtime görünür hale gelir."
        }
      ]
    },
    {
      "id": "online-registration",
      "title": "Online Kayıt",
      "icon": "📝",
      "items": [
        {
          "title": "Kendi Kendine Kayıt",
          "content": "Eğer turnuva müdürü online kayıt etkinleştirmişse, doğrudan halka turnuva sayfası ile kayıt olabilirsiniz. Adınızı girin, kulüp ve Seçmeli olarak FIDE kimlik veya ulusal puan numaranız."
        },
        {
          "title": "DSB Oyuncu Arama",
          "content": "Kayıt sırasında, Almanca Chess Federation veritabanında adınızı araabilirsiniz. DWZ kuvvet puanınız ve kulüp verileri daha sonra otomatik olarak doldurulur.",
          "badges": [
            "DSB"
          ]
        },
        {
          "title": "Kayıt Durumu",
          "content": "ayarlara bağlı olarak, kaydınız turnuva müdürü tarafından gözden geçirilecek veya hemen kabul edilecektir."
        }
      ]
    },
    {
      "id": "player-portal",
      "title": "Oyuncu Portalı ve Hesap",
      "icon": "🔑",
      "items": [
        {
          "title": "Sihirli Bağlantı ile Erişim",
          "content": "Oyuncu Portal sayesinde kişisel turnuva verilerini görebilirsiniz. Erişim, e-postanıza gönderilen sihirli bir bağlantı aracılığıyla - gerekli şifre yok."
        },
        {
          "title": "Kişisel Genel Bakış",
          "content": "Portalda, eşlendirmelerinizi, sonuçlarınızı ve güncel puan tablosunu görebilirsiniz. Turnuva boyunca tarihe kadar kal."
        },
        {
          "title": "Oyuncu Hesabı (PLAYER)",
          "content": "Bir turnuva için kayıt otomatik olarak sizin için şifresiz bir PLAYER hesabı oluşturur. E-postanıza sihirli bir bağlantı ile /login'de oturum açın – şifre yok ve ayrı bir işaret adım atmıyor.",
          "badges": [
            "Passwordless"
          ]
        },
        {
          "title": "/me — Paneliniz",
          "content": "/me, kayıtlı olduğunuz her turnuvayı listeler, canlı puan tablosu ve bir sonraki eşlendirme ile. Birden çok kayıtlı oyuncu olan ebeveynler ve eğitmenler oyuncu başına bir kart gösteren çok oyunculu bir düzen alırlar.",
          "badges": [
            "Single",
            "Multi"
          ]
        },
        {
          "title": "Birden Fazla Oyuncu Kaydetme",
          "content": "Ebeveynler ve eğitmenler tek bir akışta birden fazla oyuncu kayıt olabilirler. İlişki (kendi, çocuk, ward) yakalanır - “kendisi” için, halk profili otomatik olarak kabul edilir; çocuklar için, profil talep daha sonra çocuk için korunmuştur.",
          "badges": [
            "Parents",
            "Trainers"
          ]
        },
        {
          "title": "Çocuğu Kendi Hesabına Devretme",
          "content": "Çocuk yeterince büyüdüğünde, ayırma akışı onu ebeveyn/antrenör hesabından çıkarıp kendi PLAYER hesabına taşır. Tüm oyuncu kayıtları ve herkese açık profil aktarılır; taşıma işlemi bir denetim günlüğüne kaydedilir.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "player-profile",
      "title": "Herkese Açık Oyuncu Profili",
      "icon": "🪪",
      "items": [
        {
          "title": "Profil sayfası /public/players/…",
          "content": "Her oyuncu bir kariyer DWZ grafiği ile kamu profili sayfasına sahiptir, yaşam istatistikleri (toplama bandı, renk dengesi, üst rakipler), ve oynadıkları turnuvaların tam listesi."
        },
        {
          "title": "Profil Talep Etme",
          "content": "Kabul edilemez bir profil, bir ‘Claim’ düğmesine sahip hafif bir okuma sayfasıdır. Barbiter tarafından yayınlanan bir yürüyüş kodunu kullanarak e-posta linki veya doğru iddia edebilirsiniz.",
          "badges": [
            "Email-Claim",
            "Walk-In"
          ]
        },
        {
          "title": "Rozetler ve Başarılar",
          "content": "Profiller kötüges per-tournament badges (e.g. board kahramanı, dev slayer, kulüp derby) ve tüm etkinliklerdeki kümülatif kötüler topluyor."
        },
        {
          "title": "Tekrar Gelen Oyuncuların Tanınması",
          "content": "Sistem zaten bildiği bir e-posta ile kayıt ederseniz, size geri dönen bir oyuncu olarak ve mevcut verileri artı bir ‘saygı profili’ hızlı bir şekilde tanır."
        }
      ]
    },
    {
      "id": "player-highlights",
      "title": "Öne Çıkanlar, Hatırlatıcılar ve Raporlar",
      "icon": "✨",
      "items": [
        {
          "title": "Öne Çıkanlar ve Paylaşım Kartları",
          "content": "Önemli sonuçlar doğrulandığında, sistem vurguları oluşturur (dev avcısı, galibiyet serisi, kulüp derby, masa kahramanı) ve 1200 × 630 ( besleme) ve 1080×1920 (hikaye).",
          "badges": [
            "Giant-Slayer",
            "Streak",
            "Club-Derby",
            "Board-Hero"
          ]
        },
        {
          "title": "Tur Yayın E-postaları",
          "content": "Bir tur yayınlandığında, eşlendirmenizle bir e-posta alırsınız - masa numarası, renk ve rakibi bilgilerinize kutunuza teslim edilir."
        },
        {
          "title": "T-7 / T-1 Hatırlatıcılar",
          "content": "Bir cron bir hafta ve bir gün turnuvadan önce hatırlatmalar gönderir, böylece kimse göstermek için unutmaz.",
          "badges": [
            "Cron"
          ]
        },
        {
          "title": "Turnuva Tamamlama Raporu",
          "content": "Etkinlik sona erdiğinde sonuçlarınızla kişisel bir rapor alırsınız, DWZ önizleme, son yerleştirme ve kazandığınız her vurgu."
        },
        {
          "title": "Turnuvadan Çekilme veya Bay Talebi",
          "content": "Portaldan geri çekebilir veya bir ase talep edebilirsiniz. İstekler doğrudan turnuva direktörüne gider.",
          "badges": [
            "Withdrawal",
            "Bye Request"
          ]
        },
        {
          "title": "Sonuca İtiraz",
          "content": "Onaylanmış bir sonuç yanlışsa, bunu portaldan tartışabilirsiniz. Hakem itirazı kendi panelinde görür ve karar verir.",
          "badges": [
            "Dispute"
          ]
        }
      ]
    },
    {
      "id": "player-data-rights",
      "title": "Verileriniz ve Haklarınız (GDPR)",
      "icon": "🔒",
      "items": [
        {
          "title": "Veri dışa aktarımı",
          "content": "Portaldan, depolanan tüm verileri içeren imzalanmış bir JSON dosyasını indirebilirsiniz - GDPR Art altında veri portuability. 20.",
          "badges": [
            "Art. 20"
          ]
        },
        {
          "title": "7 Günlük Bekleme Süresiyle Silme",
          "content": "Deletion talep edebilirsiniz. 7 günlük bir lütuf periyodundan sonra veriler anonimleşmiş ve bağımlı bir kayıttır (registrations, sonuçlar) doğru şekilde kalibre edilir - tarihsel turnuva sonuçları istatistiksel olarak sağlam kalır.",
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
          "title": "QR Kod ile Check-in",
          "content": "Eğer turnuva direktörü kontrol etkinleştirmişse, QR kodu ile yerde kontrol edebilirsiniz. Bu, organizatörlerin kim olduğunu bilmesini sağlar."
        }
      ]
    },
    {
      "id": "result-submission",
      "title": "Sonuç Bildirimi",
      "icon": "📊",
      "items": [
        {
          "title": "Sonuç Bildirme",
          "content": "Turnuva ayarlarına bağlı olarak, oyununuzu oyundan sonra kendiniz gönderebilirsiniz. Üç mod vardır:"
        },
        {
          "title": "Mod: Hakem Onayı",
          "content": "Sonuç ve hakem yorumları gönderin ve onaylar. Onaylanana kadar, bir öneri olarak kaydedilir.",
          "badges": [
            "Arbiter Approve"
          ]
        },
        {
          "title": "Mod: İki Taraf Onayı",
          "content": "Her iki oyuncu da sonucu onaylamalıdır. Eğer teslimler maç yapmazsa, bir anlaşmazlık çözmek için hakem için yaratılmıştır.",
          "badges": [
            "Both Confirm"
          ]
        },
        {
          "title": "Mod: Doğrudan Bildirim",
          "content": "Sunulan sonuç hemen kabul edilir - gerekli başka bir onay yoktur.",
          "badges": [
            "Direct Submit"
          ]
        }
      ]
    },
    {
      "id": "standings-tiebreaks",
      "title": "Puan Tablosu ve Eşitlik Bozma",
      "icon": "🏆",
      "items": [
        {
          "title": "Sıralamalar Nasıl Çalışıyor?",
          "content": "Oyuncular ilk olarak puanlar tarafından sıralanırlar. Oyuncular puanlara bağlı olduğunda, eşitlik bozma puanları son sıralamayı belirler."
        },
        {
          "title": "Buchholz",
          "content": "Buchholz puanı tüm rakiplerinizin puanlarıdır. Rakiplerinizi daha güçlü, Buchholz'unuz daha yüksek. Buchholz Cut 1 en zayıf rakibin puanını düşürür.",
          "badges": [
            "Swiss"
          ]
        },
        {
          "title": "Sonneborn-Berger (SB)",
          "content": "Sonneborn-Berger puanı, yendiğiniz rakiplerin tam puanlarını ve geri çektiğiniz rakiplerin puanlarını saymaktadır. Özellikle lig usulü turnuvalarında yaygındır.",
          "badges": [
            "Round Robin"
          ]
        },
        {
          "title": "Diğer Eşitlik Bozma Kriterleri",
          "content": "OpenPairing, Progresif Puan, Performans Puanı, FIDE Fine, Koya Sistemi, Doğrudan Karşılaşma ve daha fazlası dahil olmak üzere 25 farklı eşitlik bozma sistemini destekler."
        },
        {
          "title": "DWZ önizlemesi (resmi değil)",
          "content": "'DWZ önizleme' sütunu her oyuncunun tahmini yeni Alman DWZ kuvvet puanını her turdan sonra gösterir, tamamlanmış oyunlara göre. DSB Wertungsordnung (Anhang 1.2: 20 yaşın altındaki oyuncular ve oyuncular için gençlik ivmesi olan gelişim katsayısı negatif sonuçlarla DWZ 1300'ün altındaki oyuncular için fren yapar). Forfeits ve byes dışlanır. Resmi DWZ sadece DSB değerlendirme tarafından belirlenir - bu önizlemesi olmayandır. Oyuncunun ayrıntılarını görmek için puan tablosundaki bir oyuncunun adını tıklayın.",
          "badges": [
            "DSB",
            "Preview"
          ]
        },
        {
          "title": "Güncel ve Başlangıç Kuvvet Puanı",
          "content": "Uzun turnuvalarda (örneğin, yarı yıllık kulüp şampiyonları) DWZ veya Elo turlar arasında değişebilir. Sıralamalar daha sonra hem turnuvada donmuş kuvvet puanını gösterir ( seri başı sıralaması ve eşitlik bozma kriterleri için kullanılır) ve mevcut canlı kuvvet puanı, yan yana, farklılaştığında. Pairings ve FIDE-compli eşitlik bozma kriterleri başlangıç notunu kullanmaya devam eder; sadece ekran canlı değerini takip eder.",
          "badges": [
            "Start",
            "Live"
          ]
        }
      ]
    },
    {
      "id": "reading-crosstable",
      "title": "Çapraz Tabloyu Okuma",
      "icon": "📋",
      "items": [
        {
          "title": "Çapraz Tablo Neyi Gösterir?",
          "content": "Crosstable, bir matrixteki oyuncular arasındaki tüm sonuçları gösterir. Her hücre ilgili rakibine karşı sonucu içerir (1 = galibiyet, ½ = beraberlik, 0 = mağlubiyet). Özellikle lig usulü turnuvalarında merkezi genel bakıştır."
        }
      ]
    },
    {
      "id": "multi-stage-tournaments",
      "title": "Çok Aşamalı Turnuvalar",
      "icon": "🔗",
      "items": [
        {
          "title": "Tek turnuvada ön eleme ve final",
          "content": "Bazı turnuvalar birkaç aşamadan oluşur: önce bir eleme (İsviçre veya iki turlu gruplar), ardından eleme veya sıralama grubu olarak son aşama. Hala tek bir genel adrese sahip tek bir turnuva olarak kalıyor; hiçbir zaman iki turnuva sayfası arasında geçiş yapmak zorunda kalmıyorsunuz.",
          "badges": [
            "1 tournament",
            "several stages"
          ]
        },
        {
          "title": "Aşama sekmeleri",
          "content": "Sıralamaların, eşleşmelerin ve çapraz tablonun üzerinde her aşamayı listeleyen bir sekme şeridi bulunur. Her aşamanın kendi masası vardır; tur sayıları tüm turnuva boyunca sürekli olarak devam eder. Aşamaları değiştirmek, mevcut görünümünüzü ve kategori filtrenizi korur ve yalnızca tur seçimini sıfırlar. Eleme aşamasının çapraz tablosu yoktur; bunun yerine braketi gösterir."
        },
        {
          "title": "Tüm aşamalar üzerinden final sıralaması",
          "content": "Son aşama tamamlandığında 'Son sıralama' sekmesi görünür. Her aşamayı tek bir kapanış masasında birleştirir: Kim daha önce elenen herkesin önünde daha fazla bitirirse ve bir etap içinde oradaki sıra belirler. Bundan önce, bir notta son sıralamanın ancak son aşamadan sonra belirleneceği açıklanıyor.",
          "badges": [
            "Final ranking"
          ]
        },
        {
          "title": "Baraj ve sıralama turu",
          "content": "Yarışmacılar eleme turundaki puanlarda ve her eşitlik bozmada aynı seviyedeyse, hakem bir play-off ekleyebilir; bu, yalnızca tartışmalı koltukların belirleneceği kısa bir aşamadır; sekme şeridinde bir play-off olarak işaretlenir. Yerleştirme turunda hiç kimse elenmez: Oyun, bir yenilgiden sonra tüm sıralar bitene kadar devam eder.",
          "badges": [
            "Playoff",
            "Placement round"
          ]
        }
      ]
    },
    {
      "id": "player-rankings",
      "title": "Sıralamalar & Oyuncu İstatistikleri",
      "icon": "🧮",
      "items": [
        {
          "title": "DWZ ve Elo sıralamaları",
          "content": "/public/players/rankings, içe aktarılan Alman DWZ ve FIDE listelerinden oluşturulmuş, kuvvet puanı türü, federasyon, eyalet, şehir, kulüp, yaş grubu ve cinsiyete göre filtrelenebilen sıralama listeleri sunar. Almanya, her federal eyalet, kadınlar, U8 ila U25, 50+/65+ yaşlılar ve Elo standart/hızlı/yıldırım için hazır açılış sayfaları mevcuttur. Etkin olmayan oyuncular varsayılan olarak gizlenir; ilk 10.000 yere ulaşılabilir (sayfa başına 50).",
          "badges": [
            "DWZ",
            "Elo",
            "Filters"
          ]
        },
        {
          "title": "Yetenek bulucu",
          "content": "Yetenek bulucu, 1, 3, 6 veya 12 ay boyunca doğum yılı yüzdelik diliminde en büyük kazancı elde eden genç oyuncuları listeliyor; yükselen eğriler mutlak reytingden önce öne çıkıyor. Yeterli kuvvet puanı geçmişine sahip olmayan oyuncular görünmüyor."
        },
        {
          "title": "Yaşa göre düzeltilmiş kuvvet puanı (yetenek endeksi)",
          "content": "Yaşa göre ayarlanmış kuvvet puanı, bir oyuncunun kuvvet puanından aynı yıl doğan herkesin ortalama kuvvet puanının çıkarılmasıyla elde edilir: pozitif, o yaştaki tipik bir oyuncudan daha güçlü olduğu anlamına gelir. Liste yaş yüzdelik dilimine göre sıralanıyor, böylece güçlü gençler daha güçlü yetişkinlerin altına gömülmüyor. Derecelendirilen oyuncu sayısının 30'dan az olduğu doğum yılları dışarıda bırakıldı.",
          "badges": [
            "Cohort median"
          ]
        },
        {
          "title": "Yüzdelik harita",
          "content": "Yüzdelik haritası, her doğum yılı için 5., 10., 25., 50., 75., 90. ve 95. yüzdelikteki reytingi gösterir — 'benim yaşımda iyi olmak ne demek?'. Bugün var olan oyuncuları betimler; bir reytingin yaşla nasıl gelişeceğine dair açıkça bir tahmin değildir."
        },
        {
          "title": "Hak ettiğinden düşük puanlı oyuncular",
          "content": "Bu liste, bu platformdaki turnuva performansını yayınlanan DWZ ile karşılaştırır: performans derecesi (ortalama rakip puanı + 400 × (galibiyet – kayıp) / oyunlar) eksi DWZ, 12 aylık bir aralıkta, yalnızca standart zaman kontrolü, en az 10 dereceli oyun. Yenilgiler, baylar ve derecelendirilmemiş rakipler sayılmaz.",
          "badges": [
            "Perf gap",
            "min. 10 games"
          ]
        },
        {
          "title": "Kilometre taşı kayıtları",
          "content": "'1200 / 1400 / 1600 / 1800 / 2000 / 2200'e ulaşan en genç' kurullar, kuvvet puanı eşiğini en erken kimin geçtiğini gösteriyor. Yakalama yalnızca Temmuz 2026'da başladı, bu nedenle listeler zamanla doluyor; yaşlar doğum yılından türetilir (kaynaklarda doğum tarihi yoktur) ve yakalama başladığında eşiğin üzerinde olan herkes varsayılan olarak gizlenir.",
          "badges": [
            "since July 2026"
          ]
        },
        {
          "title": "Rakamlar nereden geliyor?",
          "content": "Her liste, içe aktarılan DWZ ve FIDE kuvvet puanı listelerinden türetilir ve her liste içe aktarımından sonra yeniden hesaplanır - kuvvet puanı portalı değişmiş veri sunduğunda DWZ günlük, FIDE aylık. Bu resmi olmayan bir sunumdur; Alman Satranç Federasyonu ve FIDE'nin yayınları geçerliliğini koruyor. Yüzdelik dilimler, yaşa göre ayarlanmış değerler ve kilometre taşı karşılaştırmaları için bir doğum yılında en az 30 oyuncunun olması gerekir, aksi takdirde alan boş kalır. Bölge ve kulüp DWZ kulüp anahtarından gelir, dolayısıyla yalnızca FIDE oyuncuları bölge taşımaz."
        }
      ]
    },
    {
      "id": "clubs-and-overall-stats",
      "title": "Kulüpler & Genel İstatistikler",
      "icon": "🏛️",
      "items": [
        {
          "title": "Kulüp dizini",
          "content": "/public/clubs kulüpleri isme, posta koduna veya şehre göre aramanıza ve üye sayısına, ortalama DWZ'ye, ortalama Elo'ya veya isme göre sıralamanıza olanak tanır. Her kulüp sayfasında üye sayısı, DWZ/Elo ortalamaları ve en yüksek puanlar, konum haritası ve üye listesi gösterilir."
        },
        {
          "title": "Gençlik gelişimi endeksi",
          "content": "Gençlik gelişimi endeksi, kulüpleri üst düzey güçten ziyade gençlerin ilerlemesine göre sıralıyor: 25 yaş altı üyelerin 12 aydaki ortalama yüzdelik kazanımı, 25 yaş altı personel sayısı, ilk %10'luk gençlerin sayısı ve yaşa göre ayarlanmış medyan puan. Yalnızca yeterli sayıda aktif U25 üyesi olan kulüpler listelenmiştir; rakamlar DWZ listesinden geliyor.",
          "badges": [
            "U25",
            "DWZ"
          ]
        },
        {
          "title": "İstatistik sayfası",
          "content": "/public/stats içe aktarılan tüm kuvvet puanı listesini özetler: kulüp sayısı, DWZ dereceli ve Elo dereceli oyuncular, iki kuvvet puanı dağılım histogramı ve ortalama DWZ ve ortalama Elo'ya göre en iyi kulüpler."
        },
        {
          "title": "Dışa aktarma ve yazdırma",
          "content": "Bu listelerin her biri JSON olarak dışa aktarılabilir ve kendi çıktı görünümüne sahiptir; kulüp raporları ve gençlik finansmanı uygulamaları için kullanışlıdır.",
          "badges": [
            "JSON",
            "Print"
          ]
        }
      ]
    },
    {
      "id": "more-features",
      "title": "Oyuncular için Diğer Özellikler",
      "icon": "✨",
      "items": [
        {
          "title": "Eleme Turnuvaları",
          "content": "Eleme turnuvaları bir eleme tablosu ağacı olarak gösterilir. Bir oyun kaybetmek ve dışarı çıkıyorsunuz (veya çift elemede kaybeden tarafa düşüyor). Seri başı sıralaması genellikle kuvvet puanı ile yapılır. Bazı etkinlikler ayrıca 3rd-place playoff içerir.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "WAM Turnuvaları",
          "content": "WAM (Viennese Equalating Mode) oyuncuları kendi aralarında lig usulü oynayan gruplara ayırdı. Her grubun kendi puan tablosu vardır. Bazı WAM etkinlikleri grup kazananları arasında bir eleme aşamasıyla takip eder.",
          "badges": [
            "WAM"
          ]
        },
        {
          "title": "Yalnızca Davetle Kayıt",
          "content": "Bazı turnuvalar sadece davetli olarak bayraklanır. Kayıt o zaman sadece organizatörün size kişisel olarak gönderdiği bir davet bağlantı aracılığıyla çalışır. Turnuva hala açıkça görülüyor, ancak token olmadan kayıt olamazsınız.",
          "badges": [
            "Invite-Only"
          ]
        },
        {
          "title": "Uygulamayı Yükleyin ve Çevrimdışı Erişim",
          "content": "OpenPairing bir PWA: Tarayıcınızdan bir uygulama olarak yükleyebilirsiniz ( masaüstünde adres çubuğunda, 'Add to Home Screen' on mobile). Halk turnuva sayfaları - puan tablosu, eşlendirmeler, çapraz masalar, oyuncu listesi - onları yüklediğinizde çevrimdışı kalır.",
          "badges": [
            "PWA",
            "Offline"
          ]
        },
        {
          "title": "Sihirli Bağlantının Süresi Doldu",
          "content": "Oyuncu Portal sihirli bağlantıları sınırlı bir geçerliliğe sahiptir. Bağlantınız artık işe yaramazsa, sadece portaldan yeni bir tane talep edin - hemen e-posta ile gönderilir."
        },
        {
          "title": "Mobil ve Yazdırmaya Uygun",
          "content": "Halk turnuva sayfaları akıllı telefonlar ve gemi için özel bir baskı stili için optimize edilmiştir, bu yüzden puan tablosu ve eşlendirmeler bahçede kağıt üzerinde temiz bir şekilde ortaya çıkıyor."
        },
        {
          "title": "Yazdırmak Yerine Paylaşın",
          "content": "Her baskıdan önce bir ‘Resim-Paper’ doğrulama etkinliği ortaya çıkıyor, canlı URL'yi, bir kopya düğmesine ve bir QR kodu: seyirciler telefonlarında tarar ve puan tablosunu görüyorlar, eşlendirmeler ve çapraz tabloyu canlı - hiçbir kağıt gerekli değil. Baskı hala gerçekten ihtiyacınız varsa bir tık uzaklıktadır. Her basılı sayfa da gizli bir 'Live:... URL ile pankart taşır.",
          "badges": [
            "Save paper",
            "Confirm dialog"
          ]
        },
        {
          "title": "Arama ve Filtrelerle Açılış Sayfası",
          "content": "Halk iniş sayfası canlı bir vurgu, dört stat karolar, debd arama ve filtreler (format, durum, sıralama) URL-enilen devletle. sidebar bir aktivite beslemesi, çapraz-turnament lideriboards ve bir iCal / 275 abone widget taşır.",
          "badges": [
            "Search",
            "Filter",
            "iCal",
            "RSS"
          ]
        },
        {
          "title": "Turnuvaları Kaydetme",
          "content": "Bir kurabiyeye anonim olarak turnuvaları kurtarmak için herhangi bir karta tıklayın (op2 saved, max 50 kimlik). iniş sayfasındaki bir ‘Kaynak’ sıra onları geri getiriyor."
        },
        {
          "title": "Mod Değiştirme (Herkese Açık ↔ Düzenleme)",
          "content": "İmzalandığında, bir Eye/Wrench toggle her zaman görünür - halk görüşü ve mevcut turnuvanın düzenleme sayfası arasında geçer. Public turnuvası sayfaları ayrıca sahipleri ve yöneticiler için bir 'Edit' hapı gösterir.",
          "badges": [
            "Eye",
            "Wrench"
          ]
        },
        {
          "title": "Künye ve Gizlilik",
          "content": "Yasal farklar / baskı ve /datenschutz (Alman düzenleyici sayfaları). Her ikisi de giriş yapmadan ulaşılabilir."
        }
      ]
    }
  ],
  "arbiterSection": [
    {
      "id": "tournament-creation",
      "title": "Turnuva Oluşturma",
      "icon": "🏗️",
      "items": [
        {
          "title": "Turnuva Formatları",
          "content": "OpenPairing yedi format destekler: Swiss System, Round Robin, İsviçre Teams (İsviçre Takımı), Teams (RR Team), WAM (Viennese Equalating Mode), Eleme ve Takım Eleme. Her format kendi eşlendirme ve puanlama kuralları vardır.",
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
          "title": "Düşünme Süreleri",
          "content": "Standart, Hızlı ve Blitz arasında seçim yapın. Zaman kontrolü hangi kuvvet puanı listeleri ve Elo hesaplamaları uygulanır.",
          "badges": [
            "Standard",
            "Rapid",
            "Blitz"
          ]
        },
        {
          "title": "Temel Ayarlar",
          "content": "Tur sayısı, mekan, tarihler, organizatör, şef hakem ve turnuva direktörü. Ayrıca turnuvanın FIDE-rated ve / veya ulusal olarak değerlendirildiğini de belirtebilirsiniz."
        },
        {
          "title": "Herkese açık slug",
          "content": "Genel turnuva URL için bir kullanıcı dostu slug (e.g., 'club-championship-2026') imzalayın."
        }
      ]
    },
    {
      "id": "events",
      "title": "Etkinlikler",
      "icon": "📅",
      "items": [
        {
          "title": "Etkinlik Nedir?",
          "content": "Bir şemsiye altında birden çok turnuva (örneğin, Açık + U18 + Aynı haftasonu, ya da aynı festivalde Standart + Blitz). İlişki opt-in - bir etkinlik olmadan sadece daha önce olduğu gibi davranır.",
          "badges": [
            "0..1:N",
            "Opt-in"
          ]
        },
        {
          "title": "Herkese Açık Etkinlik Merkezi",
          "content": "Her etkinlik kendi kamu sayfasını / kamu / elçiler /[slug] bir genel bakış, anahtar tarihler ve tüm alt listelerin bir listesi. Oyuncular ve seyirciler bir yerde topraklar ve sağ alt tura atlamak."
        },
        {
          "title": "Gezinti Yolu ve Kardeş Turnuva Çubuğu",
          "content": "Bir turnuva bir etkinliğe ait olduğunda, etkinlik adı ve kız kardeşi turnuvaları ile bir hap barı sekmenin üstünde görünüyor - merkezi yeniden açmadan alt turlar arasında hızlı geçiş.",
          "badges": [
            "Breadcrumb",
            "Pill switcher"
          ]
        },
        {
          "title": "Farklı Sahip Koruması",
          "content": "Bir etkinliğe bir turnuva oluşturmak veya eklemek, aynı zamanda etkinliğe sahip olduğunuzu belirtir. Tek test edilmiş bir yardımcı (hattan Attachable) her yolu kapsar - POST / PUT /tournaments ve odaklanmış PUT /api /tournaments/[id] /event - bu yüzden bir hakem başka bir hakem ona eklenerek etkinliği iddia edemez.",
          "badges": [
            "Owner check"
          ]
        }
      ]
    },
    {
      "id": "player-management",
      "title": "Oyuncu Yönetimi",
      "icon": "👥",
      "items": [
        {
          "title": "Oyuncu Ekleme",
          "content": "Oyuncular bireysel olarak isim, kuvvet puanı, kulüp, FIDE ID ve diğer alanlarda ekleyin. Ya da bir zamanlar birçok oyuncu eklemek için toplu içe aktarma kullanın."
        },
        {
          "title": "Oyuncu Arama",
          "content": "DSB veritabanı ve içe aktarılmış kuvvet puanı listelerini (FIDE veya ulusal) doğru DWZ/Elo puanları olan oyuncuları eklemek için arayın. Varsayılan olarak, adın başından itibaren arama maçları. * İsim içinde herhangi bir yerde aramak için.",
          "badges": [
            "DSB",
            "FIDE"
          ]
        },
        {
          "title": "Sıralama ve Numaralandırma",
          "content": "Oyuncular çeşitli kriterler (örneğin, kuvvet puanı, isim veya seri başı sıralaması) tarafından tekrar tekrarlanabilir ve tekrarlanabilirler. Ekran türü modu yapılandırılabilir: ulusal kuvvet puanı, uluslararası kuvvet puanı, her iki veya maksimum.",
          "badges": [
            "Resort",
            "Renumber"
          ]
        },
        {
          "title": "Toplu İçe Aktarma",
          "content": "Oyuncu listelerini CSV veya metin dosyalarından içe aktarın. Köşe haritası esnektir.",
          "badges": [
            "Bulk Import"
          ]
        }
      ]
    },
    {
      "id": "rating-lists",
      "title": "Kuvvet Puanı Listeleri",
      "icon": "📊",
      "items": [
        {
          "title": "FIDE Listeleri",
          "content": "Resmi FIDE Standart, Hızlı ve Blitz listelerini içe aktarın. Listeler sistemde depolanır ve oyuncu arama ve kuvvet puanı için kullanılır.",
          "badges": [
            "FIDE Standard",
            "FIDE Rapid",
            "FIDE Blitz"
          ]
        },
        {
          "title": "Ulusal Listeler",
          "content": "Ulusal kuvvet puanı listelerini içe aktarın (örneğin DWZ). Bunlar aynı zamanda oyuncu arama ve kuvvet puanı için de kullanılır.",
          "badges": [
            "National"
          ]
        }
      ]
    },
    {
      "id": "mid-tournament-ratings",
      "title": "Turnuva Sırasında Kuvvet Puanı Bakımı",
      "icon": "🪜",
      "items": [
        {
          "title": "Dondurulmuş Başlangıç Kuvvet Puanı (Turnuva DWZ'si)",
          "content": "1. tur oluşturulduğunda, sistem her oyuncunun mevcut DWZ ve Elo'nun kuvvet puanı NationalAtStart / kuvvet puanı InternationalAtStart. Pairings, FIDE-compliant eşitlik bozma kriterleri ve DSB turnuvası değerlendirmesi daha sonra sadece bu fotoğrafı oku - daha sonraki bir kuvvet puanı listesi yenileme bu nedenle eşlendirmeleri veya son dereceleri tekrarlayamaz.",
          "badges": [
            "atStart",
            "Frozen"
          ]
        },
        {
          "title": "Turnuva Ortasında Kuvvet Puanı Listesini Yenileme",
          "content": "Bir 409 kilit vurmak için kullanılan yarı yıllık kulüp şampiyonlukları bir kez 1 tura başladı. Bu blok gitti - DWZ / Elo listesini orta turnament'ı yenileyebilirsiniz. Sadece canlı notlar değişir;Başlangıç devam eder ve her güncelleme bir Turnuva ISSt Event (RATING UPDATED VIA LIST).",
          "badges": [
            "DWZ Sync",
            "Audit"
          ]
        },
        {
          "title": "Oyuncuyu Elle Düzenleme",
          "content": "Edit Player dialog ile doğrudan düzenlemeler de orta-turnament: ulusal ve uluslararası kuvvet puanları düzenlenebilir, Başlangıç korunur. Diyalog bayrağının içinde bir bilgi bayrağı bu açıkça. Her manuel değişiklik RATING UPDATED MANUALLY olarak girişilir.",
          "badges": [
            "Audit"
          ]
        },
        {
          "title": "Çift Sütunlar ve Sıralama Uyarısı",
          "content": "Oyuncu masası iki sütunu gösterir - Start ve Current - bir delta göstergesi ile. Mevcut kuvvet puanına göre sıralayın, bu tür siparişin FIDE-compliant olmadığı bir amber çip uyarısı gösterir. Puan tablosunda, mevcut kuvvet puanı, yakın zamanda donmuş değere bir sonraki görünür.",
          "badges": [
            "Dual display",
            "Warning chip"
          ]
        },
        {
          "title": "Başlangıç Sıralamasını Yeniden Oluşturma — Tehlike Bölgesi",
          "content": "Tur 1 /players/resort sorunsuz çalışır. Mid-tournament the action now requires a slug onayını (halkı karıştırın) – bir niyetli hız bump, çünkü yeniden görüş zaten oynanmış turlardan gemi ve renk dağılımını dolaylı olarak rahatsız edebilir. Programa bağlı formatlar için (Round Robin, RR Team, WAM, Eleme, Takım Eleme) sistem 409 ile eylemleri reddeder - yerleşik bir başarısız güvenli yardımcı (lib/the-policy) varsayılanlar BLOCKED için yeni bir turnuva türü, bu yüzden unutulmuş bir dava asla sessiz bir şekilde bir para birimini mahvedemez.",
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
      "title": "Eşlendirme Motorları",
      "icon": "🔀",
      "items": [
        {
          "title": "bbpPairings",
          "content": "Varsayılan eşlendirme motoru. Resmi FIDE Dutch System (FIDE Handbook C.04) uygulama. Dış bir ikili olarak hareket eder ve TRF dosyaları ile kontrol edilir. Tüm FIDE tarafından alınan turnuvalar için önerilir.",
          "badges": [
            "FIDE Dutch",
            "Default"
          ]
        },
        {
          "title": "JaVaFo",
          "content": "Alternatif eşlendirme motoru. bbpPairings mevcut değilse bir düşüş olarak kullanılabilir.",
          "badges": [
            "Alternative"
          ]
        }
      ]
    },
    {
      "id": "tiebreak-systems",
      "title": "Eşitlik Bozma Sistemleri",
      "icon": "⚖️",
      "items": [
        {
          "title": "Yapılandırma",
          "content": "Turnuva kurulumunda ‘Tiebreaks’ altında, tercih ettiğiniz sırayla eşitlik bozma kriterlerini tanımlayabilirsiniz. sipariş, oyuncuların puanlara bağlandığında önceliği belirler."
        },
        {
          "title": "Bireysel Eşitlik Bozma Kriterleri (25+)",
          "content": "Puanlar, Buchholz, Buchholz Cut 1, Sonneborn-Berger, Proya System, Manually Input, Arranz System, Games Descending, Recursive Performansı, Ortalama Recursive Performansı, Playoff Noktaları, Game Points + Qualing, Most Games as Black, Greater Number of Victories, Koya System, Manually Input, Arranz System, Games Descending, Recursive Performance, Rating Average"
        },
        {
          "title": "Takım Eşitlik Bozma Kriterleri",
          "content": "Takım turnuvaları için: Team Match Points, Team Game Points, Team Buchholz, Team Sonneborn-Berger, Team Direct Encounter.",
          "badges": [
            "Team"
          ]
        }
      ]
    },
    {
      "id": "round-management",
      "title": "Tur Yönetimi",
      "icon": "🔄",
      "items": [
        {
          "title": "Tur Oluşturma ve Eşlendirme",
          "content": "Yeni turlar oluşturun ve eşlendirme motorunun otomatik olarak eşlendirmeleri üretmesine izin verin. Motor puanları, renk tahsisini ve kural gerekliliklerini dikkate alır."
        },
        {
          "title": "Sonuç Girme",
          "content": "Sonuçlar doğrudan eşlendirme sayfasında: Beyaz kazanır, Siyah kazanır, beraberlik, hükmen (Beyaz veya Siyah), bay (1, 1⁄2 veya 0 puan), Double Forfeit, ya da oynamaz."
        },
        {
          "title": "Turları Tamamlama ve Yeniden Açma",
          "content": "Bir sonraki turu eşlendirme için kilidini açmak için tamamlayın. Gerekirse, doğru sonuçlar için tamamlanmış bir tur yeniden açabilirsiniz."
        },
        {
          "title": "Eşlendirmeleri Yeniden Oluşturma",
          "content": "Bir eşlendirme yanlışsa, tamamen yeniden oluşturulabilir. Uyarı: Herhangi bir giriş sonuçları kaybedilecektir."
        },
        {
          "title": "Kalan Oyuncuları Otomatik Eşlendirme",
          "content": "İsviçre sistemi: önce düzenleyicide birkaç masayı elle eşleştirin (ör. 'Pair manually' ile oluşturulan bir turda), ardından 'Kalanları otomatik eşleştir' düğmesine tıklayın. Her tam masa olduğu gibi korunur; motor diğer tüm oyuncuları olağan kurallarla eşleştirir (yasaklı çiftler, kulüp koruması, hızlandırma). Talep edilen bay turları dikkate alınır ve tek kalan oyuncu bay alır. Kaydedilmemiş değişiklikler önce kaydedilir."
        },
        {
          "title": "Tur Hariç Tutmaları",
          "content": "Bireysel oyuncular belirli turlardan dışlanabilir (örneğin yokluğu nedeniyle). Bir tane alacaklar ya da hiç eşlendirilmezler.",
          "badges": [
            "Exclusions"
          ]
        },
        {
          "title": "Tur Programı",
          "content": "Her tur için tarih ve zamanı girin. Program halka açık turnuva sayfasında ve turnuva genel olarak gösteriliyor.",
          "badges": [
            "Schedule"
          ]
        }
      ]
    },
    {
      "id": "result-entry-modes",
      "title": "Sonuç Giriş Modları",
      "icon": "📝",
      "items": [
        {
          "title": "Hakem onayı",
          "content": "Oyuncular sonuçları sunar, hakem yorumları ve onları onaylar. Resmi turnuvalar için en güvenli mod.",
          "badges": [
            "Recommended"
          ]
        },
        {
          "title": "İki taraf onayı",
          "content": "Her iki oyuncu da sonucu onaylamalıdır. Anlaşmazlık getirirse, bir anlaşmazlığın çözülmesi için hakem için yaratılmıştır."
        },
        {
          "title": "Doğrudan bildirim",
          "content": "Sunulan sonuç hemen kabul edilir. Rahat turnuvalar veya kulüp-internal etkinlikler için uygun."
        },
        {
          "title": "Bildirimleri Yönetme",
          "content": "‘Result Submissions’ altında, tüm sunulan sonuçları, onayları ve anlaşmazlıkları görebilirsiniz. Anlaşmazlıklar doğrudan hakem tarafından çözülebilir."
        }
      ]
    },
    {
      "id": "team-tournaments",
      "title": "Takım Turnuvaları",
      "icon": "🏅",
      "items": [
        {
          "title": "Takım Yönetimi",
          "content": "Takımlar oluşturun ve oyuncular atarlar. Gemi siparişi hangi oyuncunun hangi gemide oynadığını belirler.",
          "badges": [
            "Swiss Team",
            "RR Team"
          ]
        },
        {
          "title": "Masa Eşlendirmeleri",
          "content": "Takım maçlarında, her takım eşlendirmesi içindeki masalar otomatik olarak atanır. Sonuçlar hem gemide hem de bir takım sonucu olarak kaydedilir (oyun noktaları ve maç puanları)."
        },
        {
          "title": "Takım Puanlaması",
          "content": "Takım puan tablosu, maç puanları (2/1/0 veya 3/1/0) ve oyun puanları ile sıralanabilir. Özel takım eşitlik bozma kriterleri (Buchholz, Sonneborn-Berger, Direct Encounter) mevcut."
        }
      ]
    },
    {
      "id": "categories-prizes",
      "title": "Kategoriler & Ödüller",
      "icon": "🎖️",
      "items": [
        {
          "title": "Yaş Kategorileri (Gençler)",
          "content": "Genç kuvvet puanları için yaş kategorileri oluşturun (örneğin, U8, U10, U12). Oyuncular otomatik olarak doğum yılına dayanmaktadır.",
          "badges": [
            "AGE"
          ]
        },
        {
          "title": "Yaş Kategorileri (Veteranlar)",
          "content": "Senior ratings (e.g., O50, O65), minimum kat kategoriler ayarlayabilirsiniz.",
          "badges": [
            "AGE_MIN"
          ]
        },
        {
          "title": "Kuvvet Puanı Kategorileri",
          "content": "Ayrı kategori sıralamaları için oyuncuları rating aralıklarına göre gruplayın (ör. U1400, U1800).",
          "badges": [
            "RATING"
          ]
        },
        {
          "title": "Okul Sınıfı Kategorileri",
          "content": "Okul turnuvalarında oyuncuları sınıflarına göre gruplayın (ör. 1–4 veya 5–7. sınıflar): bir sınıf kategorisi en düşük sınıftan en yüksek sınıfa kadar bir aralığı kapsar (en fazla 13). Oyuncular kendileri için girilen sınıfa göre atanır (ör. 5, 5a, Kl. 5 veya 3/4 gibi bir aralık); tanınabilir bir sınıfı olmayan oyuncu hiçbir sınıf kategorisine girmez.",
          "badges": [
            "GRADE"
          ]
        },
        {
          "title": "Ödül Yapılandırması",
          "content": "Genel sıralamanın her sırası için ödül tanımlayın — tutarı ve aynı sıradaki oyuncuların onu nasıl paylaştığını; ödül listesi bunları verir (eleme turnuvası kendi tablosuna, çok aşamalı turnuva nihai sıralamasına göre). Kategori ödülleri: 'Kategori ödülleri' altında her kategori (Kategoriler sekmesi) kendi 1., 2., … ödülünü alır; ödül aynı sıralamada kategorinin en iyi oyuncularına verilir ve paylaşılmaz (eşitlik bozma kriterleri belirler). 'Çift ödül yok' (varsayılan): bir oyuncu yalnızca bir ödül alır, yüksek olanı, tutarlar eşitse sıra ödülünü; diğer ödül sıradaki oyuncuya geçer. 'Tam birimlere yuvarlama' paylaşılan ödülleri aşağı yuvarlar ve artan birimleri daha üst sıradaki oyunculara birer tane verir. Takım turnuvalarında kategori ödülü verilmez."
        }
      ]
    },
    {
      "id": "registration-management",
      "title": "Kayıt Yönetimi",
      "icon": "📋",
      "items": [
        {
          "title": "Çevrimiçi Kayıtları Yönetme",
          "content": "'Registrations' altında, tüm gelen online kayıtları görebilirsiniz. Onları bireysel olarak veya toplu olarak reddedebilir veya reddedebilirsiniz.",
          "badges": [
            "Approve",
            "Reject",
            "Bulk"
          ]
        },
        {
          "title": "Kaydı Açma/Kapatma",
          "content": "Turnuva kurulumunda, online kayıt ve dışarı çıkabilirsiniz. etkinleştirdikten sonra, kayıt bağlantısı halka açık turnuva sayfasında görünür."
        }
      ]
    },
    {
      "id": "publishing",
      "title": "Yayınlama",
      "icon": "🌐",
      "items": [
        {
          "title": "Turnuvayı Yayınlama",
          "content": "Turnuvanızı kamu olarak görünür hale getirmek için Publish toggle kullanın. Bir turnuva yayınlanmadığı sürece, yalnızca erişime sahip giriş kullanıcıları için görünür."
        },
        {
          "title": "Herkese açık slug",
          "content": "Temiz bir URL için okunaklı bir sürek (örneğin, / Cumhuriyetçi /tournaments/club-championship-2026). Bir darbe olmadan, iç kimlik kullanılır."
        },
        {
          "title": "Neler Herkese Açık Olur?",
          "content": "Puan tablosu, eşlendirmeler, çapraz, oyuncu listesi ve tur programı. Seçmeli olarak ayrıca online kayıt ve oyuncu portalı."
        },
        {
          "title": "Oyuncular İçin Anlık Bildirimler",
          "content": "Oyuncular, ebeveynler ve antrenörler, bir tur eşlendirildiğinde haberdar olmak için herkese açık turnuva sayfasında “Bana bildir”i kullanabilir. Sizin bir şey yapmanız gerekmez: ayrı bir yayımlama adımı yoktur, bildirimler tur kaydedildikten birkaç saniye sonra gönderilir. Eşlendirme önizlemesi hiçbir şey göndermez; yayımlanmamış turnuvalar ve test kopyaları hiçbir zaman bir şey göndermez. Eşlendirmeleri değiştirdiğinizde yalnızca etkilenen oyuncular bir “değişti” bildirimi alır; bir turu sildiğinizde o turun oyuncularına eşlendirmelerin geri çekildiği bildirilir. Kimin takip ettiğini göremezsiniz — abonelikler anonimdir. Bir yedek geri yüklendikten sonra herkesin yeniden takip etmesi gerekir. Düğme yalnızca site işletmecisi anlık bildirimleri kurmuşsa görünür."
        }
      ]
    },
    {
      "id": "reports-exports",
      "title": "Raporlar ve Dışa Aktarmalar",
      "icon": "🖨️",
      "items": [
        {
          "title": "Çapraz Tablo",
          "content": "Tüm sonuçları içeren yazdırmaya hazır çapraz tablolar oluşturun. Konaklamada ve kulüp web sitelerinde yayınlamak için ideal."
        },
        {
          "title": "İstatistikler",
          "content": "Sonuç dağılımı, kuvvet puanı gelişimi ve diğer ölçümlerin genel bakışıyla turnuva istatistikleri."
        },
        {
          "title": "Özel Rapor Düzenleri",
          "content": "Raporlar için özel sütun düzeni oluşturun ve kurtarın. Hangi sütunları seçin (isim, kulüp, kuvvet puanı, puanlar, eşitlik bozma kriterleri, vb.) hangi sırayla görünür.",
          "badges": [
            "Custom Layouts"
          ]
        },
        {
          "title": "Excel Dışa Aktarma",
          "content": "Oyuncu listelerini, puan tablosunu ve sonuçları Excel dosyası olarak dışa aktarın."
        }
      ]
    },
    {
      "id": "kiosk-setup",
      "title": "Kiosk kurulumu (salon ekranı)",
      "icon": "📺",
      "items": [
        {
          "title": "Kurulum sayfası",
          "content": "/public /kiosk /<slug> /setup, kiosk URL'yi inşa eden bir kamu formu var: görüşler için onay kutuları (eşlendirmeler, puan tablosu, en son sonuçlar, çapraz tablo, KO eleme tablosu, takım puan tablosu), dönüş / sıra (5-600 s) 'Launch kiosk' URL'yi tam ekran çalıştırabileceğiniz yeni bir sekmede açıyor.",
          "badges": [
            "Setup",
            "Stateless"
          ]
        },
        {
          "title": "URL parametreleri",
          "content": "Yapılandırma tamamen sorgu parametrelerinde tutulur — veritabanı satırı gerekmez. Örnek: /public/kiosk/<slug>?views=pairings,standings,latest&rotate=1&interval=30&submit=1. Her TV için bir URL kaydedebilirsiniz (ör. Salon A: eşleştirmeler + sıralama; Salon B: KO tablosu + sponsor iframe'i).",
          "badges": [
            "Query params"
          ]
        },
        {
          "title": "Oyuncu sonuç girişi (submit=1)",
          "content": "Bireysel turnuvalar için, \"submit=1\" bir musluk arama diyalogu sağlar. Oyuncular isimlerini kullanırlar, eşlendirmelerini görür ve sonucu rapor edin. /tournaments/<id>/results a 'Kiosk' badge, onayınızı bekleyin. Takım turnuvaları sadece kiosk'ta okunur.",
          "badges": [
            "Tap-to-submit",
            "Pending"
          ]
        },
        {
          "title": "Dış sayfaları gömme",
          "content": "Turnuva görüşleri (sponsor sayfaları, programlar, federasyonlar) arasında keyfi web sayfaları döndürebilirsiniz. Onlar iframes olarak gömülüyorlar - bazı siteler bunu X-Frame-Options/CSP ile bloklar, hangi yüzeylerin çalıştır zamanında titrediğini."
        },
        {
          "title": "Yenileme",
          "content": "Teosk anketleri her \"interval\" saniyede saniyeler. Yeni eşlendirmeler ve sonuçlar manuel bir yenileme olmadan otomatik olarak görünür."
        }
      ]
    },
    {
      "id": "dwz-trf-export",
      "title": "DWZ, TRF & SWT Dışa Aktarma",
      "icon": "📤",
      "items": [
        {
          "title": "DWZ Dışa Aktarma (Wertungsportal XML)",
          "content": "Turnuvayı, Alman Satranç Federasyonu'nun (DSB) Wertungsportal'ına bildirmek için bir DWZ turnuva dosyası (DSB_DWZ_TournamentReport 2.5 şeması) olarak dışa aktarın. Dosya, tüm oyuncu verilerini ve partileri resmi formatta içerir ve tüm turnuva türleri için kullanılabilir.",
          "badges": [
            "DSB",
            "Wertungsportal"
          ]
        },
        {
          "title": "TRF Dışa Aktarma",
          "content": "TRF formatında (Tournament Report File) FIDE kuvvet puanı hesaplaması için. Uluslararası turnuvalar için standart format.",
          "badges": [
            "FIDE",
            "TRF"
          ]
        },
        {
          "title": "SWT Dışa Aktarma (SwissChess, deneysel)",
          "content": "Turnuvaya SwissChess'te devam etmek veya oradan teslim etmek için turnuvayı bir SwissChess .SWT dosyası olarak dışa aktarın: bireysel ve takım İsviçre sistemi ve lig usulü turnuvalar; bir WAM, her grup için bir .SWT dosyası içeren ZIP olarak indirilir ve aşamalı bir turnuva her İsviçre sistemi veya lig usulü aşama için bir dosya sunar. Eleme turnuvaları dışa aktarılmaz. Dışa aktarma deneyseldir: şu ana kadar yalnızca yeniden içe aktarılarak kontrol edildi, henüz SwissChess'in kendisinde değil. İndirmeden önce bir iletişim kutusu neyin kısaltıldığını veya dışarıda bırakıldığını gösterir — dosyaya güvenmeden önce onu SwissChess'te açın ve listeleri, çapraz tabloyu ve sonuçları kontrol edin.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        }
      ]
    },
    {
      "id": "backup-utilities",
      "title": "Yedekleme ve Araçlar",
      "icon": "🛠️",
      "items": [
        {
          "title": "Turnuva Yedeği",
          "content": "Turnuvanızın tam bir yedekini bir dosya olarak oluşturun. Tüm oyuncular, turlar, eşlendirmeler ve sonuçlar."
        },
        {
          "title": "Turnuvayı Çoğalt",
          "content": "Mevcut bir turnuvanın tüm ayarları ve oyuncularıyla, ancak turlar olmadan bir kopyasını oluşturun. Tekrarlanan turnuvalar için idealdir. Bir test kopyası turları ve sonuçları da alabilir; böylece orijinale dokunmadan bir şeyler deneyebilirsiniz."
        },
        {
          "title": "Turnuva Formatını Dönüştür",
          "content": "Bir turnuvayı kendi ailesindeki başka bir formata dönüştürün — bireysel veya takım (ör. İsviçre → Round Robin). 1. turdan önce turnuvanın tamamı dönüştürülür. Turlar oynandıktan sonra oynanan turlar korunur ve sonraki tur yeni sistemle eşlenir; eleme sistemi bir kesintiden sonra yeni bir aşama olarak eklenir. Mümkün olmayan dönüşümler (ör. eleme turnuvasından veya WAM'a) bir açıklama ve bir çıkış yoluyla reddedilir."
        },
        {
          "title": "Turnuvayı Böl",
          "content": "Bir turnuvayı birden çok turnuvaya bölün — ör. kategorilere veya gruplara göre. Ayrı rating sınıfları olan turnuvalar için kullanışlıdır.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "wam-tournaments",
      "title": "WAM Turnuvaları",
      "icon": "🎯",
      "items": [
        {
          "title": "Grup Ataması",
          "content": "WAM modunda ilk önce alanı gruplara ayırdınız. 'Assign Grupları' dialog yılanları, eşdeğer ve rastgele dağıtım sunar. Grup boyutları otomatik olarak dengelidir.",
          "badges": [
            "Serpentine",
            "Sequential",
            "Random"
          ]
        },
        {
          "title": "Akış",
          "content": "WAM aşamalar halinde ilerler: grup dağılımı → gruplar içinde lig usulü turnuvalar (tüm program tek seferde) → isteğe bağlı eleme aşaması → final sıralaması. Eleme, kendi eşleştirmeleri, sonuçları ve sıralama sekmesi olan ayrı bir aşamadır."
        },
        {
          "title": "Grup Puan Tabloları",
          "content": "Her grubun puan ve eşitlik bozma kriterleriyle kendi puan tablosu vardır. Halk turnuvası sayfası, tüm grup masalarını yan yana çevirir ve son sıralama onları yapısal kurallarla birleştirir."
        },
        {
          "title": "WAM'de Eleme Aşaması",
          "content": "Grup turları oynandıktan sonra genel bakış sayfasında WAM'ı eleme turnuvasına dönüştürün; henüz oynanmamış grup turları onayınızdan sonra silinir. Her gruptan aynı sayıda oyuncu üst tura çıkar (en küçük grubun aktif oyuncu sayısı kadar), önce grup birincileri, gruplar arasında çaprazlanarak yerleştirilir: iki grupta A1 B2 ile, B1 A2 ile karşılaşır. Çift sayıda grupta aynı gruptan iki oyuncu ilk eleme turunda asla karşılaşmaz; tek sayıda bu olabilir. Tablo her eleme turnuvası gibi eşlenir (tekli veya çift eleme); üst tura çıkamayan oyuncular final sıralamasında grup sıralarına göre dizilir."
        }
      ]
    },
    {
      "id": "knockout-tournaments",
      "title": "Eleme Turnuvaları",
      "icon": "🥇",
      "items": [
        {
          "title": "Seri Başı Belirleme ve Eleme Tablosu Oluşturma",
          "content": "Bir eleme turnuvası için, seri başı sıralaması yöntemi (örneğin, rastgele veya manuel). Türlü ağaç oradan oluşturulur - ikinin kuvveti olmayan alanlar için, 1. turda bay. Takım Eleme (KNOCKOUT_TEAM) desteklenmektedir.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "Üst tura çıkma",
          "content": "Her turdan sonra kazananlar bir sonraki braket turuna otomatik olarak ilerlerler. Takım Eleme için, takım sonucu (kapıya bağlı olarak toplam veya maç puanları) sürücülerin ilerlemesi."
        },
        {
          "title": "Üçüncülük Maçı",
          "content": "Yarı final kaybedenleri arasında üçüncü bir oyun etkinleştirilebilir. Nihai ile paralel olarak eşleştirilir ve son sıralamada sayılır.",
          "badges": [
            "Optional"
          ]
        }
      ]
    },
    {
      "id": "collaborator-permissions",
      "title": "Ortak Çalışanlar ve İzinler",
      "icon": "🤝",
      "items": [
        {
          "title": "Ortak Çalışanları Davet Etme",
          "content": "Diğer hakemleri turnuvanızda işbirlikçi olarak davet edebilirsiniz. Kurulum ekranı kötüges rolü ile bir işbirlikçi listesi gösterir. Arama, paginasyonu destekliyor, böylece tüm arbiters daha büyük federasyonlarda bile bulabilir.",
          "badges": [
            "Collaborators"
          ]
        },
        {
          "title": "FULL Yetkisi",
          "content": "FULL izni ile bir işbirlikçi her şeyi yapabilir: turnuva ayarları, yapılandırma eşitlik bozma kriterleri değiştirin, daha fazla işbirlikçi davet edin.",
          "badges": [
            "FULL"
          ]
        },
        {
          "title": "OPERATIONS Yetkisi",
          "content": "OPERATIONS, bir işbirlikçinin canlı turnuvayı çalıştırmasına izin verir - turlar üretir, sonuçlar ekleyin, oyuncular ekleyin, kayıtları yönetin - turnuvanın temel ayarlarını değiştirmeden. Oyun günü asistan arbiters için idealdir.",
          "badges": [
            "OPERATIONS"
          ]
        }
      ]
    },
    {
      "id": "swt-import-update",
      "title": "SwissChess dosyasından içe aktar ve güncelle",
      "icon": "🔄",
      "items": [
        {
          "title": "Hangi dosya?",
          "content": "SwissChess’in turnuva klasörüne kaydettiği haliyle turnuva dosyası (.SWT) — .SWK, .TMP veya .BAK dosyası değil. Bir tur yedeği (.R01, .R02, …) .SWT olarak yeniden adlandırılırsa çalışır. Bireysel ve takım İsviçre ile lig usulü turnuvalar; eleme dosyaları yok; en fazla 2 MiB. SwissChess 8 dosyaları tanınır; başka düzendeki dosya açıklamayla (ne bulundu, nerede — tur, tahta, oyuncu —, hangi dosya bekleniyor ve ne yapmalı) reddedilir, asla yanlış okunmaz.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        },
        {
          "title": "Bir turnuvayı kendi dosyasından güncelleyin",
          "content": "Turnuvayı SwissChess’te yönetiyorsanız, her eşleştirme veya sonuç girişinden sonra .SWT dosyasını “SWT’den güncelle” ile yükleyin (turnuva genel bakışında veya eşleşmelerin üstünde): turnuva dosyanın aynası olur. Hiçbir şey yazılmadan önce pencere her değişikliği gösterir — tanınan, eklenen, çıkarılan, çekilen oyuncular, değişen turlar ve sonuçlar. Oyuncular bireysel olarak eşleştirilir: FIDE ID, DSB kişi kimliği (PKZ), ZPS ve üye numarası, ad ile doğum tarihi, benzersiz ad — asla tahmin edilmez. Tanınan oyuncular profil bağlantısını, yoklamasını ve kaydını korur; turnuva ayarları (ad, eşitlik bozma ölçütleri, görünürlük, etkinlik) aynen kalır. Önce “SWT güncellemesinden önce” yedeği kaydedilir ve her şeyi geri getirir.",
          "badges": [
            "SwissChess",
            "Mirror"
          ]
        },
        {
          "title": "Güncelleme reddettiğinde veya sorduğunda",
          "content": "Reddedilir (hiçbir şey değişmez, mesaj satırları belirtir): FIDE ID, PKZ veya doğum tarihi olmayan aynı adlı iki oyuncu, aynı kimliğin iki kez geçmesi, aynı adlı iki takım, başka türde bir dosya (takım yerine bireysel, farklı tahta sayısı), eleme, WAM veya çok aşamalı turnuva. Sorulur (bir kez onaylayın): dosyadan oluşturulmamış bir turnuvanın ilk güncellemesi, bitmiş bir turnuva, az sayıda oyuncunun tanındığı bir dosya, burada girilenden daha eski bir dosya ve hesabı, kaydı veya yoklaması olan oyuncuların çıkarılması. İpucu: SwissChess’te oyunculara FIDE ID, PKZ veya doğum tarihi verin — böylece her yükleme onları kesin olarak tanır.",
          "badges": [
            "Explained"
          ]
        }
      ]
    },
    {
      "id": "trf-import-tournament",
      "title": "TRF'den Turnuva Oluşturma",
      "icon": "📥",
      "items": [
        {
          "title": "FIDE TRF İçe Aktarma",
          "content": "TRF import dialog, bir FIDE TRF (Tournament Report File) tam bir turnuva oluşturmanıza olanak sağlar - oyuncular, turlar, eşlendirmeler ve sonuçlar da dahil. Bir turnuvaya devam etmek başka bir araçta başladı veya analiz için bir arşiv turnuvasını içe aktardı. SwissChess .SWT dosyaları turnuvalar sayfasındaki 'SWT'yi İçe Aktar' ile doğrudan da içe aktarılabilir: bireysel ve takım İsviçre sistemi ve lig usulü turnuvalar (bir WAM grup dosyası lig usulü olarak içe aktarılır), eleme sistemi dosyaları olmadan; eşitlik bozma ayarları dosyadan alınmaz, takım puanlaması ise dosyada gösteriliyorsa dosyadan okunur, aksi halde 2-1-0 maç puanı varsayılır.",
          "badges": [
            "FIDE",
            "TRF",
            "Import"
          ]
        },
        {
          "title": "Durumun Turlardan Çıkarılması",
          "content": "İçe aktarılmış turnuvalar şimdi her zaman ‘SETUP’ yerine doğru durumu elde ediyor: tüm turlar → COMPLETED oynadı, bazıları → IN PROGRESS, hiçbiri → SETUP. Eğer bitmiş bir turnuva son tarihe sahip değilse, başlangıç tarihinden geri alındı - aksi takdirde TRF-imported bitmiş etkinlikler halkın inişinden sessizce kaybolacaktı.",
          "badges": [
            "Auto-status"
          ]
        },
        {
          "title": "Alman Tarih Biçimi (GG.AA.YYYY)",
          "content": "İçe aktarıcı şimdi aynı zamanda Alman tarafından kullanılan \"DD.MM.YYYYYY\" terimini TRF dosyalarında İsviçre-Chesss tarafından da kabul ediyor - sadece ISO tarihleri değil.",
          "badges": [
            "Swiss-Chess"
          ]
        }
      ]
    },
    {
      "id": "arbiter-profile",
      "title": "Herkese Açık Hakem Profili",
      "icon": "🪪",
      "items": [
        {
          "title": "Profil Sayfası /public/arbiters/…",
          "content": "Seçmeli olarak bir halk hakem profili oluşturun: filtrelenebilir, yönlendirilmiş turnuvaların listesi, istatistikler, markalaşma ve sosyal bağlantılar. Viability defaults to private – you opt in kasıtlı olarak /account / profil.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "TRF Takma Adlarını Talep Etme",
          "content": "TRF içe aktarma, ArbiterAlias girişleri olarak başhakem isimleri toplar - her vücut değişkeni. Profilinizde ve tüm eşleşen turnuvalarınız kimliğinizin altında toplanır.",
          "badges": [
            "Hybrid identity"
          ]
        },
        {
          "title": "Talep Edilmemiş İsimler için Taslak Sayfalar",
          "content": "Feragatnameler hala bir 'Claim profili' CTA ile hafif bir halka açık bir sayfa alırlar, bu yüzden sistem profiller aktif olarak ayarlanmıştır."
        },
        {
          "title": "Profil Ayarları (/account/profile)",
          "content": "/account / profil, görünürlüğü yönetebileceğiniz yerdir, ince, kimlik, markalaşma (logo, aksan rengi), sosyal bağlantılar ve ArbiterAliases'inizin listesi. Slugs benzersizdir - 409 ‘slugTaken’ olarak çatışma yüzeyi."
        },
        {
          "title": "Herkese Açık API'ler ve Akışlar",
          "content": "Her hakem halka açık API'leri (turnaments, stats) artı iCal ve RSS feeds, kulüp sitelerinde veya takvimlerde abone olmaya hazır.",
          "badges": [
            "iCal",
            "RSS"
          ]
        }
      ]
    },
    {
      "id": "danger-zone",
      "title": "Tehlike Bölgesi (Sıfırlama ve Silme)",
      "icon": "💣",
      "items": [
        {
          "title": "Kim Neyi Yapabilir?",
          "content": "Tamam ve Delete, /edit sayfasının dibinde oturup sadece OWNER'e görünür - FULL ile işbirlikçiler onları tetikleyemez. Her iki eylem de tam olarak horlamayı gerektirir; sunucu mutatingdan önce kaybolmaktadır.",
          "badges": [
            "OWNER-only",
            "Slug-confirm"
          ]
        },
        {
          "title": "Sıfırlama: Oyunları Kaldır",
          "content": "Tamam önce bir oto geri dönüş yazar, sonra işlemsel olarak tüm turları azaltır (çalışma eşlendirmesi, masa eşlendirmesi, dışlamalar, sonuç bildirimleri), yasak çiftleri, kayıtları, check-in'ler ve sihirli bağlantı noktaları. Oyuncular, takımlar, üyeler ve her yapılandırma masası tutulur. Durum SETUP'a geri dönüyor.",
          "badges": [
            "Reset",
            "Backup"
          ]
        },
        {
          "title": "Silme: Her Şeyi Sil",
          "content": "Delete turnuvayı tamamen ortadan kaldırır. Bir JSON yedeklemesini indirmeniz gerektiğini doğrulamadan önce - TurnuvaBackup turnuvayı asır ve aksi takdirde onunla cascade olacaktır. dialog, somut bir etki özeti gösterir (7 tur, 224 oyun, 64 oyuncu silinecektir).",
          "badges": [
            "Delete"
          ]
        },
        {
          "title": "Otomatik Yedek Kapalı Uyarısı",
          "content": "Auto-backup devre dışı bırakılırsa, Rev dialog bunu açıkça çağırır - devam edebilir, ancak seçim bilinçlidir."
        }
      ]
    },
    {
      "id": "stage-pipeline",
      "title": "Çok Aşamalı Turnuvalar: Aşama Dizisini Kurma",
      "icon": "🔗",
      "items": [
        {
          "title": "Aşama nedir?",
          "content": "Bir turnuva birbirini takip eden birkaç aşamadan oluşabilir; örneğin İsviçre elemelerinin ardından eleme finali. Tek bir genel seslendirmeyle tek bir turnuva olarak kalır; turlar, eşleşmeler ve sıralamalar kendi aşamalarının dışında kalıyor. Klasik turnuvalar etkilenmez: dahili olarak tam olarak bir aşamaya sahiptirler. Sekiz aşamaya kadar mümkündür.",
          "badges": [
            "1 tournament",
            "max. 8 stages"
          ]
        },
        {
          "title": "Sihirbazda aşama dizisini oluşturma",
          "content": "Sihirbazın yazma adımı 'Çok aşamalı' bir kart sunar. Daha sonra aşama oluşturucu belirir: her aşama için ad, sistem, tur sayısı ve sürükleyip bırakarak yeniden düzenlenebilen daraltılabilir bir yapılandırma bloğu içeren bir kart. Sonuncusu dışındaki her kart bir geçiş şeridi taşır; sonuncusu son sıralama olarak rozetlidir.",
          "badges": [
            "Wizard",
            "Drag and drop"
          ]
        },
        {
          "title": "Şablonlar",
          "content": "Üç şablon oluşturucuyu tek tıklamayla doldurur: 'Eleme + final' (İsviçre eleme, ardından eleme), 'Gruplar + eleme' (yönlendirmeli gruplar, grup liderleri elemeye ilerler) ve 'Yerleştirme turnuvası' (İsviçre, ardından her sırayı oynayan bir grup). Daha sonra her şey düzenlenebilir durumda kalır.",
          "badges": [
            "3 templates"
          ]
        },
        {
          "title": "Öneri asistanı",
          "content": "Beklenen oyuncu veya takım sayısını (isteğe bağlı olarak bütçe olarak mevcut turları) girin; asistan, eşleşen bölünmeleri önerir; 'x İsviçre turu, ardından ilk n ile eleme'. 'Uygula' öneriyi aşamalara dönüştürür; 'Reddet' onu iptal eder."
        },
        {
          "title": "Aşama başına sistemler",
          "content": "Her aşama için: İsviçre sistemi, lig usulü (isteğe bağlı 2–26 gruba bölünmüş, isteğe bağlı çift devreli), eleme, sıralama tablosu ve takım varyantları: takım İsviçre, takım lig usulü ve takım eleme. Kurallar: takım ve bireysel aşamalar doğrudan art arda gelemez, sıralama tablosu ilk aşama olamaz ve şimdilik yalnızca bireyseldir. WAM burada sunulmaz: bir WAM turnuvası, grup turları oynandıktan sonra elemeye dönüştürülerek eleme aşamasını alır (bkz. WAM turnuvaları).",
          "badges": [
            "Individual",
            "Team"
          ]
        },
        {
          "title": "Aşama başına geçiş kuralı",
          "content": "Sonuncusu dışındaki her aşama bir geçiş kuralına ihtiyaç duyar: kaç kişinin üst tura çıkacağı ('ilk K', en az 2, veya 'grup başına ilk K', grup başına en az 1) ve sonraki aşamada nasıl yerleştirileceği — 'sırayı koru', 'grupları çaprazla (yılan)', 'sabit seri başı haritası' veya 'kapanışta elle'. Gruplara bölünmüş bir aşama 'grup başına ilk K' kullanmalıdır. Eleme aşaması herhangi sayıda üst tura çıkanı kabul eder: en üst seri başları bir sonraki ikinin kuvvetine kadar bay alır. Yalnızca 'reddet ve bildir' olarak ayarlanmış sıralama tablosu ikinin kuvvetini gerektirir — beraberlik kuralı 'eşit olanların hepsi çıkar' olmadıkça.",
          "badges": [
            "Top K",
            "Seeding"
          ]
        },
        {
          "title": "1. tur oluşturulunca aşama dizisi kilitlenir",
          "content": "Turnuva kurulum aşamasındayken ve tur oluşturulmamışken aşamalar oluşturulabilir, yeniden sıralanabilir ve silinebilir; bundan sonra boru hattı kilitlenir. Bir aşamanın eşleştirme sistemi her durumda değişmez ve kalan son aşama silinemez. Oluşturucu sürekli olarak doğrulama yapar ve bunlara neden olan sorunları kartta işaretler.",
          "badges": [
            "Setup lock"
          ]
        }
      ]
    },
    {
      "id": "stage-transitions",
      "title": "Çok Aşamalı Turnuvalar: Geçişler & Son Sıralama",
      "icon": "🏁",
      "items": [
        {
          "title": "Aşama adımları",
          "content": "Eşleştirmeler sayfası, her aşamada bir step oyuncusunu, durumunu (beklemede, aktif, tamamlanmış), oynanan tur sayısını ve varsa bir playoff rozetini gösterir. Turlar yalnızca aktif aşamada oluşturulur; üretim kontrolleri diğer aşamaların sekmelerinde gizlidir."
        },
        {
          "title": "Üst aşamaya çıkanları onaylama",
          "content": "Bir aşama oynandıktan sonra, 'Aşamayı kapat → ilerlemeyi gözden geçir' görünür. Diyalog, sıralama çizgisini, elemeleri ve elenen yarışmacıları, kararlaştırılan eşitlik bozmaları ve bir sonraki aşamanın sıralamasını veya ilk tur eşleşmesini içeren tabloyu gösterir. Yalnızca 'İlerlemeyi onayla' işleminden sonra bir sonraki tur oluşturulabilir. Bu arada sıralamalar değişirse önizleme yeniden yüklenir ve yeniden onaylanması gerekir.",
          "badges": [
            "Preview",
            "Confirmation"
          ]
        },
        {
          "title": "Kesim çizgisinde eşitlik",
          "content": "Yapılandırılabilir üç politika: 'eşitlik bozma karar verir' (varsayılan - her eşitlik bozma da eşitse, elemeleri kendiniz seçersiniz), 'play-off' (bir play-off aşaması eklenir) ve 'berabere kalan tüm yarışmacılar ilerler' (kademe ikinin bir sonraki kuvvetine kadar baylarla doldurulur). Geri çekilen katılımcılar asla ilerlemezler; sonraki aktif katılımcılar yukarı çıkar ve diyalog bunu belirtir.",
          "badges": [
            "Tiebreak",
            "Playoff",
            "All advance"
          ]
        },
        {
          "title": "Baraj aşamaları",
          "content": "Tam olarak iki yarışmacı arasında bir play-off, eleme aşaması olarak oluşturulur ve bu nedenle, eğer berabere yapılırsa, yapılandırılmış eleme eşitlik bozma zincirine girer; üç veya daha fazla katılımcı tek bir turda oynar. Halihazırda belli olan elemeler hemen bir sonraki aşamaya alınır ve play-off kazananları daha sonra eklenir. Birden fazla grup aynı anda kendi sınırlarında eşitlenmişse yalnızca manuel seçim mümkündür; takım play-off'ları tam olarak iki takımla çalışır.",
          "badges": [
            "2 = knockout",
            "3+ = round-robin"
          ]
        },
        {
          "title": "Elle seçim, yeniden açma, denetim kaydı",
          "content": "Niteleyicileri iletişim kutusunda elle de ayarlayabilirsiniz; hesaplanan sıralamadan sapan bir seçim bir kez daha onaylanır ve adınızla birlikte kaydedilir. 'Aşamayı yeniden aç' kapanışı geri alır; onaylanan elemeler atılır ve bir sonraki aşama kadrosunu kaybeder. Bu yalnızca bir sonraki aşamanın (veya eklenen bir play-off'un) henüz turu olmadığında işe yarar. Her iki eylem de etkinlik günlüğünde 'aşama kapatıldı' / 'aşama yeniden açıldı' olarak görünür.",
          "badges": [
            "Audit",
            "Reopen"
          ]
        },
        {
          "title": "Sıralama turu",
          "content": "Yerleştirme tablosu yalnızca kazananı değil, her sırayı belirler: kaybedenler alt sıralar için oynamaya devam eder, turlar 'yerleştirme turu n' olarak etiketlenir ve bireysel maçlar '5.lik maçı' şeklinde görünür. Katılımcı sayısının ikinin kuvveti olması gerekir — oluşturucuda 'bay ile tamamla' ve 'reddet ve bildir' arasında seçim yaparsınız. Baylar en üst seribaşlarına verilir."
        },
        {
          "title": "Aşama görünümleri, final sıralaması ve dışa aktarmalar",
          "content": "Herkese açık turnuva sayfası, eşleştirmeler ve çapraz tablonun tümü bir aşama sekmesi şeridine sahiptir; eleme aşaması çapraz tablo yerine braketi gösterir. Son aşama tamamlandıktan sonra, 'Son sıralama' sekmesi her aşamayı birleştirir: kim daha önce elenen herkesin önünde daha fazla sıralamaya ulaşırsa. Excel dışa aktarımı, aşama başına bir sayfa artı genel bir sayfa yazar (turnuva devam ederken kısmi sıralama başlığıyla birlikte). TRF16, dosya başına yalnızca bir aşama taşıyabilir, bu nedenle turnuva genel bakışında, dışa aktarılabilir aşama başına bir TRF düğmesi gösterilir (yalnızca İsviçre ve round-robin aşamaları; eleme, yerleştirme veya playoff aşamaları yoktur). Bunun aksine, DWZ aktarımı tüm aşamalardaki turnuvanın tamamını kapsar.",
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
      "title": "Eleme Çeşitleri: Çift Eleme ve Baraj",
      "icon": "🌳",
      "items": [
        {
          "title": "Tek ve çift eleme",
          "content": "'Eleme Ayarları' altında grup formatını seçersiniz: tek veya çift eleme. Çift elemede, kazananlar grubundan bir kaybeden, kaybedenler grubuna düşer ve ancak ikinci yenilgiden sonra oyundan çıkar; Kazananlar turunun kaybedenleri, eşleşen kaybedenler turunun kazananlarıyla buluşur, dolayısıyla hemen rövanş yapılmaz. Takım eleme turnuvaları için çift eleme henüz mevcut değildir; ayar kaydedilebilir, ancak 1. turun oluşturulması reddedilir.",
          "badges": [
            "Single",
            "Double",
            "Team: single only"
          ]
        },
        {
          "title": "Büyük final modu",
          "content": "Yalnızca çift eleme: 'tek final (sıfırlama yok)' ile büyük finalin galibi, kaybedenler grubundan gelse bile turnuvayı kazanır. 'Adil çift final' ile, kaybedenler takımının oyuncusu ilk büyük finali kazanırsa tek bir sıfırlama oyunu planlanır - bu durumda her ikisi de tam olarak bir yenilgi alır. Berabere kalınan bir büyük finale her zaman manuel olarak karar verilmesi gerekir.",
          "badges": [
            "Single final",
            "Bracket reset"
          ]
        },
        {
          "title": "Berabere biten maçlar için baraj kuralı",
          "content": "Dört mod: 'manuel' (hakem kazananı seçer), 'yalnızca kıyamet', 'yıldırım playoff → kıyamet' ve 'FIDE zinciri: hızlı → yıldırım → kıyamet'. Hızlı ve yıldırım aşamalarının her biri iki oyundur, kıyamet bir oyundur. Kıyamet asimetriktir: Beyaz kazanmalı, beraberlik Siyahın kazanması olarak sayılır - bu yüzden zincir her zaman burada biter. Hızlı, yıldırım ve kıyamet (Beyaz/Siyah) için zaman kontrolleri birlikte yapılandırılmıştır.",
          "badges": [
            "MANUAL",
            "ARMAGEDDON",
            "BLITZ",
            "FIDE"
          ]
        },
        {
          "title": "Baraj turu nasıl oynanır?",
          "content": "Bir sonraki turu oluşturduğunuzda, sistem yalnızca berabere kalan maçlar için ayrı bir eşitlik bozma turu oluşturur; yalnızca etkilenen eşleşmeleri içerir ve kendi aşamasıyla (hızlı playoff, yıldırım playoff, kıyamet) etiketlenir. O turu oynayın, ardından bir sonraki turu tekrar oluşturun. Takımlar için, kıyamet sadece 1. masadayken tüm masalar hızlı ve yıldırımla tekrar oynanır ve beraberlik oranları konuk takıma gider."
        },
        {
          "title": "Berabere biten maçların elle sonuçlandırılması",
          "content": "'Manuel' modda veya zincir bittiğinde sistem en az bir maçın berabere sonuçlandığını bildirir. 'Beraberlik eleme maçlarını çözümle' iletişim kutusu, maç başına bir kazanan seçmenize ve bir sonraki turu oradan oluşturmanıza olanak tanır. Karar denetlenir ve tekrar seçilerek üzerine yazılabilir."
        },
        {
          "title": "1. turdan sonra ne kilitlenir?",
          "content": "1. tur eşleştirildiğinde, grup formatı, maç başına oyunlar ve sıralama yöntemi kilitlenir (HTTP 409); eşitlik bozma politikası ve zaman kontrolleri düzenlenebilir kalır. Sürükle ve bırak manuel seri başı sıralaması düzenleyicisi yalnızca 'manuel' seri başı sıralaması yöntemiyle ve ilk turdan önce bireysel eleme turnuvaları için kullanılabilir. Çok aşamalı bir boru hattının içindeki bir eleme aşaması, elemelerini geçişten seri başları, dolayısıyla turnuvanın sıralama yöntemi burada geçerli değildir.",
          "badges": [
            "Lock",
            "409"
          ]
        },
        {
          "title": "Görünümler ve tur etiketleri",
          "content": "Eşleştirmeler sayfasında eleme tablosu ağacı ile tur listesi arasında geçiş yapabilirsiniz; çift elemede kazananlar tablosu, kaybedenler tablosu ve büyük final ayrı ayrı gösterilir. Herkese açık tablo /public/tournaments/<slug>/bracket adresindedir. Tur etiketleri otomatik türetilir: final, yarı final, çeyrek final, aksi halde 'son 16/32/…', ayrıca 'kaybedenler T n', 'büyük final', 'büyük final (sıfırlama)' ve '3.lük maçı'."
        }
      ]
    },
    {
      "id": "dwz-reports",
      "title": "DWZ: Liste, Önizleme ve Rapor Dosyası",
      "icon": "🧾",
      "items": [
        {
          "title": "DWZ listesinin nereden geldiği",
          "content": "DWZ listesi yüklenmez, Alman federasyonunun kuvvet puanı portalının REST arayüzü üzerinden otomatik olarak senkronize edilir. /rating-lists'te DWZ listesi geçerlilik süresi, oyuncu sayısı ve içe aktarma tarihiyle birlikte görünür; buradaki yükleme ve yeniden senkronizasyon düğmeleri yalnızca FIDE listeleri için geçerlidir.",
          "badges": [
            "REST",
            "Sync-only"
          ]
        },
        {
          "title": "Günlük senkronizasyon",
          "content": "DWZ senkronizasyonu her gün saat 03:00'te ve mevcut listenin yedi günden eski olması durumunda sunucu başlangıcında çalışır. Kuvvet puanı portalının verileri son içe aktarmadan bu yana değişmediyse içe aktarma atlanır; 'güncellenmemiş' görünen bir liste genellikle bozuk değil doğrudur. Zorunlu yeniden içe aktarma yalnızca yönetici işi tetikleyicisi aracılığıyla yapılabilir. Her çalıştırma bir iş girişi üretir; DWZ ve FIDE içe aktarmaları birbirini kilitler, böylece sunucu hiçbir zaman iki büyük içe aktarmayı aynı anda taşımaz.",
          "badges": [
            "Daily 03:00",
            "Skip-if-unchanged"
          ]
        },
        {
          "title": "Turnuva içinde DWZ önizlemesi",
          "content": "'DWZ ön izleme' sütunu, Alman kuvvet puanı yönetmeliklerine uygun olarak her turdan sonra yeni DWZ'yi tahmin etmektedir (gençlik ivmesinin 20'nin altında olduğu ve negatif puanda DWZ 1300'ün altında fren yaptığı gelişim katsayısı). Kayıplar ve baylar göz ardı edilir. Derecelendirilmemiş oyuncular, yalnızca derecelendirilmiş rakiplere karşı en az beş oyun sonrasında ilk DWZ'yi alırlar. Temel, turnuva başlangıcında dondurulan reytingdir. Ön izleme açıkça resmi değildir; federasyonun kendi değerlendirmesi yetkilidir.",
          "badges": [
            "Unofficial",
            "First DWZ after 5 games"
          ]
        },
        {
          "title": "DWZ endeksi önemlidir",
          "content": "Bir DWZ, 'kuvvet puanı - indeks' olarak görüntülenir (örn. 1900 - 65). Endeks, bir kuvvet puanının ne kadar ileri gidebileceğini sınırlar ve otomatik olarak DWZ listesinden gelir. Endeksi olmayan, elle girilen bir oyuncu için önizleme, çok sıkı başlangıç ​​sınırı yerine yerleşik oyunculara yönelik sınırı kullanır. DWZ'nin 0 olması 'ulusal kuvvet puanının olmadığı' anlamına gelir; DWZ'si olmayan federasyon üyeleri listede bu şekilde görünür."
        },
        {
          "title": "DWZ rapor dosyasının oluşturulması",
          "content": "Turnuva genel bakışındaki 'DWZ'yi Dışa Aktar' seçeneği, her turnuva türü için kuvvet puanı portalı için XML dosyasını (şema DSB_DWZ_TournamentReport 2.5) oluşturur. Yalnızca tamamlanan turlar dahildir; Eleme eşitlik bozma turları (hızlı, yıldırım, kıyamet) hariçtir, ancak play-off aşamaları dahildir. Takım etkinlikleri bireysel oyunlar olarak masa bazında raporlanır. Turnuva tanımlayıcısı, düzeltmelerin eşleştirilebilmesi için tekrarlanan dışa aktarımlarda sabit kalır.",
          "badges": [
            "Schema 2.5",
            "Rating portal"
          ]
        },
        {
          "title": "Dışa aktarmanın gereksinimleri",
          "content": "Zorunlu veriler eksikse, dışarı aktarma, kullanılamaz bir dosya oluşturmak yerine somut bir kusur listesiyle iptal edilir: mekan, zaman kontrolü, başlangıç tarihi, geçerli bir tur sayısı, en az iki katılımcı, en az bir puanlanabilir oyun, artı bir doğum yılı ve her oyuncu için benzersiz bir başlangıç sırası. Mesaj, ilgili oyuncuların adlarını verir; verileri doldurun ve tekrar dışa aktarın.",
          "badges": [
            "Pre-flight check"
          ]
        },
        {
          "title": "Herkese açık federasyon oyuncu araması",
          "content": "DWZ listesinde arama yapmak, giriş yapmadan da çalışır (kendi kendine kayıt, oyuncu arama): en az iki karakter, IP başına dakikada 30 istekle sınırlıdır. Bir federasyon oyuncusunun kulüp başına bir kaydı vardır; aktif olan yetkilidir ve gösterilen kulübü belirler."
        }
      ]
    },
    {
      "id": "wizard-and-expert",
      "title": "Sihirbaz & Uzman Modu",
      "icon": "🧭",
      "items": [
        {
          "title": "Rehberli sihirbaz",
          "content": "Yeni turnuvalar /turnuvalar/yeni adresinde beş adımda oluşturulur: tür, temel bilgiler, & turlarının formatı, puanlama & kuvvet puanı, inceleme & oluşturma. Yazma adımında 'Çok aşamalı' kartını seçmek, aşama işlem hattı adımını ekler. İnceleme adımı tam olarak neyin kaydedileceğini gösterir.",
          "badges": [
            "5 steps"
          ]
        },
        {
          "title": "Tur sayısı önerisi",
          "content": "Beklenen oyuncu sayısını girin ve sihirbaz bir tur sayımı önerir (örneğin, 8 oyuncuya kadar 5 tur, 32'ye kadar 7, 64'e kadar 9 tur). Şekil tavsiye niteliğindedir ve saklanmaz. Round-robin ve eleme turnuvaları için tur sayısı zaten oyuncu listesinden elde edilir."
        },
        {
          "title": "Uzman modu",
          "content": "'Uzman moduna geç', /tournaments/new/expert sayfasını turnuva ayarlarıyla aynı formla açar — tüm sekmeler tek ekranda, adım adım yönlendirme olmadan. Aynı yol üzerinden kaydeder, dolayısıyla sonuç birebir aynıdır.",
          "badges": [
            "All tabs"
          ]
        }
      ]
    },
    {
      "id": "live-broadcast",
      "title": "Canlı Oyun Yayını",
      "icon": "🎥",
      "items": [
        {
          "title": "Üç kaynak türü",
          "content": "'Yayın' sekmesi canlı bir kaynak kurduğunuz yerdir: 'PGN URL' (DGT LiveChess, LiveChess Cloud veya Lichess yayınları tarafından yayınlanan sürekli güncellenen bir PGN dosyası), 'PGN yükleme' (2 MB'a kadar bir dosya; yeniden yükleme önceki oyunların yerini alır) veya 'DGT LiveChess' ('test bağlantısı' düğmesiyle mekan ağındaki LiveChess sunucusuna doğrudan bağlantı). Yoklama aralığı yapılandırılabilir.",
          "badges": [
            "PGN URL",
            "PGN upload",
            "DGT"
          ]
        },
        {
          "title": "Bulut kurulumları için aktarıcı",
          "content": "OpenPairing bulutta çalışıyorsa mekan ağına erişemez. Bu durumda, LiveChess adresi, besleme URL'si ve kaynak oluşturulduğunda gösterilen jetonla birlikte turnuva dizüstü bilgisayarında paketlenmiş geçiş komut dosyasını (scripts/broadcast-relay.ts) çalıştırın; oyunları dışarıya doğru iter.",
          "badges": [
            "Relay",
            "Token"
          ]
        },
        {
          "title": "Oyunları eşlendirmelerle eşleştirme",
          "content": "Oyunlar şu sırayla eşleştirmelerle eşleştirilir: manuel eşleme, ardından PGN'den kart numarası (yapılandırılabilir kart numarası dengelemesi ile) ve son olarak ad eşleştirme. Belirsiz kalırsa oyun eşsiz olarak işaretlenir ve hiçbir zaman tahmin edilmez; bunu iletişim kutusunda kendiniz atarsınız.",
          "badges": [
            "Offset",
            "Manual"
          ]
        },
        {
          "title": "Yayından elde edilen sonuçlar",
          "content": "İsteğe bağlı olarak yayın, sonuçları önerebilir. Öneriler, oyuncuların gönderimleriyle aynı kuyruğa girer ve hiçbir zaman otomatik olarak uygulanmaz; onay sizde kalır.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Herkese açık oyunlar sayfası",
          "content": "Seyirciler /public/tournaments/<slug>/games adresindeki masaları izliyor: diyagram, saatler, sonuçlar ve hamleler arasında geçiş yapmak için bir oyun görüntüleyici; canlı oyunlar önce sıralanır ve sayfa kendini yeniler. Bir turun veya tüm turnuvanın PGN'si indirilebilir. Satranç960 oyunları doğru şekilde ayrıştırılıyor.",
          "badges": [
            "PGN download"
          ]
        }
      ]
    },
    {
      "id": "media-and-description",
      "title": "Görseller, Fotoğraflar & Turnuva Metni",
      "icon": "🖼️",
      "items": [
        {
          "title": "Banner ve fotoğraf galerisi",
          "content": "'Medya' sekmesi, genel turnuva sayfasının üst kısmına bir banner ve 20'ye kadar galeri fotoğrafı (her biri 5 MB, JPEG/PNG/WebP; bunlar sunucu tarafında yeniden boyutlandırılır ve WebP olarak saklanır) yükleyeceğiniz yerdir. Sürükleyerek yeniden sıralayın; altyazılar isteğe bağlıdır.",
          "badges": [
            "max. 20 photos",
            "5 MB"
          ]
        },
        {
          "title": "Oyuncu fotoğraflarını onaylama",
          "content": "Oyuncular portal aracılığıyla kendi fotoğraflarıyla katkıda bulunabilirler. Yalnızca sizin onayınızdan sonra 'onay bekleniyor' altında görünürler; yalnızca onaylanmış galeri görselleri halka açıktır. Altyazılar HTML sunucusu tarafından çıkarılmıştır.",
          "badges": [
            "Moderation"
          ]
        },
        {
          "title": "Turnuva açıklaması",
          "content": "'Açıklama' sekmesi, genel sayfada gösterilen serbest biçimli turnuva metni için zengin metin düzenleyicisini (başlıklar, listeler, alıntılar, bağlantılar, tablolar) içerir. Metin hem Almanca hem de İngilizce olarak saklanabilir."
        },
        {
          "title": "Mevcut bir duyuruyu içe aktarma",
          "content": "Yeniden yazmak yerine mevcut bir duyuruyu.docx,.odt,.pdf veya.rtf (maks. 10 MB) olarak yükleyin. Metin dönüştürülür ve düzenleyicide düzenlenebilir durumda kalır; görüntüler taşınmıyor. Kaydetmeden önce kontrol edin; içe aktarma işlemi geçerli metnin yerini alır.",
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
      "title": "Etkinlik Günlüğü ve Sonuç İtirazları",
      "icon": "📜",
      "items": [
        {
          "title": "Turnuva geçmişi",
          "content": "'Etkinlik' sekmesi, eşleştirme oluşturulmasından sonuç düzeltmelerine ve bir aşamanın kapatılmasına kadar turnuvadaki her değişikliği kaydeder. Önem derecesine (bilgi, bildirim, kritik), aktöre (hakem, sistem, portaldaki oyuncu), varlığa ve zaman aralığına göre filtreleyin; her giriş bir öncesi/sonrası karşılaştırmasına doğru genişler. Sahibi, günlüğü CSV olarak dışa aktarabilir.",
          "badges": [
            "Filters",
            "Diff",
            "CSV"
          ]
        },
        {
          "title": "Herkese açık geçmiş",
          "content": "Etkinliklerin bir alt kümesi ayrıca /public/tournaments/<slug>/activity adresinde de görünür. Kişisel alanlar (e-posta, telefon, doğum tarihi, adres, üyelik ve FIDE numaraları) kaldırılır ve dahili etkinlikler tamamen gizli kalır.",
          "badges": [
            "Redacted"
          ]
        },
        {
          "title": "Sonuç itirazları",
          "content": "Bir oyuncu onaylanmış bir sonuca itiraz ettiğinde bir anlaşmazlık yaratılır. /tournaments/<id>/disputes her vakayı tur, oyuncular, talep edilen sonuç, sebep ve durum (beklemede, çözüldü, reddedildi) ile birlikte listeler. Sayfa şu anda sekme şeridinden bağlanmıyor ve adresi aracılığıyla açılıyor. Bir anlaşmazlığın çözülmesi, düzeltilmiş bir sonuç doğurabilir; bu, eşleştirmeye, kurul sonucuna ve tur puanına geri yazılır ve denetlenir.",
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
      "title": "Yedekler, Geri Yükleme ve İçe Aktarma",
      "icon": "💾",
      "items": [
        {
          "title": "Otomatik geri yükleme noktaları",
          "content": "Riskli işlemler öncesinde sistem kendi kendine yedekleme yapar. Tetikleyici şu şekilde listelenir: eşleştirme oluşturma, eşleştirme yeniden oluşturuldu, eşleştirme düzenlendi, sonuç geçersiz kılındı, tur silme, toplu oynatıcı içe aktarma, tür dönüştürme, geri yüklemeden önce - artı kendi oluşturduğunuz puanlar için 'manuel'.",
          "badges": [
            "Auto",
            "Manual"
          ]
        },
        {
          "title": "Geri yükleme ve indirme",
          "content": "'Yedeklemeler' sekmesinde her nokta indirilebilir, silinebilir veya geri yüklenebilir. Geri yükleme, mevcut tüm turnuva verilerini yedekleme verileriyle değiştirir; iletişim kutusu bunun geri alınamayacağını belirtir ve ilk önce otomatik olarak 'geri yüklemeden önce' noktası alınır."
        },
        {
          "title": "Yedek dosyadan turnuva oluşturma",
          "content": "Turnuva listesi 'Yedeği içe aktar' seçeneğini sunar: JSON yedekleme dosyası yeni bir turnuva haline gelir; bir turnuvayı başka bir kurulumdan devralmak veya arşivlenmiş bir etkinliği yeniden okunabilir hale getirmek için kullanışlıdır.",
          "badges": [
            "JSON"
          ]
        },
        {
          "title": "TRF URL'sinden içe aktarma",
          "content": "'URL'den içe aktar', bir FIDE TRF dosyasını doğrudan genel bir adresten (örneğin, Lichess Swiss TRF dışa aktarımı veya SwissChess, JaVaFo veya bbpPairings tarafından üretilen bir bağlantı) getirir ve oyuncular, turlar ve sonuçlarla yeni bir turnuva oluşturur. Yalnızca TRF dosyaları kabul edilir; dahili adresler engellenir ve boyut ve süre sınırlandırılır.",
          "badges": [
            "TRF",
            "URL"
          ]
        }
      ]
    },
    {
      "id": "chess960",
      "title": "Satranç960 (Fischer Rastgele)",
      "icon": "♟️",
      "items": [
        {
          "title": "Etkinleştirme ve modu seçme",
          "content": "'Chess960 (Fischer Random)' anahtarı her oyunun berabere bir pozisyondan başlamasını sağlar; eşleştirme, renkler ve kuvvet puanı değişmez. Pozisyon modu, yeni bir pozisyonun ne sıklıkta çekileceğini belirler: tüm turnuva için bir pozisyon, tur başına bir pozisyon (normal seçim) veya oyun/masa başına bir pozisyon.",
          "badges": [
            "Tournament",
            "Round",
            "Game"
          ]
        },
        {
          "title": "Pozisyon numaraları",
          "content": "Pozisyonlar 0'dan 959'a kadar Scharnagl sayılarıyla tanımlanır; 518 sayısı klasik başlangıç ​​pozisyonudur. 'Tüm turnuva için tek pozisyon' modu için sabit bir numara sabitleyebilirsiniz; 1. tur oluşturulduğunda alanı boş bırakmak rastgele çekiliş yapar."
        },
        {
          "title": "Değiştirme ve yeniden çekme",
          "content": "'Pozisyonu değiştir', bir tur veya tek bir oyun için başka bir sayı belirlemenize, geçerli bir Satranç960 FEN girmenize, yeniden çekiliş yapmanıza veya bir turun her oyununda yeniden çekiliş yapmanıza olanak tanır; FEN, tahtalar ve ekranlar için kopyalanabilir. Chess960 anahtarının kendisi, 1. tur eşleştirildiğinde kilitlenir; tur başına konumlar değiştirilebilir kalır.",
          "badges": [
            "FEN",
            "Redraw"
          ]
        }
      ]
    },
    {
      "id": "arbiter-tools",
      "title": "Turnuva Günü için Daha Fazla Araç",
      "icon": "🧰",
      "items": [
        {
          "title": "Diğer hakemlerin turnuvalarını okumak",
          "content": "Bir hakem olarak platformdaki her turnuvayı okuyabilirsiniz - genel bakış, oyuncular, takımlar, eşleşmeler, sıralamalar, raporlar ve ayarların yanı sıra TRF, DWZ ve Excel veri aktarımlarını salt görüntülenebilir bir yüzey olarak okuyabilirsiniz. Kişisel veya hassas verilerin bulunduğu alanlar gizli kalır: etkinlik günlüğü, ortak çalışan listesi, yedeklemeler, kayıtlar, check-in'ler, medya ve anlaşmazlıklar. Sahiplik veya işbirliği gerektiren hiçbir şeyi değiştiremezsiniz.",
          "badges": [
            "Read-only"
          ]
        },
        {
          "title": "Check-in paneli ve QR",
          "content": "Giriş etkinleştirildiğinde, kontrol paneli giriş yapmış, bekleyen ve toplam oyuncuları sayar ve giriş başına yöntemi gösterir. 'QR kodunu tara', oyuncuları kamera aracılığıyla kontrol eder (kodlar sunucu tarafında imzalanır ve doğrulanır). 'Devamsızları aktif değil olarak işaretle' seçeneği, check-in yapmayan her oyuncuyu tek seferde pasif olarak işaretler, böylece eşleştirilmezler.",
          "badges": [
            "QR",
            "Absentees"
          ]
        },
        {
          "title": "Eşlendirme öncesi kontrol listesi",
          "content": "Eşleştirmeler sayfasında 'Kontrol Listesi', skoru, tüm turlardaki renk geçmişini, skorları da dahil olmak üzere önceki rakipleri ve kayan durumu (yukarı veya aşağı kayan) içeren oyuncu başına bir genel bakış açar. Bu, bir eşleştirme yayınlanmadan önce yapılan klasik kontroldür.",
          "badges": [
            "Colours",
            "Floats"
          ]
        },
        {
          "title": "Programı otomatik doldurma",
          "content": "'Zamanlama' sekmesinde, 'Otomatik Doldurma' her turun tarihini başlangıç tarihinden, başlangıç saatinden ve aralıktan (günlük, 2 günde bir, haftalık veya ücretsiz sayıda saat) türetir. Daha sonra bireysel tarihlerin üzerine yazılabilir; 'Temizle' her şeyi sıfırlar."
        },
        {
          "title": "Oyuncuları kardeş turnuvaya taşımak",
          "content": "Birisi yanlış bölüme kaydolursa, 'Taşı' onu aynı etkinliğin başka bir turnuvasına aktarır. Bu yalnızca her iki turnuva da bir tura başlamadığında işe yarar; başlangıç ​​sıralaması, masa ataması ve donmuş başlangıç ​​derecesi varış noktasında yeniden hesaplanır ve hareket denetlenir.",
          "badges": [
            "before round 1",
            "same event"
          ]
        }
      ]
    },
    {
      "id": "pre-round-one-and-ux",
      "title": "1. Tur Öncesi Kontroller ve UX Yardımcıları",
      "icon": "⚠️",
      "items": [
        {
          "title": "1. Turdan Önce Sıralama Uyarısı",
          "content": "Turdan önce 1 eşleştirilir, sistem katılımcıların Puan (ve takımlar için, yönetim siparişi doğru olup olmadığını kontrol eder). Değilse, bir uyarı etkilenen oyuncuları veya masaları listeler - ve bir audible tost da yangınlar, bu yüzden cue, diyalog kaçırılırsa kaybolmaz. Yine de eşlendirebilir ya da ilk önce türünü düzeltebilirsiniz.",
          "badges": [
            "Pre-R1",
            "Toast"
          ]
        },
        {
          "title": "Ayarlarda Satır İçi Yardım",
          "content": "Eşitlik bozma kriterleri, kategoriler ve ödüller için yapılandırma ekranları her terimin kısa sıralı açıklamalar taşır. Nadiren kullanılan seçenekler artık manuele geri dönmeleri gerektirmez.",
          "badges": [
            "Tooltips"
          ]
        },
        {
          "title": "İki Ondalıklı Eşitlik Bozma Değerleri",
          "content": "Ayaklanma değerleri sürekli olarak iki delikle yapılır (örneğin 12.50). Bu, puanlarla karışıklıktan kaçınır ve DSB tarzı rapor çıktısını karşılaştırır."
        },
        {
          "title": "Yalnızca Davetle Kayıt",
          "content": "Turnuva kurulumunda, sadece davetli olarak etkinliği bayraklayabilirsiniz. Sistem gizli bir kayıt token üretir; kayıt sayfası sadece token URL aracılığıyla erişilebilir. Turnuva halka açık olarak görünür kalır, ancak katılım kontrol edilir.",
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
      "title": "Yönetim Paneline Genel Bakış",
      "icon": "🛡️",
      "items": [
        {
          "title": "/admin üzerinden erişim",
          "content": "ADMIN veya SSS ADMIN rolü ile kullanıcılar, üç sekme ile özel bir bölüm alır: Jobs, System ve Kullanıcılar. ARBITER, PLAYER ve İNCELE rolleri girilemez ve /tournaments (veya / PLAYER için).",
          "badges": [
            "ADMIN",
            "SUPER_ADMIN"
          ]
        },
        {
          "title": "Roller ve İzinler",
          "content": "En düşükten en yükseğe beş rol: VIEWER (ileride hakemlerin verebileceği salt okunur bir rol için ayrılmıştır; bu sürümde atanamaz). PLAYER (kendi oyuncu verileri + okuma erişimi; çocuklar veya öğrenciler adına birden fazla bağlantılı oyuncu kaydı tutabilir). ARBITER (kendi turnuvaları + kabul edilmiş ortak çalışmalar). ADMIN (tüm turnuvalar/etkinlikler/reyting listeleri, yönetici kademesi dışındaki roller için kullanıcı yönetimi). SUPER_ADMIN (yukarıdakilerin tümü, ayrıca başkalarını yönetici kademesine yükseltme, /api/admin/system erişimi ve backup-purge gibi yıkıcı işler). ADMIN veya SUPER_ADMIN rolünü yalnızca mevcut bir SUPER_ADMIN verebilir.",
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
      "title": "Kimliğe Bürünme",
      "icon": "🎭",
      "items": [
        {
          "title": "Başka Bir Kullanıcı Olarak Giriş",
          "content": "Kullanıcılar sekmesinden, bir ADMIN başka bir kullanıcıdan sorumlu olabilir - destek için kullanışlı ve rapor edilen sorunlar için. Orijinal yönetici arka planda bağlanır.",
          "badges": [
            "Support"
          ]
        },
        {
          "title": "Banner ve Güvenlik",
          "content": "Yetkinlik aktif olsa da, her sayfa, taklit edilen kullanıcının adı ve orijinal adminin adı ile bir pankart gösterir. Bayrak normal belge akışında oturur (konağır değil), bu yüzden navbar ile çakışmaz."
        },
        {
          "title": "Kimliğe Bürünmeyi Sonlandırma",
          "content": "POST /api/auth/end-immanasyon seansı sona erdirir ve orijinal hesabı geri döndürür. Anonim çağrıcılar 401 alırlar, aktif bir taklit olmadan özgün çağrıcılar 400 alır - izleme için temiz durum kodları.",
          "badges": [
            "401 vs 400"
          ]
        }
      ]
    },
    {
      "id": "admin-users",
      "title": "Kullanıcı Yönetimi",
      "icon": "👤",
      "items": [
        {
          "title": "Kullanıcıları Listeleme ve Oluşturma",
          "content": "Kullanıcılar sekmesi her hesabı e-posta, rol ve yaratım tarihi ile listeler. 'Yeni' hükümleri geçici bir şifre ile bir kullanıcı oluşturun - bu şifre bir kez gösterilir."
        },
        {
          "title": "Rol Değiştirme",
          "content": "Bir tıklama kullanıcının rolünü değiştirir. Bottrap sistemi yöneticisi yanlışlıkla demotion karşı korunuyor - ARBITER veya PLAYER'e indirgenemez.",
          "badges": [
            "Bootstrap protection"
          ]
        },
        {
          "title": "Şifre Sıfırlama",
          "content": "'Reset password', kullanıcı için yeni bir geçici şifre oluşturur. Kullanıcının bir sonraki girişte değiştirmesi gerekmektedir."
        },
        {
          "title": "Kullanıcı Silme",
          "content": "Bir kullanıcıyı şema başına turnuvaları aracılığıyla silme; kasıtlı olarak yapılmalıdır."
        }
      ]
    },
    {
      "id": "admin-jobs",
      "title": "İşler ve Elle Tetikleme",
      "icon": "⚙️",
      "items": [
        {
          "title": "İşleri Çalıştırma",
          "content": "Jobs sekmesinden üç arka plan işini manuel olarak izleyebilirsiniz: DWZ senkronizasyonu (toplayıcı liste), DB yedekleme (PostgreSQL dökümü), ve yedek purge (eski yedeklemeler için eski yedekler). Her başlangıç bir işRun sırasını kaydeder.",
          "badges": [
            "DWZ",
            "DB Backup",
            "Purge"
          ]
        },
        {
          "title": "Canlı Çıktı (SSE)",
          "content": "Bir iş çıktı akışlarını Server-Sent Events aracılığıyla tarayıcıya taşırken. İlerlemeyi, hataları ve son durumu yeniden yüklemeden görüyorsunuz."
        },
        {
          "title": "İş Geçmişi",
          "content": "İşRuns başlangıç / bitiş zamanları, süresi, çıkış durumu ve bir çıkış parçaları ile devam ediyor. Tarihi doğrulamak için kullanın, e.g., geçen geceki yedekleme cron aslında başarılı oldu."
        },
        {
          "title": "DWZ Zorla Yeniden Eşitleme",
          "content": "El DWZ, heuristics'ı görmezden gelmeye ve DSB listesini tamamen yeniden yayınlamayı tetikledi. Bir liste değişikliğinden sonra sabit veriler içilir.",
          "badges": [
            "Force resync"
          ]
        }
      ]
    },
    {
      "id": "admin-system",
      "title": "Sistem Durumu",
      "icon": "📈",
      "items": [
        {
          "title": "Veritabanı ve Migrasyonlar",
          "content": "Sistem sekmesi, DB bağlantısını kanıtlıyor ve en son uygulanan Prisma göçü gösteriyor. Tüm çalışan pods / canlıların aynı şemada olduğunu doğrulamaya yardımcı olun."
        },
        {
          "title": "Cron Durumu",
          "content": "Her yerleşik cron için (DWZ senkronizasyonu, yedekleme, yedekleme purge, günlük özet) son başarılı koşunun zamanı gösteriliyor. Kayıp bir giriş, işin koşmadığı veya devre dışı olmadığı anlamına gelir."
        },
        {
          "title": "Ortam Değişkenleri",
          "content": "Eleştirel env değişkenleri (DATABASE URL, NEXTAUTH URL, SMTP *, ADMIN NOTIFICATION EMAIL, vs.) onların varlık durumu ile listelenir - değerler gösterilir, sadece 'set' / 'missing'. Gizli sırlar olmadan yapılandırma boşluklarını fark edeceksiniz.",
          "badges": [
            "Masked"
          ]
        },
        {
          "title": "Çalışma Zamanı Bilgisi",
          "content": "Node version, sunucu zamanı ve konteynerin Node heap cap (1536 MB) gösteriliyor. Kapak kasıtlıdır: OOM-killer süreci sona erdirmeden önce yüzeysel durumlar."
        }
      ]
    },
    {
      "id": "admin-notifications",
      "title": "Hata Bildirimleri",
      "icon": "📧",
      "items": [
        {
          "title": "Alıcı",
          "content": "ADMIN NOTIFICATION EMAIL'da yapılandırılan her kim e-incident e-postaları alır. Eğer başlangıçta, uyarılar sessiz bir şekilde düşüyorsa - onu ayarlayın."
        },
        {
          "title": "Uyarıyı Ne Tetikler?",
          "content": "Uyarılar ateş: HTTP 5xx yanıtları, 4xx kodları (403/409/413), başarısız içe aktarmalar ( listeler, TRF), başarısız yedeklemeler, yaramaz istisnalar ve OOM abortlar.",
          "badges": [
            "5xx",
            "Import",
            "Backup",
            "OOM"
          ]
        },
        {
          "title": "Tekilleştirme",
          "content": "Identical hataları, kayaç bir pencere üzerinde kömürleşmiştir (fingerprint + kategori) bu yüzden 5xx fırtına yüzlerce e-posta üretmiyor. Pencere uzunluğu ADMIN NOTIFICATION DEDUP MINUTES aracılığıyla yapılandırılabilir."
        },
        {
          "title": "OOM İzleyici (Sidecar)",
          "content": "Ayrı bir Docker konteyner, uygulama işlemi artık işlevsel olmasa bile, OOM/abort desenleri ve e-postaları için uygulama konteynerini izliyor. Zor kazalarda bilgilendirilirsiniz.",
          "badges": [
            "Docker",
            "Sidecar"
          ]
        },
        {
          "title": "Günlük Özet",
          "content": "Seçmeli olarak bir cron, son 24 h'ten gelen her uyarının günlük bir sindirilmesini gönderir - bu da baskı yoluyla bastırılır. Radar altında uçan şeyleri bulmak için kullanışlı.",
          "badges": [
            "Daily summary"
          ]
        }
      ]
    },
    {
      "id": "admin-directories",
      "title": "Dizinler, Sıralamalar & Denetim Günlüğü",
      "icon": "🗂️",
      "items": [
        {
          "title": "Diğer yönetici sekmeleri",
          "content": "İşler, Sistem ve Kullanıcıların yanı sıra 'Kulüpler' sekmesi ve yalnızca SUPER_ADMIN için 'Denetim günlüğü' bulunmaktadır. Denetim günlüğü, kullanıcı olaylarını (oluşturulan, güncellenen, rol değiştirilen, silinen, kimliğe bürünülen, parola sıfırlanan) ve sistem ayarlarındaki değişiklikleri zaman damgası, aktör ve etkilenen hesapla birlikte sayfa başına 50 girişle listeler.",
          "badges": [
            "Clubs",
            "Audit log"
          ]
        },
        {
          "title": "Kulüp dizinini ve sıralamalarını yeniden oluşturmak",
          "content": "Genel kulüp dizini ve oyuncu sıralamaları, kuvvet puanı listelerinden türetilir ve her başarılı DWZ veya FIDE içe aktarımından sonra yeniden oluşturulur (iş türleri 'kulüp dizini yeniden oluşturma' ve 'sıralamanın yeniden oluşturulması'). Başarısız bir yeniden oluşturma, içe aktarmanın kendisini geçerli bırakır; yeniden oluşturma işlemi elle de tetiklenebilir ve eksik olan her şey sunucu başlangıcında yakalanır.",
          "badges": [
            "After import",
            "Manual"
          ]
        },
        {
          "title": "Kulüp koordinatları",
          "content": "'Kulüpler' sekmesi, kulüp haritasının koordinatlarının tutulduğu yerdir; paketlenmiş bir yer dizini eksik konumları otomatik olarak doldurur. Artık herhangi bir listede görünmeyen kulüpler silinmek yerine sıfırlanır, böylece bir kez girilen koordinatlar korunur.",
          "badges": [
            "Map"
          ]
        }
      ]
    },
    {
      "id": "admin-rating-lists",
      "title": "Kuvvet Puanı Listesi İçe Aktarma (İdempotent)",
      "icon": "🔁",
      "items": [
        {
          "title": "Kısmi Hatada Kaldığı Yerden Devam",
          "content": "Bir kuvvet puanı listesi içe aktarımı (e.g. network hiccup) aracılığıyla gerçekleşirse, bir sonraki iş, baştan başlamak yerine bıraktığı yerden devam eder. Kısmi eşsiz indeksler ( DWZ için pkz, FIDE için fideId) veDuplicates atlar."
        },
        {
          "title": "Atomik Değişim",
          "content": "Bir liste yeniden inşa etmek ilk önce eski masayı silmiyor - içe aktarma boyunca arama kullanılabilir. Sadece sonunda sistem atomik olarak yeni listeye takas eder, bu yüzden boş arama penceresi yoktur.",
          "badges": [
            "No-downtime"
          ]
        },
        {
          "title": "Kısmi Veriler Gizli",
          "content": "Henüz tamamlanmamış olan bir içe aktarma, halka açık aramada maruz değildir. Oyuncular hiçbir zaman bir 'yarı yüklenmiş' listesi orta-import görmüyorlar."
        }
      ]
    }
  ],
  "developerSection": [
    {
      "id": "mcp",
      "title": "Yapay zekâ asistanları (MCP)",
      "icon": "🔌",
      "items": [
        {
          "title": "MCP sunucusunun sundukları",
          "content": "OpenPairing, /api/mcp adresinde (Streamable HTTP) bir Model Context Protocol sunucusu çalıştırır; böylece Claude gibi yapay zekâ asistanları satranç verilerine doğrudan erişebilir. Herkese açık araçlar için hesap gerekmez: sıralamaları, eşleştirmeleri, çapraz tabloları, eleme ağaçları, programları ve PGN formatındaki oyunlarıyla yayımlanmış turnuvalar, DWZ/FIDE oyuncu arama ve rating geçmişi, kulüpler, sıralama listeleri ve eski DWZ arşivi.",
          "badges": ["MCP", "Streamable HTTP"],
          "code": MCP_SNIPPETS.endpoint
        },
        {
          "title": "HTTP istemcileri için yapılandırma dosyası",
          "content": "Uzak MCP sunucularını bir mcpServers JSON yapılandırmasında kabul eden istemciler (örneğin Cursor) yalnızca bu girdiye ihtiyaç duyar, hesap gerekmez. Claude Desktop'ta veya claude.ai'de bunun yerine yukarıdaki adresi özel bağlayıcı olarak ekleyin (Settings → Connectors).",
          "badges": ["JSON"],
          "code": MCP_SNIPPETS.httpConfig
        },
        {
          "title": "Claude Code (komut satırı)",
          "content": "Sunucuyu Claude Code'a kaydetmek için bu komutu projenizde çalıştırın; tüm projelerde kullanılabilir olması için --scope user ekleyin. Claude Code içinde /mcp, bağlantının çalışıp çalışmadığını gösterir.",
          "badges": ["Claude Code"],
          "code": MCP_SNIPPETS.claudeCode
        },
        {
          "title": "Yalnızca stdio destekleyen istemciler",
          "content": "Claude Desktop'taki claude_desktop_config.json gibi yalnızca yerel programları (stdio) başlatabilen istemciler, mcp-remote köprüsü üzerinden bağlanır. Bunun için Node.js gerekir; npx onu ilk başlatmada indirir.",
          "badges": ["stdio", "mcp-remote"],
          "code": MCP_SNIPPETS.stdioConfig
        },
        {
          "title": "Hakemler ve yöneticiler: kişisel API token'ı",
          "content": "Authorization başlığı olarak gönderilen kişisel bir API token'ı ile hakemler ve yöneticiler tam kataloğa erişir: turnuva kurulumu, oyuncular, turlar, sonuçlar, dışa aktarmalar ve yönetim. Token, rolünüzün izin verdiği işlemleri yapabilir, yani yalnızca okuma ya da okuma-yazma; silme veya sıfırlama gibi geri alınamaz işlemler ek olarak ayrı 'Allow destructive actions' (yıkıcı işlemlere izin ver) bayrağını gerektirir. Araç setini seçmek için URL'ye ?profile=lean (90 araç), core (154, varsayılan) veya full (187) ekleyin.",
          "badges": ["Bearer"],
          "code": MCP_SNIPPETS.httpConfigToken,
          "href": { "label": "API token'ı oluştur", "url": API_TOKENS_URL }
        },
        {
          "title": "Claude Code ve stdio istemcilerinde token",
          "content": "Claude Code'da token'ı gösterildiği gibi --header ile iletin. mcp-remote için args'a \"--header\", \"Authorization:${OPENPAIRING_AUTH}\" ekleyin ve env altında OPENPAIRING_AUTH değerini \"Bearer opk_…\" olarak ayarlayın; böylece token işlem listelerinde görünmez.",
          "badges": ["Claude Code", "mcp-remote"],
          "code": MCP_SNIPPETS.claudeCodeToken
        }
      ]
    },
    {
      "id": "dev-project-layout",
      "title": "Proje Yapısı ve Kurallar",
      "icon": "📁",
      "items": [
        {
          "title": "Dizinler",
          "content": "src/app/ (Next.js App Router), src/lib/ (iş mantığı), src/components/ (UI), prisma/ (schema, migrations, seri başı), e2e/ (Playwright testleri + fikstürler), bin / (harici ikili dosyalar). Path alias '@/' points to 'src/'."
        },
        {
          "title": "CLAUDE.md ve AGENTS.md Dosyalarını Okuyun",
          "content": "Repo kök kapak projesi kurallarında hem dosyaları. Sonraki.js 16'nın değişiklikleri kırdığını gösteriyorlar - yeni çerçeve kodu yazmadan önce node modules/ next/dist/docs/ before writing new framework code."
        },
        {
          "title": "Teknoloji Yığını",
          "content": "NextAuth v5 (JWT + Credentials, bcryptjs), Zod v4, React Hook Form, Tailwind v4, shadcn /ui (Base UI), Vitest, bbpPairings v6 (external)."
        }
      ]
    },
    {
      "id": "dev-scripts",
      "title": "NPM Betikleri",
      "icon": "📦",
      "items": [
        {
          "title": "Dev, Build, Lint",
          "content": "npm run dev (localhost:3000 üzerinde geliştirme sunucusu), npm run build (üretim derlemesi), npm run lint (ESLint), npm test (Vitest tek seferlik), npm run test:watch (Vitest izleme modu)."
        },
        {
          "title": "Harici İkili Dosyaları İndirme",
          "content": "npm run install-bbp, bbpPairings çalıştırılabilir dosyasını ./bin/ klasörüne indirir. npm run install-javafo alternatif JaVaFo motorunu getirir. Bunlar olmadan İsviçre sistemi eşlendirmesi başarısız olur."
        },
        {
          "title": "Başlangıç Verileri (Seed)",
          "content": "npm run seed, prisma/seed.ts dosyasını çalıştırır ve yedi turnuva türünün tamamından (her durumda) yaklaşık 70 demo turnuva ile bir etkinlik ve iki derecelendirme listesi oluşturur. Hepsi 'DEMO ' önekini taşır (slug'lar 'demo-…'); eski bir seed'in 'TEST ' satırları temizlenir. Çevrimdışı sürüm aynı verileri boş turnuva listesinden ('Demo turnuvaları yükle') yükler ve tam olarak bu verileri yeniden kaldırır."
        },
        {
          "title": "Uçtan Uca Testler",
          "content": "npm run test:e2e, Playwright test paketini ./e2e/run.sh üzerinden başlatır. test:e2e:api yalnızca API sürücüsünü, test:e2e:ui yalnızca UI sürücüsünü çalıştırır. İkisi de e2e/fixtures/ klasöründeki aynı test verilerini kullanır."
        }
      ]
    },
    {
      "id": "dev-prisma",
      "title": "Veritabanı ve Prisma",
      "icon": "🗄️",
      "items": [
        {
          "title": "Migrasyon Oluşturma",
          "content": "npx prisma göçü – adı <name> değiştirilmiş prisma/schema'dan yeni bir göç oluşturur. prisma ve bunu Dev DB'ye uygular."
        },
        {
          "title": "İstemciyi Yeniden Oluşturma",
          "content": "npx prisma, üretilen Prisma müşterisini yeniliyor. Çıkış yolu: src / üretilen /prisma - müşteri orada yaşar, node modules'da değil."
        },
        {
          "title": "Şema Modelleri",
          "content": "Core modeller: Kullanıcı, Turnuva, Oyuncu, Takım / TakımMember, Round, Pairing, TeamPairing/BoardPairing. Config: TiebreakConfig, KategoriConfig, ÖdülüConfig, ReportLayout. Admin/ops: İşRun, TurnuvaCollaborator, Hata Doğrulama, BackupHeartbeat, MagicLinkToken, PasswordResetToken."
        },
        {
          "title": "Yerel Postgres",
          "content": "Docker up form - PostgreSQL 16 konteyner artı yedekleme ve OOM-watcher sidecars başlar. Caddy profili sadece 'prod'da aktive eder."
        }
      ]
    },
    {
      "id": "dev-tests",
      "title": "Testler",
      "icon": "🧪",
      "items": [
        {
          "title": "Vitest Kurulumu",
          "content": "Atılım.ts'in küreselleri etkinleştirdi (göpek/i/ihtiyacı içe aktarma gerekli değildir) ve “@/’ alias'ı tanıyor. Kurulum dosyası: src/test/setup-intl.ts (i18n fikstürler)."
        },
        {
          "title": "Tek Bir Testi Çalıştırma",
          "content": "npxsmitht src/lib/category – tüm dizi. npxsmitht src/lib/tiebreak/koya.test.ts – bir dosya. Testler, kaynağın yanındaki tests / klasörlerde yaşarlar."
        },
        {
          "title": "Gerçek Dünyadan TRF Örnek Dosyaları",
          "content": "e2e/fixtures / sigara kullanımı için 11 gerçek İsviçreChes TRF dosyaları tutar. File-format I/O'yu değiştirirken, her zaman gerçek yapımcı dosyalarına karşı test edin, sadece el sanatları örnekleri değil.",
          "badges": [
            "TRF",
            "Real-world"
          ]
        },
        {
          "title": "Playwright (E2E)",
          "content": "e2e/run.sh 'api' ve 'ui' sürücüleri bilir. Strateji modeli, aynı test davasının bir HTTP isteği veya UI aracılığıyla çalışmasını sağlar - bir süitte hızlı geri bildirimler ve gerçekçi regresyon."
        }
      ]
    },
    {
      "id": "dev-extending",
      "title": "Genişletme Noktaları",
      "icon": "🧩",
      "items": [
        {
          "title": "Eşlendirme Motoru Ekleme",
          "content": "Motor arayüzünü src/lib / onarım / ve fabrika motorunda kayıt edin.ts. İletişim TRF (trf-writer.ts ve çıktı-..ts) aracılığıyladır - Round-Robin yerine Berger masalarını kullanır ve dış ikiliye ihtiyaç duymaz."
        },
        {
          "title": "Eşitlik Bozma Kriteri Ekleme",
          "content": "src/lib/tiebreak / imza ile saf bir işlev yazın (kontext: TiebreakContext) src.ts. Takım varyantları için onu takım-bölgeci.ts/team- hesaplarator.ts. Kolocated tests /."
        },
        {
          "title": "Kategori Filtreleri",
          "content": "src/lib/category/ dört filtre türünü tanımlar: AGE (gençler), AGE_MIN (veteranlar), RATING ve GRADE (okul sınıfı aralığı). Yeni filtreler aynı modeli izler: saf fonksiyon + src/lib/validations/ içinde Zod şeması."
        }
      ]
    },
    {
      "id": "dev-i18n",
      "title": "Uluslararasılaşma",
      "icon": "🌍",
      "items": [
        {
          "title": "next-intl Kurulumu",
          "content": "next-intl varsayılan yerel Almanca, kurabiye tabanlı, URL eki değil. Çeviriler mesaj /de.json ve mesajlar /en.json'da yaşıyor. Server-side via getTranslations() from next-intl/server."
        },
        {
          "title": "Yardım Sayfası Ayrıdır",
          "content": "Bu Yardım sayfası (src/app/help/content.ts) kasıtlı olarak kendi edebileri vardır (içinde ve içerikEn), mesajlarda değil /. Bu, metinlere ve genel olarak ayrıştırılmasına yardımcı olur - test src/i18n/ tests /tournament-help-keys.test.ts guard the limit."
        }
      ]
    },
    {
      "id": "dev-instrumentation",
      "title": "Enstrümantasyon ve Kimlik Doğrulama",
      "icon": "🔬",
      "items": [
        {
          "title": "Sunucu Başlatma Kancaları",
          "content": "src/instrument.ts implements Next.js' record() (env validation, admin Bottrap, DWZ + backup-purge crons, unhandledRejeksiyon/uncaughtException handler) ve RequestError(), bu da yöneticiye giden yol açma hataları yapar."
        },
        {
          "title": "Kimlik Doğrulama Yardımcıları",
          "content": "src/lib/auth-helpers.ts providesAuth(), Tournament Access() (başlangıç + işbirlikçi kontrolü) veAdmin() (ADMIN rolü) gerektirir. API rotaları her zaman ad-hoc kontrollerinden ziyade bu yardımcılardan biri tarafından korunmalıdır."
        },
        {
          "title": "Yönetici Bildirimcisi",
          "content": "src/lib/notify/notify-admin.ts, uyarılar için merkezi giriş noktasıdır. Asla parmak izi+category+window tarafından karıştırılır ve SMTP ile kablolanır. Kategoriler src/lib / notify /categories.ts (HTTP 5XX, BACKUP FAILURE, IMPORT FAILURE, UNCAUGHT EX"
        }
      ]
    }
  ]
};
