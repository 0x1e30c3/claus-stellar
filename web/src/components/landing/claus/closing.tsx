"use client";

import { ChevronDown } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { REPO_URL } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { Cta, SECTION } from "./kit";

const REPO = REPO_URL;

const FAQS: { question: string; answer: string }[] = [
  {
    question: "Is this real money?",
    answer:
      "Not yet. Claus runs on the Stellar testnet with test USDC, built for Build Your Bridge. Everything you see works; none of it touches a real balance.",
  },
  {
    question: "What does my customer need to pay me?",
    answer:
      "A Stellar wallet with USDC in it. They open your link or invoice, sign one payment in their own wallet, and it is done. No account with us.",
  },
  {
    question: "Who holds the money?",
    answer:
      "A contract on Stellar holds each of your pots until you withdraw. We never hold a key: every payment and every withdrawal is signed in a wallet belonging to the person sending it.",
  },
  {
    question: "Can my savings earn anything?",
    answer:
      "Yes, if you choose to, in one or more places: lend in a Blend pool, deposit in a DeFindex vault, or hold Etherfuse USTRY, a tokenized US Treasury bond. You sign every move in your own wallet, the position is in your name, and Claus reads what it is worth and what it earned from the chain. Rates move and each place carries its own risk, which the screen lists before you sign, so it is never switched on for you.",
  },
  {
    question: "Can I lock savings so I cannot spend them?",
    answer:
      "Yes. Lock a pot until a date or until it reaches a goal, and the contract refuses to release it before then. While it is locked you can only make the lock stricter, so there is no button that undoes it early, for you or for us.",
  },
  {
    question: "Can I send money to another Claus user?",
    answer:
      "Yes, by @username, from any balance that is not locked. It moves inside the contract, so it arrives in their balance the moment you sign. You can also top up any pot from any wallet, including someone else's.",
  },
  {
    question: "What can an agent actually do?",
    answer:
      "Write a proposal. That is the whole list. Your limits decide whether it runs, and an approval is tied to the exact proposal it was given for. Change one digit afterwards and the approval no longer counts.",
  },
  {
    question: "What if a payment is reported twice?",
    answer:
      "Nothing happens twice. The browser and the watcher both report a payment, and the books record it under its own transaction, so the second report finds it already there.",
  },
  {
    question: "Is there an app?",
    answer:
      "Yes, and you install it from the browser rather than a store: on Android tap Install Claus on your Overview, on an iPhone use Share then Add to Home Screen. It opens full screen and keeps nothing of your account on the phone, so offline it tells you so instead of showing an old balance.",
  },
  {
    question: "Can it pay out to my bank?",
    answer:
      "Through Gaian. You pay a local bank or e-wallet QR from your own wallet in USDC, and Gaian pays the recipient in their currency, after it has checked your identity on its own page. It is built against Gaian's test network, and a deployment without Gaian set up shows a simulation and says so.",
  },
];

const FOOTER_LINKS: {
  heading: string;
  items: { label: string; href: string; external?: boolean }[];
}[] = [
  {
    heading: "Product",
    items: [
      { label: "Ways to be paid", href: `/#${SECTION.features}` },
      { label: "Your balance", href: `/#${SECTION.balance}` },
      { label: "Grow", href: `/#${SECTION.grow}` },
      { label: "How it works", href: `/#${SECTION.how}` },
      { label: "The table", href: `/#${SECTION.table}` },
      { label: "Widget demo", href: "/embed-demo.html" },
    ],
  },
  {
    heading: "Build",
    items: [
      { label: "Docs", href: "/docs" },
      { label: "API reference", href: "/docs/api" },
      { label: "JavaScript SDK", href: "/docs/sdk" },
      { label: "For AI agents", href: "/docs/agent-tools" },
      { label: "GitHub", href: REPO, external: true },
      { label: "Privacy", href: "/privacy" },
    ],
  },
];

function Faq() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <div
      id={SECTION.faq}
      className="flex scroll-mt-24 flex-col justify-center gap-3"
    >
      {FAQS.map((faq, index) => {
        const isOpen = open === index;
        return (
          <div
            key={faq.question}
            className={cn(
              "rounded-[10px] border bg-white transition-all duration-200",
              isOpen
                ? "border-[#eaeaea] shadow-[0_4px_12px_rgba(0,0,0,0.04)]"
                : "border-[#f0f0f0] shadow-[0_2px_8px_rgba(0,0,0,0.02)] hover:border-[#eaeaea]",
            )}
          >
            <button
              type="button"
              onClick={() => setOpen(isOpen ? null : index)}
              aria-expanded={isOpen}
              className="flex w-full items-center justify-between gap-3 px-5 py-[18px] text-left text-[0.9rem] text-[#18161B]"
            >
              <span>{faq.question}</span>
              <ChevronDown
                size={20}
                aria-hidden
                className={cn(
                  "shrink-0 transition-transform duration-300",
                  isOpen && "rotate-180",
                )}
              />
            </button>
            <AnimatePresence initial={false}>
              {isOpen && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.35, ease: "easeOut" }}
                  className="overflow-hidden"
                >
                  <p className="px-5 pb-[18px] text-[0.9rem] leading-[1.6] text-[#555]">
                    {faq.answer}
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </div>
  );
}

/** The footer on its own, so the privacy page wears the same one. */
export function SiteFooter() {
  return (
    <footer className="rounded-t-[32px] bg-[#fafafa] pt-[60px] pb-5 text-[#18161B] md:rounded-t-[56px] md:pt-20">
      <div className="mx-auto w-full max-w-[1100px] px-5">
        <div className="mb-[50px] grid grid-cols-1 gap-10 min-[480px]:grid-cols-2 md:grid-cols-[2fr_1fr_1fr_2fr]">
          <div>
            <Image
              src="/assets/claus.svg"
              alt="Claus"
              width={24}
              height={24}
              className="mb-[15px]"
            />
            <p className="max-w-[240px] text-[0.85rem] leading-[1.6] text-[#666]">
              Get paid once. Split on arrival. Keep books that balance.
            </p>
          </div>
          {FOOTER_LINKS.map((column) => (
            <div key={column.heading}>
              <h2 className="mb-5 text-[0.95rem] font-semibold">
                {column.heading}
              </h2>
              <ul>
                {column.items.map((item) => (
                  <li key={item.label} className="mb-3">
                    {item.external ? (
                      <a
                        href={item.href}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[0.85rem] text-[#666] transition-colors duration-200 hover:text-[#18161B]"
                      >
                        {item.label}
                      </a>
                    ) : (
                      <Link
                        href={item.href}
                        className="text-[0.85rem] text-[#666] transition-colors duration-200 hover:text-[#18161B]"
                      >
                        {item.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <div>
            <h2 className="mb-5 text-[0.95rem] font-semibold">Built on</h2>
            <p className="text-[0.85rem] leading-[1.6] text-[#666]">
              Stellar and Soroban, USDC, Reflector for exchange rates and
              Trustless Work for escrow.
            </p>
          </div>
        </div>
        <div className="flex flex-col items-center gap-[15px] border-t border-[#f0f0f0] pt-[25px] pb-[10px] text-[0.85rem] text-[#666] min-[480px]:flex-row min-[480px]:justify-between">
          <span>Claus · Build Your Bridge 2026</span>
          <span>Testnet only. Every token here is a test token.</span>
        </div>
      </div>
    </footer>
  );
}

export function Closing() {
  return (
    <div className="bg-white text-[#18161B]">
      <section
        aria-label="Get started"
        className="mx-auto w-full max-w-[1100px] px-5 py-[60px] md:py-20"
      >
        <div className="grid grid-cols-1 items-stretch gap-[60px] md:grid-cols-[1.6fr_1fr] md:gap-[30px]">
          <div className="cc-animated-gradient flex flex-col items-center justify-center rounded-[24px] px-6 py-14 text-center text-white shadow-[0_10px_30px_rgba(0,0,0,0.05)] sm:px-10 sm:py-20">
            <h2
              className="mb-[15px] leading-[1.1] font-normal"
              style={{
                fontSize: "clamp(2.25rem, 11vw, 3.5rem)",
                letterSpacing: "-0.03em",
              }}
            >
              Send a link.
              <br />
              Keep the books.
            </h2>
            <p className="mb-[30px] text-[0.95rem] opacity-90">
              Claim a @username and take your first test payment in minutes
            </p>
            <Cta tone="dark" center />
          </div>
          <Faq />
        </div>
      </section>
      <SiteFooter />
    </div>
  );
}
