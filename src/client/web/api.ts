import { accessTokenQueryKeys } from "./constants";
import { translate as t } from "./localization";
import type { UnknownRecord } from "./types";

export interface LocationSource {
  readonly origin: string;
  readonly href: string;
  readonly search: string;
}

export interface HistorySource {
  readonly state: unknown;
  replaceState(data: unknown, unused: string, url?: string | URL | null): void;
}

export interface ApiClientOptions {
  fetch?: typeof fetch;
  location?: LocationSource;
  history?: HistorySource;
}

export class ApiError extends Error {
  readonly status?: number;
  readonly body?: unknown;
  readonly code?: string;

  constructor(
    message: string,
    options: {
      status?: number;
      body?: unknown;
      code?: string;
      cause?: unknown;
    } = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.status = options.status;
    this.body = options.body;
    this.code = options.code;
    if (options.cause !== undefined) {
      Object.defineProperty(this, "cause", {
        configurable: true,
        value: options.cause,
      });
    }
  }
}

export class ApiClient {
  private readonly fetchImpl: typeof fetch;
  private readonly location: LocationSource;
  private readonly history: HistorySource;

  constructor(options: ApiClientOptions = {}) {
    this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.location = options.location ?? window.location;
    this.history = options.history ?? window.history;
  }

  url(path: string): string {
    const url = new URL(path, this.location.origin);
    const pageParams = new URLSearchParams(this.location.search);
    for (const key of accessTokenQueryKeys) {
      const value = pageParams.get(key);
      if (value) {
        url.searchParams.set(key, value);
      }
    }
    return url.toString();
  }

  stripAccessTokenFromUrl(): void {
    const url = new URL(this.location.href);
    let changed = false;
    for (const key of accessTokenQueryKeys) {
      if (!url.searchParams.has(key)) {
        continue;
      }
      url.searchParams.delete(key);
      changed = true;
    }
    if (changed) {
      this.history.replaceState(
        this.history.state,
        "",
        `${url.pathname}${url.search}${url.hash}`,
      );
    }
  }

  async request(path: string, options: RequestInit = {}): Promise<unknown> {
    const headers = new Headers(options.headers ?? {});
    headers.set("Accept", "application/json");
    if (options.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    let response: Response;
    try {
      response = await this.fetchImpl(this.url(path), {
        ...options,
        headers,
        credentials: "same-origin",
        cache: options.cache ?? "no-store",
      });
    } catch (error) {
      throw new ApiError(
        t("api.networkError"),
        {
          code: "NETWORK_ERROR",
          cause: error,
        },
      );
    }

    const body = await readResponseBody(response);
    if (!response.ok) {
      throw new ApiError(
        errorDetail(body) || t("api.requestFailed", {
          status: response.status,
        }),
        {
          status: response.status,
          body,
        },
      );
    }
    return body;
  }

  async requestAs<T>(
    path: string,
    decode: (input: unknown) => T,
    options: RequestInit = {},
  ): Promise<T> {
    return decode(await this.request(path, options));
  }
}

async function readResponseBody(response: Response): Promise<unknown> {
  if (response.status === 204) {
    return null;
  }

  const contentType = response.headers.get("content-type") ?? "";
  try {
    return contentType.includes("application/json")
      ? await response.json()
      : await response.text();
  } catch {
    return null;
  }
}

function errorDetail(body: unknown): string {
  if (typeof body === "string") {
    return body.trim();
  }
  if (!isRecord(body)) {
    return "";
  }
  for (const key of ["message", "error", "detail"]) {
    const value = body[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return "";
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
