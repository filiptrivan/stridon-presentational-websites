// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The shared contact form, as dck renders it. The browser client is mocked: its own test proves
// what it sends (packages/shared/__tests__/site-forms-client.test.ts). This one proves what the
// visitor sees for each outcome.
vi.mock("@brand/shared/lib/site-forms-client", () => ({
  sendContactMessage: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import ContactForm from "@brand/shared/components/contact/contact-form";
import { sendContactMessage } from "@brand/shared/lib/site-forms-client";
import { toast } from "sonner";

const send = vi.mocked(sendContactMessage);

async function fillAndSend() {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("E-mail"), "kupac@example.com");
  await user.type(
    screen.getByLabelText("Kako možemo da ti pomognemo?"),
    "Zanima me cena bušilice.",
  );
  await user.click(screen.getByRole("button", { name: "Pošalji poruku" }));
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_BRAND_SLUG", "dck");
  send.mockReset();
  vi.mocked(toast.success).mockReset();
  vi.mocked(toast.error).mockReset();
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe("the contact form", () => {
  it("sends the message with dck's site, shows today's success message and clears the form", async () => {
    send.mockResolvedValue("sent");
    render(<ContactForm />);

    await fillAndSend();

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Poruka je uspešno poslata!"),
    );
    expect(send).toHaveBeenCalledWith("dcksrbija.rs", {
      email: "kupac@example.com",
      message: "Zanima me cena bušilice.",
    });
    expect(toast.error).not.toHaveBeenCalled();
    expect(screen.getByLabelText("E-mail")).toHaveProperty("value", "");
  });

  it.each([
    ["failed", "Slanje poruke nije uspelo. Pokušaj ponovo kasnije."],
    ["invalid", "Podaci nisu ispravni. Proveri unos."],
    ["unavailable", "Slanje poruke trenutno nije moguće. Pokušaj ponovo kasnije."],
  ] as const)("shows today's error message when the send is %s, and keeps the form", async (outcome, message) => {
    send.mockResolvedValue(outcome);
    render(<ContactForm />);

    await fillAndSend();

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message));
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByLabelText("E-mail")).toHaveProperty("value", "kupac@example.com");
  });

  it("shows the error message a site passes in its own language", async () => {
    send.mockResolvedValue("failed");
    render(
      <ContactForm sendErrors={{ failed: "The message could not be sent. Please try again later." }} />,
    );

    await fillAndSend();

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "The message could not be sent. Please try again later.",
      ),
    );
  });
});
