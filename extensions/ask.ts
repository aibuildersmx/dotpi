/**
 * Ask Tool — Interactive Q&A for any workflow
 *
 * The model can ask the user structured questions with pre-crafted options
 * (including a recommended one) plus a "type your own" escape hatch.
 * Supports single questions, multi-select, and multi-part questionnaires.
 *
 * Inspired by oh-my-pi's ask tool + pi's questionnaire example.
 */

import { StringEnum } from "@mariozechner/pi-ai";
import type { ExtensionAPI, Theme } from "@mariozechner/pi-coding-agent";
import { Text } from "@mariozechner/pi-tui";
import { Type } from "@sinclair/typebox";

// ─── Schema ──────────────────────────────────────────────────────────────────

const OptionItem = Type.Object({
	label: Type.String({ description: "Option text" }),
	description: Type.Optional(Type.String({ description: "Short explanation of this option" })),
});

const QuestionItem = Type.Object({
	id: Type.String({ description: "Question key, e.g. 'scope', 'approach'" }),
	question: Type.String({ description: "The question to ask" }),
	options: Type.Array(OptionItem, { description: "2-4 options, first should be your recommendation" }),
	recommended: Type.Optional(Type.Number({ description: "0-based index of recommended option (default: 0)" })),
	multi: Type.Optional(Type.Boolean({ description: "Allow selecting multiple options" })),
});

const AskParams = Type.Object({
	questions: Type.Array(QuestionItem, { description: "One or more questions to ask", minItems: 1 }),
});

// ─── Types ───────────────────────────────────────────────────────────────────

interface QuestionResult {
	id: string;
	question: string;
	selected: string[];
	custom?: string;
}

interface AskDetails {
	results: QuestionResult[];
	cancelled: boolean;
}

// ─── Extension ───────────────────────────────────────────────────────────────

export default function (pi: ExtensionAPI) {
	pi.registerTool({
		name: "ask",
		label: "Ask",
		description: [
			"Ask the user structured questions with pre-crafted options.",
			"Use when you need user input to proceed: clarifying requirements, choosing approaches, confirming decisions.",
			"Always include 2-4 options with descriptions. Mark your recommendation as index 0 (first option).",
			"The user can always type a custom answer instead of picking an option.",
		].join(" "),
		promptSnippet: "Ask the user structured follow-up questions with options",
		promptGuidelines: [
			"Use the ask tool proactively when you're uncertain about direction, scope, or preferences — don't guess.",
			"Always provide 2-4 concrete options with short descriptions. Put your recommended option first.",
			"Batch related questions into a single ask call with multiple questions.",
			"Don't ask obvious questions or things you can figure out from context.",
		],
		parameters: AskParams,

		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			if (!ctx.hasUI) {
				return {
					content: [{ type: "text", text: "Error: ask requires interactive mode" }],
					details: { results: [], cancelled: true } as AskDetails,
				};
			}

			const results: QuestionResult[] = [];

			for (const q of params.questions) {
				const recommended = q.recommended ?? 0;
				const labels = q.options.map((o, i) => {
					const rec = i === recommended ? " ★" : "";
					const desc = o.description ? ` — ${o.description}` : "";
					return `${o.label}${rec}${desc}`;
				});

				if (q.multi) {
					// Multi-select: use sequential confirms
					const selected: string[] = [];
					for (let i = 0; i < q.options.length; i++) {
						const opt = q.options[i];
						const rec = i === recommended ? " (recommended)" : "";
						const ok = await ctx.ui.confirm(
							q.question,
							`Include: ${opt.label}${rec}${opt.description ? ` — ${opt.description}` : ""}?`,
						);
						if (ok) selected.push(opt.label);
					}
					results.push({ id: q.id, question: q.question, selected });
				} else {
					// Single select
					const allOptions = [...labels, "✎ Type my own answer"];
					const choice = await ctx.ui.select(q.question, allOptions);

					if (choice === undefined) {
						// Cancelled
						return {
							content: [{ type: "text", text: "User cancelled" }],
							details: { results, cancelled: true } as AskDetails,
						};
					}

					if (choice === "✎ Type my own answer") {
						const custom = await ctx.ui.input("Your answer:");
						results.push({
							id: q.id,
							question: q.question,
							selected: [],
							custom: custom || "(no response)",
						});
					} else {
						// Find which option was selected (strip the suffix)
						const idx = allOptions.indexOf(choice);
						const original = q.options[idx]?.label ?? choice;
						results.push({ id: q.id, question: q.question, selected: [original] });
					}
				}
			}

			// Format response
			const lines = results.map((r) => {
				if (r.custom) return `${r.id}: user wrote "${r.custom}"`;
				if (r.selected.length === 0) return `${r.id}: (no selection)`;
				return r.selected.length === 1
					? `${r.id}: ${r.selected[0]}`
					: `${r.id}: [${r.selected.join(", ")}]`;
			});

			return {
				content: [{ type: "text", text: lines.join("\n") }],
				details: { results, cancelled: false } as AskDetails,
			};
		},

		renderCall(args: any, theme: Theme) {
			const questions = args.questions ?? [];
			let text = theme.fg("toolTitle", theme.bold("ask "));

			if (questions.length === 1) {
				text += theme.fg("accent", questions[0].question);
				const opts = questions[0].options ?? [];
				for (let i = 0; i < opts.length; i++) {
					const rec = i === (questions[0].recommended ?? 0) ? theme.fg("warning", " ★") : "";
					text += `\n  ${theme.fg("dim", `${i + 1}.`)} ${theme.fg("muted", opts[i].label)}${rec}`;
					if (opts[i].description) {
						text += theme.fg("dim", ` — ${opts[i].description}`);
					}
				}
			} else {
				text += theme.fg("muted", `${questions.length} questions`);
				for (const q of questions) {
					text += `\n  ${theme.fg("dim", `[${q.id}]`)} ${theme.fg("accent", q.question)}`;
				}
			}

			return new Text(text, 0, 0);
		},

		renderResult(result: any, _opts: any, theme: Theme) {
			const details = result.details as AskDetails | undefined;
			if (!details) {
				const t = result.content?.[0];
				return new Text(t?.type === "text" ? t.text : "", 0, 0);
			}

			if (details.cancelled) {
				return new Text(theme.fg("warning", "Cancelled"), 0, 0);
			}

			const lines = details.results.map((r) => {
				const icon = theme.fg("success", "✓");
				const id = theme.fg("dim", `[${r.id}]`);
				if (r.custom) {
					return `${icon} ${id} ${theme.fg("muted", "(wrote)")} ${r.custom}`;
				}
				return `${icon} ${id} ${r.selected.join(", ")}`;
			});

			return new Text(lines.join("\n"), 0, 0);
		},
	});
}
