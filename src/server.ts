import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

const HTML_CONTENT_TYPE = "text/html; charset=utf-8";

let serverEntryPromise: Promise<ServerEntry> | undefined;

function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    // Keep the specifier literal: the bundler must see it to resolve the framework's virtual entries.
    serverEntryPromise = import("@tanstack/react-start/server-entry").then((module) => {
      const entry = module.default ?? module;
      return entry as ServerEntry;
    });
  }

  return serverEntryPromise;
}

function isCatastrophicSsrError(response: Response, body: string): boolean {
  return (
    response.status >= 500 &&
    (response.headers.get("content-type") ?? "").includes("application/json") &&
    body.includes('"unhandled":true') &&
    body.includes('"message":"HTTPError"')
  );
}

function createErrorPageResponse(error?: unknown): Response {
  const capturedError = error ?? consumeLastCapturedError();
  if (capturedError) console.error(capturedError);

  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": HTML_CONTENT_TYPE },
  });
}

async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isCatastrophicSsrError(response, body)) return response;

  return createErrorPageResponse(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown): Promise<Response> {
    try {
      const serverEntry = await getServerEntry();
      const response = await serverEntry.fetch(request, env, ctx);
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error(error);
      return createErrorPageResponse(error);
    }
  },
};
