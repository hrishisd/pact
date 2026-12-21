// Sign in with Google, on the sign-in screen and an invite's page.

import { failureText } from "./api.ts";
import { GoogleIcon } from "./icons.tsx";
import { useSend } from "./ui.tsx";

/** The button that starts `signIn`, and above it why signing in didn't work. */
export function GoogleSignIn({
  signIn,
  earlierError = null,
}: {
  signIn: () => Promise<void>;
  /** What went wrong before this page opened, until another try says otherwise. */
  earlierError?: string | null;
}) {
  const { busy, error, run } = useSend(
    async () => {
      await signIn();
      // Google's page is opening: busy unless the person comes back from it.
      await pageShownAgain();
    },
    (failure) => `Couldn't sign in. ${failureText(failure, "Check your connection and try again.")}`,
  );
  const wentWrong = error ?? earlierError;
  return (
    <>
      {wentWrong && <p className="error">{wentWrong}</p>}
      <button className="btn block google" disabled={busy} onClick={() => run()}>
        <GoogleIcon />
        Sign in with Google
      </button>
    </>
  );
}

/** Resolves when the browser goes Back to this page and shows it just as it was left. */
function pageShownAgain(): Promise<void> {
  return new Promise((resolve) => {
    const onShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      window.removeEventListener("pageshow", onShow);
      resolve();
    };
    window.addEventListener("pageshow", onShow);
  });
}
