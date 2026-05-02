import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { main } from "./index.js";
function response(body, status = 200) {
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
describe("pushes cli", () => {
    it("stores login token and uses it for API requests", async () => {
        const home = await mkdtemp(join(tmpdir(), "pushes-cli-"));
        const output = [];
        const requests = [];
        const io = {
            stdout: (text) => output.push(text),
            stderr: (text) => output.push(text),
            fetch: (async (input, init) => {
                requests.push(new Request(input, init));
                return response({ apps: [] });
            }),
            home
        };
        try {
            await main(["login", "--token", "sk_test_123"], io);
            await main(["apps", "list", "--json"], io);
            expect(requests[0]?.headers.get("authorization")).toBe("Bearer sk_test_123");
            expect(output.join("")).toContain("Logged in.");
        }
        finally {
            await rm(home, { recursive: true, force: true });
        }
    });
    it("builds send requests with deep links and tracking flag", async () => {
        const home = await mkdtemp(join(tmpdir(), "pushes-cli-"));
        const bodies = [];
        const io = {
            stdout: () => undefined,
            stderr: () => undefined,
            fetch: (async (input, init) => {
                void input;
                bodies.push(init?.body ? JSON.parse(String(init.body)) : undefined);
                return response({ ok: true });
            }),
            home
        };
        try {
            await main(["send", "app_123", "--title", "Order", "--body", "Ready", "--deep-link", "myapp://orders/1", "--track-link"], io);
            expect(bodies[0]).toMatchObject({
                audience: { all: true },
                message: { title: "Order", body: "Ready", deepLinkUrl: "myapp://orders/1" },
                tracking: { enabled: true, trackOpen: true, trackClick: true }
            });
        }
        finally {
            await rm(home, { recursive: true, force: true });
        }
    });
    it("creates and reads tracking links", async () => {
        const home = await mkdtemp(join(tmpdir(), "pushes-cli-"));
        const calls = [];
        const io = {
            stdout: () => undefined,
            stderr: () => undefined,
            fetch: (async (input, init) => {
                calls.push({ url: String(input), body: init?.body ? JSON.parse(String(init.body)) : undefined });
                return response({ ok: true });
            }),
            home
        };
        try {
            await main(["links", "create", "--app", "00000000-0000-0000-0000-000000000000", "--url", "myapp://orders/1", "--fallback", "https://example.com/orders/1"], io);
            await main(["links", "get", "trk_123"], io);
            await main(["links", "events", "trk_123"], io);
            expect(calls[0]).toMatchObject({
                url: "https://api.pushes.cloud/v1/links",
                body: {
                    appId: "00000000-0000-0000-0000-000000000000",
                    url: "myapp://orders/1",
                    fallback: "https://example.com/orders/1"
                }
            });
            expect(calls[1]?.url).toBe("https://api.pushes.cloud/v1/links/trk_123");
            expect(calls[2]?.url).toBe("https://api.pushes.cloud/v1/links/trk_123/events");
        }
        finally {
            await rm(home, { recursive: true, force: true });
        }
    });
});
