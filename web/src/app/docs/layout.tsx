import type { Metadata } from "next";
import { DocsHeader } from "@/components/docs/DocsHeader";
import { DocsNav } from "@/components/docs/DocsNav";
import { APP_NAME } from "@/lib/brand";
import "./docs.css";

export const metadata: Metadata = {
  title: { default: `Docs | ${APP_NAME}`, template: `%s | ${APP_NAME} Docs` },
  description: `How to use ${APP_NAME}, its API, the SDK and the Agent Skill.`,
};

export default function DocsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="claus-docs min-h-svh bg-[#FBFAF8] font-(family-name:--font-geist) text-[#18161B]">
      <DocsHeader />
      <div className="mx-auto grid max-w-[90rem] lg:grid-cols-[16rem_minmax(0,1fr)]">
        <aside className="hidden border-r border-[#18161B]/10 lg:block">
          <div className="sticky top-16 max-h-[calc(100svh-4rem)] overflow-y-auto px-3 py-8">
            <DocsNav />
          </div>
        </aside>
        <main
          id="main-content"
          className="min-w-0 px-5 py-10 sm:px-10 lg:px-14 lg:py-14"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
