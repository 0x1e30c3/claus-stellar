# Pengembangan: pertanyaan desain terbuka dan sisa pekerjaan

> Ditulis 2026-12-11. Batas kirim Build Your Bridge: **2026-12-20**.
> Dokumen ini fokus ke pengembangan: apa yang sudah ada di kode, apa yang
> kurang, konsep yang diusulkan, langkah, dan kriteria selesai. Rencana
> hackathon dan keputusan D1 sampai D12 tetap di `docs/HACKATHON.md`; arsitektur di
> `CLAUDE.md`. Referensi `file:baris` diambil dari kode per tanggal di atas.
> Fakta eksternal yang belum dicek ditandai **TODO(verify)**.

Ukuran: **S** (setengah hari atau kurang), **M** (satu sampai dua hari),
**L** (lebih dari dua hari). Prioritas: **P0** (wajib sebelum kirim), **P1**
(sebaiknya sebelum kirim), **P2** (setelah hackathon, atau kalau ada sisa
waktu).

Daftar isi:

1. Tabungan (savings): konsep
2. Klik-tembus testnet dengan wallet sungguhan
3. Redeploy dengan env Stellar, dan jadwal cron
4. Submission: Passport, repo publik, README, video
5. Trustless Work: API key dan bentuk `trustline`
6. Gaian off-ramp yang masih simulasi
7. Penarikan pot tercatat sebagai payout (efek ke Guardian)
8. Wallet di dalam iframe embed
9. Fystack (side track)
10. Checklist berprioritas sampai 2026-12-20

---

## 1. Tabungan (savings): konsep

### 1.1 Yang ada hari ini

Ringkasnya: **savings adalah pot berlabel yang dipegang di dalam kontrak**,
diisi otomatis oleh aturan split saat pembayaran masuk, bisa dikunci dengan
"vault" (tanggal atau target), bisa ditarik pemiliknya dengan tanda tangan
wallet sendiri, dan **tidak menghasilkan apa pun** (tidak ada yield).

Rinciannya:

- **Pot hanyalah target split.** Sebuah aturan dengan target `pos:<slug>`
  (mis. `pos:savings`, `pos:emergency`) memotong persen atau nominal tetap
  dari tiap pembayaran. Di kontrak target itu `Target::Pot(String)`
  (`contracts/claus_router/src/types.rs:9-15`), saldonya disimpan per
  `DataKey::Balance(merchant, target)`. Tidak ada tipe "tabungan" khusus: nama
  pot bebas, `savings` hanya konvensi (contoh di
  `web/src/server/modules/demo/seed.service.ts:65-71`, "Rainy day" 5% ke
  `pos:savings`).
- **Pembagian di kontrak sama persis dengan `features/split/evaluate.ts`**, dalam
  sen utuh (D7), dijaga oleh `contracts/test-vectors/*.json` dan
  `web/test/stellarSplitVectors.test.ts`.
- **Di ledger** pot adalah akun liabilitas `pos:<owner>:<slug>`
  (`web/src/server/modules/ledger/accounts.ts:25`, sisi normal kredit di
  baris 59), dipetakan oleh `accountFor()`
  (`web/src/server/modules/ledger/split.service.ts:123-135`). Settlement
  mengkredit pot dari alokasi event `paid`, bukan dari aturan di Postgres (D8).
- **Vault (kunci).** `set_vault(merchant, pot, lock_until, goal)`
  (`contracts/claus_router/src/lib.rs:379-407`) menyimpan
  `Vault { lock_until, goal }` (`types.rs:59-67`) dan memancarkan `vault_set`
  (`events.rs:40-48`). `withdraw` menolak dengan `Error::Locked` (kode 11)
  kalau `timestamp < lock_until` **dan** belum `goal > 0 && held >= goal`
  (`lib.rs:282-290`). Diuji di `contracts/claus_router/src/test.rs:323-352`.
- **Server** menyiapkan XDR tanpa tanda tangan: `prepareVault` /
  `completeVault` (`web/src/server/modules/stellar/stellar.service.ts:1019-1038`),
  router di `stellar.router.ts:167-195`. Status kunci dibaca langsung dari
  chain tiap kali dashboard dibuka (`stellarBalances`, `stellar.service.ts:834-866`);
  event `vault_set` **tidak** dicerminkan ke database (`applyTx` hanya menangani
  `paid`, `withdrawn`, `refunded`, `stellar.service.ts:510-518`), cukup audit
  `stellar.vault`.
- **Penarikan** dari pot memakai `withdraw` yang sama dengan "Yours"; event
  `withdrawn` diposting `pos:<owner>:<slug>` debit, `stellar_usdc` kredit
  (`applyWithdrawn`, `stellar.service.ts:592-618`).
- **Refund** mengambil dari pot yang dulu diisi pembayaran itu, sebanding
  (`lib.rs:310-372`), dan **mengabaikan vault**. Itu benar (uang pembayar
  bukan tabungan), tapi belum tertulis di layar.
- **UI.** `StellarPanel.tsx` menampilkan saldo tiap pot (chain vs buku,
  baris 233-262) dan form "Lock" (`Vault`, baris 489-571).
- **Agen.** Allocator boleh mengusulkan perubahan persentase ke `tax_reserve`
  atau `pos:*` (`web/src/server/modules/agents/allocator.agent.ts:65`), lewat
  Guardian sebagai `split.change`. Tidak ada agen yang bisa menarik pot.
- **Yield:** tidak ada sama sekali, dan README menyebutnya sengaja
  (`README.md:399-404`, "Yield and treasury ... deliberately not here").

### 1.2 Celah yang ditemukan

1. **Kunci bisa dibuka sendiri kapan saja (paling penting).** `set_vault`
   tidak membandingkan dengan vault yang sudah ada: pemilik bisa memanggil
   `set_vault(pot, 0, 0)` lalu langsung `withdraw`. Jadi vault hari ini adalah
   "polisi tidur", bukan komitmen. Padahal copy UI berkata "The contract
   refuses to release a locked pot until the date passes ... Not even Claus can
   open it early" (`StellarPanel.tsx:520-523`), dan skrip demo §10 di
   `docs/HACKATHON.md` memamerkan pot terkunci sebagai inti cerita DeFi & Savings.
   Juri dari SDF yang membaca kontrak akan melihat ini. Hal yang sama berlaku
   untuk menurunkan `goal` ke 1 base unit.
2. **Pot "yatim" hilang dari layar.** `balances()` di kontrak hanya
   mendaftar pot yang disebut aturan *saat ini* (`lib.rs:435-455`). Kalau
   aturan `pos:savings` dihapus dan `set_rules` ditandatangani ulang, saldo
   pot itu tetap ada di kontrak tapi tidak muncul di dashboard, sehingga tidak
   bisa dipilih untuk ditarik atau dikunci dari UI. Rekonsiliasi total tetap
   0 karena dihitung dari saldo token kontrak, jadi tidak ada alarm.
3. **Tidak ada progres menuju target.** Layar hanya menulis "Locked until ... or
   $X" (`StellarPanel.tsx:248-260`); progress bar yang direncanakan di
   `docs/HACKATHON.md` §7.1 belum ada. Kalau vault sudah terbuka karena tanggal
   lewat, teksnya menjadi "Unlocked until 2026-..." yang membingungkan.
4. **Perilaku target perlu dijelaskan.** Kunci-by-goal terbuka selama
   `held >= goal`; setelah sebagian ditarik dan saldo turun di bawah target,
   pot terkunci lagi. Bisa jadi itu yang diinginkan, tapi harus dipilih
   secara sadar dan ditulis.
5. **Zona waktu tanggal kunci.** Input `type="date"` dikirim sebagai
   `YYYY-MM-DD`, lalu `new Date(...)` di server menjadikannya tengah malam UTC
   (`prepareVault`, `stellar.service.ts:1027-1029`). Untuk pengguna di WIB,
   pot terbuka pukul 07.00 pagi tanggal itu. Kecil, tapi harus ditulis di
   layar ("00:00 UTC").
6. **Pot tetap mengalir setelah target tercapai.** Aturan split terus
   mengisi pot walaupun target sudah terlampaui. Tidak ada "isi sampai $500
   lalu berhenti".
7. **Penarikan pot tercatat sebagai payout** dan ikut menghabiskan batas
   harian Guardian untuk agen. Dibahas terpisah di bagian 7.

### 1.3 Opsi desain

**Opsi A: Pot berlabel saja (status quo, dirapikan).**
Pot adalah amplop. Vault dibuang atau dibiarkan sebagai pengingat lunak, copy
diganti jujur ("pengingat, bisa Anda buka sendiri").
Kelebihan: nol perubahan kontrak. Kekurangan: kehilangan satu-satunya klaim
"DeFi & Savings" yang ditegakkan kontrak.

**Opsi B: Vault komitmen (kunci yang hanya bisa diperketat).**
Selama pot masih terkunci, `set_vault` hanya boleh membuat kunci **lebih
ketat**: `lock_until` baru tidak boleh lebih awal, dan target tidak boleh
membuka jalan lebih cepat. Setelah pot terbuka (tanggal lewat atau target
tercapai), pemilik bebas memasang kunci baru apa pun. Ini yang membuat kalimat
"not even you can open it early" menjadi benar.
Aturan "tidak lebih lemah", dengan `old` = vault lama dan `new` = vault baru:

```
boleh jika pot sedang terbuka, atau
  new.lock_until >= old.lock_until
  dan (new.goal == 0 atau (old.goal > 0 dan new.goal >= old.goal))
```

(`goal == 0` berarti tidak ada jalan pintas lewat target, jadi menghapus
target yang tadinya ada adalah *memperketat*; menambah target pada vault yang
tadinya tanpa target adalah *melonggarkan* dan ditolak.)
Kelebihan: kecil, tidak menyentuh `pay` sehingga vektor split tidak berubah,
bisa dipasang dengan `upgrade` (admin, `lib.rs:475`) tanpa mengganti contract
id. Kekurangan: pemilik yang benar-benar butuh uangnya harus menunggu; itu
justru intinya, dan harus dikatakan di layar sebelum menandatangani.

**Opsi C: Tabungan berbasis target (goal-based, dengan berhenti otomatis).**
Pot punya `cap`: setelah saldo mencapai cap, bagian aturan itu dialihkan ke
Payable. Butuh perubahan di `pay` dan di `features/split/evaluate.ts`
sekaligus (karena keduanya harus memberi angka yang sama), regenerasi
`contracts/test-vectors`, dan input baru ke engine split (saldo pot saat
pembayaran). Kelebihan: produk yang lebih "jadi". Kekurangan: menyentuh jalur
uang paling sensitif dan invarian Σ alokasi; ukuran L. Bukan untuk 9 hari
terakhir.

**Opsi D: Yield lewat protokol Stellar.**
Saldo pot (atau sebagian) disetor ke protokol lending/yield di Soroban.
Kandidat yang sering disebut di ekosistem: Blend, DeFindex.
**TODO(verify)**: alamat kontrak testnet, antarmuka deposit/withdraw, apakah
mendukung USDC Circle testnet (D3), model bagi hasilnya. Tidak ada API yang
boleh diasumsikan sebelum dicek.
Konsekuensi desain yang sudah jelas walau API belum dicek:
- Kontrak kita harus memanggil kontrak pihak ketiga, atau pemilik menarik
  dulu ke wallet sendiri lalu menyetor sendiri (lebih sederhana, tidak ada
  risiko di kontrak kita, tapi Claus hanya "menunjukkan jalan").
- Ledger butuh akun baru: aset untuk posisi di protokol (mis.
  `stellar_yield`) dan pendapatan untuk hasil, plus cara mencatat nilai yang
  berubah tanpa transaksi (mark-to-market). Rekonsiliasi chain vs buku jadi
  tidak trivial.
- Bertentangan dengan posisi README saat ini (custody/treasury sengaja tidak
  ada) dan menambah risiko smart contract pihak ketiga ke uang tabungan.
Kelebihan: cerita DeFi paling kuat. Kekurangan: ukuran L, banyak TODO(verify),
melanggar keputusan yang sudah tertulis. Setelah hackathon.

### 1.4 Rekomendasi

**Ambil Opsi B sebelum deadline, ditambah perapian UI dan pot yatim. Tulis C
dan D sebagai roadmap, bukan janji.**

Alasannya cocok dengan aturan repo:
- **Server menandatangani apa pun tidak**: `set_vault` dan `withdraw` tetap
  ditandatangani wallet pemilik; server hanya menyiapkan XDR dan mengecek
  bahwa yang ditandatangani adalah yang diberikan (`sendOwners`,
  `stellar.service.ts:944-959`).
- **Chain adalah kebenaran**: kunci ditegakkan kontrak, bukan layar. Status
  vault tetap dibaca dari chain; tidak ada salinan di Postgres yang bisa
  menyimpang.
- **Guardian memutuskan untuk agen**: vault adalah keputusan pemilik atas uangnya
  sendiri (D10), jadi tidak butuh jenis proposal baru. Agen tetap tidak bisa
  menyentuh pot. Kalau nanti agen boleh *mengusulkan* kunci (mis. Allocator
  menyarankan "kunci tabungan 30 hari"), itu menjadi jenis proposal ketiga
  `vault.set` dengan `*Findings` dan `apply*` sendiri, dan eksekusinya tetap
  tanda tangan pemilik.
- Tidak menyentuh `pay`, jadi invarian split dan vektor tetap utuh.

### 1.5 Langkah implementasi (Opsi B)

Kontrak (`contracts/claus_router/src`), ukuran S:
1. `types.rs`: tambah `Error::Loosened = 19` ("Kunci ini hanya bisa
   diperketat sampai terbuka").
2. `lib.rs` `set_vault`: baca vault lama; hitung apakah pot sedang terbuka
   dengan logika yang sama seperti `withdraw` (pindahkan ke satu fungsi
   `vault_open(env, merchant, pot, held) -> bool` agar dua tempat tidak
   menyimpang); kalau terkunci, terapkan aturan "tidak lebih lemah" di atas.
3. `test.rs`: kasus baru: buka paksa `(0, 0)` ditolak saat terkunci;
   memajukan tanggal ditolak; menurunkan target ditolak; menambah target ke
   vault tanpa target ditolak; memperpanjang dan menghapus target diterima;
   setelah terbuka, kunci baru apa pun diterima (tes lama di baris 323-352
   tetap lulus karena kunci kedua dipasang saat pot sudah terbuka).
4. `pnpm contracts:test`, `stellar contract build`, lalu `upgrade` dengan
   wasm baru memakai identitas `claus-admin`. Storage tidak berubah bentuk
   (struct `Vault` sama, hanya varian `Error` bertambah). **TODO(verify)**
   langkah CLI persisnya (`stellar contract upload` lalu `invoke ... upgrade
   --wasm_hash`) dan catat wasm hash baru di `docs/HACKATHON.md` §3.0 (oleh pemilik
   dokumen itu, bukan dari dokumen ini).

Server, ukuran S:
5. `web/src/server/modules/stellar/rpc.ts:123`: tambah pesan untuk kode 19.
6. `stellarBalances` (`stellar.service.ts:834`): gabungkan pot dari
   `balances()` dengan akun ledger `pos:<owner>:*` yang saldonya bukan nol,
   lalu baca masing-masing dengan view `balance(merchant, Pot(slug))` yang
   sudah ada (`lib.rs:431`). Pot yang tidak lagi disebut aturan diberi tanda
   `retired: true`. Tidak perlu perubahan kontrak.
7. `prepareVault`: tolak di server lebih awal dengan kalimat yang sama kalau
   kunci baru lebih lemah (cek ulang di kontrak tetap yang menentukan), dan
   kembalikan `lockUntil` sebagai waktu UTC yang jelas.
8. `PotView.vault`: tambah `progressBp` (saldo / target, basis poin) agar
   layar tidak menghitung sendiri.

Ledger: **tidak ada akun baru**. Pot tetap `pos:<owner>:<slug>`. Vault tidak
memindahkan uang, jadi tidak ada posting.

UI (`web/src/components/dashboard/screens/StellarPanel.tsx`), ukuran S sampai M:
9. Baris pot: progress bar menuju target (pakai `--dash-*`, tanpa hue),
   "Terkunci sampai 2026-01-10 00:00 UTC atau sampai $500", dan "Terbuka" tanpa
   tanggal yang sudah lewat.
10. Form Lock: kalimat sebelum tanda tangan, "Setelah ini Anda sendiri tidak
    bisa membuka pot ini lebih awal. Refund ke pembayar tetap bisa mengambil
    dari pot ini." Ubah copy baris 520-523 agar sesuai perilaku baru.
11. Pot yatim tampil dengan label "Tidak lagi menerima pembagian" dan tetap
    bisa ditarik.

Tes web, ukuran S:
12. `web/test/stellarPayment.test.ts` (rpc di-stub): pot yatim muncul di
    `stellarBalances`; `prepareVault` menolak kunci yang lebih lemah.
13. Tes komponen (happy-dom) untuk progress dan teks "Terbuka".

Kriteria selesai:
- Di testnet: kunci pot 30 hari, coba `set_vault(0,0)`, transaksi gagal
  dengan kode 19; coba `withdraw`, gagal dengan kode 11. Dua tautan
  stellar.expert untuk video.
- Hapus aturan pot, tanda tangani ulang aturan, saldo pot tetap terlihat dan
  bisa ditarik.
- `pnpm contracts:test` dan `pnpm --filter web test` hijau, rekonsiliasi $0.00.

Ukuran total: **M**. Prioritas: **P0** untuk perbaikan kontrak dan copy
(klaim demo saat ini tidak benar), **P1** untuk progress bar dan pot yatim.

### 1.6 Roadmap setelah hackathon (catat saja)

- **C, pot dengan cap**: aturan berhenti mengisi setelah target; perubahan
  bersama di `evaluate.ts` dan `split.rs`, vektor baru.
- **Pindah antar pot di dalam kontrak** (`move(merchant, from, to, amount)`)
  tanpa keluar ke wallet, misalnya memindah sisa pajak setelah lapor ke
  tabungan. Satu event baru, satu posting `pos` ke `pos`, tunduk ke vault.
- **D, yield**: hanya setelah TODO(verify) di atas terjawab dan keputusan di
  README tentang custody/treasury diubah secara sadar.
- **Agen yang mengusulkan kunci** (jenis proposal `vault.set`).

---

## 2. Klik-tembus testnet dengan wallet sungguhan

**Keadaan.** Semua jalur (aktivasi, bayar, withdraw, lock, refund) diuji
dengan hanya jaringan yang di-stub, dan kontrak sudah di-smoke-test lewat CLI
(`docs/HACKATHON.md` §3.0, Status). Belum pernah dijalankan di browser dengan
Freighter. Wallets Kit dimuat malas di `web/src/features/payments/stellar/wallet.ts`.

**Konsep.** Satu sesi rekaman yang sekaligus menjadi bahan video (§10 di
`docs/HACKATHON.md`): dua profil browser, satu merchant dan satu pembayar, keduanya
dengan Freighter di testnet, XLM dari Friendbot dan trustline USDC.

**Langkah.**
1. Siapkan dua akun pembayar berdana (risiko faucet di `docs/HACKATHON.md` §12).
2. Merchant: aktivasi (`set_rules`), cek `inSync` di status.
3. Pembayar: bayar invoice berharga IDR (Reflector), cek tautan tx.
4. Merchant: pot sesuai (chain = buku, rekonsiliasi 0), lock pot, coba tarik
   (ditolak), coba buka paksa (ditolak, setelah bagian 1), tarik "Yours",
   rilis payout lewat Guardian lalu tanda tangan, refund sebagian.
5. Biarkan watcher (`/api/cron/stellar`) membaca ulang tanpa browser
   `confirm`, pastikan tidak ada posting ganda.
6. Catat setiap pesan error yang tidak jelas sebagai bug kecil.

**Kriteria selesai.** Setiap langkah punya tautan stellar.expert; buku dan
chain sama; tidak ada baris `stellar.unmatched` di audit log.
**Ukuran** M. **Prioritas** P0.

---

## 3. Redeploy dengan env Stellar, dan jadwal cron

**Keadaan.** URL demo (`payus-plum.vercel.app`) masih menjalankan build
sebelum pindah ke Stellar (`README.md`, catatan "Deployed demo"). Di Vercel
hanya satu cron yang terjadwal, `/api/cron/invoices` harian
(`web/vercel.json`). Watcher Stellar dan outbox **tidak terjadwal di Vercel**,
padahal: settlement yang gagal inline diantrekan di outbox
(`ledger.settle.capture`), `expireStaleProposals()` dipanggil dari
`/api/cron/outbox`, dan retensi event RPC sekitar 7 hari
(`docs/HACKATHON.md` §12). `render.yaml` sudah punya cron `outbox` tiap menit dan
`stellar` tiap 5 menit (baris 81-113).

**Konsep.** Pilih satu dari dua:
- **Render** (`render.yaml`): semua cron sudah ada. Disarankan untuk demo.
- **Vercel + Neon**: tambah penjadwal luar yang memanggil
  `/api/cron/stellar` dan `/api/cron/outbox` dengan
  `Authorization: Bearer $CRON_SECRET`. **TODO(verify)** batas frekuensi cron
  di paket Vercel yang dipakai.

**Langkah.** Isi env dari `web/.env.example` (baris 51-80:
`STELLAR_*`, `CLAUS_ROUTER_CONTRACT_ID`, `NEXT_PUBLIC_STELLAR_NETWORK`,
`GAIAN_MODE=simulated`), `NEXT_PUBLIC_PRIVY_APP_ID` asli saat build (ARG di
Dockerfile), `migrate:up`/`db:migrate` sebelum boot pertama, lalu ulangi
bagian 2 di URL publik.

**Kriteria selesai.** Pembayaran di URL publik tercatat walau tab pembayar
ditutup sebelum `confirm` (watcher yang menangkap); proposal kedaluwarsa
tertutup sendiri.
**Ukuran** M. **Prioritas** P0.

---

## 4. Submission: Passport, repo publik, README, video

**Keadaan.** Checklist `docs/HACKATHON.md` §1 dan §14 belum dicentang: profil
Stellar Passport tiap anggota, repo publik dan tertaut di Passport, URL demo
dan video. §11 masih menyisakan diagram arsitektur dan tautan demo/video.
§13 masih punya pertanyaan untuk panitia (boleh memakai codebase lama,
syarat side track). Folder kerja ini saat ini bukan repo git (lihat §13).

**Langkah.**
1. Putuskan nama repo (D1) **sebelum** menautkan di Passport.
2. `git init` atau sambungkan ke remote yang sudah disebut di `CLAUDE.md`,
   pastikan tidak ada rahasia di riwayat (`.env*`, kunci `claus-admin` ada di
   `~/.config/stellar`, bukan di repo).
3. Video sesuai §10 (maks 3 menit), memakai rekaman bagian 2.
4. Kirim pertanyaan §13 ke panitia, catat jawabannya.

**Kriteria selesai.** Semua kotak di §14 tercentang, terkirim sebelum
2026-12-20 (beri jarak satu hari).
**Ukuran** M (kebanyakan kerja non-kode). **Prioritas** P0.

---

## 5. Trustless Work: API key dan bentuk `trustline`

**Keadaan.** Escrow untuk item toko (`escrow: true`) sudah ditulis dan diuji
dengan jaringan di-stub. Belum ada panggilan sungguhan karena belum ada
`TRUSTLESS_WORK_API_KEY`. Bentuk `trustline` masih tebakan:
`web/src/server/modules/stellar/trustless.ts:17-19` (TODO(verify)), dikirim
sebagai `{ address, symbol }` di baris 111, sementara spesifikasinya menyebut
"array of objects" (`docs/HACKATHON.md` §3.5).

**Konsep.** Satu escrow sungguhan di testnet menyelesaikan pertanyaan. Kalau
bentuknya ternyata array, ubah satu baris dan tambah tes yang mengunci bentuk
body.

**Langkah.** Ambil key dari dapp.trustlesswork.com, deploy satu escrow kecil
lewat UI toko, fund, deliver, release; perbaiki `trustline` sesuai respons;
hapus TODO(verify).

**Kriteria selesai.** Satu escrow funded dan released di testnet, ledger
`stellar_escrow` kembali ke 0, tautan tx tercatat.
**Ukuran** S sampai M. **Prioritas** P1 (langkah 6 demo bertanda "if built";
juri dari Trustless Work akan memperhatikan).

---

## 6. Gaian off-ramp yang masih simulasi

**Keadaan.** `web/src/server/modules/stellar/gaian.service.ts:14-31`: kutipan
memakai kurs Reflector sungguhan, lalu tercatat sebagai payout berstatus
`simulated` (rail `gaian`) **tanpa posting ledger**, karena tidak ada uang
keluar dari kontrak. `GAIAN_MODE` selain `simulated` ditolak (baris 47-53).
Alasannya: dokumentasi Gaian v2 tidak mencantumkan chain Stellar, contoh
sandbox hanya VietQR (TODO(verify) `docs/HACKATHON.md` §3.7). Semua layar sudah
menulis "simulated". Guardian menghitung `simulated` ke batas harian
(`guardian.service.ts:148`), yang konservatif dan benar.

**Konsep jalur live (kalau Gaian menambah Stellar).** Sudah tertulis di
komentar file: quote, order dengan alamat deposit, `withdraw` kontrak ke
alamat deposit itu (ditandatangani pemilik), dicerminkan sebagai
`withdraw:stellar:<tx>` dengan id order Gaian di memo, lalu
`POST /orders/{id}/verify`. Tidak ada endpoint yang boleh ditulis sebelum
chain id Stellar mereka terbukti ada.

**Langkah sebelum deadline.** Tidak ada perubahan kode. Tanyakan ke panitia
side track (§13) apakah simulasi berlabel diterima; pastikan README tetap
jujur (sudah).

**Kriteria selesai.** Jawaban panitia tercatat. **Ukuran** S (non-kode).
**Prioritas** P1 untuk bertanya, P2 untuk jalur live.

---

## 7. Penarikan pot tercatat sebagai payout (efek ke Guardian)

**Keadaan.** Setiap event `withdrawn`, dari target apa pun, membuat baris
`payouts` berstatus `paid` kalau tidak cocok dengan rilis yang menunggu
(`settlePayoutRow`, `stellar.service.ts:629-695`; hanya
`merchant_payable` yang dicocokkan ke rilis `pending`). Tabel `payouts` tidak
menyimpan target asal (`web/src/server/db/schema.ts:490-511`). Akibatnya:
- Menarik tabungan atau cadangan pajak ke wallet sendiri **mengurangi batas
  harian Guardian untuk agen** pada hari itu
  (`payoutContext`, `guardian.service.ts:141-157`).
- Alamat tujuan penarikan pot menjadi "known recipient" bagi agen (status
  `paid`). Karena pemilik sendiri yang menandatangani, ini konsisten dengan
  aturan "known berarti pernah benar-benar dibayar", tapi patut dicatat.

**Konsep.** Tambah kolom `source` (target asal: `merchant_payable`,
`tax_reserve`, `pos:<slug>`) di `payouts`, isi dari event. Batas harian
Guardian lalu bisa dihitung hanya dari `merchant_payable` (yang memang jalur
agen), sementara penarikan pot tetap tampil di daftar payout dan laporan.
Keputusan yang harus diambil pemilik: apakah penarikan pot milik sendiri
memang harus ikut batas agen (lebih konservatif) atau tidak.

**Langkah.** Migrasi kecil (`schema.ts` lalu `db:generate`), isi kolom di
`settlePayoutRow`, filter di `payoutContext`, tes di `guardian.test.ts` dan
`stellarPayment.test.ts`. Periksa juga laporan settlement
(`features/reports/settlement.ts`) bahwa penarikan pot dan payout
dibedakan. **TODO(verify)** kategori laporan untuk posting `payout` yang
debitnya akun `pos`.

**Kriteria selesai.** Menarik $50 dari tabungan tidak mengubah sisa batas
harian agen (kalau itu keputusannya); laporan memisahkan keduanya;
rekonsiliasi tetap 0.
**Ukuran** S. **Prioritas** P2 (bukan bug uang, hanya akuntansi batas).

---

## 8. Wallet di dalam iframe embed

**Keadaan.** Pertanyaan terbuka di `docs/HACKATHON.md` §13: apakah ekstensi wallet
(Freighter dan lain-lain) bisa dipakai dari dalam `/embed/*` yang dibingkai
`public/embed.js`. Belum diuji.

**Konsep.** Uji dulu. Kalau ekstensi tidak bisa menyuntik ke iframe lintas
origin, tombol bayar di embed membuka `/i/[token]` di jendela baru (pola yang
sama dengan link `target="_blank"`), dan bridge tetap memancarkan
`claus:paid` saat pembayaran terbaca. **TODO(verify)** perilaku tiap
ekstensi.

**Langkah.** Satu halaman HTML lokal dengan snippet embed, coba bayar dengan
Freighter; catat hasilnya; kalau gagal, implementasikan fallback jendela baru.

**Kriteria selesai.** Pembayaran dari embed berhasil di testnet atau ada
fallback yang terbukti. **Ukuran** S (uji) sampai M (fallback).
**Prioritas** P2, kecuali demo memakai embed.

---

## 9. Fystack (side track)

**Keadaan.** Tidak ada kode Fystack di `web/src`. `docs/HACKATHON.md` §3.7: endpoint
Stellar di API hosted tidak ditemukan (TODO(verify)), repo open source
`fystack/stellar-wallet` berlabel unaudited dan testnet-only. D4 menaruh
smart wallet/MPC di P2.

**Konsep.** Jangan dikejar sebelum deadline. Kalau nanti dikerjakan, tempatnya
di balik `features/payments/stellar/wallet.ts` (satu antarmuka `connect` /
`sign`), sehingga sisa jalur uang tidak berubah dan server tetap tidak
menandatangani apa pun.

**Ukuran** L. **Prioritas** P2.

---

## 10. Checklist berprioritas sampai 2026-12-20

Hari ini 2026-12-11. Urutan disusun agar setiap langkah membuka langkah
berikutnya, dan agar ada sehari cadangan sebelum batas kirim.

**P0, wajib**

- [ ] **12 Des**: Vault komitmen di kontrak (bagian 1.5 langkah 1 sampai 3), tes
      kontrak hijau.
- [ ] **12 Des**: `upgrade` kontrak di testnet, catat wasm hash baru.
- [ ] **13 Des**: Server dan copy UI vault (langkah 5, 7, 10), pesan kode 19.
- [ ] **13 Des**: Pilih hosting (Render disarankan), redeploy dengan env Stellar
      dan cron watcher + outbox (bagian 3).
- [ ] **14 Des**: Klik-tembus testnet dengan Freighter di URL publik (bagian 2),
      termasuk lock, buka paksa ditolak, tarik ditolak.
- [ ] **14 Des**: Kirim pertanyaan §13 ke panitia (codebase lama, side track,
      Gaian simulasi).
- [ ] **15-16 Des**: Repo publik tanpa rahasia di riwayat, nama repo final,
      profil Passport semua anggota, repo tertaut (bagian 4).
- [ ] **17 Des**: Rekam video demo (maks 3 menit) sesuai §10.
- [ ] **18 Des**: README: diagram arsitektur, URL demo, tautan video (oleh agen
      atau orang yang memegang README).
- [ ] **19 Des**: Kirim submission. 20 Des adalah cadangan, bukan rencana.

**P1, sebaiknya**

- [ ] Progress bar target dan teks "Terbuka" yang benar (1.5 langkah 8, 9).
- [ ] Pot yatim tetap terlihat dan bisa ditarik (1.5 langkah 6, 11).
- [ ] Tes web untuk pot yatim dan vault yang lebih lemah (1.5 langkah 12, 13).
- [ ] Trustless Work: key, satu escrow sungguhan, perbaiki `trustline`
      (bagian 5).
- [ ] Tampilkan zona waktu kunci (00:00 UTC) di form dan baris pot.

**P2, setelah hackathon atau kalau ada sisa waktu**

- [ ] Kolom `source` di `payouts` dan batas harian Guardian hanya dari
      `merchant_payable` (bagian 7).
- [ ] Uji wallet di iframe embed, fallback jendela baru (bagian 8).
- [ ] Pot dengan cap (Opsi C), pindah antar pot di kontrak, proposal
      `vault.set` untuk agen.
- [ ] Yield (Opsi D) setelah semua TODO(verify) terjawab dan keputusan
      custody/treasury di README diubah secara sadar.
- [ ] Gaian live kalau Stellar terdaftar; Fystack di balik `wallet.ts`.
