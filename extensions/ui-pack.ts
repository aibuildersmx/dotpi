/**
 * UI Pack — Compact tool renderers & working animation
 *
 * Custom compact tool renderers for read/bash/edit/write and
 * a rotating working message while the model thinks.
 */

import type { BashToolDetails, EditToolDetails, ExtensionAPI, ReadToolDetails } from "@mariozechner/pi-coding-agent";
import { createBashTool, createEditTool, createReadTool, createWriteTool } from "@mariozechner/pi-coding-agent";
import { Text } from "@mariozechner/pi-tui";
import { homedir } from "os";

function shortenPath(path: string): string {
	const home = homedir();
	if (path.startsWith(home)) return `~${path.slice(home.length)}`;
	return path;
}

// Cache built-in tools per cwd
const toolCache = new Map<string, ReturnType<typeof createTools>>();
function createTools(cwd: string) {
	return {
		read: createReadTool(cwd),
		bash: createBashTool(cwd),
		edit: createEditTool(cwd),
		write: createWriteTool(cwd),
	};
}
function getTools(cwd: string) {
	let t = toolCache.get(cwd);
	if (!t) { t = createTools(cwd); toolCache.set(cwd, t); }
	return t;
}

// =========================================================================
// THINKING ANIMATION
// =========================================================================

const WORKING_WORDS = [
	"Thinking",
	"Processing",
	"Analyzing",
	"Computing",
	"Evaluating",
	"Reasoning",
	"Exploring",
	"Synthesizing",
	"Compiling",
	"Resolving",
	"Pondering",
	"Composing",
	"Iterating",
	"Refining",
	"Assembling",
	"Searching",
	"Calculating",
	"Building",
	"Mapping",
	"Connecting",
];

let wordIndex = 0;

export default function (pi: ExtensionAPI) {
	pi.on("turn_start", async (_event, ctx) => {
		const word = WORKING_WORDS[wordIndex % WORKING_WORDS.length];
		wordIndex++;
		ctx.ui.setWorkingMessage(`${word}…`);
	});

	pi.on("turn_end", async (_event, ctx) => {
		ctx.ui.setWorkingMessage();
	});


	// =========================================================================
	// READ TOOL
	// =========================================================================
	const _read = createReadTool(process.cwd());
	pi.registerTool({
		name: "read",
		label: "read",
		description: _read.description,
		parameters: _read.parameters,

		async execute(toolCallId, params, signal, onUpdate, ctx) {
			return getTools(ctx.cwd).read.execute(toolCallId, params, signal, onUpdate);
		},

		renderCall(args, theme) {
			const b = theme.fg("border", "┌");
			const label = theme.fg("toolTitle", theme.bold("read"));
			const path = theme.fg("accent", shortenPath(args.path || ""));
			let range = "";
			if (args.offset || args.limit) {
				const start = args.offset ?? 1;
				const end = args.limit ? start + args.limit - 1 : "";
				range = theme.fg("warning", `:${start}${end ? `-${end}` : ""}`);
			}
			return new Text(`${b} ${label} ${path}${range}`, 0, 0);
		},

		renderResult(result, { expanded, isPartial }, theme) {
			const pipe = theme.fg("border", "│");
			const end = theme.fg("border", "└");

			if (isPartial) return new Text(`${pipe} ${theme.fg("muted", "reading…")}`, 0, 0);

			const details = result.details as ReadToolDetails | undefined;
			const content = result.content[0];

			if (content?.type === "image") return new Text(`${end} ${theme.fg("success", "✓ image loaded")}`, 0, 0);
			if (content?.type !== "text") return new Text(`${end} ${theme.fg("error", "✗ no content")}`, 0, 0);

			const lines = content.text.split("\n");
			let info = theme.fg("success", `✓ ${lines.length} lines`);
			if (details?.truncation?.truncated) {
				info += theme.fg("warning", ` (truncated from ${details.truncation.totalLines})`);
			}

			if (expanded) {
				const preview = lines.slice(0, 12).map(l => `${pipe} ${theme.fg("dim", l)}`).join("\n");
				const more = lines.length > 12 ? `\n${end} ${theme.fg("muted", `… ${lines.length - 12} more`)}` : `\n${end}`;
				return new Text(`${pipe} ${info}\n${preview}${more}`, 0, 0);
			}

			return new Text(`${end} ${info}`, 0, 0);
		},
	});

	// =========================================================================
	// BASH TOOL
	// =========================================================================
	const _bash = createBashTool(process.cwd());
	pi.registerTool({
		name: "bash",
		label: "bash",
		description: _bash.description,
		parameters: _bash.parameters,

		async execute(toolCallId, params, signal, onUpdate, ctx) {
			return getTools(ctx.cwd).bash.execute(toolCallId, params, signal, onUpdate);
		},

		renderCall(args, theme) {
			const b = theme.fg("border", "┌");
			const label = theme.fg("toolTitle", theme.bold("bash"));
			const cmd = args.command.length > 300 ? args.command.slice(0, 297) + "…" : args.command;
			let text = `${b} ${label} ${theme.fg("accent", cmd)}`;
			if (args.timeout) text += theme.fg("dim", ` ${args.timeout}s`);
			return new Text(text, 0, 0);
		},

		renderResult(result, { expanded, isPartial }, theme) {
			const pipe = theme.fg("border", "│");
			const end = theme.fg("border", "└");

			if (isPartial) return new Text(`${pipe} ${theme.fg("muted", "running…")}`, 0, 0);

			const details = result.details as BashToolDetails | undefined;
			const content = result.content[0];
			const output = content?.type === "text" ? content.text : "";
			const outputLines = output.split("\n").filter(l => l.trim());

			const exitMatch = output.match(/exit code: (\d+)/);
			const exitCode = exitMatch ? parseInt(exitMatch[1], 10) : null;

			let info: string;
			if (exitCode === 0 || exitCode === null) {
				info = theme.fg("success", "✓ done");
			} else {
				info = theme.fg("error", `✗ exit ${exitCode}`);
			}
			info += theme.fg("dim", ` ${outputLines.length} lines`);
			if (details?.truncation?.truncated) info += theme.fg("warning", " [truncated]");

			if (expanded) {
				const preview = outputLines.slice(0, 15).map(l => `${pipe} ${theme.fg("dim", l)}`).join("\n");
				const more = outputLines.length > 15 ? `\n${end} ${theme.fg("muted", `… ${outputLines.length - 15} more`)}` : `\n${end}`;
				return new Text(`${pipe} ${info}\n${preview}${more}`, 0, 0);
			}

			return new Text(`${end} ${info}`, 0, 0);
		},
	});

	// =========================================================================
	// EDIT TOOL
	// =========================================================================
	const _edit = createEditTool(process.cwd());
	pi.registerTool({
		name: "edit",
		label: "edit",
		description: _edit.description,
		parameters: _edit.parameters,

		async execute(toolCallId, params, signal, onUpdate, ctx) {
			return getTools(ctx.cwd).edit.execute(toolCallId, params, signal, onUpdate);
		},

		renderCall(args, theme) {
			const b = theme.fg("border", "┌");
			const label = theme.fg("toolTitle", theme.bold("edit"));
			const path = theme.fg("accent", shortenPath(args.path || ""));
			return new Text(`${b} ${label} ${path}`, 0, 0);
		},

		renderResult(result, { expanded, isPartial }, theme) {
			const pipe = theme.fg("border", "│");
			const end = theme.fg("border", "└");

			if (isPartial) return new Text(`${pipe} ${theme.fg("muted", "editing…")}`, 0, 0);

			const details = result.details as EditToolDetails | undefined;
			const content = result.content[0];

			if (content?.type === "text" && content.text.startsWith("Error")) {
				return new Text(`${end} ${theme.fg("error", content.text.split("\n")[0])}`, 0, 0);
			}

			if (!details?.diff) return new Text(`${end} ${theme.fg("success", "✓ applied")}`, 0, 0);

			const diffLines = details.diff.split("\n");
			let adds = 0, removes = 0;
			for (const line of diffLines) {
				if (line.startsWith("+") && !line.startsWith("+++")) adds++;
				if (line.startsWith("-") && !line.startsWith("---")) removes++;
			}

			let info = theme.fg("success", `+${adds}`) + theme.fg("dim", "/") + theme.fg("error", `-${removes}`);

			if (expanded) {
				const preview = diffLines.slice(0, 25).map(line => {
					if (line.startsWith("+") && !line.startsWith("+++")) return `${pipe} ${theme.fg("success", line)}`;
					if (line.startsWith("-") && !line.startsWith("---")) return `${pipe} ${theme.fg("error", line)}`;
					return `${pipe} ${theme.fg("dim", line)}`;
				}).join("\n");
				const more = diffLines.length > 25 ? `\n${end} ${theme.fg("muted", `… ${diffLines.length - 25} more`)}` : `\n${end}`;
				return new Text(`${pipe} ${info}\n${preview}${more}`, 0, 0);
			}

			return new Text(`${end} ${info}`, 0, 0);
		},
	});

	// =========================================================================
	// WRITE TOOL
	// =========================================================================
	const _write = createWriteTool(process.cwd());
	pi.registerTool({
		name: "write",
		label: "write",
		description: _write.description,
		parameters: _write.parameters,

		async execute(toolCallId, params, signal, onUpdate, ctx) {
			return getTools(ctx.cwd).write.execute(toolCallId, params, signal, onUpdate);
		},

		renderCall(args, theme) {
			const b = theme.fg("border", "┌");
			const label = theme.fg("toolTitle", theme.bold("write"));
			const path = theme.fg("accent", shortenPath(args.path || ""));
			const lines = args.content ? args.content.split("\n").length : 0;
			const lineInfo = lines > 0 ? theme.fg("dim", ` ${lines}L`) : "";
			return new Text(`${b} ${label} ${path}${lineInfo}`, 0, 0);
		},

		renderResult(result, { expanded, isPartial }, theme) {
			const end = theme.fg("border", "└");

			if (isPartial) return new Text(`${theme.fg("border", "│")} ${theme.fg("muted", "writing…")}`, 0, 0);

			const content = result.content[0];
			if (content?.type === "text" && content.text.startsWith("Error")) {
				return new Text(`${end} ${theme.fg("error", content.text.split("\n")[0])}`, 0, 0);
			}

			return new Text(`${end} ${theme.fg("success", "✓ written")}`, 0, 0);
		},
	});
}
