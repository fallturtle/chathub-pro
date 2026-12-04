import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const searchGifs = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ q: z.string().max(100) }).parse(d))
  .handler(async ({ data }) => {
    const key = process.env.GIPHY_API_KEY;
    if (!key) return { items: [], error: "GIF search not configured" };
    const q = data.q.trim();
    const params = new URLSearchParams({ api_key: key, limit: "24", rating: "pg-13" });
    if (q) params.set("q", q);
    const res = await fetch(`https://api.giphy.com/v1/gifs/${q ? "search" : "trending"}?${params}`);
    if (!res.ok) {
      console.error("Giphy error", res.status, await res.text());
      return { items: [], error: "GIF search unavailable" };
    }
    const j: any = await res.json();
    const items = (j.data ?? []).map((g: any) => ({
      id: String(g.id),
      url: String(g.images?.original?.url ?? g.images?.downsized?.url ?? ""),
      preview: String(g.images?.fixed_width_downsampled?.url ?? g.images?.fixed_width?.url ?? ""),
    }));
    return { items, error: null as string | null };
  });
