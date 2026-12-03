export type RemoteRoute = {
  kind: "lan" | "tailscale";
  url: string;
  host: string;
  secure: boolean;
  label: string;
};

export type Bootstrap = {
  workspace: string | null;
  csrfToken: string;
  version: string;
  platform?: string;
  protocolVersion: number;
  environmentId: string;
  routes: RemoteRoute[];
  projects: unknown[];
  providers: { id: string }[];
  threads: unknown[];
  providerStatus: { instanceId: string; running: boolean } | null;
};

function fragmentToken(): string {
  const fragment = new URLSearchParams(location.hash.replace(/^#/, ""));
  return fragment.get("access") ?? fragment.get("pair") ?? "";
}

async function fetchBootstrap(): Promise<Response> {
  return fetch("/api/bootstrap", { headers: { accept: "application/json" } });
}

async function claimAccess(token: string): Promise<void> {
  const response = await fetch("/api/access", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token }),
  });
  if (!response.ok) {
    throw new Error(
      response.status === 401
        ? "This Arc link is no longer valid. Copy the current link from Arc Settings."
        : `Access failed (${response.status}).`,
    );
  }
}

export async function establishSession(): Promise<Bootstrap> {
  const token = fragmentToken();
  let response = await fetchBootstrap();
  if (response.status === 401 && token) {
    await claimAccess(token);
    response = await fetchBootstrap();
  }
  if (token) history.replaceState(null, "", location.pathname + location.search);
  if (response.status === 401) {
    throw new Error(
      "Not authorized. Open the Arc link from Settings on the desktop.",
    );
  }
  if (!response.ok) throw new Error(`Arc returned ${response.status}.`);
  return (await response.json()) as Bootstrap;
}
