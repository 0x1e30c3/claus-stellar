import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DocArticle } from "@/components/docs/DocArticle";
import { pageFor } from "@/features/docs/catalog";
import { renderPage } from "@/server/docs/load";

export const dynamic = "force-static";

export const metadata: Metadata = { title: "Introduction" };

export default async function DocsHome() {
  const page = pageFor("");
  if (!page) notFound();
  return <DocArticle rendered={await renderPage(page)} />;
}
