import { fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { RecordPaymentResponse } from "../shared/api.ts";
import { RecordPaymentSheet } from "./RecordPayment.tsx";
import { answers, renderWithUser, stubApi } from "./testing/render.tsx";

/** What jsdom lacks for a picked photo to be shrunk and shown. */
beforeEach(() => {
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ width: 10, height: 10, close: vi.fn() })),
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: vi.fn() } as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => done(new Blob(["jpeg"])));
  URL.createObjectURL = () => "blob:screenshot";
  URL.revokeObjectURL = () => undefined;
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete (URL as { createObjectURL?: unknown }).createObjectURL;
  delete (URL as { revokeObjectURL?: unknown }).revokeObjectURL;
});

const ledger = {
  recipientId: "sam",
  name: "Sam",
  owedCents: 1500,
  awaitingCents: 0,
  awaitingCount: 0,
  paidCents: 0,
  overdueCents: 0,
  billDue: null,
  payableCents: 1500,
  suggestedPaymentCents: 1000,
  creditCents: 0,
  creditWaitsOn: [],
};

test("Send tapped again after no answer sends the same id; another note or screenshot sends a new one", async () => {
  const noAnswer = new Error("no answer");
  const spies = stubApi({
    recordPayment: answers<RecordPaymentResponse>(noAnswer, noAnswer, noAnswer, { ok: true, paymentId: "ten" }),
  });
  const onSent = vi.fn();
  const { user } = renderWithUser(<RecordPaymentSheet ledger={ledger} onClose={vi.fn()} onSent={onSent} />);
  const pickScreenshot = async () => {
    fireEvent.change(document.querySelector("input[type=file]")!, {
      target: { files: [new File(["png"], "paid.png", { type: "image/png" })] },
    });
    await screen.findByRole("img", { name: "Screenshot of the payment" });
  };
  const send = () => user.click(screen.getByRole("button", { name: "Send for approval" }));

  await pickScreenshot();
  await send();
  await send();
  await user.type(screen.getByLabelText(/^Note/), "Venmo");
  await send();
  await user.click(screen.getByRole("button", { name: "Remove the screenshot" }));
  await pickScreenshot();
  await send();

  const [first, again, noted, repicked] = spies.recordPayment.mock.calls.map(([, payment]) => payment.id);
  expect(first).toEqual(expect.any(String));
  expect(again).toBe(first);
  expect(new Set([first, noted, repicked]).size).toBe(3);
  expect(onSent).toHaveBeenCalledOnce();
});
