import type { Metadata } from "next";
import { EmbedTheme } from "@/components/embed/EmbedTheme";
import { PayPanel } from "@/components/pay/PayPanel";
import { EmbedBridge } from "../../../../../components/embed/EmbedBridge";

export const metadata: Metadata = {
  title: "Pay | Claus",
  robots: { index: false, follow: false },
};

export default async function EmbedSlugPayPage({
  params,
  searchParams,
}: {
  params: Promise<{ username: string; slug: string }>;
  searchParams: Promise<{ theme?: string }>;
}) {
  const { username, slug } = await params;
  const { theme } = await searchParams;
  return (
    <>
      <EmbedBridge />
      <EmbedTheme theme={theme} />
      <PayPanel
        username={decodeURIComponent(username).toLowerCase()}
        slug={decodeURIComponent(slug).toLowerCase()}
        embed
      />
    </>
  );
}
