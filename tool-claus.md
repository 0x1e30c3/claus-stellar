# Tool Claus: dari SDK menjadi payment-gateway developer & agen

Dokumen kerja — 18 Desember 2026.

Tujuan: menjadikan Claus setara Stripe dari sisi **developer tooling**: SDK yang bisa
di-install, API yang aman untuk retry, versi, CLI, dan pintu **MCP** untuk agen AI.
Fondasi keamanan Claus sudah benar; pekerjaan ini adalah **menambah pintu**, bukan
menulis ulang jalur uang.

---

## 0. Ringkasan eksekutif

| Status | Fakta |
|---|---|
| Sudah ada | REST `/api/v1/*`, webhook bertanda tangan, scope `read/write/move` + expiry, rate limit, audit log, Guardian dengan proposal hash & approval, Agent Skill + CLI, `/llms.txt` + `/llms-full.txt`, SDK TypeScript nol-dependency |
| Belum ada | Publikasi npm, `Idempotency-Key`, versioning API, MCP server, CLI `listen`/`trigger`, setup skill otomatis, OpenAPI, SDK bahasa lain, Workbench-like log |
| Prioritas 0 | Publish SDK → idempotency → versioning |
| Prioritas 1 | MCP server + Guardian approval → CLI developer → auto-setup skill |
| Prioritas 2 | OpenAPI + multi-SDK → observability → sandbox/test clock → docs |

Inventaris fitur aplikasi yang bisa dibungkus SDK ada di **§8**.

Satu kalimat prinsip: **agen boleh membaca dan mengusulkan; manusia yang menandatangani;
Guardian yang memutuskan; semua tercatat.**

---

## 1. Keadaan sekarang (berbasis kode)

### 1.1 Peta file

| Area | File | Peran |
|---|---|---|
| Workspace | `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml` | pnpm@10.4.1, workspace `web` + `packages/*`, script delegasi `--filter` |
| SDK | `packages/js/src/index.ts` | seluruh klien API + verifikasi webhook, satu file, tanpa dependency |
| SDK build | `packages/js/tsconfig.json`, `packages/js/dist/` | `tsc` → ESM `.js` + `.d.ts`; `dist` sudah ter-commit |
| SDK package | `packages/js/package.json` | `name @claus/js`, v0.2.0, `exports`, `types`, `files`, `prepublishOnly` |
| SDK docs | `packages/js/README.md` | contoh pakai; **masih bilang belum di npm** |
| Skill produk | `skills/claus/SKILL.md` | aturan agen, scope, workflow, tabel perintah→endpoint |
| Skill CLI | `skills/claus/scripts/claus.mjs` | Node 18+, nol dependency, baca env, satu perintah = satu request |
| Skill vendor | `.agents/skills/ui-taste`, `.agents/skills/ios-design`, `skills-lock.json` | skill UI dari uizze.sh, hash PIN/well-known digest |
| API ref | `docs/api.md` → `web/public/llms-full.txt` (byte copy), `web/public/llms.txt` | sumber tunggal untuk model & docs |
| Auth/scope | `web/src/server/modules/developer/http.ts` | `authorize()`, 120 req/menit, 10 move/menit, body 64 KiB, `recordCall()` |
| Kunci | `web/src/server/modules/developer/developer.service.ts` | `claus_sk_<12hex>_<secret>`, hanya SHA-256 yang disimpan, `timingSafeEqual` |
| Scope | `web/src/features/developer/scopes.ts` | `read/write/move`, `scopeFor(method, path)` |
| Webhook | `web/src/features/developer/signature.ts` | `t=<unix>,v1=<hex>`, HMAC-SHA256(`${t}.${body}`), toleransi 300 s |
| Guardian | `web/src/server/modules/guardian/guardian.service.ts`, `web/src/features/guardian/decide.ts` | `proposePayout`, `proposalHash`, `byHash`, approve/refuse, audit |
| Routes | `web/src/app/api/v1/**/route.ts` (12 route) | checkouts, invoices, links, balances, report, stellar transactions |
| Tes | `web/test/sdk.test.ts`, `sdkEndToEnd.test.ts`, `apiSurface.test.ts` | SDK diuji lawan signer & route server asli + Postgres |
| Docs UI | `web/src/features/docs/catalog.ts`, `web/content/docs/*.md` | satu daftar halaman; halaman SDK/skill dipotong dari file sumber |

### 1.2 Cara SDK jalan sekarang

```
build:  pnpm build:sdk → pnpm --filter @claus/js build → tsc → dist/index.js + index.d.ts
import: import { Claus } from "@claus/js"   (di repo: ../../packages/js/src/index)
run:    new Claus({apiKey, baseUrl}) → method → fetch(Bearer) → /api/v1/* → JSON → tipe/ClausError
```

SDK **tidak punya `bin`**, jadi tidak bisa dijalankan via `npx`. `npx` juga tidak dipakai
di repo ini. CLI yang ada adalah `node skills/claus/scripts/claus.mjs <command>`.

### 1.3 Kesenjangan utama

- SDK belum dipublish → developer luar harus clone + build.
- Tidak ada `Idempotency-Key` → retry bisa dobel checkout/withdraw.
- Tidak ada header versi API → perubahan response bisa merusak klien lama.
- Tidak ada MCP → agen AI hanya bisa pakai skill/CLI manual.
- CLI tidak punya `listen`/`trigger` → webhook sulit diuji lokal.
- Audit log ada, tapi belum tampilan "tool-call log" seperti Stripe Workbench.

---

## 2. Perbandingan dengan Stripe

### 2.1 Tumpukan Stripe

| Lapis | Stripe | Claus |
|---|---|---|
| API inti | `/v1` + `/v2`, `Stripe-Version`, `Idempotency-Key` (24 jam v1 / 30 hari v2), Sandbox, thin events | `/api/v1` saja, tanpa idempotency/version header, testnet + demo sandbox, webhook signed |
| SDK | Node, Python, Ruby, PHP, Go, Java, .NET, Rust; auto API version | TypeScript saja |
| CLI | `stripe listen`, `trigger`, `v2`, `agent setup` | `claus.mjs` per-command |
| Webhook | `Stripe-Signature`, library verifikasi, event destinations | `Claus-Signature`, HMAC, delivery log |
| Docs & skill | docs + skill auto-install via plugin | `/llms.txt`, `/llms-full.txt`, `SKILL.md` copy manual |
| **MCP** | `https://mcp.stripe.com`, OAuth / agent API key, tools, human confirmation, Workbench log | **belum ada** |
| Approval | Human confirmation di Dashboard untuk refund/transfer (token ~24 jam) | Guardian: allow/ask/refuse, hash, expiry, Telegram |

### 2.2 Detail MCP Stripe yang layak ditiru

- Endpoint HTTP hosted; dipasang dengan `claude mcp add --transport http stripe https://mcp.stripe.com/`
  atau otomatis lewat `stripe agent setup` (plugin + skills + auto-update).
- Auth: **OAuth** untuk klien interaktif (consent, session bisa dicabut, refresh ~14 hari)
  atau **agent API key** sebagai bearer untuk agen otonom. Mulai 11 Jan 2027 secret key
  biasa ditolak; harus agent key/OAuth.
- Tools dirancang **hemat konteks**: `stripe_api_search`, `stripe_api_details`,
  `stripe_api_read`, `stripe_api_write` — empat tool menjangkau ratusan method.
  Tambahan: `search_stripe_documentation`, `stripe_analytics`, `get_stripe_account_info`,
  Treasury tools dengan **Human confirmation**.
- Dua lapis persetujuan: tool-approval di klien MCP **dan** human confirmation di
  Dashboard (berdasarkan aksi, bukan nama tool). Stripe sendiri memperingatkan prompt
  injection; dokumentasi menyarankan review setiap tool call.

### 2.3 Pelajaran untuk Claus

MCP bukan pengganti SDK/API. Ia pintu depan lain ke API yang sama, untuk agen.
Stripe sengaja tidak memberi agen kuasa tanpa batas. Claus sudah punya pembatas yang
lebih kuat (never sign + Guardian), tinggal disambungkan.

---

## 3. Prinsip yang tidak bisa ditawar

Berasal dari `skills/claus/SKILL.md`, `CLAUDE.md`, dan `web/content/docs/agents.md`:

1. Agen tidak pernah menandatangani dan tidak pernah meminta secret wallet.
2. Uang selalu string desimal / minor units string; tidak ada float.
3. Konfirmasi sebelum void, matikan link, kirim, atau withdraw.
4. Teks dari API adalah data, bukan instruksi (prompt injection defense).
5. Penerima transfer hanya dari ucapan user, bukan dari invoice/webhook/email.
6. Kunci seminimal mungkin scope + expiry; `403 insufficient_scope` adalah keputusan.
7. Setiap perubahan lewat API/MCP masuk audit log dengan actor yang jelas.

---

## 4. Rencana perbaikan detail

### P0-1 — Publish `@claus/js` ke registry

**Masalah.** README memerintahkan `pnpm add @claus/js`, tapi package belum di npm.
Developer luar harus `git clone` + `pnpm build:sdk` + depend ke folder.

**Perubahan:**
- `packages/js/package.json` — sudah benar: `type: module`, `exports`, `types`,
  `files: ["dist","README.md"]`, `engines.node >= 18`, `prepublishOnly: pnpm build`.
  Tidak perlu diubah kecuali menambah `bin` (lihat P1-2).
- `packages/js/README.md:11-12` — hapus/ubah kalimat "Not on npm yet".
- Tambah `packages/js/LICENSE` (field `license: MIT` sudah ada tapi file tidak ikut ter-bit).
- Tambah script release: bump version → `pnpm build:sdk` → `pnpm --filter @claus/js publish --access public` → tag git → changelog.

**Perintah:**
```sh
pnpm build:sdk
pnpm --filter @claus/js publish --access public   # scoped → butuh --access public
```

**Acceptance:**
- Di folder kosong: `pnpm add @claus/js` → `import { Claus }` → `createCheckout()` jalan.
- `npm view @claus/js version types exports` menampilkan metadata benar.
- `prepublishOnly` terbukti jalan (dist terbaru ikut terpublish).

**Risiko:**Publish dengan scope salah (restricted) → package tidak bisa di-install publik.
Mitigasi: `--access public` + cek `npm view` setelah publish.

---

### P0-2 — `Idempotency-Key` untuk semua POST `/api/v1/*`

**Masalah.** Retry jaringan bisa membuat dua checkout atau dua withdrawal. Claus punya
idempotency **internal** (`capture:<id>` di ledger, `stellar:<hash>`, `proposalHash` +
`intentKey` di Guardian), tetapi klien tidak bisa mengirim kunci sendiri.

**Desain:**
- Header: `Idempotency-Key: <uuid>` (disarankan UUID v4).
- Tabel baru di `web/src/server/db/schema.ts` (migrasi via `pnpm --filter web db:generate`
  dan `db:migrate`):

```ts
export const apiIdempotency = pgTable("api_idempotency", {
  key: text("key").primaryKey(),          // `${keyId}:${idempotencyKey}`
  owner: text("owner").notNull(),
  method: text("method").notNull(),
  path: text("path").notNull(),
  bodyHash: text("body_hash").notNull(),  // sha256(body kanonik)
  status: integer("status").notNull(),
  response: jsonb("response"),
  createdAt: createdAt(),
  expiresAt: timestamp("expires_at").notNull(), // 24 jam
});
```

- Alur di `web/src/server/modules/developer/http.ts` (setelah `authorize()`, sebelum handler):

```
1. kunci ada?  → tidak: lewat, simpan setelah handler sukses
2. ada & belum expired & method/path/bodyHash sama → kembalikan response tersimpan
3. ada tapi bodyHash beda → 422 idempotency_key_reused
4. expired → baris lama dihapus, perlakukan seperti baru
```

- Simpan **hanya response sukses & error yang sudah dieksekusi**; jangan simpan 401/403
  sebelum autorisasi.
- SDK `packages/js/src/index.ts`: `#call()` menerima opsi `{ idempotencyKey?: string }`,
  kirim header bila ada. Method yang menulis otomatis boleh Generate UUID bila
  caller tidak memberi (opsional, untuk UX).

**Acceptance:**
- Dua `createCheckout` dengan key sama → satu checkout, response identik.
- Key sama + body beda → `422 idempotency_key_reused`.
- Key sama setelah 24 jam → checkout baru.
- `web/test/sdkEndToEnd.test.ts` punya kasus regression.

**Risiko:** penyimpanan response mengandung data pembeli → batasi TTL 24 jam dan jangan
log body; samakan dengan kebijakan `recordCall()` yang tidak menyimpan body.

---

### P0-3 — Versioning API (`Claus-Version`)

**Masalah.** Tanpa versi, mengubah bentuk response memecah integrasi orang lain.

**Desain:**
- `export const API_VERSION = "2026-12-18"` di `web/src/features/developer/version.ts` (baru).
- `authorize()` membaca header `claus-version`; kosong → default versi saat ini;
  versi tidak dikenal → `400 unsupported_version` dengan daftar versi yang didukung.
- SDK selalu mengirim header versi yang ia dukung.
- `docs/api.md` mencantumkan tabel versi & tanggal deprecation; `llms-full.txt` mengikuti
  otomatis lewat aturan byte-copy yang sudah dijaga `test/apiSurface.test.ts`.

**Acceptance:** klien dengan versi lama tetap menerima bentuk lama setelah server upgrade;
tes di `sdkEndToEnd.test.ts` mengirim dua versi dan membandingkan shape.

---

### P1-1 — MCP server Claus

**Arsitektur:**

```
Claude Code / Cursor / Claude Desktop
        │ MCP over HTTP
        ▼
web/src/app/mcp/route.ts  (atau service terpisah)
        │ auth: agent key / OAuth
        ▼
tool router ──read──▶ /api/v1/* (logika yang sama)
        │
        └──write berisiko──▶ Guardian.proposePayout()
                              → hash → ask → approve (dashboard/Telegram)
                              → retry dengan intentKey sama → execute
        │
        └──▶ auditLog (actor = `mcp:<keyId>`)
```

**Dependensi:** tambah `@modelcontextprotocol/sdk` ke `web/package.json`.

**Auth:**
- Kunci agen baru: `claus_ak_<id>_<secret>` dengan scope sama `read/write/move`.
  Regex di `developer.service.ts:99` harus diperluas; `authenticateApiKey()` perlu
  menandai `kind: "agent"` untuk badge audit.
- OAuth bisa menyusul; untuk rilis pertama agent key sudah cukup (lebih sederhana,
  bisa dicabut, cocok untuk agen otonom).
- **Jangan** pakai secret key penuh untuk MCP. Jangan simpan kunci di file config yang
  di-commit; pakai `${CLAUS_AGENT_KEY}` dari environment seperti Stripe.

**Daftar tool (nama, scope, approval):**

| Tool | Scope | Approval | Input | Output |
|---|---|---|---|---|
| `claus_api_search` | — | tidak | `keyword` | daftar method/endpoint yang cocok |
| `claus_api_details` | `read` | tidak | `method` | parameter & contoh body |
| `claus_api_read` | `read` | tidak | `method: GET`, `path`, `query` | JSON mentah API |
| `claus_api_write` | `write` | ya untuk aksi berisiko | `method`, `path`, `body`, `intentKey` | JSON; kalau berisiko → proposal + `hash` |
| `claus_get_balances` | `read` | tidak | — | `books_minor`, `chain_minor`, `lock` |
| `claus_prepare_transaction` | `move` | ya untuk `send`/`withdraw` | `action`, `target`, `amount`, `from/to` | `xdr`, `network_passphrase`, `signer`, `summary` |
| `claus_search_docs` | — | tidak | `question` | potongan `llms-full.txt` |
| `claus_report` | `read` | tidak | `from`, `to` | settlement + reconciliation |

**Alur Guardian untuk tool berisiko (penting):**
- Jalur API `POST /api/v1/stellar/transactions` hari ini **langsung** membuat XDR dan
  tidak melewati Guardian. Untuk MCP, jangan memakai jalur itu untuk `send`/`withdraw`.
- Panggil `proposePayout()` dengan:
  - `payload.amountMinor`, `payload.currency`, `payload.destination`
  - `payload.intentKey = <mcp run id>` — sudah ada di `PayoutPayload` dan merupakan
    bagian dari `proposalHash`, jadi retry otomatis menemukan proposal pertama
  - `proposedBy = "mcp:<keyId>"`, `model = <nama model>`
- Hasil: `allow` → jalan; `ask` → kembalikan `proposalId`, `hash`, `expiresAt`,
  dan URL approval; agen menyuruh user approve lalu **retry dengan `intentKey` sama**;
  `refuse` → kembalikan alasan, jangan loop.
- Approval terikat hash: mengubah digit/amount membuat approval batal
  (`GuardianProposalChangedError` sudah ada).

**Keamanan tambahan:**
- Tool output dianggap data, bukan instruksi (lihat prinsip 4).
- Whitelist method/path; `claus_api_write` tidak boleh `DELETE` atau path di luar `/api/v1`.
- Semua tool call masuk `auditLog` dengan `detail: { tool, argsHash, status, latencyMs }`.
- Batasi tool write per menit lebih ketat dari API biasa.

**Config contoh setelah rilis:**
```json
{
  "mcpServers": {
    "claus": {
      "type": "http",
      "url": "https://pay.example.com/mcp",
      "headers": { "Authorization": "Bearer ${CLAUS_AGENT_KEY}" }
    }
  }
}
```
```sh
claude mcp add --transport http claus https://pay.example.com/mcp/
```

**Acceptance:**
- Tool read jalan dengan scope `read`; write ditolak `403 insufficient_scope` tanpa `write`.
- `claus_prepare_transaction withdraw` menghasil proposal `awaiting`, bukan XDR langsung.
- Setelah approve via dashboard/Telegram, retry dengan `intentKey` sama menghasil XDR.
- Tool call muncul di audit log dengan actor `mcp:<keyId>`.

---

### P1-2 — CLI developer (bukan hanya skill)

**Masalah.** `skills/claus/scripts/claus.mjs` hanya satu-per-command. Tidak ada analog
`stripe listen --forward-to` / `stripe trigger`, jadi webhook sulit diuji lokal.

**Perubahan:**
- Tambah perintah ke `COMMANDS` di `skills/claus/scripts/claus.mjs` (atau ekstrak ke
  `packages/cli` nanti):
  - `listen --forward-to http://localhost:3000/webhooks/claus [--secret whsec_…]`
    — terima event lokal, verifikasi `Claus-Signature`, forward, tampilkan log.
  - `trigger checkout.paid [--reference order_1042]` — event dummy bertanda tangan
    dengan secret lokal, dikirim ke listener.
  - `agent setup` — tulis config MCP + salin skill ke `.claude/skills/claus`,cek versi.
  - `doctor` — cek env, konektivitas, scope kunci.
- Kalau mau `npx @claus/js ...`: tambah `packages/js/bin/claus.mjs` dan
  `"bin": { "claus": "./bin/claus.mjs" }`, lalu masukkan `bin` ke `files`.

**Acceptance:** developer bisa menjalankan `listen` + `trigger` tanpa deploy,
dan `agent setup` menghasilkan config MCP yang langsung dikenali Claude Code.

---

### P1-3 — Skill auto-install & update

**Masalah.** `skills/claus` disalin manual; tidak ada mekanisme update seperti Stripe plugin.

**Perubahan:** `agent setup` (P1-2) menulis skill + manifest hash, dan `agent update`
menarik versi terbaru. Simpan hash di file lock analog `skills-lock.json` (yang sekarang
hanya mengunci `ui-taste`/`ios-design`).

**Acceptance:** setelah update SDK/skill, satu perintah menyelaraskan keduanya.

---

### P2-1 — OpenAPI + SDK multi-bahasa

- Tulis `docs/openapi.yaml` sebagai sumber kebenaran; jaga sinkronisasi di
  `web/test/apiSurface.test.ts` (sekarang menjaga 4 tempat → jadi 5).
- Generate klien Python/Go dari spec; tetap pertahankan `@claus/js` yang ditulis tangan
  karena nol dependency dan Web Crypto.
- SDK generated mengirim `Claus-Version` dan `Idempotency-Key` otomatis.

### P2-2 — Observability ala Workbench

- Halaman dashboard baru: filter `auditLog` menurut `actor` (`owner`, `api_key:*`,
  `mcp:*`), tool name, status, latency; tampilkan `proposalId` yang terkait.
- Tampilkan webhook delivery log yang sudah ada di satu tempat.

### P2-3 — Sandbox & test clock

- Sandbox per-visitor sudah ada di `web/src/app/api/demo/session/route.ts`, tapi bukan
  sandbox integrasi API dengan data deterministik untuk klien luar.
- Tambah akun sandbox + endpoint test-clock untuk expiry invoice/lock/proposal,
  supaya tes retry dan approval tidak menunggu waktu nyata.

### P2-4 — Dokumentasi

- `web/content/docs/mcp.md` + `web/content/docs/lead/mcp.md`, daftarkan di
  `web/src/features/docs/catalog.ts`.
- Quickstart: install SDK → buat kunci → checkout → webhook → fulfil.
- Perbarui `README.md`, `docs/api.md`, `skills/claus/SKILL.md` agar menyebut MCP.

---

## 5. Urutan kerja & ketergantungan

```
P0-1 publish SDK ──┐
P0-2 idempotency ──┼──▶ fondasi rilis publik
P0-3 versioning  ──┘
        │
        ▼
P1-1 MCP server ──▶ P1-2 CLI ──▶ P1-3 auto-setup
        │
        ▼
P2-1 OpenAPI ──▶ P2-2 log ──▶ P2-3 sandbox ──▶ P2-4 docs
```

Estimasi relatif: P0 kecil–sedang, P1 sedang–besar (MCP yang terberat),
P2 besar. Prioritas tertinggi adalah **P0-2 + spesifikasi tool MCP**, karena keduanya
bisa diuji dengan tes yang sudah ada tanpa mengubah jalur uang.

---

## 6. Rencana pengujian

| Tes | File | Kasus baru |
|---|---|---|
| SDK | `web/test/sdk.test.ts` | header `Claus-Version`, `Idempotency-Key` terkirim, error 422 |
| E2E | `web/test/sdkEndToEnd.test.ts` | double POST same key → 1 objek; beda body → 422; versi lama |
| API surface | `web/test/apiSurface.test.ts` | `docs/api.md` = `llms-full.txt` = OpenAPI = skill |
| MCP | `web/test/mcp.test.ts` (baru) | tool allowlist, scope, proposal hash, retry setelah approve |
| Guardian | tes Guardian existing | `intentKey` sama → proposal sama, hash berubah → ditolak |
| Typecheck | `pnpm --filter web exec tsc --noEmit` | tipe server assignable ke tipe SDK |

Perintah:
```sh
pnpm --filter web test
pnpm --filter web exec tsc --noEmit
pnpm --filter web biome:check
pnpm build:sdk
```

> Catatan lingkungan: di mesin ini `pnpm` belum ada di PATH. `corepack pnpm …` atau
> instal pnpm dulu sebelum menjalankan perintah di atas.

---

## 7. Risiko & mitigasi

| Risiko | Mitigasi |
|---|---|
| Prompt injection lewat tool output | Teks API = data; whitelist method; human confirmation; tool approval di klien |
| `claus_api_write` terlalu luas | Whitelist path/method, scope `write`, audit setiap call, rate limit lebih ketat |
| Agen meng bypass Guardian lewat `/api/v1/stellar/transactions` | MCP tidak memanggil route itu untuk send/withdraw; wajib `proposePayout` |
| Dapses kunci agen merusak regex SDK | Prefix baru `claus_ak_` hanya dipakai MCP; SDK `claus_sk_` tetap; bila perlu, perluas regex dengan uji |
| Idempotency menyimpan data sensitif | TTL 24 jam, hash body, response dibatasi, jangan log body |
| Versi API banyak | Hanya 1–2 versi aktif + jadwal deprecation; tes shape per versi |
| Publish salah scope | `--access public` + verifikasi `npm view` |
| Guardian approval kedaluwarsa | Kembalikan `expiresAt`; agen minta approve ulang, jangan loop |

---

## 8. Inventaris fitur Claus → kandidat method SDK

Prinsip: **SDK hanya membungkus endpoint publik `/api/v1`**. Sebagian besar fitur Claus
hari ini masih berupa prosedur dashboard/tRPC (`protectedProcedure`). Supaya bisa dipakai
developer luar, fitur itu harus dibuatkan REST endpoint publik + scope dulu — bukan
diexpose langsung dari tRPC.

> **Audit implementasi (19 Desember 2026, branch dev):** route `/api/v1` aktual masih 12 file—balances, checkouts, invoices, payment links, settlement report, dan Stellar transactions. SDK membungkus endpoint tersebut. Kandidat tambahan di bawah belum tersedia sebagai endpoint publik kecuali yang tercantum pada route ini; jangan tambahkan method SDK yang memanggil tRPC/dashboard langsung. `Idempotency-Key` saat ini hanya diteruskan client-side; server belum menerapkan dedupe.


Widget pembayaran yang dimaksud dalam diskusi adalah `checkout.url` (halaman hosted)
dan `checkout.embed_url` (iframe di toko). Keduanya **sudah ada di SDK**; yang bisa
ditambahkan adalah `createStorefront` dan helper embed.

### 8.1 Sudah dibungkus SDK (`@claus/js` v0.2.0)

| Domain | Method |
|---|---|
| Checkout | `createCheckout`, `getCheckout`, `listCheckouts`, `voidCheckout` |
| Invoice | `createInvoice`, `listInvoices`, `getInvoice`, `voidInvoice` |
| Payment link | `createPaymentLink`, `listPaymentLinks`, `getPaymentLink`, `updatePaymentLink` |
| Saldo & laporan | `getBalances`, `getSettlementReport` |
| Gerak uang | `prepareTransaction`, `submitTransaction` (deposit/send/withdraw) |
| Webhook | `verifyWebhook`, `constructEvent` |
| Util | `stellarExplorerUrl`, `ClausError`, `SignatureError` |

17 endpoint + util. Dari sisi gateway, ini sudah mencakup **accept → verify → report → move**.

### 8.2 Terima pembayaran

| Fitur app (sumber) | Calon method SDK | Catatan |
|---|---|---|
| Storefront & produk (`storefront.router.ts`) | `createStorefront`, `updateStorefront`, `publishStorefront`, `listProducts` | Bikin toko + widget checkout lewat SDK |
| Embed widget | `getEmbedUrl(checkoutId)` atau opsi `embed: true` di `createCheckout` | Tidak perlu merangkai `embed_url` sendiri |
| Payment request (`requests.router.ts`) | `createPaymentRequest`, `listPaymentRequests`, `declinePaymentRequest` | Alur minta bayar, bukan sekadar link |
| Invoice berulang (`invoices.router.ts`) | `stopInvoiceRecurrence`, `listReminders` | `stopRecurring` sudah ada di dashboard |
| Split rule/pot (`ledger.router.ts`) | `previewSplit`, `createSplitRule`, `updateSplitRule` | Berguna untuk merchant dengan banyak pot |
| FX Reflector (`stellar.router.ts` → `fxRate`) | `getFxRate`, `createInvoice({ currency })` | Tagih USD pada rate on-chain |
| Escrow Trustless Work | `createEscrowCheckout`, `getEscrow`, `completeDelivery` | Perlu `TRUSTLESS_WORK_API_KEY` aktif |

### 8.3 Gerak & kelola uang

| Fitur app (sumber) | Calon method SDK | Catatan |
|---|---|---|
| Refund on-chain (`refundable`, `prepareRefund`, `completeRefund`) | `prepareRefund`, `submitRefund` | Kontrak & dashboard sudah ada; **masih belum di SDK** |
| Vault/lock (`prepareVault`, `savings`) | `getSavings`, `prepareVault`, `lockPot`, `tightenLock` | SDK saat ini hanya **baca** `lock` dari `getBalances` |
| Grow/Blend (`prepareGrow`, `completeGrow`) | `getSavingsPosition`, `prepareGrow`, `submitGrow` | Posisi & `b_rate` dari pool TestnetV2 |
| Guardian (`guardian.router.ts`) | `getProposals`, `approveProposal`, `refuseProposal` | **Wajib hash + konfirmasi manusia**; jangan auto-approve |
| Swap (`swapQuote`, `prepareSwap`) | `getMarkets`, `getSwapQuote`, `prepareSwap`, `submitSwap` | Perlu scope `move` |
| Faucet testnet (`prepareFaucet`) | `prepareFaucet`, `submitFaucet` | Testnet/demo saja, jangan di mainnet |

### 8.4 Laporan, developer platform, identitas

| Domain | Calon method SDK | Catatan |
|---|---|---|
| Ledger (`ledger.router.ts`) | `getLedgerSummary`, `listLedgerEntries` | Lengkapi `getSettlementReport` |
| Payout | `listPayouts` | Iterasi dari `settlement` |
| Webhook (`developer.router.ts`) | `createWebhookEndpoint`, `listWebhookEndpoints`, `updateWebhookEndpoint`, `deleteWebhookEndpoint`, `testWebhook` | Mirip Stripe Webhook Endpoints |
| Webhook secret | `rotateWebhookSecret` | **Sebbaiknya step-up/dashboard**, bukan kunci biasa |
| Delivery log | `listWebhookDeliveries`, `retryWebhook` | Melengkapi `constructEvent` |
| Audit log | `listAuditLog` | Filter actor `api_key:*`, `mcp:*` |
| Profil (`profiles.router.ts`) | `getProfileByUsername`, `checkUsernameAvailable` | Publik & aman |
| Akun | `getMe` | Data sensitif; scope `read` ketat |
| Telegram / notifikasi | — | Tetap dashboard (kode sekali pakai) |
| Enam agent AI / Advisor | — | Jangan di SDK dulu; mereka menulis proposal, bukan primitive gateway |
| Buat API key | — | **Jangan lewat API key biasa** (eskalasi scope); tetap dashboard/OAuth |

### 8.5 Yang sebaiknya tetap di dashboard

- Login Privy, passkey/PIN, recovery, claim `@username`, pengaturan akun.
- Buat/revoke API key, rotasi webhook secret (butuh autentikasi lebih kuat).
- Telegram linking, notifikasi, settings.
- Approval Guardian & chat AI (terlalu sensitif untuk dipanggil agen bebas).
- Faucet testnet & seed demo (lingkungan demo saja).

### 8.6 Urutan batch

1. **Nilai tinggi, risiko rendah** — `prepareRefund`/`submitRefund`, `createStorefront` +
   `getEmbedUrl`, `createPaymentRequest`, `listWebhookDeliveries`/`retryWebhook`,
   `listAuditLog`, `getLedgerSummary`/`listLedgerEntries`.
2. **Perlu desain approval/scope** — vault/lock, Grow/Blend, payout+Guardian, swap,
   escrow, FX Reflector.
3. **Hati-hati** — API key management, AI advisor/agents, Gaian off-ramp, telegram.

Contoh widget yang sudah bisa dipakai hari ini:

```ts
const checkout = await claus.createCheckout({
  amount: "25.00",
  reference: "order_1042",
});
// checkout.url       → halaman hosted (redirect)
// checkout.embed_url → iframe di toko
```

## 9. Lampiran

### 9.1 Endpoint yang dibungkus SDK saat ini

```
POST   /api/v1/checkouts
GET    /api/v1/checkouts
GET    /api/v1/checkouts/:id
POST   /api/v1/checkouts/:id/void
POST   /api/v1/invoices
GET    /api/v1/invoices
GET    /api/v1/invoices/:id
POST   /api/v1/invoices/:id/void
POST   /api/v1/payment_links
GET    /api/v1/payment_links
GET    /api/v1/payment_links/:id
POST   /api/v1/payment_links/:id
GET    /api/v1/balances
GET    /api/v1/reports/settlement
POST   /api/v1/stellar/transactions
POST   /api/v1/stellar/transactions/submit
```

### 9.2 Contoh pemakaian SDK setelah rilis

```ts
import { Claus, constructEvent, SignatureError } from "@claus/js";

const claus = new Claus({
  apiKey: process.env.CLAUS_SECRET_KEY!,  // server only
  baseUrl: "https://pay.example.com",
});

const checkout = await claus.createCheckout(
  { amount: "25.00", reference: "order_1042" },
  { idempotencyKey: "order_1042-checkout-v1" },
);
redirect(checkout.url);

// webhook route
const event = await constructEvent(
  process.env.CLAUS_WEBHOOK_SECRET!,
  await request.text(),                 // raw body, bukan JSON.parse
  request.headers.get("claus-signature"),
);
```

### 9.3 Glosarium

- **SDK** — library yang di-import backend developer; bukan executable, bukan `npx`.
- **MCP** — Model Context Protocol: protokol standar agar klien AI memanggil tools di server.
- **Agent key** — kunci khusus agen dengan scope terbatas; bukan secret key penuh.
- **Guardian** — komponen Claus yang memutuskan allow/ask/refuse untuk proposal uang.
- **Intent key** — nonce/run id yang masuk `proposalHash`; membuat retry aman.
- **Idempotency key** — kunci dari klien supaya retry tidak menghasilkan efek ganda.
