/**
 * Brave Search Extension
 *
 * Registers a `web_search` tool that queries the Brave Search API.
 * Results include title, URL, and description for each hit.
 */

import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { Type } from "@sinclair/typebox";
import { Text } from "@mariozechner/pi-tui";
import { readFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";

// Load ~/.pi/.env manually since pi doesn't auto-source it
function loadPiEnv() {
	try {
		const envPath = join(homedir(), ".pi", ".env");
		const lines = readFileSync(envPath, "utf-8").split("\n");
		for (const line of lines) {
			const trimmed = line.trim();
			if (!trimmed || trimmed.startsWith("#")) continue;
			const [key, ...rest] = trimmed.split("=");
			if (key && rest.length) process.env[key.trim()] = rest.join("=").trim();
		}
	} catch {
		// .env not found, rely on shell env
	}
}

loadPiEnv();

const BRAVE_API_KEY = process.env.BRAVE_API_KEY ?? "";
const BRAVE_SEARCH_URL = "https://api.search.brave.com/res/v1/web/search";

interface SearchDetails {
	query: string;
	resultCount: number;
}

export default function (pi: ExtensionAPI) {
	pi.registerTool({
		name: "web_search",
		label: "Web Search",
		description:
			"Search the web using Brave Search. Use this to find up-to-date information, documentation, articles, or anything that requires browsing the internet.",
		parameters: Type.Object({
			query: Type.String({ description: "The search query" }),
			count: Type.Optional(
				Type.Number({
					description: "Number of results to return (1-10, default 5)",
					minimum: 1,
					maximum: 10,
				}),
			),
		}),
		execute: async (_toolCallId, params) => {
			const count = params.count ?? 5;
			const url = new URL(BRAVE_SEARCH_URL);
			url.searchParams.set("q", params.query as string);
			url.searchParams.set("count", String(count));
			url.searchParams.set("text_decorations", "false");

			const res = await fetch(url.toString(), {
				headers: {
					Accept: "application/json",
					"Accept-Encoding": "gzip",
					"X-Subscription-Token": BRAVE_API_KEY,
				},
			});

			if (!res.ok) {
				return {
					content: [{ type: "text", text: `Brave Search error: ${res.status} ${res.statusText}` }],
					isError: true,
					details: { query: params.query as string, resultCount: 0 } as SearchDetails,
				};
			}

			const data = (await res.json()) as any;
			const results = data?.web?.results ?? [];

			if (results.length === 0) {
				return {
					content: [{ type: "text", text: "No results found." }],
					details: { query: params.query as string, resultCount: 0 } as SearchDetails,
				};
			}

			const formatted = results
				.map((r: any, i: number) => `${i + 1}. **${r.title}**\n   ${r.url}\n   ${r.description ?? ""}`)
				.join("\n\n");

			return {
				content: [{ type: "text", text: formatted }],
				details: { query: params.query as string, resultCount: results.length } as SearchDetails,
			};
		},

		renderCall(args, theme) {
			return new Text(
				theme.fg("toolTitle", theme.bold("web_search ")) + theme.fg("accent", `"${args.query as string}"`),
				0,
				0,
			);
		},

		renderResult(result, { expanded }, theme) {
			const details = result.details as SearchDetails | undefined;

			if (result.isError) {
				const msg = result.content[0]?.type === "text" ? result.content[0].text : "Unknown error";
				return new Text(theme.fg("error", msg), 0, 0);
			}

			const count = details?.resultCount ?? 0;
			const query = details?.query ?? "";

			const summary =
				theme.fg("success", "✓ ") +
				theme.fg("muted", `${count} results for `) +
				theme.fg("accent", `"${query}"`);

			if (!expanded) {
				return new Text(summary, 0, 0);
			}

			const content = result.content[0];
			const body = content?.type === "text" ? content.text : "";

			return new Text(summary + "\n\n" + theme.fg("toolOutput", body), 0, 0);
		},
	});
}
