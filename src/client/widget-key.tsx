// Profile's iPhone widget section: makes the widget key, which lets Claude
// read the owner's Today for a widget, shows it once with where it goes, and
// deletes it.

import { useState } from "react";
import type { MakeWidgetKeyResponse, MeResponse } from "../shared/api.ts";
import { api, failureText } from "./api.ts";
import { formatDay } from "./format.ts";
import { useSend } from "./ui.tsx";

export function WidgetKeySection({
  profile,
  onProfile,
}: {
  profile: MeResponse;
  onProfile: (profile: MeResponse) => void;
}) {
  // The key just made, held here because Pact can't show it again.
  const [made, setMade] = useState<MakeWidgetKeyResponse | null>(null);
  const [asking, setAsking] = useState(false);
  const making = useSend(
    async () => {
      const key = await api.makeWidgetKey();
      setMade(key);
      onProfile({ ...profile, widgetKeyMadeAt: key.madeAt });
    },
    (failure) => `Couldn't make a key. ${failureText(failure, "Check your connection and try again.")}`,
  );
  const deleting = useSend(
    async () => {
      onProfile(await api.deleteWidgetKey());
      setMade(null);
      setAsking(false);
    },
    (failure) => `Couldn't delete the key. ${failureText(failure, "Check your connection and try again.")}`,
  );
  const error = making.error ?? deleting.error;

  let body;
  if (profile.widgetKeyMadeAt === undefined) {
    body = (
      <div className="card">
        <p>
          Claude can make a widget that shows your Today. It needs a widget key, which lets Claude read your Today and
          nothing else. It can't change anything.
        </p>
        <button className="btn self-start" disabled={making.busy} onClick={() => making.run()}>
          {making.busy ? "Making…" : "Make widget key"}
        </button>
      </div>
    );
  } else if (asking) {
    body = (
      <div className="alert amber" role="status">
        <span>
          <b>Your widget stops updating.</b> To use it again, make a new key and add Pact to Claude again.
        </span>
        <div className="row2">
          <button className="btn sm" disabled={deleting.busy} onClick={() => setAsking(false)}>
            Keep it
          </button>
          <button className="btn sm danger" disabled={deleting.busy} onClick={() => deleting.run()}>
            {deleting.busy ? "Deleting…" : "Delete key"}
          </button>
        </div>
      </div>
    );
  } else {
    body = (
      <>
        {made && <NewKey made={made} />}
        <div className="card">
          <p>Widget key made {formatDay(profile.widgetKeyMadeAt, profile.timezone)}. It can only read your Today.</p>
          <button className="btn sm self-start" onClick={() => setAsking(true)}>
            Delete key
          </button>
        </div>
      </>
    );
  }
  return (
    <section className="stack">
      <div className="label">iPhone widget</div>
      {body}
      {error && <p className="error small">{error}</p>}
    </section>
  );
}

/** What Claude's form calls it. */
const CLAUDE_KEY_CHOICE = "API key"; // conventions-ok

/** The new key and the address, each to copy into Claude's Add custom connector form. */
function NewKey({ made }: { made: MakeWidgetKeyResponse }) {
  return (
    <div className="alert info">
      <p>
        <b>Copy the key now: Pact shows it only once.</b> Keep it to yourself: anyone with it can read your Today.
      </p>
      <p>
        In Claude's settings, open Connectors and choose Add custom connector. Name it Pact, enter the address, choose{" "}
        {CLAUDE_KEY_CHOICE}, and paste the key. If it asks how to send the key, choose Authorization: Bearer.
      </p>
      <Copyable name="address" text={made.address} />
      <Copyable name="key" text={made.key} />
    </div>
  );
}

function Copyable({ name, text }: { name: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // No clipboard access: the text is on screen to copy by hand.
    }
  };
  return (
    <>
      <code className="invite-link">{text}</code>
      <button className="btn sm primary self-start" onClick={() => void copy()}>
        {copied ? "Copied" : `Copy ${name}`}
      </button>
    </>
  );
}
