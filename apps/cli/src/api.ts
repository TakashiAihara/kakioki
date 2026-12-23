import { AnnotationListItemSchema, AnnotationSchema, AppsResponseSchema } from "@kakioki/shared";
import type { Annotation, AnnotationListItem, AnnotationStatus, AppCount } from "@kakioki/shared";
import type { ClientConfig } from "./config.ts";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export type ListOptions = {
  app?: string;
  status?: AnnotationStatus | "all";
  limit?: number;
};

export function createClient(config: ClientConfig) {
  const base = config.url.replace(/\/+$/, "");
  const authHeaders = { authorization: `Bearer ${config.token}` };

  const request = async (path: string, init?: RequestInit): Promise<Response> => {
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers: { ...authHeaders, ...init?.headers },
    });
    if (!res.ok) {
      const text = await res.text();
      throw new ApiError(res.status, `${res.status} ${res.statusText}: ${text.slice(0, 300)}`);
    }
    return res;
  };

  return {
    async list(options: ListOptions = {}): Promise<AnnotationListItem[]> {
      const params = new URLSearchParams();
      if (options.app !== undefined) params.set("app", options.app);
      if (options.status !== undefined) params.set("status", options.status);
      if (options.limit !== undefined) params.set("limit", String(options.limit));
      const query = params.size > 0 ? `?${params.toString()}` : "";
      const res = await request(`/api/annotations${query}`);
      return AnnotationListItemSchema.array().parse(await res.json());
    },

    async get(id: string): Promise<Annotation> {
      const res = await request(`/api/annotations/${encodeURIComponent(id)}`);
      return AnnotationSchema.parse(await res.json());
    },

    async image(id: string): Promise<Uint8Array> {
      const res = await request(`/api/annotations/${encodeURIComponent(id)}/image`);
      return new Uint8Array(await res.arrayBuffer());
    },

    async setStatus(id: string, status: AnnotationStatus): Promise<Annotation> {
      const res = await request(`/api/annotations/${encodeURIComponent(id)}/status`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status }),
      });
      return AnnotationSchema.parse(await res.json());
    },

    async remove(id: string): Promise<void> {
      await request(`/api/annotations/${encodeURIComponent(id)}`, { method: "DELETE" });
    },

    async apps(): Promise<AppCount[]> {
      const res = await request("/api/apps");
      return AppsResponseSchema.parse(await res.json());
    },
  };
}

export type Client = ReturnType<typeof createClient>;
