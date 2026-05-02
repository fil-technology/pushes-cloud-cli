#!/usr/bin/env node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
const defaultApiUrl = "https://api.pushes.cloud";
function configPath(home) {
    return join(home, ".pushes", "config.json");
}
async function readConfig(home) {
    try {
        return { apiUrl: defaultApiUrl, ...JSON.parse(await readFile(configPath(home), "utf8")) };
    }
    catch {
        return { apiUrl: defaultApiUrl };
    }
}
async function writeConfig(home, config) {
    const path = configPath(home);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `${JSON.stringify(config, null, 2)}\n`);
}
function flag(args, name) {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : undefined;
}
function hasFlag(args, name) {
    return args.includes(name);
}
function bodyFromFlags(args) {
    const title = flag(args, "--title");
    const body = flag(args, "--body");
    const tag = flag(args, "--tag");
    const templateId = flag(args, "--template");
    const audienceId = flag(args, "--audience");
    const deepLinkUrl = flag(args, "--deep-link");
    return {
        ...(audienceId ? { audienceId } : { audience: tag ? { tags: [tag] } : { all: true } }),
        message: {
            ...(title ? { title } : {}),
            ...(body ? { body } : {}),
            ...(deepLinkUrl ? { deepLinkUrl } : {})
        },
        ...(templateId ? { source: "template", sourceId: templateId } : {}),
        ...(hasFlag(args, "--track-link") ? { tracking: { enabled: true, trackOpen: true, trackClick: true } } : {})
    };
}
async function request(io, config, path, init = {}) {
    const token = process.env.PUSHES_API_TOKEN || config.token;
    const response = await io.fetch(`${config.apiUrl}${path}`, {
        ...init,
        headers: {
            ...(init.body ? { "Content-Type": "application/json" } : {}),
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...init.headers
        }
    });
    if (!response.ok) {
        throw new Error(`${response.status} ${await response.text()}`);
    }
    if (response.status === 204) {
        return null;
    }
    return response.json();
}
function print(io, value, json) {
    io.stdout(json ? JSON.stringify(value, null, 2) : `${typeof value === "string" ? value : JSON.stringify(value, null, 2)}\n`);
}
export async function main(args = process.argv.slice(2), io = {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
    fetch,
    home: homedir()
}) {
    const json = hasFlag(args, "--json");
    const quiet = hasFlag(args, "--quiet");
    const cleanArgs = args.filter((arg) => !["--json", "--quiet", "--verbose"].includes(arg));
    const config = await readConfig(io.home);
    const [area, command, id] = cleanArgs;
    if (!area || area === "help" || area === "--help") {
        print(io, "Usage: pushes <login|logout|whoami|config|apps|credentials|environments|send|messages|logs|links|agent|diagnose> ...", json);
        return 0;
    }
    if (area === "config" && command === "set" && id === "api-url") {
        const apiUrl = cleanArgs[3];
        if (!apiUrl)
            throw new Error("api-url is required");
        await writeConfig(io.home, { ...config, apiUrl });
        if (!quiet)
            print(io, `API URL set to ${apiUrl}`, json);
        return 0;
    }
    if (area === "login") {
        const token = flag(cleanArgs, "--token");
        if (!token) {
            print(io, `Open ${config.apiUrl.replace("api.", "")}/settings/api-keys and create a token, then run pushes login --token <token>`, json);
            return 0;
        }
        await writeConfig(io.home, { ...config, token });
        if (!quiet)
            print(io, "Logged in.", json);
        return 0;
    }
    if (area === "logout") {
        await writeConfig(io.home, { apiUrl: config.apiUrl });
        if (!quiet)
            print(io, "Logged out.", json);
        return 0;
    }
    if (area === "whoami") {
        print(io, await request(io, config, "/auth/me"), json);
        return 0;
    }
    if (area === "apps") {
        if (command === "list")
            print(io, await request(io, config, "/v1/apps"), json);
        else if (command === "get" && id)
            print(io, await request(io, config, `/v1/apps/${id}`), json);
        else if (command === "archive" && id)
            print(io, await request(io, config, `/v1/apps/${id}/archive`, { method: "PATCH" }), json);
        else if (command === "restore" && id)
            print(io, await request(io, config, `/v1/apps/${id}/restore`, { method: "PATCH" }), json);
        else if (command === "delete" && id)
            print(io, await request(io, config, `/v1/apps/${id}`, { method: "DELETE", body: JSON.stringify({ confirm: flag(cleanArgs, "--confirm") }) }), json);
        else if (command === "create")
            print(io, await request(io, config, "/v1/apps", { method: "POST", body: JSON.stringify({ name: flag(cleanArgs, "--name"), bundleId: flag(cleanArgs, "--bundle-id"), platform: flag(cleanArgs, "--platform") ?? "ios", environment: flag(cleanArgs, "--environment") ?? "sandbox" }) }), json);
        else
            throw new Error("Unknown apps command");
        return 0;
    }
    if (area === "credentials" && command === "list") {
        print(io, await request(io, config, "/v1/credentials/apns"), json);
        return 0;
    }
    if (area === "environments" && command === "list" && id) {
        print(io, await request(io, config, `/v1/apps/${id}/environments`), json);
        return 0;
    }
    if (area === "send" && command) {
        print(io, await request(io, config, `/v1/apps/${command}/pushes/send`, { method: "POST", body: JSON.stringify(bodyFromFlags(cleanArgs.slice(2))) }), json);
        return 0;
    }
    if (area === "messages") {
        print(io, await request(io, config, command === "get" && id ? `/v1/messages/${id}` : "/v1/messages"), json);
        return 0;
    }
    if (area === "logs") {
        print(io, await request(io, config, "/v1/logs"), json);
        return 0;
    }
    if (area === "links") {
        if (command === "create") {
            const appId = flag(cleanArgs, "--app");
            const url = flag(cleanArgs, "--url");
            if (!appId || !url)
                throw new Error("--app and --url are required");
            print(io, await request(io, config, "/v1/links", { method: "POST", body: JSON.stringify({ appId, url, fallback: flag(cleanArgs, "--fallback") }) }), json);
        }
        else if (command === "get" && id) {
            print(io, await request(io, config, `/v1/links/${id}`), json);
        }
        else if (command === "events" && id) {
            print(io, await request(io, config, `/v1/links/${id}/events`), json);
        }
        else {
            throw new Error("Unknown links command");
        }
        return 0;
    }
    if (area === "agent") {
        if (command === "instructions") {
            print(io, "Use pushes whoami, pushes apps list/get, pushes agent context --app <appId>, then edit the app. Never put admin API keys in client code.", json);
            return 0;
        }
        if (command === "context") {
            const appId = flag(cleanArgs, "--app");
            if (!appId)
                throw new Error("--app is required");
            print(io, await request(io, config, `/v1/apps/${appId}/agent-context`), json);
            return 0;
        }
        if (command === "setup-ios") {
            const appId = flag(cleanArgs, "--app");
            if (!appId)
                throw new Error("--app is required");
            print(io, await request(io, config, `/v1/apps/${appId}/setup/ios`), json);
            return 0;
        }
    }
    if (area === "diagnose" && command) {
        print(io, await request(io, config, `/v1/apps/${command}/diagnostics`), json);
        return 0;
    }
    throw new Error("Unknown command");
}
if (import.meta.url === `file://${process.argv[1]}`) {
    main().catch((error) => {
        process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
        process.exitCode = 1;
    });
}
