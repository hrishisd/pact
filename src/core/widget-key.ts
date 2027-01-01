// The widget key: lets Claude read one account's Today, for a widget on the
// owner's phone. It can read nothing else and change nothing.

import { API_PATHS } from "../shared/api.ts";
import type { AccountId, WidgetKey } from "../shared/types.ts";
import type { CoreContext } from "./context.ts";
import { hashOf, newKey } from "./secret-keys.ts";

/** Makes the account a new widget key, returned this once, and stops any old one. */
export function makeWidgetKey(ctx: CoreContext, accountId: AccountId, appUrl: string): WidgetKey {
  const key = newKey();
  const madeAt = ctx.clock.now();
  ctx.db
    .prepare(
      `INSERT INTO widget_key (account_id, key_hash, made_at) VALUES (?, ?, ?)
       ON CONFLICT (account_id) DO UPDATE SET key_hash = excluded.key_hash, made_at = excluded.made_at`,
    )
    .run(accountId, hashOf(key), madeAt.toISOString());
  return { key, address: new URL(API_PATHS.mcp, appUrl).toString(), madeAt };
}

export function deleteWidgetKey(ctx: CoreContext, accountId: AccountId): void {
  ctx.db.prepare(`DELETE FROM widget_key WHERE account_id = ?`).run(accountId);
}

/** When the account's widget key was made, or null when it has none. */
export function widgetKeyMadeAt(ctx: CoreContext, accountId: AccountId): Date | null {
  const row = ctx.one<{ made_at: string }>(`SELECT made_at FROM widget_key WHERE account_id = ?`, accountId);
  return row ? new Date(row.made_at) : null;
}

/** The account whose widget key `key` is, or null for a key no account has now. */
export function accountIdForWidgetKey(ctx: CoreContext, key: string): AccountId | null {
  return (
    ctx.one<{ account_id: AccountId }>(`SELECT account_id FROM widget_key WHERE key_hash = ?`, hashOf(key))
      ?.account_id ?? null
  );
}
