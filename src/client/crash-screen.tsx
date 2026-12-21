import { Component, type ReactNode } from "react";
import { Centered } from "./ui.tsx";

/**
 * Shows `children`, or once one of them throws while rendering, a message with
 * Reload: React would otherwise take everything away and leave a blank page.
 * A class because React has no hook for this.
 */
export class CrashScreen extends Component<{ children: ReactNode }, { crashed: boolean }> {
  override state = { crashed: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  override render() {
    if (!this.state.crashed) return this.props.children;
    return (
      <Centered>
        <h1>Pact stopped working</h1>
        <p className="muted">Something went wrong on our side. Reload to try again.</p>
        <button className="btn primary" onClick={() => window.location.reload()}>
          Reload
        </button>
      </Centered>
    );
  }
}
