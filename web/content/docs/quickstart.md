# Quickstart

From nothing to your first payment, on testnet, in about ten minutes.

## What you need

- A browser and an email address or a social login, for signing in.
- A Stellar wallet extension: **Freighter**, **xBull**, **Albedo** or
  **Lobstr**. Switch it to **Testnet**.
- Some test XLM for fees. Stellar's
  [friendbot](https://laboratory.stellar.org/#account-creator?network=test)
  funds a testnet account for free.

## 1. Sign in and claim your @username

Press **Get started** and sign in. Claus then asks you to protect your
account with a **passkey** or a six-digit **PIN**. That unlocks a key that
lives only in your browser: Claus never receives it.

Pick a @username. It is signed with that key, so nobody can claim it in your
name. Then choose what kind of account you are; it decides which tools come
first in the menu, and you can change it later.

## 2. Turn on the Stellar rail

Open **Balance** and connect your wallet. Claus asks you to sign one
transaction, `set_rules`, which registers you with the contract and stores
your split rules on chain. From then on the contract knows where each
payment you receive should go.

To receive USDC your wallet needs a **trustline** for it. On testnet, Circle's
USDC can be bought with test XLM on the Stellar DEX from inside most wallets.

## 3. Set your split

In **Balance**, add rules: for example 10% to a tax reserve, 20% to a pot
called `emergency`, the rest yours. Percentages are of the whole payment,
settled in whole cents so no cent is lost or invented. Save, and sign the
update in your wallet.

## 4. Get paid

Create a **payment link** under **Links**, or send an **invoice**. Open the
link in another browser (or send it to a friend), connect a different
testnet wallet, and pay. The payer signs; the contract splits the money in
the same transaction; Claus reads it back from the chain and records it.

Back in **Balance** you will see each pot credited with exactly what the
contract allocated.

## 5. Put it on your phone

Claus installs as an app. On Android, open the dashboard in Chrome and tap
**Install Claus** on the Overview, or **Add to Home screen** from the menu.
On an iPhone, open it in Safari, tap **Share**, then **Add to Home Screen**.
On a desktop, Chrome and Edge show an install button in the address bar.

It opens full screen, and a long press on the icon jumps straight to
Invoices, Links, Transactions or Markets.

> [!NOTE]
> The app keeps nothing of yours on the device. Offline, it shows a page
> that says so and waits for a connection; it never shows a balance it
> cannot check. If you were offline right after signing a payment, look in
> **Transactions** before you sign it again.

## 6. Next steps

- [Lock a pot](/docs/balance) until a date or a goal.
- [Grow your savings](/docs/savings) in Blend, DeFindex or a Treasury bond.
- [Let the agents help](/docs/agents), with limits you set.
- [Take payments from your own site](/docs/widget) or
  [your server](/docs/checkouts).
