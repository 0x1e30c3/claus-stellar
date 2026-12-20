import { describe, expect, it, vi } from "vitest";

vi.mock("../src/server/db/client", () => ({
  getDb: vi.fn(),
  invoices: {},
  paymentLinks: {},
  isUniqueViolation: () => false,
}));

const { createInvoice } = await import(
  "../src/server/modules/invoices/invoices.service"
);
const { createLink } = await import(
  "../src/server/modules/paymentLinks/paymentLinks.service"
);

const invoiceInput = {
  number: "INV-1",
  clientName: "Acme",
  clientEmail: null,
  dueDate: "2027-01-01",
  notes: "",
  items: [{ description: "Work", quantity: 1, unitPrice: "10" }],
};
const linkInput = {
  slug: "example",
  title: "Example",
  description: null,
  amount: null,
};

describe("transaction-aware create services", () => {
  it("uses the supplied executor for createInvoice", async () => {
    const error = new Error("stop after observing insert");
    const tx = {
      insert: vi.fn(() => {
        throw error;
      }),
    };
    await expect(
      createInvoice("owner", invoiceInput, tx as never),
    ).rejects.toBe(error);
    expect(tx.insert).toHaveBeenCalledOnce();
  });

  it("uses the supplied executor for createLink", async () => {
    const error = new Error("stop after observing insert");
    const tx = {
      insert: vi.fn(() => {
        throw error;
      }),
    };
    await expect(createLink("owner", linkInput, tx as never)).rejects.toBe(
      error,
    );
    expect(tx.insert).toHaveBeenCalledOnce();
  });
});
