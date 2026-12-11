import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DocArticle } from "@/components/docs/DocArticle";
import { ALL_PAGES, pageFor } from "@/features/docs/catalog";
import { renderPage } from "@/server/docs/load";

// Every page is built ahead of time from the catalog; anything else is 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return ALL_PAGES.filter((p) => p.slug).map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const page = pageFor((await params).slug);
  return page ? { title: page.title, description: page.summary } : {};
}

export default async function DocPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const page = pageFor((await params).slug);
  if (!page) notFound();
  return <DocArticle rendered={await renderPage(page)} />;
}
