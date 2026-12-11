import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

// The API is described in four places a reader might start from: the
// reference (docs/api.md), the same file served to models (/llms-full.txt),
// the short index for models (/llms.txt) and the Agent Skill. This file
// reads the route handlers themselves and holds every description to them,
// so an endpoint added without a word about it fails here, not in front of
// an agent that was never told it exists.

const ROOT = join(__dirname, "..", "..");
const API = join(ROOT, "web", "src", "app", "api", "v1");
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf8");

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return routeFiles(path);
    return name === "route.ts" ? [path] : [];
  });
}

/** "METHOD /api/v1/…" for every exported handler, `[id]` written `:id`. */
const endpoints = routeFiles(API)
  .flatMap((file) => {
    const path = `/api/v1/${relative(API, file)
      .split(sep)
      .slice(0, -1)
      .map((s) => s.replace(/^\[(\w+)\]$/, ":$1"))
      .join("/")}`.replace(/\/$/, "");
    const source = readFileSync(file, "utf8");
    return ["GET", "POST", "PUT", "PATCH", "DELETE"]
      .filter((m) => new RegExp(`export async function ${m}\\b`).test(source))
      .map((m) => `${m} ${path}`);
  })
  .sort();

describe("the API surface and what describes it", () => {
  it("finds the routes", () => {
    expect(endpoints).toContain("POST /api/v1/checkouts");
    expect(endpoints.length).toBeGreaterThanOrEqual(16);
  });

  it.each(endpoints)("documents %s in docs/api.md", (endpoint) => {
    expect(read("docs", "api.md")).toContain(`\`${endpoint}\``);
  });

  it.each(endpoints)("lists %s in /llms.txt", (endpoint) => {
    const [method, path] = endpoint.split(" ");
    const line = read("web", "public", "llms.txt")
      .split("\n")
      .filter((l) => l.includes(`\`${method} ${path}\``));
    expect(line.length).toBeGreaterThan(0);
  });

  it.each(endpoints)("teaches %s in the Agent Skill", (endpoint) => {
    const path = endpoint.split(" ")[1];
    expect(read("skills", "claus", "SKILL.md")).toContain(path);
  });

  it("serves the reference to models exactly as written", () => {
    // `cp docs/api.md web/public/llms-full.txt` after editing the reference.
    expect(read("web", "public", "llms-full.txt")).toBe(read("docs", "api.md"));
  });

  it("gives the skill a name and a description an agent can choose it by", () => {
    const skill = read("skills", "claus", "SKILL.md");
    const front = /^---\n([\s\S]*?)\n---/.exec(skill)?.[1] ?? "";
    expect(front).toMatch(/^name: claus$/m);
    const description = /^description: (.+)$/m.exec(front)?.[1] ?? "";
    expect(description.length).toBeGreaterThan(50);
    expect(description.length).toBeLessThanOrEqual(1024);
  });
});
