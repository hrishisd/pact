// For testing that a request's timeout works on real fetch: a local server
// that never finishes an answer, and collects garbage while it's waited on,
// which can take a timeout's signal with it.

import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { onTestFinished } from "vitest";

/**
 * The URL of a server on this machine that does only what `answer` does with
 * each request, then collects garbage. Stops when the test ends.
 */
export async function hangingServer(answer: RequestListener = () => {}): Promise<string> {
  setFlagsFromString("--expose-gc");
  const collectGarbage = runInNewContext("gc") as () => void;
  const server = createServer((request, response) => {
    answer(request, response);
    collectGarbage();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  onTestFinished(() => {
    server.closeAllConnections();
    server.close();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
