// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Controller, type Control } from "react-hook-form";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import type { WarrantyFormData } from "../lib/schemas/warranty";
import { PNG_1X1 } from "./fixtures/png";
import { TEST_SERIAL_PREFIX } from "./fixtures/warranty";

vi.mock("../app/produzetak-garancije/actions", () => ({
  submitWarrantyRegistration: vi.fn(),
}));

// The product picker searches the catalogue over the network. Its own behavior is not the
// subject here, so a stub sets the field the way a pick does.
vi.mock("../components/warranty/product-autocomplete", () => ({
  ProductAutocomplete: ({ control }: { control: Control<WarrantyFormData> }) => (
    <Controller
      name="product"
      control={control}
      render={({ field }) => (
        <button
          type="button"
          onClick={() =>
            field.onChange({ slug: "dck-test-product", title: "DCK test" })
          }
        >
          Izaberi test proizvod
        </button>
      )}
    />
  ),
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { submitWarrantyRegistration } from "../app/produzetak-garancije/actions";
import WarrantyForm from "../components/warranty/warranty-form";

const submit = vi.mocked(submitWarrantyRegistration);

// The server action accepts a form id only when it is a UUID (warrantyServerSchema).
const isUuid = (value: unknown) => z.uuid().safeParse(value).success;

async function fillForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Ime"), "Test");
  await user.type(screen.getByLabelText("Prezime"), "User");
  await user.type(screen.getByLabelText("E-mail"), "user@example.com");
  await user.type(screen.getByLabelText("Broj telefona"), "0601234567");
  await user.click(screen.getByRole("button", { name: "Izaberi test proizvod" }));
  await user.type(screen.getByLabelText("Serijski broj alata"), `${TEST_SERIAL_PREFIX}123`);

  await user.click(screen.getByRole("button", { name: "Datum kupovine" }));
  // react-day-picker names today's button "Today, <date>"; today is inside the warranty window.
  const today = await screen.findByRole("button", { name: /^Today,/ });
  await user.click(today);

  const fileInput = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (!fileInput) throw new Error("The receipt's file input is missing");
  await user.upload(
    fileInput,
    new File([PNG_1X1], "receipt.png", { type: "image/png" }),
  );
}

function sentFormIds(): unknown[] {
  return submit.mock.calls.map(([formData]) => formData.get("formId"));
}

const submitButton = () => screen.getByRole("button", { name: /Produži garanciju/ });

beforeEach(() => {
  submit.mockReset();
});

afterEach(cleanup);

// A cold run of one test took 2 s of the 5 s default (jsdom, typing, the calendar).
// Turbo also runs the workspaces' suites in parallel.
describe("WarrantyForm form id", { timeout: 15_000 }, () => {
  it("sends the same form id with two submits of one filled form", async () => {
    submit.mockResolvedValue({ success: false, error: "Pokušaj ponovo." });
    const user = userEvent.setup({ delay: null });
    render(<WarrantyForm />);
    await fillForm(user);

    await user.click(submitButton());
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    await user.click(submitButton());
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(2));

    const [first, second] = sentFormIds();
    expect(isUuid(first)).toBe(true);
    expect(second).toBe(first);
  });

  it("sends a new form id with a submit after a successful submit resets the form", async () => {
    submit.mockResolvedValue({ success: true });
    const user = userEvent.setup({ delay: null });
    render(<WarrantyForm />);

    await fillForm(user);
    await user.click(submitButton());
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByLabelText("Ime")).toHaveProperty("value", ""));

    await fillForm(user);
    await user.click(submitButton());
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(2));

    const [first, second] = sentFormIds();
    expect(isUuid(first)).toBe(true);
    expect(isUuid(second)).toBe(true);
    expect(second).not.toBe(first);
  });
});
