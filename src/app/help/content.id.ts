import type { HelpContent } from "./content";
import { API_TOKENS_URL, MCP_SNIPPETS } from "./mcp-snippets";

// Machine-translated help content (id); structure mirrors content.ts.
export const contentId: HelpContent = {
  "pageTitle": "Bantuan",
  "pageSubtitle": "Selamat datang di OpenPairing — sistem manajemen turnamen catur. Di sini Anda akan menemukan ikhtisar semua fitur.",
  "tocTitle": "Isi",
  "playerSectionTitle": "Untuk Pemain, Orang tua & Pelatih",
  "arbiterSectionTitle": "Untuk Wasit & Direktur Turnamen",
  "adminSectionTitle": "Untuk Administrator",
  "developerSectionTitle": "Untuk Pengembang",
  "playerSection": [
    {
      "id": "public-tournament-view",
      "title": "Tampilan Turnamen Publik",
      "icon": "🌐",
      "items": [
        {
          "title": "Klasemen & Peringkat Langsung",
          "content": "Setiap turnamen diterbitkan memiliki halaman publik sendiri. Anda dapat melihat klasemen saat ini dengan poin dan skor tiebreak setiap saat tanpa perlu log masuk"
        },
        {
          "title": "Pasangan",
          "content": "Halaman pasangan menunjukkan babak saat ini dan masa lalu - yang memainkan siapa, papan nomor, dan hasil."
        },
        {
          "title": "Tabel Silang",
          "content": "TTS menampilkan semua hasil individu antara pemain sekilas. Terutama berguna untuk turnamen round robin."
        },
        {
          "title": "Daftar Pemain",
          "content": "Daftar lengkap semua pemain terdaftar dengan peringkat mereka (Elo, DWZ) dan afiliasi klub."
        },
        {
          "title": "Acara & Turnamen Saudara",
          "content": "Beberapa turnamen dapat dikelompokkan di bawah satu peristiwa (misalnya, Open + U18 + Seniors pada akhir pekan yang sama, atau Standard + Blitz pada festival yang sama). Kunjungi / publik / acara / [siput] untuk shared hub dengan overview dan link ke setiap sub-turnamen. Pada setiap halaman turnamen, bar pil di atas navigasi daftar turnamen adik - satu klik switch antara mereka tanpa membuka kembali hub.",
          "badges": [
            "Events",
            "Hub",
            "Sibling switcher"
          ]
        },
        {
          "title": "Notifikasi untuk Babak Baru",
          "content": "Di halaman turnamen publik, ketuk “Beri tahu saya”, izinkan notifikasi, cari nama Anda (atau nomor start), lalu simpan — tanpa akun, tanpa email. Anda dapat memilih hingga 20 pemain per turnamen (misalnya sebagai orang tua atau pelatih), tim pada turnamen beregu, atau “Seluruh turnamen”. Konfirmasi tiba tepat setelah menyimpan; jika tidak tiba, perangkat Anda memblokir notifikasi. Begitu wasit memasangkan suatu babak, Anda menerima satu notifikasi per pemain berisi papan, warna, dan lawan (atau “bye”); untuk tim, pertandingannya dan — setelah susunan pemain dimasukkan — papan dan warna. Jika wasit mengubah pasangan, notifikasi “diubah” menggantikan yang sebelumnya, tetapi hanya untuk pemain yang terdampak; jika babak dihapus, isinya “ditarik”. Pada turnamen round robin, babak pertama langsung dikirim, dan setiap babak berikutnya setelah babak sebelumnya selesai dimainkan. Hasil dan klasemen tidak dikirim; notifikasi yang lebih lama dari 2 jam dibuang.",
          "badges": [
            "Push",
            "No account"
          ]
        },
        {
          "title": "Notifikasi: iPhone, Menghentikan, Per Perangkat",
          "content": "Di iPhone dan iPad (iOS 16.4 atau lebih baru), notifikasi hanya berfungsi untuk situs di Layar Utama: ketuk Bagikan di Safari, pilih “Tambah ke Layar Utama”, buka ikon baru itu, lalu ketuk “Beri tahu saya” di sana. Untuk berhenti, buka “Beri tahu saya” lagi lalu hapus nama atau pilih “Hentikan semua notifikasi”; Anda juga dapat memblokir notifikasi di browser. Semuanya berakhir dengan sendirinya 14 hari setelah turnamen selesai. Pilihan Anda hanya berlaku untuk perangkat tempat Anda menyimpannya — di ponsel kedua, atur di sana. Jika wasit memulihkan cadangan turnamen, pilihan akan hilang dan Anda perlu menyimpannya lagi.",
          "badges": [
            "iPhone",
            "Per device"
          ]
        }
      ]
    },
    {
      "id": "kiosk-display",
      "title": "Tampilan kiosk di ruang bermain",
      "icon": "📺",
      "items": [
        {
          "title": "Apa itu kiosk?",
          "content": "kiosk adalah tampilan layar penuh tanpa elemen navigasian untuk TV atau proyektor di aula bermain. Ini otomatis berputar melalui pasangan, klasemen, hasil terbaru, tabel silang, bagan sistem gugur dan tim - tidak ada batang navigasi, tidak ada spanduk cetak. Buka /public/kiosk/<slug> secara langsung, atau minta wasit menggunakan halaman pengaturan.",
          "badges": [
            "Full-screen",
            "Auto-rotate"
          ]
        },
        {
          "title": "Kirim hasil dari kiosk",
          "content": "Ketika wasit mengizinkan entri hasil (kirim = 1 dalam URL kiosk), Anda dapat menekan nama Anda, melihat pasangan Anda, dan melaporkan hasilnya (White / Draw / Black). Penyerahan muncul sebagai 'Mending' di dasbor wasit dan disetujui di sana.",
          "badges": [
            "Tap-to-search",
            "Teams: no"
          ]
        },
        {
          "title": "Halaman eksternal",
          "content": "Kiosk juga dapat memutar halaman web eksternal (situs sponsor, jadwal, federasi) antara pandangan turnamen melalui iframe. Beberapa situs memblokir iframe embedding - yang menjadi terlihat pada waktu-jalan."
        }
      ]
    },
    {
      "id": "online-registration",
      "title": "Registrasi Daring",
      "icon": "📝",
      "items": [
        {
          "title": "Pendaftaran Mandiri",
          "content": "Jika direktur turnamen telah mengaktifkan pendaftaran online, Anda dapat mendaftar langsung melalui halaman turnamen publik. Masukkan nama Anda, klub, dan pilihan ID FIDE Anda atau nomor peringkat nasional."
        },
        {
          "title": "Pencarian Pemain DSB",
          "content": "Selama pendaftaran, Anda dapat mencari nama Anda dalam database Federasi Catur Jerman. Data rating dan klub DWZ Anda kemudian otomatis diisi masuk",
          "badges": [
            "DSB"
          ]
        },
        {
          "title": "Status Pendaftaran",
          "content": "Tergantung pada pengaturan, pendaftaran Anda akan ditinjau dan disetujui oleh direktur turnamen, atau diterima segera."
        }
      ]
    },
    {
      "id": "player-portal",
      "title": "Portal & Akun Pemain",
      "icon": "🔑",
      "items": [
        {
          "title": "Akses dengan Magic Link",
          "content": "Melalui Portal Player, Anda dapat melihat data turnamen pribadi Anda. Akses melalui link ajaib dikirim ke email Anda - tidak ada sandi yang diperlukan."
        },
        {
          "title": "Ringkasan Pribadi",
          "content": "Di portal, Anda dapat melihat pasangan, hasil, dan posisi klasemen Anda. Tetap up to date seluruh turnamen."
        },
        {
          "title": "Akun Pemain (PLAYER)",
          "content": "Mendaftar turnamen secara otomatis menciptakan akun tanpa kata sandi untukmu. Masuk ke / login dengan link ajaib ke surel Anda - tidak ada kata sandi dan tidak ada langkah tanda-up terpisah.",
          "badges": [
            "Passwordless"
          ]
        },
        {
          "title": "/me — Dasbor Anda",
          "content": "/ saya daftar setiap turnamen Anda terdaftar untuk, dengan klasemen langsung dan pasangan berikutnya Anda. Orang tua dan pelatih dengan beberapa pemain terdaftar mendapatkan tata letak multi- pemain yang menunjukkan satu kartu per pemain.",
          "badges": [
            "Single",
            "Multi"
          ]
        },
        {
          "title": "Mendaftarkan Beberapa Pemain",
          "content": "Orang tua dan pelatih bisa mendaftarkan beberapa pemain dalam satu aliran. Hubungan (self, child, ward) ditangkap - untuk 'self', profil publik adalah otomatis diklaim; untuk anak-anak, profile- mengklaim diawetkan untuk anak untuk melakukan nanti.",
          "badges": [
            "Parents",
            "Trainers"
          ]
        },
        {
          "title": "Memindahkan Anak ke Akunnya Sendiri",
          "content": "Setelah seorang anak cukup tua, aliran split bergerak mereka keluar dari orang tua / pelatih account ke akun PLAYER mereka sendiri. Semua catatan pemain dan transfer profil publik, sebuah catatan audit mencatat langkah.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "player-profile",
      "title": "Profil Pemain Publik",
      "icon": "🪪",
      "items": [
        {
          "title": "Halaman profil /public/players/…",
          "content": "Setiap pemain memiliki halaman profil publik dengan karir DWZ bagan, statistik seumur hidup (win- rate per peringkat band, keseimbangan warna, lawan utama), dan daftar lengkap turnamen yang mereka mainkan."
        },
        {
          "title": "Klaim Profil",
          "content": "Profil yang tidak diklaim adalah bacaan ringan - hanya halaman dengan tombol 'Claim'. Anda dapat mengklaim dengan link email atau kanan di tempat menggunakan kode walk- in dikeluarkan oleh wasit.",
          "badges": [
            "Email-Claim",
            "Walk-In"
          ]
        },
        {
          "title": "Lencana dan Prestasi",
          "content": "Profiles mengumpulkan per- turnamen lencana (misalnya pahlawan papan, pembunuh raksasa, klub derby) dan tanda pengenal lencana di semua acara."
        },
        {
          "title": "Pengenalan Pemain yang Kembali",
          "content": "Jika Anda mendaftar dengan email sistem sudah tahu, ia mengenali Anda sebagai pemain kembali dan permukaan data Anda yang ada plus sebuah prompt 'profile'."
        }
      ]
    },
    {
      "id": "player-highlights",
      "title": "Sorotan, Pengingat & Laporan",
      "icon": "✨",
      "items": [
        {
          "title": "Sorotan & Kartu Berbagi",
          "content": "Setelah hasil notable dikonfirmasi, sistem menciptakan highlights (giant-pembunuh, menang beruntun, klub derby, papan pahlawan) dan berbagi kartu OG di 1200 × 630 (feed) dan 1080 × 1920 (story).",
          "badges": [
            "Giant-Slayer",
            "Streak",
            "Club-Derby",
            "Board-Hero"
          ]
        },
        {
          "title": "Email Babak Dipublikasikan",
          "content": "Ketika satu babak dipublikasikan, Anda mendapatkan email dengan pasangan Anda nomor papan, warna, dan info lawan dikirim ke inbox Anda."
        },
        {
          "title": "Pengingat H-7 / H-1",
          "content": "Cron mengirimkan pengingat satu minggu dan satu hari sebelum turnamen jadi tidak ada yang lupa untuk muncul.",
          "badges": [
            "Cron"
          ]
        },
        {
          "title": "Laporan Akhir Turnamen",
          "content": "Setelah acara berakhir Anda menerima laporan pribadi dengan hasil Anda, DWZ preview, penempatan terakhir, dan setiap sorotan yang Anda dapatkan."
        },
        {
          "title": "Mundur atau Minta Bye",
          "content": "Dari portal Anda dapat mundur atau meminta bye. Permintaan langsung ke direktur turnamen.",
          "badges": [
            "Withdrawal",
            "Bye Request"
          ]
        },
        {
          "title": "Sanggahan Hasil",
          "content": "Jika hasil dikonfirmasi salah, Anda dapat sengketa dari portal. Para penengah melihat perselisihan di dashboard mereka dan memutuskan.",
          "badges": [
            "Dispute"
          ]
        }
      ]
    },
    {
      "id": "player-data-rights",
      "title": "Data & Hak Anda (GDPR)",
      "icon": "🔒",
      "items": [
        {
          "title": "Ekspor Data",
          "content": "Dari portal Anda dapat men-download file JSON ditandatangani berisi semua data yang tersimpan - data portabilitas bawah GDPR Art. 20.",
          "badges": [
            "Art. 20"
          ]
        },
        {
          "title": "Penghapusan dengan Masa Tenggang 7 Hari",
          "content": "Anda dapat meminta penghapusan. Setelah periode kasih karunia 7 hari data ini anonim dan tergantung catatan (registrasi, hasil) yang cascaded dengan benar - hasil turnamen sejarah tetap statistik utuh.",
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
          "title": "Check-in dengan Kode QR",
          "content": "Jika direktur turnamen telah mengaktifkan check-in, Anda dapat check in di tempat melalui kode QR. Hal ini memungkinkan penyelenggara tahu siapa yang hadir."
        }
      ]
    },
    {
      "id": "result-submission",
      "title": "Pengiriman Hasil",
      "icon": "📊",
      "items": [
        {
          "title": "Mengirimkan Hasil",
          "content": "Tergantung pada pengaturan turnamen, Anda dapat mengirim hasil partai Anda sendiri setelah partai selesai. Ada tiga mode:"
        },
        {
          "title": "Mode: Persetujuan Wasit",
          "content": "Anda menyerahkan hasil lalu wasit meninjau dan mengonfirmasinya hal itu. Sampai dikonfirmasi, itu tetap disimpan sebagai proposal.",
          "badges": [
            "Arbiter Approve"
          ]
        },
        {
          "title": "Mode: Konfirmasi Kedua Pihak",
          "content": "Kedua pemain harus mengkonfirmasi hasilnya. Jika kiriman tidak cocok, sanggahan dibuat untuk diselesaikan wasit.",
          "badges": [
            "Both Confirm"
          ]
        },
        {
          "title": "Mode: Kirim Langsung",
          "content": "Hasil yang diajukan segera diterima - tidak ada konfirmasi tambahan yang diperlukan.",
          "badges": [
            "Direct Submit"
          ]
        }
      ]
    },
    {
      "id": "standings-tiebreaks",
      "title": "Klasemen & Tiebreak",
      "icon": "🏆",
      "items": [
        {
          "title": "Bagaimana Peringkat Ditentukan?",
          "content": "Pemain pertama diurutkan oleh poin. Ketika pemain sama poinnya, skor tiebreak menentukan peringkat akhir."
        },
        {
          "title": "Buchholz",
          "content": "Nilai Buchholz adalah jumlah poin dari semua lawan Anda. Semakin kuat lawanmu, Semakin tinggi Buchholz-mu. Buchholz Potong 1 menjatuhkan skor musuh terlemah.",
          "badges": [
            "Swiss"
          ]
        },
        {
          "title": "Sonneborn-Berger (SB)",
          "content": "Skor Sonneborn-Berger menghitung poin penuh lawan yang Anda kalahkan, dan setengah poin lawan yang bermain remis dengan Anda. Sangat umum di turnamen round-robin.",
          "badges": [
            "Round Robin"
          ]
        },
        {
          "title": "Tiebreak Lainnya",
          "content": "OpenPairing mendukung lebih dari 25 sistem tiebreak yang berbeda, termasuk Nilai Progresif, Performance Rating, FIDE Fine, Sistem Koya, Direct Encounter, dan banyak lagi."
        },
        {
          "title": "Pratinjau DWZ (tidak resmi)",
          "content": "Kolom 'DWZ preview' menunjukkan setiap pemain diperkirakan peringkat baru DWZ Jerman setelah setiap babak, berdasarkan partai yang selesai. Ini menerapkan DSB Wertunggsordnung (Anhang 1.2: koefisien pengembangan dengan percepatan pemuda bagi pemain di bawah - 20 pemain dan pengereman untuk pemain di bawah DWZ 1300 dengan hasil negatif). Kemenangan WO dan bye tidak dihitung. DWZ resmi hanya diatur oleh evaluasi DSB - preview ini tidak mengikat. Klik nama pemain dalam klasemen untuk melihat bagan round-by@-@ round.",
          "badges": [
            "DSB",
            "Preview"
          ]
        },
        {
          "title": "Rating Terkini vs. Rating Awal",
          "content": "Dalam turnamen panjang (misalnya, kejuaraan klub setengah tahun) DWZ atau Elo dapat berubah antarbabak. Penambahan kemudian menunjukkan baik peringkat beku di awal turnamen (digunakan untuk bibit dan istirahat) dan peringkat hidup saat ini, berdampingan, ketika mereka menyimpang. Pairings dan FIDE-compliant tiebreaks tetap menggunakan peringkat awal; hanya tampilan mengikuti nilai hidup.",
          "badges": [
            "Start",
            "Live"
          ]
        }
      ]
    },
    {
      "id": "reading-crosstable",
      "title": "Membaca Tabel Silang",
      "icon": "📋",
      "items": [
        {
          "title": "Apa yang Ditampilkan Tabel Silang?",
          "content": "Tabel silang menampilkan semua hasil antarpemain dalam bentuk matriks. Setiap sel berisi hasil melawan lawan yang bersangkutan (1 = menang, ½ = remis, 0 = kalah). Ini adalah ikhtisar utama, terutama di turnamen round-robin."
        }
      ]
    },
    {
      "id": "multi-stage-tournaments",
      "title": "Turnamen Multi-Tahap",
      "icon": "🔗",
      "items": [
        {
          "title": "Babak kualifikasi dan final dalam satu turnamen",
          "content": "Beberapa turnamen berlangsung dalam beberapa tahap: pertama kualifikasi (grup Swiss atau round-robin), kemudian tahap final sebagai sistem gugur atau bagan penentuan peringkat. Turnamen ini tetap merupakan turnamen tunggal dengan satu alamat publik — Anda tidak perlu berpindah antara dua halaman turnamen.",
          "badges": [
            "1 tournament",
            "several stages"
          ]
        },
        {
          "title": "Tab tahap",
          "content": "Strip tab yang mencantumkan setiap tahapan berada di atas klasemen, pasangan, dan tabel silang. Setiap tahap memiliki tabelnya sendiri; nomor bulat dijalankan terus menerus di seluruh turnamen. Peralihan tahapan mempertahankan tampilan dan filter kategori Anda saat ini dan hanya mengatur ulang pilihan babak. Babak sistem gugur tidak memiliki tabel silang — melainkan menunjukkan bagan."
        },
        {
          "title": "Peringkat akhir di semua tahapan",
          "content": "Setelah tahap terakhir selesai, tab 'Peringkat akhir' akan muncul. Ini menggabungkan setiap tahap ke dalam satu tabel penutup: siapa pun yang finis lebih jauh sebelum semua orang tersingkir lebih awal, dan dalam suatu tahap, kedudukan di sanalah yang menentukan. Sebelumnya, ada catatan yang menjelaskan bahwa pemeringkatan akhir hanya diselesaikan setelah tahap terakhir.",
          "badges": [
            "Final ranking"
          ]
        },
        {
          "title": "Babak penentuan dan babak penentuan peringkat",
          "content": "Jika peserta memiliki poin yang sama dan pada setiap tiebreak di batas lolos, wasit dapat memasukkan babak penentuan — babak singkat yang hanya menentukan kursi yang disengketakan; itu ditandai sebagai babak penentuan di strip tab. Dalam babak penempatan tidak ada yang tersingkir: pertandingan dilanjutkan setelah kalah hingga semua tempat habis dimainkan.",
          "badges": [
            "Playoff",
            "Placement round"
          ]
        }
      ]
    },
    {
      "id": "player-rankings",
      "title": "Peringkat & Statistik Pemain",
      "icon": "🧮",
      "items": [
        {
          "title": "Peringkat dari DWZ dan Elo",
          "content": "/public/players/rankings menawarkan daftar peringkat yang dibuat dari daftar DWZ dan FIDE Jerman yang diimpor, dapat disaring berdasarkan jenis peringkat, federasi, negara bagian, kota, klub, kelompok usia, dan jenis kelamin. Halaman arahan siap pakai tersedia untuk Jerman, setiap negara bagian, wanita, U8 hingga U25, senior 50+/65+ dan Elo standard/rapid/blitz. Pemain yang tidak aktif disembunyikan secara default; 10.000 tempat pertama dapat dijangkau (50 per halaman).",
          "badges": [
            "DWZ",
            "Elo",
            "Filters"
          ]
        },
        {
          "title": "Pencari bakat",
          "content": "Pencari bakat mencantumkan pemain-pemain muda dengan perolehan terbesar dalam persentil tahun lahir mereka selama 1, 3, 6, atau 12 bulan — kurva kenaikan terlihat lebih menonjol sebelum peringkat absolutnya. Pemain tanpa riwayat rating yang cukup tidak akan muncul."
        },
        {
          "title": "Rating yang disesuaikan usia (indeks bakat)",
          "content": "Peringkat yang disesuaikan dengan usia adalah peringkat pemain dikurangi peringkat median semua orang yang lahir di tahun yang sama: positif berarti lebih kuat dari pemain pada umumnya pada usia tersebut. Daftar ini diurutkan berdasarkan persentil usia sehingga junior yang kuat tidak terkubur di bawah orang dewasa yang lebih kuat. Tahun lahir dengan pemain berperingkat kurang dari 30 tidak disertakan.",
          "badges": [
            "Cohort median"
          ]
        },
        {
          "title": "Peta persentil",
          "content": "Peta persentil menunjukkan, untuk setiap tahun kelahiran, peringkat pada persentil ke-5, ke-10, ke-25, ke-50, ke-75, ke-90, dan ke-95 — 'seberapa baikkah menurut usia saya?'. Ini menggambarkan pemain yang ada saat ini dan secara eksplisit bukan merupakan perkiraan bagaimana peringkat berkembang seiring bertambahnya usia."
        },
        {
          "title": "Pemain yang diremehkan",
          "content": "Daftar ini membandingkan kinerja turnamen pada platform ini dengan DWZ yang dipublikasikan: peringkat kinerja (rata-rata peringkat lawan + 400 × (menang − kalah) / partai) dikurangi DWZ, dalam jangka waktu 12 bulan bergulir, hanya kontrol waktu standar, setidaknya 10 partai yang dinilai. Kemenangan WO, bye, dan lawan tanpa rating tidak dihitung.",
          "badges": [
            "Perf gap",
            "min. 10 games"
          ]
        },
        {
          "title": "Rekor tonggak",
          "content": "Dewan 'termuda yang mencapai 1200/1400/1600/1800/2000/2200' menunjukkan siapa yang melewati ambang peringkat paling awal. Pengambilan gambar baru dimulai pada bulan Juli 2026, sehingga papan akan terisi seiring waktu; usia diambil dari tahun lahir (sumber tidak mencantumkan tanggal lahir), dan siapa pun yang sudah melebihi ambang batas saat pengambilan dimulai akan disembunyikan secara default.",
          "badges": [
            "since July 2026"
          ]
        },
        {
          "title": "Dari mana angka-angka itu berasal",
          "content": "Setiap daftar berasal dari daftar peringkat DWZ dan FIDE yang diimpor dan dihitung ulang setelah setiap impor daftar — DWZ setiap hari setiap kali portal pemeringkatan mengirimkan data yang berubah, FIDE bulanan. Ini adalah presentasi tidak resmi; publikasi Federasi Catur Jerman dan FIDE tetap berwibawa. Persentil, nilai yang disesuaikan dengan usia, dan perbandingan pencapaian memerlukan setidaknya 30 pemain dalam satu tahun lahir, jika tidak, lapangan akan tetap kosong. Wilayah dan klub berasal dari kunci klub DWZ, jadi pemain khusus FIDE tidak membawa wilayah."
        }
      ]
    },
    {
      "id": "clubs-and-overall-stats",
      "title": "Klub & Statistik Keseluruhan",
      "icon": "🏛️",
      "items": [
        {
          "title": "Direktori klub",
          "content": "/public/clubs memungkinkan Anda mencari klub berdasarkan nama, kode pos atau kota dan mengurutkan berdasarkan jumlah anggota, rata-rata DWZ, rata-rata Elo atau nama. Setiap halaman klub menunjukkan jumlah anggota, rata-rata DWZ/Elo dan peringkat teratas, peta lokasi dan daftar anggota."
        },
        {
          "title": "Indeks perkembangan pemuda",
          "content": "Indeks perkembangan pemuda memberi peringkat klub-klub berdasarkan kemajuan junior dan bukan berdasarkan kekuatan papan atas: median perolehan persentil anggota U25 selama 12 bulan, jumlah anggota U25, jumlah 10% junior teratas, dan median skor penyesuaian usia. Hanya klub dengan anggota aktif U25 yang cukup yang terdaftar; angka-angka tersebut berasal dari daftar DWZ.",
          "badges": [
            "U25",
            "DWZ"
          ]
        },
        {
          "title": "Halaman statistik",
          "content": "/public/stats merangkum setiap daftar rating yang diimpor: jumlah klub, pemain dengan rating DWZ dan Elo, dua histogram distribusi rating, dan klub teratas berdasarkan rata-rata DWZ dan rata-rata Elo."
        },
        {
          "title": "Ekspor & cetak",
          "content": "Setiap daftar ini dapat diekspor sebagai JSON dan memiliki tampilan cetaknya sendiri — berguna untuk laporan klub dan aplikasi pendanaan pemuda.",
          "badges": [
            "JSON",
            "Print"
          ]
        }
      ]
    },
    {
      "id": "more-features",
      "title": "Fitur Lain untuk Pemain",
      "icon": "✨",
      "items": [
        {
          "title": "Turnamen Sistem Gugur",
          "content": "Turnamen Knockout ditampilkan sebagai pohon bagan. Kalah dalam pertandingan dan Anda keluar (atau turun ke sisi pecundang dalam dua kali eliminasi). Penampakan biasanya berdasarkan rating. Beberapa peristiwa juga termasuk perebutan juara 3.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "Turnamen WAM",
          "content": "WAM (Mode Equalizing Viennese) memecah pemain menjadi grup yang bermain round robin di antara mereka sendiri. Setiap kelompok memiliki klasemen sendiri. Beberapa peristiwa WAM menindaklanjuti dengan fase KO antara pemenang kelompok.",
          "badges": [
            "WAM"
          ]
        },
        {
          "title": "Pendaftaran Khusus Undangan",
          "content": "Beberapa turnamen ditandai sebagai undangan - saja. Pendaftaran kemudian bekerja hanya melalui link undangan organiser mengirim Anda secara pribadi. Turnamen masih terlihat di depan umum, tapi kau tidak bisa mendaftar tanpa token.",
          "badges": [
            "Invite-Only"
          ]
        },
        {
          "title": "Pasang Aplikasi & Akses Offline",
          "content": "OpenPairing adalah PWA: Anda dapat memasangnya sebagai aplikasi dari peramban Anda (ikon pada bilah alamat pada desktop, 'Tambahkan ke Layar Rumah' pada mobile). Halaman turnamen publik - klasemen, pasangan, tabel silang, daftar pemain - tetap dapat dibaca offline setelah Anda dimuat mereka.",
          "badges": [
            "PWA",
            "Offline"
          ]
        },
        {
          "title": "Magic Link Kedaluwarsa",
          "content": "Link sihir Player Portal memiliki validitas terbatas. Jika link Anda tidak lagi bekerja, hanya meminta yang baru dari portal - itu dikirim segera melalui email."
        },
        {
          "title": "Ramah Seluler & Cetak",
          "content": "Halaman turnamen publik dioptimalkan untuk smartphone dan kapal sebuah stylesheet cetak yang berdedikasi, sehingga klasemen dan pasangan tercetak rapi pada kertas di tempat tersebut."
        },
        {
          "title": "Berbagi Alih-alih Cetak",
          "content": "Sebuah dialog konfirmasi 'Save-Paper' muncul sebelum setiap cetak, menghadap langsung URL, sebuah tombol salinan, dan sebuah kode QR: penonton memindainya di telepon mereka dan melihat klasemen, pasangan, dan tabel silang secara langsung - tidak perlu kertas. Cetak masih satu klik jauhnya jika Anda benar-benar membutuhkannya. Setiap halaman yang dicetak juga membawa 'Live:...' spanduk dengan URL.",
          "badges": [
            "Save paper",
            "Confirm dialog"
          ]
        },
        {
          "title": "Halaman Utama dengan Pencarian & Filter",
          "content": "Halaman pendaratan publik menampilkan suatu sorotan langsung, empat tile stat, pencarian debounced, dan penyaring (format, status, sort) dengan keadaan URL-synced. Batang samping membawa feed aktivitas, papan peringkat turnamen, dan widget langganan iCal / RSS.",
          "badges": [
            "Search",
            "Filter",
            "iCal",
            "RSS"
          ]
        },
        {
          "title": "Simpan Turnamen",
          "content": "Sentuh kartu apapun untuk menyimpan turnamen secara anonim ke dalam cookie (op2 _ save, maksimal 50 ID). Sebuah baris 'Tersimpan' di halaman pendaratan membawa mereka kembali."
        },
        {
          "title": "Pengalih Mode (Publik ↔ Edit)",
          "content": "Ketika Anda ditandatangani, sebuah Toggle Eye / Wrench selalu terlihat - itu switch antara pandangan publik dan halaman edit turnamen saat ini. Halaman turnamen umum juga menunjukkan pil 'Edit' untuk pemilik dan admin.",
          "badges": [
            "Eye",
            "Wrench"
          ]
        },
        {
          "title": "Impresum & Privasi",
          "content": "Pemberitahuan resmi hidup di / impresum dan / datenschutz (halaman regulasi Jerman). Keduanya bisa dihubungi tanpa login."
        }
      ]
    }
  ],
  "arbiterSection": [
    {
      "id": "tournament-creation",
      "title": "Membuat Turnamen",
      "icon": "🏗️",
      "items": [
        {
          "title": "Format Turnamen",
          "content": "OpenPairing mendukung tujuh format: Sistim Swiss, Round Robin, Round Robin for Teams (RR Team), WAM (Viennese Equalizing Mode), Knockout, and Knockout Team. Setiap format memiliki pasangan sendiri dan aturan mencetak angka.",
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
          "title": "Kontrol Waktu",
          "content": "Pilih antara Standard, Rapid, dan Blitz. Kendali waktu mempengaruhi daftar peringkat mana dan perhitungan Elo berlaku.",
          "badges": [
            "Standard",
            "Rapid",
            "Blitz"
          ]
        },
        {
          "title": "Pengaturan Dasar",
          "content": "Mengatur jumlah babak, tempat, tanggal, penyelenggara, wasit kepala, dan direktur turnamen. Anda juga dapat menentukan apakah turnamen FIDE- dinilai dan / atau nasional."
        },
        {
          "title": "Slug Publik",
          "content": "Atur sebuah sendal yang bersahabat (misalnya, 'club-championship -2026') untuk URL turnamen publik."
        }
      ]
    },
    {
      "id": "events",
      "title": "Acara",
      "icon": "📅",
      "items": [
        {
          "title": "Apa itu Acara?",
          "content": "Sebuah kelompok acara beberapa turnamen di bawah satu payung (misalnya, Open + U18 + Seniors pada akhir pekan yang sama, atau Standard + Blitz pada festival yang sama). Hubungan ini memilih - dalam turnamen standalone tanpa acara berperilaku persis seperti sebelumnya.",
          "badges": [
            "0..1:N",
            "Opt-in"
          ]
        },
        {
          "title": "Hub Acara Publik",
          "content": "Setiap acara memiliki halaman publik sendiri di / public / event / [slug] dengan overview, tanggal kunci, dan daftar semua sub-turnamen. Pemain dan penonton mendarat di satu tempat dan melompat dari sana ke sub kanan turnamen."
        },
        {
          "title": "Breadcrumb & Bilah Turnamen Saudara",
          "content": "Ketika turnamen menjadi milik suatu peristiwa, breadcrumb dengan nama acara dan pil bar dengan turnamen adik muncul di atas navigasi tab - cepat beralih antara sub - turnamen tanpa membuka kembali hub.",
          "badges": [
            "Breadcrumb",
            "Pill switcher"
          ]
        },
        {
          "title": "Perlindungan Lintas Pemilik",
          "content": "Membuat atau melampirkan turnamen ke sebuah acara memastikan bahwa Anda juga memiliki acara tersebut. Seorang pembantu yang teruji (assertEventAttactable) menutupi setiap jalur - POST / PUT pada / API / turnamen dan fokus PUT / api / turnations / [id] / event - sehingga seorang wasit tidak dapat mengklaim acara wasit lain dengan melampirkan ke dalamnya.",
          "badges": [
            "Owner check"
          ]
        }
      ]
    },
    {
      "id": "player-management",
      "title": "Manajemen Pemain",
      "icon": "👥",
      "items": [
        {
          "title": "Menambahkan Pemain",
          "content": "Tambahkan pemain secara individual dengan nama, rating, klub, ID FIDE, dan bidang lain. Atau gunakan impor besar untuk menambahkan banyak pemain sekaligus."
        },
        {
          "title": "Pencarian Pemain",
          "content": "Cari basis data DSB dan daftar peringkat yang diimpor (FIDE atau nasional) untuk menambah pemain dengan peringkat DWZ / Elo yang benar. Secara baku, pencarian cocok dari awal nama. Prefiks dengan * untuk mencari di mana saja dalam nama.",
          "badges": [
            "DSB",
            "FIDE"
          ]
        },
        {
          "title": "Pengurutan & Penomoran",
          "content": "Pemain dapat diurutkan ulang dan direnumbered oleh berbagai kriteria (misalnya, dengan rating, nama, atau unggulan). Mode pengurutan tampilan dapat diatur: peringkat nasional, peringkat internasional, keduanya, atau maksimum.",
          "badges": [
            "Resort",
            "Renumber"
          ]
        },
        {
          "title": "Impor Massal",
          "content": "Impor daftar pemain dari CSV atau berkas teks. Pemetaan kolom fleksibel.",
          "badges": [
            "Bulk Import"
          ]
        }
      ]
    },
    {
      "id": "rating-lists",
      "title": "Daftar Rating",
      "icon": "📊",
      "items": [
        {
          "title": "Daftar FIDE",
          "content": "Impor daftar peringkat FIDE resmi untuk Standard, Rapid, dan Blitz. Daftar disimpan dalam sistem dan digunakan untuk penugasan pencarian dan rating pemain.",
          "badges": [
            "FIDE Standard",
            "FIDE Rapid",
            "FIDE Blitz"
          ]
        },
        {
          "title": "Daftar Nasional",
          "content": "Impor daftar peringkat nasional (misalnya, DWZ). Ini juga digunakan untuk tugas pencarian dan rating pemain.",
          "badges": [
            "National"
          ]
        }
      ]
    },
    {
      "id": "mid-tournament-ratings",
      "title": "Pemeliharaan Rating Selama Turnamen",
      "icon": "🪜",
      "items": [
        {
          "title": "Rating Awal yang Dibekukan (DWZ Turnamen)",
          "content": "Ketika babak 1 dibuat, sistem snapshot setiap pemain saat DWZ dan Elo menjadi ratingNationalAtStart / racking InternationalAtStart. Pembagian, istirahat lengkap FIDE-compliant, dan evaluasi turnamen DSB hanya membaca snapshot ini sesudahnya - daftar rating- kemudian menyegarkan karena itu tidak dapat retroaktif mengubah pasangan atau klasemen yang sudah selesai.",
          "badges": [
            "atStart",
            "Frozen"
          ]
        },
        {
          "title": "Memperbarui Daftar Rating di Tengah Turnamen",
          "content": "Kejuaraan klub setengah tahun digunakan untuk memukul kunci 409 setelah babak 1 dimulai. Blok itu hilang - Anda dapat menyegarkan DWZ / Elo daftar pertengahan turnamen. Hanya perubahan peringkat hidup; atStart tetap tidak tersentuh, dan setiap update dicatat sebagai Acara Auditing TournamentEvent (RATING _ UPDATED _ VIA _ LIST).",
          "badges": [
            "DWZ Sync",
            "Audit"
          ]
        },
        {
          "title": "Edit Pemain Manual",
          "content": "Edits langsung melalui dialog Edit Pemain juga bekerja pertengahan turnamen: peringkat nasional dan internasional dapat diedit, pada awal diawetkan. Sebuah info spanduk di dalam dialog bendera ini secara eksplisit. Setiap perubahan manual dicatat sebagai RATING _ UPDATED _ MANULLY.",
          "badges": [
            "Audit"
          ]
        },
        {
          "title": "Kolom Ganda & Chip Peringatan Urutan",
          "content": "Tabel pemain menunjukkan dua kolom - Awal dan Saat ini - dengan indikator delta. Pengurutan menurut peringkat saat ini menampilkan peringatan chip amber bahwa urutan semacam ini bukan FIDE- komplian. Dalam klasemen, rating saat ini muncul inline samping nilai beku segera setelah mereka diverge.",
          "badges": [
            "Dual display",
            "Warning chip"
          ]
        },
        {
          "title": "Buat Ulang Urutan Awal — Zona Bahaya",
          "content": "Sebelum babak 1 / pemain / resor bekerja sembrono. Tengah-turnamen aksi sekarang membutuhkan konfirmasi siput (ketik public Slug) - sebuah benjolan cepat disengaja, karena re- seeding secara tidak langsung dapat mengganggu papan dan distribusi warna dari babak yang sudah dimainkan. Untuk format penjadwalan-terikat (Round Robin, Tim RR, WAM, Knockout, Tim Knockout) sistem menolak aksi langsung dengan 409 - sebuah built -in faild- safe helper (lib / resoct) baku tipe turnamen baru untuk BLOCKED, sehingga kasus yang terlupakan tidak pernah bisa merusak bagan.",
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
      "title": "Mesin Pemasangan",
      "icon": "🔀",
      "items": [
        {
          "title": "bbpPairings",
          "content": "Mesin pasangan baku. Implikasi resmi FIDE Dutch System (FIDE Handbook C.04). Berjalan sebagai biner eksternal dan dikendalikan melalui berkas TRF. Disarankan untuk semua turnamen dinilai FIDE-.",
          "badges": [
            "FIDE Dutch",
            "Default"
          ]
        },
        {
          "title": "JaVaFo",
          "content": "Mesin pasangan alternatif. Dapat digunakan sebagai fallback jika bbpPairings tidak tersedia.",
          "badges": [
            "Alternative"
          ]
        }
      ]
    },
    {
      "id": "tiebreak-systems",
      "title": "Sistem Tiebreak",
      "icon": "⚖️",
      "items": [
        {
          "title": "Konfigurasi",
          "content": "Di bawah 'Tiebreaks' dalam pengaturan turnamen, Anda dapat menentukan kriteria tiebreak dalam urutan yang Anda sukai. Urutan menentukan prioritas ketika pemain sama poinnya."
        },
        {
          "title": "Tiebreak Perorangan (25+)",
          "content": "Points, Buchholz, Buchholz Cut 1, Sonnearce - Berger, Nilai Progresif, FIDE Fine, Direct Encounter, Matter Points, Rating Sum of Options, Rating Average of Options, Performance, Game Points + Qualicting, Most Game as Black, Greater Prograction, Prograction Recorded, Forces Reassive, Formanset, Forsesive, Forces Persif, Forsesive, Forse, Forse, Forward"
        },
        {
          "title": "Tiebreak Beregu",
          "content": "Tim Match Points, Tim Game Points, Tim Buchholz, Tim Sonneounce - Berger, Tim Direct Encounter.",
          "badges": [
            "Team"
          ]
        }
      ]
    },
    {
      "id": "round-management",
      "title": "Manajemen Babak",
      "icon": "🔄",
      "items": [
        {
          "title": "Membuat Babak & Pasangan",
          "content": "Buat babak baru dan biarkan mesin pasangan menghasilkan pasangan secara otomatis. Mesin menganggap poin, alokasi warna, dan persyaratan aturan."
        },
        {
          "title": "Memasukkan Hasil",
          "content": "Masukkan hasil langsung pada halaman pasangan: Putih menang, Hitam menang, Draw, Fortress (Putih atau Hitam), Bye (1, ½, atau 0 poin), Double Fortress, atau Not Diputar."
        },
        {
          "title": "Menyelesaikan & Membuka Kembali Babak",
          "content": "Selesaikan babak untuk membuka babak berikutnya untuk pasangan. Jika diperlukan, Anda dapat membuka kembali bulat selesai untuk hasil yang benar."
        },
        {
          "title": "Membuat Ulang Pasangan",
          "content": "Jika pasangan tidak benar, itu bisa benar-benar regenerasi. Peringatan: setiap hasil yang dimasukkan akan hilang."
        },
        {
          "title": "Memasangkan pemain yang tersisa secara otomatis",
          "content": "Turnamen Swiss: pasangkan beberapa papan secara manual di editor pasangan (mis. di babak yang dibuat dengan 'Pair manually'), lalu klik 'Pasangkan sisanya otomatis'. Setiap papan yang sudah lengkap dipertahankan apa adanya; mesin pairing memasangkan semua pemain lain dengan aturan biasa (pasangan terlarang, perlindungan klub, akselerasi). Bye yang diminta tetap dihormati, dan pemain yang tersisa karena jumlah ganjil mendapat bye dari sistem pairing. Perubahan yang belum tersimpan akan disimpan terlebih dahulu."
        },
        {
          "title": "Pengecualian per Babak",
          "content": "Setiap pemain dapat dikecualikan dari babak tertentu (misalnya, karena tidak ada). Mereka akan menerima bye atau tidak dipasangkan.",
          "badges": [
            "Exclusions"
          ]
        },
        {
          "title": "Penjadwalan Babak",
          "content": "Jadwal tanggal dan waktu untuk setiap babak. Jadwal ditampilkan di halaman turnamen publik dan di tinjauan turnamen.",
          "badges": [
            "Schedule"
          ]
        }
      ]
    },
    {
      "id": "result-entry-modes",
      "title": "Mode Entri Hasil",
      "icon": "📝",
      "items": [
        {
          "title": "Persetujuan Wasit",
          "content": "Para pemain menyampaikan hasil, wasit meninjau dan mengonfirmasinya. Modus teraman untuk turnamen resmi.",
          "badges": [
            "Recommended"
          ]
        },
        {
          "title": "Konfirmasi Kedua Pihak",
          "content": "Kedua pemain harus mengkonfirmasi hasilnya. Jika submission konflik, sanggahan dibuat untuk diselesaikan wasit."
        },
        {
          "title": "Kirim Langsung",
          "content": "Hasil yang diajukan segera diterima. Cocok untuk turnamen kasual atau klub-peristiwa internal."
        },
        {
          "title": "Mengelola Kiriman",
          "content": "Di bawah 'Hasil Submission', Anda dapat melihat semua hasil yang diajukan, konfirmasi, dan sengketa. Disputes dapat diselesaikan langsung oleh wasitnya."
        }
      ]
    },
    {
      "id": "team-tournaments",
      "title": "Turnamen Beregu",
      "icon": "🏅",
      "items": [
        {
          "title": "Manajemen Tim",
          "content": "Membuat tim dan menetapkan pemain. Urutan papan menentukan pemain mana yang bermain di papan mana.",
          "badges": [
            "Swiss Team",
            "RR Team"
          ]
        },
        {
          "title": "Pasangan Papan",
          "content": "Dalam pertandingan tim, papan dalam setiap pasangan tim secara otomatis ditugaskan. Hasil dicatat baik setiap papan dan sebagai hasil tim (poin partai dan poin pertandingan)."
        },
        {
          "title": "Penilaian Tim",
          "content": "Posisi tim dapat diurutkan dengan titik yang cocok (2 / 1 / 0 atau 3 / 1 / 0) dan poin partai. Tiebreak khusus tim (Buchholz, Sonney- Berger, Direct Encounter) tersedia."
        }
      ]
    },
    {
      "id": "categories-prizes",
      "title": "Kategori & Hadiah",
      "icon": "🎖️",
      "items": [
        {
          "title": "Kategori Umur (Pemuda)",
          "content": "Buat kategori usia untuk peringkat pemuda (misalnya, U8, U10, U12). Pemain otomatis ditugaskan berdasarkan tahun kelahiran mereka.",
          "badges": [
            "AGE"
          ]
        },
        {
          "title": "Kategori Umur (Senior)",
          "content": "Untuk peringkat senior (misalnya, O50, O65), Anda dapat mengatur kategori umur minimal.",
          "badges": [
            "AGE_MIN"
          ]
        },
        {
          "title": "Kategori Rating",
          "content": "Kelompokkan pemain berdasarkan rentang rating (misalnya U1400, U1800) untuk klasemen kategori terpisah.",
          "badges": [
            "RATING"
          ]
        },
        {
          "title": "Kategori Kelas Sekolah",
          "content": "Pada turnamen sekolah, kelompokkan pemain berdasarkan kelas sekolah (misalnya kelas 1–4 atau 5–7): kategori kelas mencakup rentang dari kelas terendah hingga tertinggi (sampai 13). Pemain dimasukkan berdasarkan kelas yang dicatat untuk mereka (misalnya 5, 5a, Kl. 5 atau rentang seperti 3/4); pemain tanpa kelas yang dapat dikenali tidak masuk kategori kelas mana pun.",
          "badges": [
            "GRADE"
          ]
        },
        {
          "title": "Konfigurasi Hadiah",
          "content": "Tentukan hadiah per peringkat dalam klasemen keseluruhan — jumlahnya dan cara pemain di peringkat yang sama membaginya; daftar hadiah memberikannya (turnamen gugur menurut bagannya, turnamen bertahap menurut peringkat akhirnya). Hadiah kategori: di 'Hadiah kategori' setiap kategori (tab Kategori) mendapat hadiah ke-1, ke-2, …; hadiah itu diberikan kepada pemain terbaik kategori dalam peringkat yang sama dan tidak dibagi (tiebreak yang menentukan). 'Tanpa hadiah ganda' (bawaan): pemain hanya menerima satu hadiah, yang lebih tinggi, hadiah tempat jika jumlahnya sama; hadiah lainnya beralih ke pemain berikutnya. 'Ke satuan utuh' membulatkan ke bawah hadiah yang dibagi dan memberikan sisa satuan satu per satu kepada pemain berperingkat lebih tinggi. Turnamen beregu tidak memberikan hadiah kategori."
        }
      ]
    },
    {
      "id": "registration-management",
      "title": "Manajemen Pendaftaran",
      "icon": "📋",
      "items": [
        {
          "title": "Mengelola Registrasi Daring",
          "content": "Di bawah 'Registrasi', Anda dapat melihat semua pendaftaran online yang masuk. Anda dapat menyetujui atau menolak mereka secara individual atau dalam jumlah besar.",
          "badges": [
            "Approve",
            "Reject",
            "Bulk"
          ]
        },
        {
          "title": "Mengaktifkan / mematikan Registrasi",
          "content": "Dalam pengaturan turnamen, Anda dapat toggle pendaftaran online dan off. Setelah diaktifkan, link pendaftaran muncul pada halaman turnamen publik."
        }
      ]
    },
    {
      "id": "publishing",
      "title": "Penerbitan",
      "icon": "🌐",
      "items": [
        {
          "title": "Mempublikasikan Turnamen",
          "content": "Gunakan toggle Publish untuk membuat turnamen Anda terbuka. Selama turnamen tidak diterbitkan, hanya terlihat untuk log-in pengguna dengan akses."
        },
        {
          "title": "Slug Publik",
          "content": "Masukkan siput yang dapat dibaca untuk URL yang bersih (misalnya, / publik / turnamen / klub-kejuaraan-2026). Tanpa slug, ID internal digunakan."
        },
        {
          "title": "Apa yang menjadi Publik?",
          "content": "Klasemen, pasangan, tabel silang, daftar pemain, dan jadwal bulat. Opsional juga pendaftaran online dan portal pemain."
        },
        {
          "title": "Notifikasi Push untuk Pemain",
          "content": "Pemain, orang tua, dan pelatih dapat menggunakan “Beri tahu saya” di halaman turnamen publik untuk diberi tahu saat suatu babak dipasangkan. Anda tidak perlu melakukan apa pun: tidak ada langkah publikasi, notifikasi terkirim beberapa detik setelah babak disimpan. Pratinjau pasangan tidak mengirim apa pun; turnamen yang belum dipublikasikan dan salinan uji tidak pernah mengirim apa pun. Saat Anda mengubah pasangan, hanya pemain yang terdampak yang mendapat notifikasi “diubah”; saat Anda menghapus babak, pemainnya mendapat “ditarik”. Anda tidak melihat siapa yang mengikuti — langganan bersifat anonim. Setelah cadangan dipulihkan, semua orang harus mengikuti lagi. Tombol hanya muncul jika operator situs telah mengatur push."
        }
      ]
    },
    {
      "id": "reports-exports",
      "title": "Laporan & Ekspor",
      "icon": "🖨️",
      "items": [
        {
          "title": "Tabel Silang",
          "content": "Hasilkan print- siap silang dengan semua hasil. Ideal untuk posting di tempat dan untuk klub situs."
        },
        {
          "title": "Statistik",
          "content": "Statistik turnamen dengan gambaran lebih dari distribusi hasil, pengembangan rating, dan metrik lainnya."
        },
        {
          "title": "Tata Letak Laporan Kustom",
          "content": "Buat dan simpan tata letak kolom gubahan untuk laporan. Pilih kolom mana (nama, klub, peringkat, titik, tiebreaks, dsb.) muncul sesuai urutan.",
          "badges": [
            "Custom Layouts"
          ]
        },
        {
          "title": "Ekspor Excel",
          "content": "Ekspor daftar pemain, klasemen, dan hasil sebagai berkas Excel."
        }
      ]
    },
    {
      "id": "kiosk-setup",
      "title": "Pengaturan Kiosk (tampilan aula)",
      "icon": "📺",
      "items": [
        {
          "title": "Halaman pengaturan",
          "content": "Pada / publik / kiosk / < siput > / setup ada sebuah bentuk publik yang membangun URL kiosk: kotak centang untuk tampilan (pasangan, klasemen, hasil terbaru, tabel silang, bagan sistem gugur, klasemen tim), rotasi aktif / nonaktif, interval (5-600), judul gubahan, dan URL eksternal untuk embed. 'Luncurkan kiosk' membuka URL dalam tab baru yang dapat Anda jalankan layar penuh.",
          "badges": [
            "Setup",
            "Stateless"
          ]
        },
        {
          "title": "Parameter URL",
          "content": "Konfigurasi sepenuhnya berada di parameter query — tidak perlu baris DB. Contoh: /public/kiosk/<slug>?views=pairings,standings,latest&rotate=1&interval=30&submit=1. Anda dapat menyimpan satu URL per TV (mis. Aula A: pasangan + klasemen; Aula B: bagan sistem gugur + iframe sponsor).",
          "badges": [
            "Query params"
          ]
        },
        {
          "title": "Entri hasil oleh pemain (submit=1)",
          "content": "Untuk turnamen individu, 'kirim = 1' memungkinkan dialog tap- to- pencarian. Pemain mengetuk nama mereka, melihat pasangan mereka, dan melaporkan hasilnya. Pengiriman mendarat di / turnamen / < id > / hasil dengan 'Kiosk' lencana, menunggu persetujuan Anda. Turnamen tim tetap baca. Hanya di kiosk.",
          "badges": [
            "Tap-to-submit",
            "Pending"
          ]
        },
        {
          "title": "Menyematkan halaman eksternal",
          "content": "Anda dapat memutar laman web yang sewenang-wenang antara tampilan turnamen (halaman sponsor, jadwal, federasi). Mereka tertanam sebagai iframe - beberapa situs memblokir ini melalui X- Frame-Options / CSP, yang permukaan terlihat pada waktu-jalan."
        },
        {
          "title": "Segarkan",
          "content": "Kiosk mengambil data setiap detik 'interval' di latar belakang. Pasangan dan hasil baru muncul secara otomatis tanpa penyegaran manual."
        }
      ]
    },
    {
      "id": "dwz-trf-export",
      "title": "Ekspor DWZ, TRF & SWT",
      "icon": "📤",
      "items": [
        {
          "title": "Ekspor DWZ (XML Wertungsportal)",
          "content": "Ekspor turnamen sebagai berkas turnamen DWZ (skema DSB_DWZ_TournamentReport 2.5) untuk pelaporan ke Wertungsportal Federasi Catur Jerman (DSB). Berkas berisi semua data pemain dan partai dalam format resmi dan tersedia untuk semua jenis turnamen.",
          "badges": [
            "DSB",
            "Wertungsportal"
          ]
        },
        {
          "title": "Ekspor TRF",
          "content": "Ekspor dalam format TRF (Tournament Report File) untuk perhitungan rating FIDE. Format standar untuk turnamen internasional.",
          "badges": [
            "FIDE",
            "TRF"
          ]
        },
        {
          "title": "Ekspor SWT (SwissChess, eksperimental)",
          "content": "Ekspor turnamen sebagai file SwissChess .SWT untuk melanjutkannya di SwissChess atau menyerahkannya dari sana: turnamen perorangan dan beregu sistem Swiss dan round robin; WAM diunduh sebagai ZIP dengan satu file .SWT per grup, dan turnamen bertahap menawarkan satu file per tahapan Swiss atau round robin. Turnamen sistem gugur tidak diekspor. Ekspor ini eksperimental: sejauh ini hanya diperiksa dengan mengimpornya kembali, belum di SwissChess sendiri. Sebelum mengunduh, sebuah dialog menampilkan apa yang dipendekkan atau dihilangkan — buka file di SwissChess dan periksa daftar, tabel silang, dan hasil sebelum Anda mengandalkannya.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        }
      ]
    },
    {
      "id": "backup-utilities",
      "title": "Cadangan & Utilitas",
      "icon": "🛠️",
      "items": [
        {
          "title": "Cadangan Turnamen",
          "content": "Buat backup lengkap turnamen Anda sebagai file. Berisi semua pemain, babak, pasangan, dan hasil."
        },
        {
          "title": "Duplikasi Turnamen",
          "content": "Buat salinan turnamen yang sudah ada dengan semua pengaturan dan pemain, tetapi tanpa babak. Ideal untuk turnamen berulang. Salinan uji juga dapat membawa babak dan hasil, untuk mencoba sesuatu tanpa menyentuh aslinya."
        },
        {
          "title": "Ubah Format Turnamen",
          "content": "Ubah turnamen ke format lain dalam keluarganya — perorangan atau beregu (misalnya Swiss → Round Robin). Sebelum babak 1, seluruh turnamen diubah. Setelah babak dimainkan, babak tersebut dipertahankan dan babak berikutnya dipasangkan dengan sistem baru; sistem gugur ditambahkan sebagai tahap baru setelah seleksi. Perubahan yang tidak mungkin (misalnya dari turnamen gugur atau ke WAM) ditolak dengan penjelasan dan jalan keluar."
        },
        {
          "title": "Pecah Turnamen",
          "content": "Pisahkan turnamen ke berbagai turnamen - misalnya, oleh kategori atau kelompok. Berguna untuk turnamen dengan kelas rating terpisah.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "wam-tournaments",
      "title": "Turnamen WAM",
      "icon": "🎯",
      "items": [
        {
          "title": "Pembagian Kelompok",
          "content": "Dalam mode WAM Anda pertama kali membagi lapangan menjadi kelompok. Dialog 'Assign Groups' menawarkan serpentine, sekuensial, dan distribusi acak. Ukuran kelompok seimbang secara otomatis.",
          "badges": [
            "Serpentine",
            "Sequential",
            "Random"
          ]
        },
        {
          "title": "Alur",
          "content": "WAM berjalan dalam beberapa fase: pembagian grup → kompetisi setengah kompetisi di dalam grup (seluruh jadwal sekaligus) → opsional fase gugur → peringkat akhir. Fase gugur adalah tahap tersendiri dengan pasangan, hasil, dan tab klasemennya sendiri."
        },
        {
          "title": "Klasemen Kelompok",
          "content": "Setiap kelompok memiliki meja masing-masing berdiri dengan titik dan istirahat. Halaman turnamen publik membuat semua tabel kelompok berdampingan, dan peringkat akhir menggabungkan mereka dengan aturan yang dikonfigurasi."
        },
        {
          "title": "Fase Sistem Gugur dalam WAM",
          "content": "Setelah babak grup dimainkan, ubah WAM menjadi sistem gugur di halaman ikhtisar; babak grup yang belum dimainkan dihapus setelah Anda mengonfirmasi. Dari setiap grup lolos jumlah pemain yang sama (paling banyak sejumlah pemain aktif grup terkecil), juara grup lebih dulu dan ditempatkan bersilang antargrup: dengan dua grup A1 bertemu B2 dan B1 bertemu A2. Dengan jumlah grup genap, dua pemain dari grup yang sama tidak pernah bertemu di babak gugur pertama; dengan jumlah ganjil hal itu bisa terjadi. Bagan dipasangkan seperti sistem gugur lainnya (eliminasi tunggal atau ganda); pemain yang tidak lolos diurutkan di peringkat akhir menurut posisi grupnya."
        }
      ]
    },
    {
      "id": "knockout-tournaments",
      "title": "Turnamen Sistem Gugur",
      "icon": "🥇",
      "items": [
        {
          "title": "Unggulan & Pembuatan Bagan",
          "content": "Untuk turnamen KO Anda memilih metode bibit (dengan rating, acak, atau manual). Pohon bagan dibuat dari sana - untuk kekuatan non--of-dua bidang, bye ditempatkan di babak 1. Tim Knockout (Knockout _ Team) juga didukung.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "Kelolosan",
          "content": "Setelah setiap babak, pemenang lolos secara otomatis ke babak bagan berikutnya. Untuk Tim Knockout, hasil tim (poin papan atau poin pertandingan, tergantung pada konfigurasi) drive kemajuan."
        },
        {
          "title": "Perebutan Juara 3",
          "content": "Perebutan juara 3 antara pecundang semifinal dapat diaktifkan. Ini dipasangkan secara paralel dengan final dan dihitung dalam peringkat akhir.",
          "badges": [
            "Optional"
          ]
        }
      ]
    },
    {
      "id": "collaborator-permissions",
      "title": "Kolaborator & Izin",
      "icon": "🤝",
      "items": [
        {
          "title": "Mengundang Kolaborator",
          "content": "Anda dapat mengundang wasit lain sebagai kolaborator di turnamen Anda. Layar setup menunjukkan daftar kolaborator dengan lencana peran. Pencarian mendukung paginasi sehingga semua wasit dapat ditemukan bahkan di federasi yang lebih besar.",
          "badges": [
            "Collaborators"
          ]
        },
        {
          "title": "Izin FULL",
          "content": "Dengan izin FULL seorang kolaborator dapat melakukan apapun yang Anda bisa: mengubah pengaturan turnamen, pengkonfigurasi sisa waktu, mengundang kolaborator lebih lanjut.",
          "badges": [
            "FULL"
          ]
        },
        {
          "title": "Izin OPERATIONS",
          "content": "OPERASI memungkinkan kolaborator menjalankan turnamen hidup - membuat babak, memasukkan hasil, menambahkan pemain, mengelola registrasi, menjalankan check-in - tanpa mengubah pengaturan pembentukan turnamen. Ideal untuk asisten wasit pada hari pertandingan.",
          "badges": [
            "OPERATIONS"
          ]
        }
      ]
    },
    {
      "id": "swt-import-update",
      "title": "Impor dan perbarui dari file SwissChess",
      "icon": "🔄",
      "items": [
        {
          "title": "File yang mana?",
          "content": "File turnamen (.SWT) seperti disimpan SwissChess di folder turnamen, bukan file .SWK, .TMP, atau .BAK. Cadangan babak (.R01, .R02, …) dapat dipakai jika namanya diubah menjadi .SWT. Turnamen Swiss dan round robin perorangan, Swiss beregu dan round robin beregu; tidak ada file sistem gugur; maksimal 2 MiB. File SwissChess 8 dikenali; file dengan tata letak lain ditolak disertai penjelasan (apa yang ditemukan, di mana: babak, papan, pemain; file apa yang diharapkan, dan apa yang harus dilakukan), tidak pernah salah dibaca.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        },
        {
          "title": "Perbarui turnamen dari filenya",
          "content": "Jika Anda menjalankan turnamen di SwissChess, unggah file .SWT-nya setelah setiap pairing atau pemasukan hasil dengan “Perbarui dari SWT” (ikhtisar turnamen, atau di atas pairing): turnamen menjadi cermin dari file. Sebelum apa pun ditulis, dialog menampilkan setiap perubahan: pemain yang dikenali, ditambahkan, dihapus, mengundurkan diri, serta babak dan hasil yang berubah. Pemain dicocokkan satu per satu: FIDE ID, ID orang DSB (PKZ), ZPS dan nomor anggota, nama dengan tanggal lahir, nama unik; tidak pernah ditebak. Pemain yang dikenali mempertahankan tautan profil, check-in, dan pendaftarannya; pengaturan turnamen (nama, tiebreak, visibilitas, acara) tetap. Cadangan “Sebelum pembaruan SWT” disimpan lebih dulu dan dapat mengembalikan semuanya.",
          "badges": [
            "SwissChess",
            "Mirror"
          ]
        },
        {
          "title": "Saat pembaruan ditolak atau meminta konfirmasi",
          "content": "Ditolak (tidak ada yang berubah, pesan menyebut baris yang bermasalah): dua pemain dengan nama sama tanpa FIDE ID, PKZ, atau tanggal lahir, satu ID muncul dua kali, dua tim dengan nama sama, file jenis lain (perorangan, bukan beregu; jumlah papan berbeda), turnamen sistem gugur, WAM, atau multi-tahap. Ditanyakan (konfirmasi sekali): pembaruan pertama turnamen yang tidak dibuat dari file, turnamen yang sudah selesai, file yang hanya sedikit pemainnya dikenali, file yang lebih lama daripada yang sudah dimasukkan di sini, dan penghapusan pemain yang memiliki akun, pendaftaran, atau check-in. Tips: beri pemain FIDE ID, PKZ, atau tanggal lahir di SwissChess, sehingga setiap unggahan mengenali mereka dengan pasti.",
          "badges": [
            "Explained"
          ]
        }
      ]
    },
    {
      "id": "trf-import-tournament",
      "title": "Buat Turnamen dari TRF",
      "icon": "📥",
      "items": [
        {
          "title": "Impor TRF FIDE",
          "content": "Dialog impor TRF memungkinkan Anda membuat sebuah turnamen lengkap dari TRF FIDE (Berkas Laporan Turnamen) - termasuk pemain, babak, pasangan, dan hasil. Berguna untuk melanjutkan turnamen dimulai dari alat lain, atau mengimpor turnamen arsip untuk dianalisa. File SwissChess .SWT juga dapat diimpor langsung dengan 'Impor SWT' di halaman turnamen: turnamen perorangan dan beregu sistem Swiss dan round robin (file grup WAM diimpor sebagai round robin), tanpa file sistem gugur; pengaturan tiebreak tidak diambil dari file, dan penilaian tim dibaca dari file jika file menampilkannya, jika tidak, digunakan poin pertandingan 2-1-0.",
          "badges": [
            "FIDE",
            "TRF",
            "Import"
          ]
        },
        {
          "title": "Status Disimpulkan dari Babak",
          "content": "Turnamen impor sekarang mendapatkan status yang benar bukannya selalu 'SEtup': semua babak dimainkan KOMPLESI, beberapa IVIN _ PROGRESS, tidak ada SEtup. Jika turnamen selesai tidak memiliki tanggal akhir, itu diisi ulang dari tanggal awal - jika tidak TRF diimpor selesai acara akan diam-diam menghilang dari pendaratan publik.",
          "badges": [
            "Auto-status"
          ]
        },
        {
          "title": "Format Tanggal Jerman (DD.MM.YYYY)",
          "content": "Pengimpor sekarang juga mengakui format bertitik-titik Jerman 'DDMMYYYY' digunakan oleh Swiss- Chess dalam berkas TRF - tidak hanya tanggal ISO.",
          "badges": [
            "Swiss-Chess"
          ]
        }
      ]
    },
    {
      "id": "arbiter-profile",
      "title": "Profil Wasit Publik",
      "icon": "🪪",
      "items": [
        {
          "title": "Halaman Profil /public/arbiters/…",
          "content": "Secara opsional membuat profil wasit publik: daftar pagarasi yang dapat disaring, statistik, branding, dan link sosial. Default visibilitas ke privat - Anda memilih secara sengaja dari / akun / profile.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Klaim Alias TRF",
          "content": "TRF impor mengumpulkan nama wasit kepala sebagai ArbiterAlias entri - setiap varian casing. Klaim alias pada profil Anda dan semua turnamen yang cocok berkumpul di bawah identitas Anda.",
          "badges": [
            "Hybrid identity"
          ]
        },
        {
          "title": "Halaman Stub untuk Nama Yang Tidak Diklaim",
          "content": "Alias yang tidak diklaim masih mendapatkan stub publik ringan dengan sebuah 'profil klaim' CTA, sehingga sistem tetap browseable bahkan sebelum profil aktif diatur."
        },
        {
          "title": "Pengaturan Profil (/account/profile)",
          "content": "/ account / profile adalah tempat Anda mengelola visibilitas, siput, identitas, branding (logo, warna aksen), link sosial, dan daftar ArbiterAliases Anda. Slugs unik - konflik permukaan sebagai 409 'slugTaken'."
        },
        {
          "title": "API & Feed Publik",
          "content": "Setiap wasit menyediakan APIs publik (turnamen, statistik) plus iCal dan RSS feed, siap untuk embed di situs klub atau berlangganan kalender.",
          "badges": [
            "iCal",
            "RSS"
          ]
        }
      ]
    },
    {
      "id": "danger-zone",
      "title": "Zona Bahaya (Reset & Hapus)",
      "icon": "💣",
      "items": [
        {
          "title": "Siapa Boleh Melakukan Apa",
          "content": "Reset dan Hapus duduk di bagian bawah halaman / edit dan hanya terlihat ke OWNER - kolaborator dengan FULL tidak dapat memicunya. Kedua tindakan membutuhkan mengetik siput persis; server memeriksa kembali siput sebelum bermutasi.",
          "badges": [
            "OWNER-only",
            "Slug-confirm"
          ]
        },
        {
          "title": "Reset: Membuang Jalannya Turnamen",
          "content": "Reset menulis auto- backup pertama, kemudian transkasional membuang semua babak (pasangan, pasangan papan, pengecualian, submission hasil), pasangan terlarang, registrasi, check-ins, dan token magic-link. Pemain, tim, anggota, dan setiap meja konfigurasi disimpan. Status kembali ke SEtup.",
          "badges": [
            "Reset",
            "Backup"
          ]
        },
        {
          "title": "Hapus: Hapus Semuanya",
          "content": "Hapus semua turnamen. Sebelum Anda dapat mengkonfirmasi Anda harus men-download cadangan JSON - TournamentBackup hang off turnamen dan jika tidak akan cascade dengan itu. Dialog ini menunjukkan ringkasan dampak beton ('7 babak, 224 partai, 64 pemain akan dihapus).",
          "badges": [
            "Delete"
          ]
        },
        {
          "title": "Peringatan Cadangan Otomatis Mati",
          "content": "Jika auto- backup dinonaktifkan, dialog Reset memanggil secara eksplisit - Anda masih dapat melanjutkan, tetapi pilihan secara sadar."
        }
      ]
    },
    {
      "id": "stage-pipeline",
      "title": "Turnamen Multi-Tahap: Membangun Pipeline",
      "icon": "🔗",
      "items": [
        {
          "title": "Apa itu tahap?",
          "content": "Sebuah turnamen dapat terdiri dari beberapa tahapan berturut-turut — misalnya kualifikasi Swiss yang diikuti dengan final sistem gugur. Itu tetap satu turnamen dengan satu alamat publik; babak, pasangan, dan kedudukan bergantung pada tahapnya masing-masing. Turnamen klasik tidak terpengaruh: secara internal mereka hanya mempunyai satu tahap. Hingga delapan tahap dimungkinkan.",
          "badges": [
            "1 tournament",
            "max. 8 stages"
          ]
        },
        {
          "title": "Membuat alur di wizard",
          "content": "Langkah tipe penyihir menawarkan kartu 'Multi-tahap'. Penyusun tahap kemudian muncul: satu kartu per tahap dengan nama, sistem, jumlah babak dan blok konfigurasi yang dapat dilipat, dapat disusun ulang dengan drag dan drop. Setiap kartu kecuali kartu terakhir memiliki strip transisi; yang terakhir diberi lencana sebagai peringkat terakhir.",
          "badges": [
            "Wizard",
            "Drag and drop"
          ]
        },
        {
          "title": "Templat",
          "content": "Tiga templat mengisi pembuatnya dalam satu klik: 'Kualifikasi + final' (Swiss sebagai kualifikasi, lalu KO), 'Grup + KO' (grup round-robin, pemimpin grup maju ke babak sistem gugur) dan 'Turnamen Penempatan' (Swiss, lalu bagan yang memperebutkan setiap tempat). Semuanya tetap dapat diedit setelahnya.",
          "badges": [
            "3 templates"
          ]
        },
        {
          "title": "Asisten saran",
          "content": "Masukkan jumlah pemain atau tim yang diharapkan — opsional jumlah babak yang tersedia sebagai anggaran — dan asisten mengusulkan pembagian yang cocok, misalnya. 'x babak Swiss, lalu sistem gugur dengan n' teratas. 'Terapkan' mengubah saran menjadi beberapa tahapan; 'Singkirkan' membuangnya."
        },
        {
          "title": "Sistem per tahap",
          "content": "Tersedia per tahap: sistem Swiss, round-robin (opsional dibagi menjadi 2 sampai 26 grup, opsional dua putaran), sistem gugur, bagan penentuan peringkat, serta varian beregu: Swiss beregu, round-robin beregu, dan sistem gugur beregu. Aturan: tahap beregu dan perorangan tidak boleh langsung berurutan, bagan penentuan peringkat tidak bisa menjadi tahap pertama dan saat ini hanya untuk turnamen perorangan. WAM tidak ditawarkan di sini: turnamen WAM mendapat tahap gugurnya dengan diubah menjadi sistem gugur setelah babak grup dimainkan (lihat Turnamen WAM).",
          "badges": [
            "Individual",
            "Team"
          ]
        },
        {
          "title": "Aturan transisi per tahap",
          "content": "Setiap tahap kecuali yang terakhir memerlukan aturan peralihan: berapa yang lolos ('K teratas', minimal 2, atau 'K teratas per grup', minimal 1 per grup) dan bagaimana mereka diunggulkan di tahap berikutnya — 'pertahankan peringkat', 'silangkan grup (ular)', 'peta unggulan tetap' atau 'manual saat penutupan'. Tahap yang dibagi grup harus memakai 'K teratas per grup'. Tahap gugur menerima berapa pun jumlah yang lolos: unggulan teratas mendapat bye hingga pangkat dua berikutnya. Hanya bagan penentuan peringkat yang disetel 'tolak dan laporkan' yang memerlukan pangkat dua — kecuali dengan aturan seri 'semua yang seri lolos'.",
          "badges": [
            "Top K",
            "Seeding"
          ]
        },
        {
          "title": "Alur dikunci setelah babak 1 ada",
          "content": "Tahapan dapat dibuat, disusun ulang, dan dihapus saat turnamen sedang disiapkan dan belum ada babak yang dibuat; setelah itu pipa dikunci. Sistem pemasangan suatu tahapan tidak dapat diubah dalam hal apa pun, dan tahapan terakhir yang tersisa tidak dapat dihapus. Pembuatnya terus memvalidasi dan menandai masalah pada kartu yang menyebabkan masalah tersebut.",
          "badges": [
            "Setup lock"
          ]
        }
      ]
    },
    {
      "id": "stage-transitions",
      "title": "Turnamen Multi-Tahap: Transisi & Peringkat Akhir",
      "icon": "🏁",
      "items": [
        {
          "title": "Langkah tahap",
          "content": "Halaman pasangan menunjukkan stepper dengan setiap tahap, statusnya (tertunda, aktif, selesai), jumlah babak yang dimainkan dan lencana babak penentuan jika berlaku. Babak hanya dibuat dalam tahap aktif; kontrol generasi disembunyikan di tab tahapan lainnya."
        },
        {
          "title": "Mengonfirmasi peserta yang lolos",
          "content": "Setelah sebuah tahapan dimainkan, 'Tutup tahapan → tinjau kemajuan' muncul. Dialog menunjukkan tabel dengan garis potong, peserta yang lolos dan peserta yang tersingkir, tiebreak yang diputuskan, ditambah unggulan tahap berikutnya atau bagan babak pertama. Hanya setelah 'Konfirmasi kemajuan', babak berikutnya dapat dibuat. Jika sementara itu klasemen berubah, pratinjau akan dimuat ulang dan harus dikonfirmasi lagi.",
          "badges": [
            "Preview",
            "Confirmation"
          ]
        },
        {
          "title": "Hasil seri di batas lolos",
          "content": "Tiga kebijakan yang dapat dikonfigurasi: 'tiebreak memutuskan' (default — jika setiap tiebreak juga sama, Anda memilih sendiri peserta yang lolos), 'babak penentuan' (tahap babak penentuan disisipkan) dan 'semua peserta yang seri maju' (bagan diisi dengan bye hingga pangkat dua berikutnya). Peserta yang mengundurkan diri tidak pernah maju; peserta aktif berikutnya naik dan dialog mengatakan demikian.",
          "badges": [
            "Tiebreak",
            "Playoff",
            "All advance"
          ]
        },
        {
          "title": "Tahap babak penentuan",
          "content": "Babak penentuan antara dua peserta dihasilkan sebagai babak sistem gugur dan oleh karena itu termasuk dalam rantai tiebreak sistem gugur yang dikonfigurasi jika seri; tiga atau lebih peserta memainkan satu round-robin. Peserta lolos yang sudah ditentukan akan segera dimasukkan ke tahap berikutnya, dan pemenang babak penentuan akan ditambahkan kemudian. Jika beberapa kelompok seri di batas lolosnya masing-masing sekaligus, hanya pemilihan manual yang dimungkinkan; babak penentuan tim berlaku dengan tepat dua tim.",
          "badges": [
            "2 = knockout",
            "3+ = round-robin"
          ]
        },
        {
          "title": "Seleksi manual, pembukaan kembali, jejak audit",
          "content": "Anda juga dapat mengatur peserta yang lolos secara manual dalam dialog; pilihan yang menyimpang dari pesanan yang dihitung dikonfirmasi sekali lagi dan dicatat dengan nama Anda. 'Pembukaan kembali tahap' membatalkan penutupan — peserta lolos yang dikonfirmasi akan dibuang dan tahap berikutnya kehilangan daftar pemainnya. Itu hanya berfungsi ketika babak berikutnya (atau babak penentuan yang disisipkan) belum memiliki babak. Kedua tindakan tersebut muncul di log aktivitas sebagai 'tahap ditutup' / 'tahap dibuka kembali'.",
          "badges": [
            "Audit",
            "Reopen"
          ]
        },
        {
          "title": "Babak penentuan peringkat",
          "content": "Bagan penentuan peringkat dimainkan di setiap tempat, bukan hanya pemenangnya: yang kalah tetap bermain untuk tempat yang lebih rendah, babaknya diberi label 'babak penempatan n' dan pertandingan individu dibaca seperti 'pertandingan untuk tempat 5'. Hal ini membutuhkan kekuatan dua bidang — di pembuatnya Anda memilih antara 'pad with byes' dan 'reject and report'. Bye diberikan kepada unggulan teratas."
        },
        {
          "title": "Tampilan tahap, peringkat akhir & ekspor",
          "content": "Halaman turnamen publik, pasangan, dan tabel silang semuanya mendapatkan strip tab tahap; babak sistem gugur menunjukkan bagan, bukan tabel silang. Setelah tahap terakhir selesai, tab 'Peringkat akhir' menggabungkan setiap tahap: siapa pun yang mendapat peringkat lebih jauh di depan semua orang yang tereliminasi lebih awal. Ekspor Excel menulis satu lembar per tahap ditambah satu lembar keseluruhan (dengan spanduk sebagian klasemen saat turnamen masih berjalan). TRF16 hanya dapat membawa satu tahapan per file, sehingga ikhtisar turnamen menunjukkan satu tombol TRF per tahapan yang dapat diekspor (hanya tahapan Swiss dan round-robin — tidak ada babak sistem gugur, penentuan peringkat, atau babak penentuan). Sebaliknya, ekspor DWZ mencakup keseluruhan turnamen di semua tahapan.",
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
      "title": "Varian Sistem Gugur: Gugur Ganda & Tiebreak",
      "icon": "🌳",
      "items": [
        {
          "title": "Gugur tunggal dan gugur ganda",
          "content": "Di bawah 'Pengaturan Knockout' Anda memilih format bagan: gugur tunggal atau gugur ganda. Dalam eliminasi ganda, pecundang dari kelompok pemenang akan masuk ke kelompok pecundang dan hanya keluar setelah kekalahan kedua; yang kalah pada babak pemenang bertemu dengan pemenang pada babak pecundang sehingga tidak ada pertandingan ulang dalam waktu dekat. Eliminasi ganda belum tersedia untuk KO tim — pengaturannya dapat disimpan, tetapi pembuatan babak 1 kemudian ditolak.",
          "badges": [
            "Single",
            "Double",
            "Team: single only"
          ]
        },
        {
          "title": "Mode grand final",
          "content": "Hanya eliminasi ganda: dengan 'single final (no reset)' pemenang grand final memenangkan turnamen meskipun berasal dari kelompok yang kalah. Dengan 'bracket reset (fair double final)', satu pertandingan ulang dijadwalkan jika pemain dari bagan kalah memenangkan grand final pertama — maka keduanya memiliki tepat satu kekalahan. Grand final yang seri selalu harus diputuskan secara manual.",
          "badges": [
            "Single final",
            "Bracket reset"
          ]
        },
        {
          "title": "Kebijakan tiebreak untuk pertandingan seri",
          "content": "Empat mode: 'manual' (wasit memilih pemenang), 'hanya armageddon', 'blitz playoff → armageddon' dan 'rantai FIDE: cepat → blitz → armageddon'. Tahapan cepat dan kilat masing-masing adalah dua pertandingan, armageddon adalah salah satunya. Armageddon bersifat asimetris: Putih harus menang, hasil imbang dihitung sebagai kemenangan Hitam — itulah sebabnya rantai selalu berakhir di sana. Kontrol waktu untuk rapid, blitz, dan armageddon (Putih/Hitam) dikonfigurasikan di samping.",
          "badges": [
            "MANUAL",
            "ARMAGEDDON",
            "BLITZ",
            "FIDE"
          ]
        },
        {
          "title": "Bagaimana babak tiebreak berjalan",
          "content": "Saat Anda membuat babak berikutnya, sistem akan membuat babak tiebreak terpisah untuk pertandingan seri saja — hanya berisi pasangan yang terkena dampak dan diberi label berdasarkan tahapannya (babak penentuan rapid, babak penentuan blitz, armageddon). Mainkan babak itu, lalu buat babak berikutnya lagi. Untuk tim, putar ulang cepat dan cepat di semua papan sementara armageddon hanya ada di papan 1, dengan peluang seri untuk tim tamu."
        },
        {
          "title": "Menentukan pertandingan seri secara manual",
          "content": "Dalam mode 'manual' — atau setelah rantai habis — sistem melaporkan bahwa setidaknya satu pertandingan berakhir seri. Dialog 'Selesaikan pertandingan sistem gugur yang seri' memungkinkan Anda memilih pemenang per pertandingan dan melanjutkan babak berikutnya dari sana. Keputusan tersebut diaudit dan dapat ditimpa dengan memilih kembali."
        },
        {
          "title": "Apa yang terkunci setelah babak 1",
          "content": "Segera setelah babak 1 dipasangkan, format bagan, jumlah partai per pertandingan, dan metode unggulan dikunci (HTTP 409); kebijakan tiebreak dan kontrol waktunya tetap dapat diedit. Editor unggulan manual drag-and-drop hanya tersedia untuk KO individu dengan metode unggulan 'manual' dan sebelum babak pertama. Di dalam jalur multi-tahap, babak sistem gugur mengambil unggulan peserta lolosnya dari transisi, sehingga metode unggulan turnamen tidak berlaku di sana.",
          "badges": [
            "Lock",
            "409"
          ]
        },
        {
          "title": "Tampilan dan label babak",
          "content": "Pada halaman pemasangan, Anda dapat beralih antara pohon bagan dan daftar babak; dalam gugur ganda, bagan pemenang, bagan kalah, dan grand final ditampilkan secara terpisah. Bagan publik berada di /public/tournaments/<slug>/bracket. Label babak diturunkan: final, semi-final, perempat final, jika tidak 'babak 16/32/…', ditambah 'pecundang R n', 'grand final', 'grand final (reset)' dan 'pertandingan untuk tempat ke-3'."
        }
      ]
    },
    {
      "id": "dwz-reports",
      "title": "DWZ: Daftar, Pratinjau & File Laporan",
      "icon": "🧾",
      "items": [
        {
          "title": "Dari mana daftar DWZ berasal",
          "content": "Daftar DWZ tidak diunggah tetapi disinkronkan secara otomatis melalui antarmuka REST portal pemeringkatan federasi Jerman. Di /rating-lists, daftar DWZ muncul dengan masa berlakunya, jumlah pemain, dan tanggal impor; tombol unggah dan sinkronisasi ulang di sana hanya berlaku untuk daftar FIDE.",
          "badges": [
            "REST",
            "Sync-only"
          ]
        },
        {
          "title": "Sinkronisasi harian",
          "content": "Sinkronisasi DWZ berjalan setiap hari pukul 03:00 dan saat server dimulai jika daftar yang ada lebih lama dari tujuh hari. Jika data portal pemeringkatan tidak berubah sejak impor terakhir, impor akan dilewati — daftar yang terlihat 'tidak diperbarui' biasanya benar dan bukannya rusak. Impor ulang paksa hanya tersedia melalui pemicu tugas admin. Setiap proses menghasilkan entri pekerjaan; Impor DWZ dan FIDE saling mengunci sehingga server tidak pernah membawa dua impor besar sekaligus.",
          "badges": [
            "Daily 03:00",
            "Skip-if-unchanged"
          ]
        },
        {
          "title": "Pratinjau DWZ di dalam turnamen",
          "content": "Kolom 'Pratinjau DWZ' memperkirakan DWZ baru setelah setiap babak mengikuti peraturan pemeringkatan Jerman (koefisien pengembangan dengan akselerasi pemuda di bawah 20 dan pengereman di bawah DWZ 1300 pada skor negatif). Kemenangan WO dan bye diabaikan. Pemain yang tidak diberi peringkat hanya mendapatkan DWZ pertama setelah setidaknya lima pertandingan melawan lawan yang diberi peringkat. Dasarnya adalah peringkat yang dibekukan pada awal turnamen. Pratinjau tersebut secara eksplisit tidak resmi — evaluasi yang dilakukan oleh federasi sendiri bersifat otoritatif.",
          "badges": [
            "Unofficial",
            "First DWZ after 5 games"
          ]
        },
        {
          "title": "Indeks DWZ penting",
          "content": "DWZ ditampilkan sebagai 'peringkat - indeks' (misalnya 1900 - 65). Indeks membatasi seberapa jauh suatu peringkat dapat bergerak dan berasal dari daftar DWZ secara otomatis. Untuk pemain yang masuk secara manual tanpa indeks, pratinjau menggunakan batasan untuk pemain mapan, bukan batasan pemula yang sangat ketat. DWZ bernilai 0 berarti 'tidak ada peringkat nasional' — anggota federasi tanpa DWZ akan muncul dalam daftar."
        },
        {
          "title": "Membuat file laporan DWZ",
          "content": "'Ekspor DWZ' pada ikhtisar turnamen menghasilkan file XML untuk portal peringkat (skema DSB_DWZ_TournamentReport 2.5), untuk setiap jenis turnamen. Hanya babak yang telah selesai yang disertakan; babak tiebreak sistem gugur (cepat, blitz, armageddon) tidak termasuk, sedangkan tahap babak penentuan disertakan. Acara tim dilaporkan papan demi papan sebagai partai perorangan. Pengidentifikasi turnamen tetap stabil di seluruh ekspor berulang sehingga koreksi dapat dicocokkan.",
          "badges": [
            "Schema 2.5",
            "Rating portal"
          ]
        },
        {
          "title": "Apa yang dibutuhkan ekspor",
          "content": "Jika data wajib tidak ada, ekspor akan dibatalkan dengan daftar cacat yang nyata dan bukannya menghasilkan file yang tidak dapat digunakan: tempat, kontrol waktu, tanggal mulai, jumlah babak yang valid, setidaknya dua peserta, setidaknya satu partai yang dapat dinilai, ditambah tahun lahir dan peringkat awal yang unik untuk setiap pemain. Pesan tersebut menyebutkan nama pemain yang bersangkutan — isi data dan ekspor lagi.",
          "badges": [
            "Pre-flight check"
          ]
        },
        {
          "title": "Pencarian pemain federasi publik",
          "content": "Pencarian daftar DWZ juga berfungsi tanpa login (pendaftaran mandiri, pencarian pemain): setidaknya dua karakter, dibatasi hingga 30 permintaan per IP per menit. Seorang pemain federasi mempunyai satu rekor per klub — yang aktif bersifat otoritatif dan menentukan klub yang ditampilkan."
        }
      ]
    },
    {
      "id": "wizard-and-expert",
      "title": "Wizard & Mode Ahli",
      "icon": "🧭",
      "items": [
        {
          "title": "Wizard terpandu",
          "content": "Turnamen baru dibuat di /tournaments/new dalam lima langkah: jenis, dasar, format & babak, penilaian & tiebreak, tinjauan pembuatan &. Memilih kartu 'Multi-tahap' pada langkah tipe akan menambahkan langkah alur tahapan. Langkah peninjauan menunjukkan dengan tepat apa yang akan disimpan.",
          "badges": [
            "5 steps"
          ]
        },
        {
          "title": "Saran jumlah babak",
          "content": "Masukkan jumlah pemain yang diharapkan dan wizard menyarankan jumlah babak (misalnya 5 babak hingga 8 pemain, 7 hingga 32, 9 hingga 64). Angka tersebut bersifat penasehat dan tidak disimpan. Untuk turnamen round-robin dan knockout, jumlah babaknya diambil dari daftar pemain."
        },
        {
          "title": "Mode ahli",
          "content": "'Beralih ke mode ahli' membuka /turnamen/baru/ahli dengan bentuk yang sama dengan pengaturan turnamen — setiap tab di satu layar, tanpa panduan langkah demi langkah. Itu disimpan melalui jalur yang sama, jadi hasilnya sama.",
          "badges": [
            "All tabs"
          ]
        }
      ]
    },
    {
      "id": "live-broadcast",
      "title": "Siaran Partai Langsung",
      "icon": "🎥",
      "items": [
        {
          "title": "Tiga jenis sumber",
          "content": "Tab 'Siaran' adalah tempat Anda menyiapkan sumber langsung: 'URL PGN' (file PGN yang terus diperbarui sebagaimana diterbitkan oleh siaran DGT LiveChess, LiveChess Cloud atau Lichess), 'Unggahan PGN' (file hingga 2 MB; pengunggahan ulang menggantikan partai sebelumnya) atau 'DGT LiveChess' (koneksi langsung ke server LiveChess di jaringan venue, dengan tombol 'uji koneksi'). Interval pemungutan suara dapat dikonfigurasi.",
          "badges": [
            "PGN URL",
            "PGN upload",
            "DGT"
          ]
        },
        {
          "title": "Relai untuk instalasi cloud",
          "content": "Jika OpenPairing berjalan di cloud, ia tidak dapat menjangkau jaringan venue. Dalam hal ini, jalankan skrip relai yang dibundel (scripts/broadcast-relay.ts) di laptop turnamen dengan alamat LiveChess, URL penyerapan, dan token yang ditampilkan saat sumber dibuat; relai itu mendorong partai ke luar.",
          "badges": [
            "Relay",
            "Token"
          ]
        },
        {
          "title": "Mencocokkan partai dengan pasangan",
          "content": "Partai dicocokkan dengan pasangan dalam urutan berikut: pemetaan manual, lalu nomor papan dari PGN (dengan offset nomor papan yang dapat dikonfigurasi), dan terakhir pencocokan nama. Jika tetap ambigu, game tersebut ditandai sebagai tidak tertandingi dan tidak pernah dapat ditebak — Anda menetapkannya sendiri dalam dialog.",
          "badges": [
            "Offset",
            "Manual"
          ]
        },
        {
          "title": "Hasil dari siaran",
          "content": "Secara opsional, siaran dapat menyarankan hasil. Saran masuk ke antrean yang sama dengan kiriman pemain dan tidak pernah diterapkan secara otomatis — persetujuan tetap ada pada Anda.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Halaman partai publik",
          "content": "Penonton menyaksikan papan di /public/tournaments/<slug>/games: diagram, jam, hasil, dan penampil partai untuk menelusuri langkah; partai langsung diurutkan terlebih dahulu dan halaman disegarkan sendiri. PGN suatu babak atau keseluruhan turnamen dapat diunduh. Game Chess960 diurai dengan benar.",
          "badges": [
            "PGN download"
          ]
        }
      ]
    },
    {
      "id": "media-and-description",
      "title": "Gambar, Foto & Teks Turnamen",
      "icon": "🖼️",
      "items": [
        {
          "title": "Banner & galeri foto",
          "content": "Tab 'Media' adalah tempat Anda mengunggah spanduk untuk bagian atas halaman turnamen publik dan hingga 20 foto galeri (masing-masing 5 MB, JPEG/PNG/WebP; ukurannya diubah di sisi server dan disimpan sebagai WebP). Susun ulang dengan menyeret; keterangan adalah opsional.",
          "badges": [
            "max. 20 photos",
            "5 MB"
          ]
        },
        {
          "title": "Menyetujui foto pemain",
          "content": "Pemain dapat menyumbangkan fotonya sendiri melalui portal. Mereka hanya muncul setelah persetujuan Anda di bawah 'menunggu persetujuan'; hanya gambar galeri yang disetujui yang dapat dilihat publik. Teks dihilangkan dari sisi server HTML.",
          "badges": [
            "Moderation"
          ]
        },
        {
          "title": "Deskripsi turnamen",
          "content": "Tab 'Deskripsi' berisi editor teks kaya (judul, daftar, kutipan, tautan, tabel) untuk teks turnamen bentuk bebas yang ditampilkan di halaman publik. Teksnya dapat dipertahankan dalam bahasa Jerman dan Inggris."
        },
        {
          "title": "Mengimpor pengumuman yang sudah ada",
          "content": "Daripada mengetik ulang, unggah pengumuman yang sudah ada dalam format.docx,.odt,.pdf, atau.rtf (maks. 10 MB). Teks diubah dan tetap dapat diedit di editor; gambar tidak terbawa. Periksa sebelum menyimpan — impor menggantikan teks saat ini.",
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
      "title": "Log Aktivitas & Sanggahan Hasil",
      "icon": "📜",
      "items": [
        {
          "title": "Riwayat turnamen",
          "content": "Tab 'Aktivitas' mencatat setiap perubahan pada turnamen — mulai dari pembuatan pasangan hingga koreksi hasil hingga penutupan tahapan. Filter berdasarkan tingkat keparahan (info, pemberitahuan, kritis), aktor (wasit, sistem, pemain di portal), entitas dan rentang waktu; setiap entri diperluas menjadi perbandingan sebelum/sesudah. Pemilik dapat mengekspor log sebagai CSV.",
          "badges": [
            "Filters",
            "Diff",
            "CSV"
          ]
        },
        {
          "title": "Riwayat publik",
          "content": "Sebagian acara juga muncul di /public/tournaments/<slug>/activity. Bidang pribadi (email, telepon, tanggal lahir, alamat, keanggotaan, dan nomor FIDE) dihilangkan, dan acara internal tetap bersifat pribadi.",
          "badges": [
            "Redacted"
          ]
        },
        {
          "title": "Sanggahan hasil",
          "content": "Ketika seorang pemain menantang hasil yang sudah dikonfirmasi, perselisihan tercipta. /tournaments/<id>/disputes mencantumkan setiap kasus dengan babak, pemain, hasil yang diklaim, alasan dan status (menunggu keputusan, diselesaikan, ditolak). Halaman tersebut saat ini tidak ditautkan dari strip tab dan dibuka melalui alamatnya. Menyelesaikan perselisihan dapat menghasilkan hasil yang diperbaiki — hasil tersebut ditulis kembali ke dalam pasangan, hasil papan dan skor babak, dan diaudit.",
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
      "title": "Cadangan, Pemulihan & Impor",
      "icon": "💾",
      "items": [
        {
          "title": "Titik pemulihan otomatis",
          "content": "Sebelum operasi berisiko, sistem mengambil cadangannya sendiri. Pemicunya tercantum di samping: pembuatan pasangan, pembuatan ulang pasangan, pengeditan pasangan, penggantian hasil, penghapusan babak, impor pemain massal, konversi jenis, sebelum pemulihan — ditambah 'manual' untuk poin yang Anda buat sendiri.",
          "badges": [
            "Auto",
            "Manual"
          ]
        },
        {
          "title": "Memulihkan dan mengunduh",
          "content": "Di tab 'Cadangan', setiap titik dapat diunduh, dihapus, atau dipulihkan. Pemulihan akan menggantikan semua data turnamen saat ini dengan data cadangan — dialog menyatakan bahwa hal ini tidak dapat dibatalkan, dan titik 'sebelum pemulihan' diambil secara otomatis terlebih dahulu."
        },
        {
          "title": "Membuat turnamen dari file cadangan",
          "content": "Daftar turnamen menawarkan 'Impor cadangan': file cadangan JSON menjadi turnamen baru — berguna untuk mengambil alih turnamen dari instalasi lain atau membuat acara yang diarsipkan dapat dibaca kembali.",
          "badges": [
            "JSON"
          ]
        },
        {
          "title": "Mengimpor dari URL TRF",
          "content": "'Impor dari URL' mengambil file FIDE TRF langsung dari alamat publik (misalnya ekspor Lichess Swiss TRF atau tautan yang dibuat oleh SwissChess, JaVaFo, atau bbpPairings) dan membuat turnamen baru dengan pemain, babak, dan hasil. Hanya file TRF yang diterima; alamat internal diblokir dan ukuran serta durasi dibatasi.",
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
          "title": "Mengaktifkannya dan memilih mode",
          "content": "Tombol 'Chess960 (Fischer Random)' membuat setiap partai dimulai dari posisi awal yang diundi; pasangan, warna dan peringkat tidak berubah. Mode posisi menentukan seberapa sering posisi baru diambil: satu posisi untuk keseluruhan turnamen, satu posisi per babak (pilihan biasa) atau satu posisi per partai/papan.",
          "badges": [
            "Tournament",
            "Round",
            "Game"
          ]
        },
        {
          "title": "Nomor posisi",
          "content": "Posisi diidentifikasi dengan nomor Scharnaglnya 0 hingga 959; nomor 518 adalah posisi awal klasik. Untuk mode 'satu posisi untuk seluruh turnamen' Anda dapat menyematkan nomor tetap; membiarkan lapangan kosong akan menarik secara acak ketika babak 1 dibuat."
        },
        {
          "title": "Mengubah dan mengundi ulang",
          "content": "'Ubah posisi' memungkinkan Anda mengatur nomor lain untuk satu babak atau satu partai, memasukkan FEN Catur960 yang valid, mengundi ulang, atau mengundi ulang setiap partai dalam satu babak; FEN dapat disalin untuk papan dan display. Sakelar Chess960 sendiri terkunci setelah babak 1 dipasangkan — posisi per babak tetap dapat diubah.",
          "badges": [
            "FEN",
            "Redraw"
          ]
        }
      ]
    },
    {
      "id": "arbiter-tools",
      "title": "Lebih Banyak Alat untuk Hari Turnamen",
      "icon": "🧰",
      "items": [
        {
          "title": "Melihat turnamen wasit lain",
          "content": "Sebagai wasit, Anda dapat membaca setiap turnamen di platform — ikhtisar, pemain, tim, pasangan, kedudukan, laporan, dan pengaturan sebagai tampilan hanya tampilan, ditambah ekspor data TRF, DWZ, dan Excel. Area dengan data pribadi atau sensitif tetap tersembunyi: log aktivitas, daftar kolaborator, pencadangan, registrasi, check-in, media, dan perselisihan. Anda tidak dapat mengubah apa pun — hal ini memerlukan kepemilikan atau kolaborasi.",
          "badges": [
            "Read-only"
          ]
        },
        {
          "title": "Dasbor check-in & QR",
          "content": "Saat check-in diaktifkan, dasbor menghitung pemain yang check-in, tertunda, dan total serta menunjukkan metode per entri. 'Pindai kode QR' memeriksa pemain melalui kamera (kode ditandatangani dan diverifikasi di sisi server). 'Tandai orang yang tidak hadir sebagai tidak aktif' menandai setiap pemain yang belum melakukan check-in sebagai tidak aktif sekaligus, sehingga mereka tidak dipasangkan.",
          "badges": [
            "QR",
            "Absentees"
          ]
        },
        {
          "title": "Daftar periksa pra-pemasangan",
          "content": "Pada halaman pasangan, 'Daftar Periksa' membuka ikhtisar per pemain dengan skor, riwayat warna di semua babak, lawan sebelumnya termasuk skor mereka, dan status mengambang (melayang ke atas atau ke bawah). Ini adalah pemeriksaan klasik sebelum pasangan dipublikasikan.",
          "badges": [
            "Colours",
            "Floats"
          ]
        },
        {
          "title": "Mengisi otomatis jadwal",
          "content": "Di tab 'Jadwal', 'IsiOtomatis' memperoleh setiap tanggal babak dari tanggal mulai, waktu mulai, dan interval (harian, setiap 2 hari, mingguan, atau jumlah jam bebas). Tanggal individual dapat ditimpa setelahnya; 'Hapus' mengatur ulang semuanya."
        },
        {
          "title": "Memindahkan pemain ke turnamen saudara",
          "content": "Jika seseorang mendaftar di bagian yang salah, 'Pindahkan' akan memindahkannya ke turnamen lain di acara yang sama. Itu hanya berfungsi ketika tidak ada turnamen yang memulai babaknya; peringkat awal, penugasan dewan, dan peringkat awal yang dibekukan dihitung ulang di tujuan, dan perpindahan tersebut diaudit.",
          "badges": [
            "before round 1",
            "same event"
          ]
        }
      ]
    },
    {
      "id": "pre-round-one-and-ux",
      "title": "Pemeriksaan Sebelum Babak 1 & Bantuan UX",
      "icon": "⚠️",
      "items": [
        {
          "title": "Peringatan Urutan Sebelum Babak 1",
          "content": "Sebelum babak 1 dipasangkan, sistem memeriksa apakah peserta diurutkan oleh rating (dan, untuk tim, urutan dewan benar). Jika tidak, peringatan daftar pemain terpengaruh atau papan - dan toast terdengar juga kebakaran, sehingga cue tidak hilang jika dialog hilang. Kau bisa berpasangan atau memperbaikinya dulu.",
          "badges": [
            "Pre-R1",
            "Toast"
          ]
        },
        {
          "title": "Bantuan Inline dalam Pengaturan",
          "content": "Layar konfigurasi untuk tiebreak, kategori, dan hadiah membawa penjelasan inline singkat setiap istilah. Rarely- pilihan yang digunakan tidak lagi memerlukan membalik kembali ke manual.",
          "badges": [
            "Tooltips"
          ]
        },
        {
          "title": "Tiebreak dengan Dua Desimal",
          "content": "Nilai tiebreak di klasemen ditampilkan secara konsisten dengan dua tempat desimal (misalnya, 12.50 daripada 12.5). Ini menghindari kebingungan dengan poin dan cocok dengan keluaran laporan bergaya DSB."
        },
        {
          "title": "Pendaftaran Khusus Undangan",
          "content": "Dalam turnamen setup Anda dapat bendera acara sebagai invite- saja. Sistem menghasilkan tanda pendaftaran rahasia; halaman pendaftaran hanya dapat dicapai melalui URL token. Turnamen tetap terlihat umum tapi partisipasi dikendalikan.",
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
      "title": "Ikhtisar Panel Admin",
      "icon": "🛡️",
      "items": [
        {
          "title": "Akses melalui /admin",
          "content": "Pengguna dengan peran ADMIN atau SUPER _ ADMIN mendapatkan bagian yang didedikasikan di bawah / admin dengan tiga tab: Jobs, System, dan Pengguna. Peran ARBITER, PLAYER, dan VIEWER tidak dapat masuk dan dialihkan ke /tournaments (atau /me untuk PLAYER).",
          "badges": [
            "ADMIN",
            "SUPER_ADMIN"
          ]
        },
        {
          "title": "Peran & izin",
          "content": "Lima peran, terendah ke akses tertinggi: VIEWER (disediakan untuk calon wasit — diberikan peran hanya-baca; tidak dapat ditugaskan dalam rilis ini). PLAYER (data pemain sendiri + akses baca; dapat menyimpan beberapa baris pemain terkait atas nama anak-anak atau pelatihan). ARBITER (sendiri turnamen + diterima kolaborasi). ADMIN (semua turnamen / acara / daftar penggaris, manajemen pengguna untuk peran bukan-admin- tier). SUPER _ ADMIN (semuanya di atas, ditambah mempromosikan orang lain ke tingkat admin, akses ke / api / admin / system, dan pekerjaan destruktif seperti backup- pembersihan). Hanya SUPER _ ADMIN yang ada yang dapat mengabulkan ADMIN atau SUPER _ AMDMIN.",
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
      "title": "Menyamar sebagai Pengguna",
      "icon": "🎭",
      "items": [
        {
          "title": "Masuk Sebagai Pengguna Lain",
          "content": "Dari tab Pengguna, sebuah ADMIN dapat meniru pengguna lain - berguna untuk mendukung dan mereproduksi masalah laporan. Admin asli tetap terhubung di latar belakang.",
          "badges": [
            "Support"
          ]
        },
        {
          "title": "Banner & Keselamatan",
          "content": "Sementara peniruan aktif, setiap halaman menunjukkan spanduk dengan nama pengguna yang menyamar dan nama asli admin. Panji duduk dalam aliran dokumen normal (tidak lengket), sehingga tidak tumpang tindih dengan navbar."
        },
        {
          "title": "Mengakhiri Penyamaran",
          "content": "Penyamaran akhir sesi berakhir dan mengembalikan akun asli. Penelepon tanpa nama mendapatkan 401, pemanggil dikonfirmasi tanpa peniruan aktif mendapatkan 400 - kode status bersih untuk pemantauan.",
          "badges": [
            "401 vs 400"
          ]
        }
      ]
    },
    {
      "id": "admin-users",
      "title": "Manajemen Pengguna",
      "icon": "👤",
      "items": [
        {
          "title": "Daftar & Membuat Pengguna",
          "content": "Tab Pengguna daftar setiap akun dengan email, peran, dan tanggal pembuatan. 'Buat ketentuan baru' bagi pengguna dengan kata sandi sementara - sandi itu ditampilkan sekali."
        },
        {
          "title": "Ubah Peran",
          "content": "Klik mengubah peran pengguna. Admin sistem bootstrap dilindungi terhadap degerak disengaja - tidak dapat diturunkan ke ARBITER atau PLAYER.",
          "badges": [
            "Bootstrap protection"
          ]
        },
        {
          "title": "Atur Ulang Sandi",
          "content": "'Reset sandi' menghasilkan sandi sementara baru bagi pengguna. Pengguna diminta untuk mengubahnya pada log masuk berikutnya."
        },
        {
          "title": "Hapus Pengguna",
          "content": "Menghapus pengguna cascades melalui turnamen mereka setiap skema; itu harus dilakukan dengan sengaja."
        }
      ]
    },
    {
      "id": "admin-jobs",
      "title": "Tugas & Pemicu Manual",
      "icon": "⚙️",
      "items": [
        {
          "title": "Jalankan Tugas",
          "content": "Dari tab Jobs Anda dapat secara manual memicu tiga pekerjaan latar belakang: DWZ sync (import daftar peringkat), DB backup (dump PostgreSQL), dan menghapus backup lama per kebijakan retention). Setiap awal mencatat deretan JobRun.",
          "badges": [
            "DWZ",
            "DB Backup",
            "Purge"
          ]
        },
        {
          "title": "Keluaran Langsung (SSE)",
          "content": "Sementara pekerjaan menjalankan aliran output ke browser melalui Server- Dikirim Acara. Anda melihat kemajuan, kesalahan, dan status akhir tanpa memuat ulang."
        },
        {
          "title": "Riwayat Tugas",
          "content": "JobRuns bertahan dengan penanda waktu awal / akhir, durasi, status keluar, dan suatu snippet keluaran. Gunakan sejarah untuk memverifikasi, misalnya, Cron backup tadi malam benar-benar berhasil."
        },
        {
          "title": "Sinkronisasi Ulang Paksa DWZ",
          "content": "Pemicu DWZ manual mengabaikan caching heuristik dan kembali mengimpor daftar DSB sepenuhnya. Berguna ketika data basi tertinggal setelah perubahan daftar.",
          "badges": [
            "Force resync"
          ]
        }
      ]
    },
    {
      "id": "admin-system",
      "title": "Status Sistem",
      "icon": "📈",
      "items": [
        {
          "title": "Basis Data dan Migrasi",
          "content": "Tab sistem memprobe koneksi DB dan menunjukkan migrasi Prisma terbarunya. Membantu untuk mengkonfirmasi bahwa semua berjalan pod / kontainer berada pada skema yang sama."
        },
        {
          "title": "Status Cron",
          "content": "Untuk setiap cron built-in (DWZ sync, backup, pembersihan cadangan, ringkasan harian) timestamp dari run sukses terakhir ditampilkan. Entri yang hilang berarti pekerjaan tidak berjalan atau dinonaktifkan."
        },
        {
          "title": "Variabel Lingkungan",
          "content": "Variabel env kritis (DATASASE _ URL, NEXTAUTH _ URL, SMTP _ *, ADMIN _ NOTIFICASI _ EMAIL, dsb.) terdaftar dengan status kehadiran mereka - nilai TIDAK ditampilkan, hanya 'set' / 'hilang. Memungkinkan Anda melihat kesenjangan konfigurasi tanpa rahasia bocor.",
          "badges": [
            "Masked"
          ]
        },
        {
          "title": "Info Runtime",
          "content": "Node versi, server waktu, dan tutup tumpukan kontainer (1536 MB) ditampilkan. Penutup ini disengaja: itu muncul keluar dari situasi memori sebelum kernel Oum- pembunuh mengakhiri proses."
        }
      ]
    },
    {
      "id": "admin-notifications",
      "title": "Notifikasi Kegagalan",
      "icon": "📧",
      "items": [
        {
          "title": "Penerima",
          "content": "Siapapun yang dikonfigurasi dalam ADMIN _ NOTIFICASI _ EMAIL menerima email kritis-insiden. Jika unset, peringatan yang diam-diam dijatuhkan - set itu."
        },
        {
          "title": "Apa yang Memicu Peringatan",
          "content": "Alerts kebakaran pada: HTTP 5xx respon, dipantau kode 4xx (403 / 409 / 413), impor gagal (daftar peringkat, TRF), gagal backup, pengecualian yang tidak tertangkap, dan absorts OOOM.",
          "badges": [
            "5xx",
            "Import",
            "Backup",
            "OOM"
          ]
        },
        {
          "title": "Deduplikasi",
          "content": "Kesalahan identik dilakukan pada jendela geser (sidik jari + kategori) sehingga badai 5xx tidak menghasilkan ratusan email. Panjang jendela dapat diatur melalui ADMIN _ NOTIFIKASI _ DEDUP _ MINUTES."
        },
        {
          "title": "OOM Watcher (Sidecar)",
          "content": "Kontainer Docker terpisah menyaksikan log aplikasi kontainer untuk pola OOM / batalkan dan email admin bahkan jika proses app tidak lagi berfungsi. Anda tetap informasi di seberang kecelakaan keras.",
          "badges": [
            "Docker",
            "Sidecar"
          ]
        },
        {
          "title": "Ringkasan Harian",
          "content": "Opsional cron mengirimkan setiap hari mencerna setiap peringatan dari 24 jam terakhir - termasuk mereka ditekan oleh deduplikasi. Berguna untuk melihat hal-hal yang terbang di bawah radar.",
          "badges": [
            "Daily summary"
          ]
        }
      ]
    },
    {
      "id": "admin-directories",
      "title": "Direktori, Peringkat & Log Audit",
      "icon": "🗂️",
      "items": [
        {
          "title": "Tab admin selanjutnya",
          "content": "Selain Pekerjaan, Sistem dan Pengguna terdapat tab 'Klub' dan — hanya untuk SUPER_ADMIN — 'Log Audit'. Log audit mencantumkan peristiwa pengguna (dibuat, diperbarui, perubahan peran, dihapus, ditiru, pengaturan ulang kata sandi) dan perubahan pada pengaturan sistem dengan stempel waktu, aktor, dan akun yang terpengaruh, 50 entri per halaman.",
          "badges": [
            "Clubs",
            "Audit log"
          ]
        },
        {
          "title": "Membangun kembali direktori klub dan peringkat",
          "content": "Direktori klub publik dan peringkat pemain berasal dari daftar peringkat dan dibangun kembali setelah setiap impor DWZ atau FIDE berhasil (jenis pekerjaan 'pembangunan kembali direktori klub' dan 'pembangunan kembali peringkat'). Pembangunan kembali yang gagal membuat impor itu sendiri tetap valid; pembangunan kembali juga dapat dipicu dengan tangan, dan apa pun yang hilang akan ditangkap saat server dimulai.",
          "badges": [
            "After import",
            "Manual"
          ]
        },
        {
          "title": "Koordinat klub",
          "content": "Tab 'Klub' adalah tempat koordinat peta klub disimpan; direktori tempat yang dibundel mengisi lokasi yang hilang secara otomatis. Klub yang tidak lagi muncul dalam daftar mana pun akan diberi nilai nol dan bukannya dihapus, sehingga koordinat yang dimasukkan satu kali akan dipertahankan.",
          "badges": [
            "Map"
          ]
        }
      ]
    },
    {
      "id": "admin-rating-lists",
      "title": "Impor Daftar Rating (Idempoten)",
      "icon": "🔁",
      "items": [
        {
          "title": "Melanjutkan Setelah Kegagalan Sebagian",
          "content": "Jika impor daftar penghitung mati antar jalan (misalnya hambatan jaringan), run selanjutnya dari tempat itu tinggalkan daripada memulai lagi. Diimplementasikan melalui parsial unik indeks (pkz untuk DWZ, fideId untuk FIDE) dan skipducable."
        },
        {
          "title": "Pertukaran Atomik",
          "content": "Mengunggah ulang daftar tidak menghapus tabel lama - pencarian tetap tersedia sepanjang impor. Hanya pada akhirnya tidak sistem secara atom beralih ke daftar baru, sehingga tidak ada kosong jendela pencarian.",
          "badges": [
            "No-downtime"
          ]
        },
        {
          "title": "Sebagian Data Tersembunyi",
          "content": "Impor yang belum selesai belum terungkap dalam pencarian publik. Pemain tidak pernah melihat daftar 'half-loaded' impor tengah."
        }
      ]
    }
  ],
  "developerSection": [
    {
      "id": "mcp",
      "title": "Asisten AI (MCP)",
      "icon": "🔌",
      "items": [
        {
          "title": "Apa yang ditawarkan server MCP",
          "content": "OpenPairing menjalankan server Model Context Protocol di /api/mcp (Streamable HTTP), sehingga asisten AI seperti Claude dapat mencari data catur secara langsung. Alat publik tidak memerlukan akun: turnamen yang dipublikasikan beserta klasemen, pairing, tabel silang, bagan gugur, jadwal, dan PGN partai, pencarian pemain DWZ/FIDE dan riwayat rating, klub, peringkat, serta arsip DWZ lama.",
          "badges": ["MCP", "Streamable HTTP"],
          "code": MCP_SNIPPETS.endpoint
        },
        {
          "title": "File konfigurasi untuk klien HTTP",
          "content": "Klien yang menerima server MCP jarak jauh dalam konfigurasi JSON mcpServers (misalnya Cursor) hanya memerlukan entri ini, tanpa akun. Di Claude Desktop atau claude.ai, tambahkan alamat di atas sebagai konektor kustom sebagai gantinya (Settings → Connectors).",
          "badges": ["JSON"],
          "code": MCP_SNIPPETS.httpConfig
        },
        {
          "title": "Claude Code (baris perintah)",
          "content": "Jalankan perintah ini di proyek Anda untuk mendaftarkan server di Claude Code; tambahkan --scope user agar server tersedia di semua proyek. Di dalam Claude Code, /mcp menunjukkan apakah koneksi berfungsi.",
          "badges": ["Claude Code"],
          "code": MCP_SNIPPETS.claudeCode
        },
        {
          "title": "Klien yang hanya mendukung stdio",
          "content": "Klien yang hanya dapat menjalankan program lokal (stdio), seperti claude_desktop_config.json di Claude Desktop, terhubung melalui jembatan mcp-remote. Jembatan ini memerlukan Node.js; npx mengunduhnya saat pertama kali dijalankan.",
          "badges": ["stdio", "mcp-remote"],
          "code": MCP_SNIPPETS.stdioConfig
        },
        {
          "title": "Wasit & admin: token API pribadi",
          "content": "Dengan token API pribadi yang dikirim sebagai header Authorization, wasit dan admin mendapatkan katalog lengkap: pengaturan turnamen, pemain, babak, hasil, ekspor, dan administrasi. Token dapat melakukan apa yang diizinkan peran Anda, baik hanya-baca maupun baca-tulis; tindakan yang tidak dapat dibatalkan seperti menghapus atau mengatur ulang juga memerlukan opsi terpisah 'Allow destructive actions' (izinkan tindakan destruktif). Tambahkan ?profile=lean (90 alat), core (154, bawaan), atau full (187) ke URL untuk memilih set alat.",
          "badges": ["Bearer"],
          "code": MCP_SNIPPETS.httpConfigToken,
          "href": { "label": "Buat token API", "url": API_TOKENS_URL }
        },
        {
          "title": "Token di Claude Code dan klien stdio",
          "content": "Di Claude Code, kirimkan token dengan --header seperti yang ditunjukkan. Untuk mcp-remote, tambahkan \"--header\", \"Authorization:${OPENPAIRING_AUTH}\" ke args dan atur OPENPAIRING_AUTH ke \"Bearer opk_…\" di bawah env, sehingga token tidak muncul di daftar proses.",
          "badges": ["Claude Code", "mcp-remote"],
          "code": MCP_SNIPPETS.claudeCodeToken
        }
      ]
    },
    {
      "id": "dev-project-layout",
      "title": "Tata Letak & Konvensi Proyek",
      "icon": "📁",
      "items": [
        {
          "title": "Direktori",
          "content": "src / app / (Next.js App Router), src / lib / (logic bisnis), src / componen / (UI), prisma / (schema, migrations, seed), e2e / (Playwright test + fixtures), bin / (pasangan eksternal binaries). Path alias '@ /' menunjuk ke 'src /'."
        },
        {
          "title": "Baca CLAUDE.md & AGENTS.md",
          "content": "Kedua berkas di aturan sampul root repo. They flag that Next.js 16 has breaking changes - consultion node _ modules / next / dist / docs / before writes new framework code."
        },
        {
          "title": "Tech Stack",
          "content": "Next.js 16 (App Router, Server Componen), TypeScript, Prisma 7 + PostgreSQL 16, NextAuth v5 (JWT + Creitjs, bcryptjs), Zod v4, React Hook Form, Tailwind v4, shadcn / ui (Base UI), Vitest, bbpPairings v6 (eksternal)."
        }
      ]
    },
    {
      "id": "dev-scripts",
      "title": "Skrip NPM",
      "icon": "📦",
      "items": [
        {
          "title": "Dev, Build, Lint",
          "content": "npm run dev (server pengembangan di localhost:3000), npm run build (build produksi), npm run lint (ESLint), npm test (Vitest sekali jalan), npm run test:watch (Vitest mode pantau)."
        },
        {
          "title": "Ambil Binary Eksternal",
          "content": "npm run install-bbp mengunduh berkas biner bbpPairings ke ./bin/. npm run install-javafo mengambil mesin alternatif JaVaFo. Tanpa keduanya, pembuatan pasangan sistem Swiss gagal."
        },
        {
          "title": "Data Seed",
          "content": "npm run seed menjalankan prisma/seed.ts dan membuat sekitar 70 turnamen demo dari ketujuh jenis turnamen (setiap status), ditambah satu acara dan dua daftar rating. Semuanya berawalan 'DEMO ' (slug 'demo-…'); baris 'TEST ' dari seed lama dibersihkan. Versi offline memuat data yang sama dari daftar turnamennya yang kosong ('Muat turnamen demo') dan menghapus tepat data itu lagi."
        },
        {
          "title": "Tes End-to-End",
          "content": "npm run test:e2e menjalankan rangkaian uji Playwright melalui ./e2e/run.sh. test:e2e:api hanya menjalankan driver API, test:e2e:ui hanya driver UI. Keduanya memakai data uji yang sama dari e2e/fixtures/."
        }
      ]
    },
    {
      "id": "dev-prisma",
      "title": "Basis Data dan Prisma",
      "icon": "🗄️",
      "items": [
        {
          "title": "Buat Migrasi",
          "content": "npx primsma migrasi dev --name < nama > menghasilkan migrasi baru dari prisma / schema yang dimodifikasi. prisma dan menerapkannya ke dev DB."
        },
        {
          "title": "Buat Ulang Klien",
          "content": "npx prisma menghasilkan segar klien Prisma yang dihasilkan. Path keluaran: src / generated / prisma - oleh konvensi klien tinggal di sana, tidak dalam node _ module."
        },
        {
          "title": "Model Skema",
          "content": "Model inti: Pengguna, Turnamen, Pemain, Anggota Tim / Tim, Round, Pairing, TeamPasing / BoardPairing. Konfigurasi: Tiebreaks Config, KategoryConfig, PrizeConfig, ReportLayout. Admin / ops:"
        },
        {
          "title": "Postgres Lokal",
          "content": "docker compose up -d memulai PostgreSQL 16 kontainer plus backup dan OOM-watcher sidewas. Profil Caddy hanya aktif dalam 'prod'."
        }
      ]
    },
    {
      "id": "dev-tests",
      "title": "Tes",
      "icon": "🧪",
      "items": [
        {
          "title": "Penyiapan Vitest",
          "content": "vitest.config.ts telah mengaktifkan global (tidak ada deskripsi / it / expect impor yang dibutuhkan) dan mengetahui alias '@ /'. Setup berkas: src / test / setup-intl.ts (i18n fixtures)."
        },
        {
          "title": "Jalankan Tes Tunggal",
          "content": "npx vitest jalankan src / lib / kategori - seluruh direktori. npx vitest jalankan src / lib / tiebreak / koya.testts - satu berkas. Tes hidup di _ _ testing _ _ / folder di sebelah sumber."
        },
        {
          "title": "Fixture TRF Dunia Nyata",
          "content": "e2e / fixtures / memegang 11 SwissChess nyata berkas TRF untuk harness asap. Ketika mengubah format file- I / O, selalu menguji terhadap berkas produser nyata, bukan hanya sampel buatan tangan.",
          "badges": [
            "TRF",
            "Real-world"
          ]
        },
        {
          "title": "Playwright (E2E)",
          "content": "e2e / run.sh tahu 'api' dan 'ui' driver. Pola strategi memungkinkan kasus tes yang sama berjalan sebagai baik permintaan HTTP atau melalui UI - umpan balik cepat dan regresi realistis dalam satu suite."
        }
      ]
    },
    {
      "id": "dev-extending",
      "title": "Titik Ekstensi",
      "icon": "🧩",
      "items": [
        {
          "title": "Menambahkan Mesin Pemasangan",
          "content": "Buat mesin baru yang mengimplementasikan antar muka mesin dalam src / lib / parties / dan daftarkan dalam proses pabrik. Komunikasi melalui TRF (trf-writer.ts dan output-parser.ts) - Round- Robin menggunakan tabel Berger dan tidak membutuhkan biner eksternal."
        },
        {
          "title": "Menambahkan Tiebreak",
          "content": "Tulis sebuah fungsi murni dalam src / lib / tiebreak / dengan signature (context: Tiebreakrotext) = > nomor [] dan daftarkan dalam registry.ts. Untuk variants tim cermin itu dalam tim-registry.ts / tim-kalkulator.ts. Tes di located _ _ test _ _ /."
        },
        {
          "title": "Filter Kategori",
          "content": "src/lib/category/ mendefinisikan empat tipe filter: AGE (junior), AGE_MIN (senior), RATING, dan GRADE (rentang kelas sekolah). Filter baru mengikuti pola yang sama: fungsi murni + skema Zod di src/lib/validations/."
        }
      ]
    },
    {
      "id": "dev-i18n",
      "title": "Internasionalisasi",
      "icon": "🌍",
      "items": [
        {
          "title": "Penyiapan next-intl",
          "content": "selanjutnya -intl dengan baku lokal Jerman, cookie- berbasis, tidak ada awalan URL. Terjemahan hidup dalam pesan / de.json dan pesan / en.json. Server- sisi melalui getTranditions () dari next-intl / server."
        },
        {
          "title": "Halaman Bantuan Dipisahkan",
          "content": "Halaman Bantuan (src / app / help / consut.ts) sengaja memiliki literals sendiri (contentDe dan contentEn), bukan dalam pesan /. Itu membuat teks bantuan in- app dan overview bantuan dilepas - uji src / i18n / _ _ testing _ _ _ / tournament- bantuan -keys.testts menjaga batas."
        }
      ]
    },
    {
      "id": "dev-instrumentation",
      "title": "Instrumentasi & Auth",
      "icon": "🔬",
      "items": [
        {
          "title": "Server Startup Hooks",
          "content": "src / instrumentation.ts implementasi Next.js 'register () (env validation, admin bootstrap, DWZ + backup-comption crons, unhandledledledRejedment / uncaughtException handlers) dan onRequestError (), yang forward route-handler error ke pemberitahuan admin."
        },
        {
          "title": "Auth Helpers",
          "content": "src / lib / write-helpers.ts menyediakan revenreAuth (), recurreTournamentAccess () (kepemilikan + kolaborator check), dan reareAdmin () (peran ADMIN). Rute API harus selalu dijaga oleh salah satu pembantu daripada cek ad- hoc."
        },
        {
          "title": "Notifikasi Admin",
          "content": "src / lib / notify / notify-admin.ts adalah titik masukan pusat untuk peringatan. Tidak pernah melempar, deduplikasi oleh sidik jari + kategori + jendela, dan kabel melalui SMTP. Kategori dipertahankan dalam src / lib / notify / kategories.ts (HTTP _ 5XX, BACUP _ FAILURE, IMPORT _ FAILURE, UNCAUGHT _ EXCEPTION, OOM)."
        }
      ]
    }
  ]
};
