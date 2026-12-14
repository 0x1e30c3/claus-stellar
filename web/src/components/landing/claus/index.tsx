"use client";

import { CashOut } from "./cashout";
import { Closing } from "./closing";
import { Features } from "./features";
import { Hero, Nav } from "./hero";
import { Balance, Grow } from "./money";
import { Pocket } from "./phone";
import { ChatDemo, Reach, Split } from "./sections";
import { Insights, Table } from "./table";
import { UseCases } from "./usecases";

/**
 * The landing: a photographic hero that answers the cursor, then a warm
 * paper page that rises over it with rounded shoulders. Light type set
 * tight, hairline rules, and every figure one a reader can check.
 */
export function Landing() {
  return (
    <div className="claus-landing relative min-h-svh overflow-x-clip bg-[#F4F0ED] font-(family-name:--font-geist) text-[#18161B] antialiased">
      <Nav />
      <Hero />
      <main
        id="main-content"
        className="relative z-[4] -mt-10 overflow-hidden rounded-t-[40px] bg-[#F4F0ED] md:-mt-[72px] md:rounded-t-[72px]"
      >
        <ChatDemo />
        <Split />
        <Reach />
        <Features />
        <Balance />
        <CashOut />
        <Grow />
        <Pocket />
        <Insights />
        <Table />
        <UseCases />
        <Closing />
      </main>
    </div>
  );
}
