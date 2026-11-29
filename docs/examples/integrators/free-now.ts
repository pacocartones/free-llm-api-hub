// Providers whose free access is in effect, from status.json, with details looked up in providers.json.
//
// TypeScript with fetch and no dependencies. Node 24 runs it as it is (type stripping, no build step):
//   node free-now.ts
//
// Prints one line per provider, sorted by slug: slug, last_verified, card_required (tab-separated). A null
// value prints as "not stated": null never means "no". Both files are fetched with a conditional GET: the body
// and its ETag are kept in a cache directory and reused on 304 Not Modified. Set FLAH_API_BASE to read another
// copy of the API (the repository's test serves a local one).
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const API = (process.env.FLAH_API_BASE ?? "https://freellmapihub.com/api/v1").replace(/\/+$/, "");
const CACHE = process.env.FLAH_CACHE_DIR ?? join(homedir(), ".cache", "flah-example");
// Name your project and give a way to reach you.
const USER_AGENT = "example-router/1.0 (+https://example.com/contact)";

type Status = {
  providers: Record<string, { last_verified: string | null; freshness: string; free_now: boolean | null }>;
};
type Provider = { slug: string; card_required: boolean | null };

async function getJson<T>(name: string): Promise<T> {
  const bodyPath = join(CACHE, name);
  const etagPath = bodyPath + ".etag";
  const headers: Record<string, string> = { "User-Agent": USER_AGENT, Accept: "application/json" };
  const cached = await readFile(bodyPath, "utf8").catch(() => null);
  const etag = cached === null ? null : await readFile(etagPath, "utf8").catch(() => null);
  if (etag) headers["If-None-Match"] = etag.trim();
  const res = await fetch(`${API}/${name}`, { headers });
  if (res.status === 304 && cached !== null) return JSON.parse(cached) as T;
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const body = await res.text();
  await mkdir(CACHE, { recursive: true });
  await writeFile(bodyPath, body);
  const newEtag = res.headers.get("ETag");
  if (newEtag) await writeFile(etagPath, newEtag);
  else await rm(etagPath, { force: true });
  return JSON.parse(body) as T;
}

const shown = (v: unknown): string => (v === null || v === undefined ? "not stated" : String(v));

const status = await getJson<Status>("status.json");
const freeNow = Object.keys(status.providers).filter((slug) => status.providers[slug].free_now === true).sort();
if (freeNow.length) {
  const { providers } = await getJson<{ providers: Provider[] }>("providers.json");
  const bySlug = new Map(providers.map((p) => [p.slug, p]));
  for (const slug of freeNow) {
    console.log(`${slug}\t${shown(status.providers[slug].last_verified)}\t${shown(bySlug.get(slug)?.card_required)}`);
  }
}
