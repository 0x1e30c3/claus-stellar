import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter } from "@/components/landing/claus/closing";
import { APP_NAME } from "@/lib/brand";

export const metadata: Metadata = {
  title: `Privacy policy | ${APP_NAME}`,
  description: `What ${APP_NAME} stores and what stays in your browser.`,
};

// Short and honest while the product is being built: it describes what is
// actually stored today, not what a finished policy will say.
export default function PrivacyPage() {
  return (
    <div className="claus-landing flex min-h-svh flex-col bg-[#F4F0ED] font-(family-name:--font-geist) text-[#18161B]">
      <main
        id="main-content"
        className="mx-auto grid w-full max-w-3xl flex-1 gap-6 px-6 py-24 sm:px-10"
      >
        <Link
          href="/"
          className="text-sm text-[#18161B]/70 hover:text-[#18161B]"
        >
          ← Back
        </Link>
        <h1 className="text-[clamp(2.5rem,5vw,4rem)] leading-[0.95] font-light tracking-[-0.03em]">
          Privacy policy
        </h1>
        <p className="text-[15px] leading-relaxed text-[#18161B]/75">
          {APP_NAME} stores what the app needs to work: your login identity
          (through Privy), your username, your account type, and the links,
          invoices, requests and payments you create. Recovery keys are derived
          in your browser from a passkey or a PIN and are never sent to the
          server.
        </p>
        <p className="text-[15px] leading-relaxed text-[#18161B]/75">
          Services in use: Privy for login, the Stellar network for payments (a
          public ledger: a payment&rsquo;s addresses and amount are visible to
          anyone), a Postgres database for application data, and Resend for
          email notifications if you turn them on. We never hold a key to your
          wallet — every payment is signed in the payer&rsquo;s own wallet.
        </p>
        <p className="text-[15px] leading-relaxed text-[#18161B]/75">
          This policy will be expanded before anyone is charged real money.
          Today {APP_NAME} runs on the Stellar testnet.
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}
