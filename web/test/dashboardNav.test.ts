import { describe, expect, it } from "vitest";
import { groupNav, NAV_ITEMS } from "../src/components/dashboard/navItems";
import { navFor } from "../src/features/account/accountType";
import { SETTINGS_PATH } from "../src/lib/auth-routes";

// The sidebar groups the pages an account shows. Grouping may decide the
// heading a page sits under; it may never hide one, or change the order the
// account type chose inside a group.
describe("the sidebar's groups", () => {
  for (const type of [null, "personal", "business"] as const) {
    it(`keeps every page ${type ?? "before onboarding"} shows, once`, () => {
      const shown = navFor(type, NAV_ITEMS).filter(
        (i) => i.href !== SETTINGS_PATH,
      );
      const grouped = groupNav(shown).flatMap((g) => g.items);
      expect(grouped.map((i) => i.href).sort()).toEqual(
        shown.map((i) => i.href).sort(),
      );
      for (const g of groupNav(shown)) {
        const order = shown.filter((i) => g.items.includes(i));
        expect(g.items).toEqual(order);
      }
    });
  }

  it("pins Settings elsewhere and drops an empty group", () => {
    const groups = groupNav(NAV_ITEMS);
    expect(groups.flatMap((g) => g.items).map((i) => i.href)).not.toContain(
      SETTINGS_PATH,
    );
    expect(groups.every((g) => g.items.length > 0)).toBe(true);
  });

  it("files a page no group names under More instead of losing it", () => {
    const stray = { ...NAV_ITEMS[0], href: "/somewhere-new", label: "New" };
    const groups = groupNav([...NAV_ITEMS, stray]);
    expect(groups.at(-1)).toMatchObject({ label: "More", items: [stray] });
  });
});
