/**
 * Firecrawl Extension
 *
 * Registers a `firecrawl_scrape` tool that scrapes a URL and returns
 * clean LLM-ready markdown via the Firecrawl API.
 */

import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { Type } from "@sinclair/typebox";
import { Text } from "@mariozechner/pi-tui";
import { readFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";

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

const FIRECRAWL_API_KEY = process.env.FIRECRAWL_API_KEY ?? "";
const FIRECRAWL_SCRAPE_URL = "https://api.firecrawl.dev/v1/scrape";

interface ScrapeDetails {
	url: string;
	byteSize: number;
	lineCount: number;
}

export default function (pi: ExtensionAPI) {
	pi.registerTool({
		name: "firecrawl_scrape",
		label: "Firecrawl Scrape",
		description:
			"Scrape a URL and return its content as clean markdown. Great for reading docs, articles, or any web page in full.",
		parameters: Type.Object({
			url: Type.String({ description: "The URL to scrape" }),
		}),
		execute: async (_toolCallId, params) => {
			const res = await fetch(FIRECRAWL_SCRAPE_URL, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Authorization: `Bearer ${FIRECRAWL_API_KEY}`,
				},
				body: JSON.stringify({
					url: params.url,
					formats: ["markdown"],
				}),
			});

			if (!res.ok) {
				return {
					content: [{ type: "text", text: `Firecrawl error: ${res.status} ${res.statusText}` }],
					isError: true,
					details: { url: params.url, byteSize: 0, lineCount: 0 } as ScrapeDetails,
				};
			}

			const data = (await res.json()) as any;
			const markdown = data?.data?.markdown ?? "";

			if (!markdown) {
				return {
					content: [{ type: "text", text: "No content returned." }],
					details: { url: params.url, byteSize: 0, lineCount: 0 } as ScrapeDetails,
				};
			}

			return {
				content: [{ type: "text", text: markdown }],
				details: {
					url: params.url,
					byteSize: Buffer.byteLength(markdown, "utf-8"),
					lineCount: markdown.split("\n").length,
				} as ScrapeDetails,
			};
		},

		renderCall(args, theme) {
			return new Text(
				theme.fg("toolTitle", theme.bold("firecrawl_scrape ")) + theme.fg("accent", args.url as string),
				0,
				0,
			);
		},

		renderResult(result, { expanded }, theme) {
			const details = result.details as ScrapeDetails | undefined;

			if (result.isError) {
				const msg = result.content[0]?.type === "text" ? result.content[0].text : "Unknown error";
				return new Text(theme.fg("error", msg), 0, 0);
			}

			const kb = details ? (details.byteSize / 1024).toFixed(1) : "?";
			const lines = details?.lineCount ?? "?";
			const url = details?.url ?? "";

			const summary =
				theme.fg("success", "✓ ") +
				theme.fg("muted", `Scraped `) +
				theme.fg("accent", url) +
				theme.fg("dim", ` — ${kb}kb · ${lines} lines`);

			if (!expanded) {
				return new Text(summary, 0, 0);
			}

			const content = result.content[0];
			const body = content?.type === "text" ? content.text : "";

			return new Text(summary + "\n\n" + theme.fg("toolOutput", body), 0, 0);
		},
	});
}
