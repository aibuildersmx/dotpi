/**
 * Todo Phases Extension
 * Inspired by oh-my-pi's todo_write tool + Superpowers' phased execution
 *
 * Features:
 * - Phased task management (group tasks into phases)
 * - 4 states: pending, in_progress, completed, abandoned
 * - Auto-normalization: exactly 1 task in_progress at all times
 * - Widget above editor showing current progress
 * - /todos command for interactive view
 * - Session-persistent state via tool result details
 */

import { StringEnum } from "@mariozechner/pi-ai";
import type { ExtensionAPI, ExtensionContext, Theme } from "@mariozechner/pi-coding-agent";
import { Text } from "@mariozechner/pi-tui";
import { Type } from "@sinclair/typebox";

// ─── Types ───────────────────────────────────────────────────────────────────

type TodoStatus = "pending" | "in_progress" | "completed" | "abandoned";

interface TodoItem {
	id: string;
	content: string;
	status: TodoStatus;
	notes?: string;
	details?: string;
}

interface TodoPhase {
	id: string;
	name: string;
	tasks: TodoItem[];
}

interface TodoState {
	phases: TodoPhase[];
	nextTaskId: number;
	nextPhaseId: number;
}

interface TodoDetails {
	phases: TodoPhase[];
}

// ─── State helpers ───────────────────────────────────────────────────────────

function emptyState(): TodoState {
	return { phases: [], nextTaskId: 1, nextPhaseId: 1 };
}

function findTask(phases: TodoPhase[], id: string): TodoItem | undefined {
	for (const phase of phases) {
		const t = phase.tasks.find((t) => t.id === id);
		if (t) return t;
	}
	return undefined;
}

function normalizeInProgress(phases: TodoPhase[]): void {
	const all = phases.flatMap((p) => p.tasks);
	if (all.length === 0) return;

	const inProgress = all.filter((t) => t.status === "in_progress");

	// Too many in_progress — keep first, revert rest
	if (inProgress.length > 1) {
		for (const t of inProgress.slice(1)) t.status = "pending";
	}

	// None in_progress — promote first pending
	if (inProgress.length === 0) {
		const first = all.find((t) => t.status === "pending");
		if (first) first.status = "in_progress";
	}
}

function formatSummary(phases: TodoPhase[]): string {
	const all = phases.flatMap((p) => p.tasks);
	if (all.length === 0) return "Todo list cleared.";

	const completed = all.filter((t) => t.status === "completed" || t.status === "abandoned").length;
	const remaining = all.filter((t) => t.status === "pending" || t.status === "in_progress");
	const currentPhaseIdx = phases.findIndex((p) =>
		p.tasks.some((t) => t.status === "pending" || t.status === "in_progress"),
	);
	const current = phases[currentPhaseIdx >= 0 ? currentPhaseIdx : phases.length - 1];

	const lines: string[] = [];

	if (remaining.length === 0) {
		lines.push("All tasks complete! 🎉");
	} else {
		lines.push(`Remaining (${remaining.length}):`);
		for (const t of remaining) {
			const marker = t.status === "in_progress" ? "→" : "○";
			lines.push(`  ${marker} ${t.id}: ${t.content}`);
			if (t.status === "in_progress" && t.details) {
				for (const line of t.details.split("\n")) lines.push(`      ${line}`);
			}
		}
	}

	lines.push("");
	lines.push(`Progress: ${completed}/${all.length} complete`);
	if (current) {
		const phaseDone = current.tasks.filter((t) => t.status === "completed" || t.status === "abandoned").length;
		lines.push(
			`Phase ${(currentPhaseIdx >= 0 ? currentPhaseIdx : phases.length - 1) + 1}/${phases.length} "${current.name}" — ${phaseDone}/${current.tasks.length}`,
		);
	}

	return lines.join("\n");
}

// ─── Widget ──────────────────────────────────────────────────────────────────

function buildWidgetLines(phases: TodoPhase[], theme: Theme): string[] {
	const all = phases.flatMap((p) => p.tasks);
	if (all.length === 0) return [];

	const completed = all.filter((t) => t.status === "completed").length;
	const abandoned = all.filter((t) => t.status === "abandoned").length;
	const done = completed + abandoned;
	const total = all.length;
	const pct = Math.round((done / total) * 100);

	// Progress bar matching statusline style
	const BAR_WIDTH = 16;
	const filled = Math.round((done / total) * BAR_WIDTH);
	const empty = BAR_WIDTH - filled;
	const barColor = pct === 100 ? "success" : pct >= 60 ? "warning" : "accent";

	const bar =
		theme.fg("dim", "[") +
		theme.fg(barColor, "=".repeat(filled)) +
		theme.fg("dim", "·".repeat(empty)) +
		theme.fg("dim", "]");

	// Find current phase
	const currentPhaseIdx = phases.findIndex((p) =>
		p.tasks.some((t) => t.status === "pending" || t.status === "in_progress"),
	);
	const currentPhase = phases[currentPhaseIdx >= 0 ? currentPhaseIdx : phases.length - 1];
	const phaseName = currentPhase?.name ?? "";

	// Current task
	const current = all.find((t) => t.status === "in_progress");

	const lines: string[] = [];

	// Line 1: Todo [====····] 42% (3/7) · Phase: "Setup"
	let line1 = theme.fg("accent", theme.bold("Todo")) + " " + bar + " ";
	line1 += theme.fg(barColor, `${pct}%`) + theme.fg("dim", ` (${done}/${total})`);
	if (phases.length > 1 && phaseName) {
		line1 += theme.fg("dim", " · ") + theme.fg("muted", `Phase ${(currentPhaseIdx >= 0 ? currentPhaseIdx : phases.length - 1) + 1}/${phases.length}`) + theme.fg("dim", ` "${phaseName}"`);
	}
	lines.push(line1);

	// Line 2: → Current task name
	if (current) {
		lines.push("  " + theme.fg("warning", "→ ") + theme.fg("text", current.content));
	} else if (pct === 100) {
		return [];
	}

	return lines;
}

// ─── Schema ──────────────────────────────────────────────────────────────────

const StatusEnum = StringEnum(["pending", "in_progress", "completed", "abandoned"] as const);

const InputTask = Type.Object({
	content: Type.String({ description: "Task description" }),
	status: Type.Optional(StatusEnum),
	notes: Type.Optional(Type.String({ description: "Additional context" })),
	details: Type.Optional(Type.String({ description: "Implementation details, shown only when active" })),
});

const InputPhase = Type.Object({
	name: Type.String({ description: "Phase name" }),
	tasks: Type.Optional(Type.Array(InputTask)),
});

const TodoParams = Type.Object({
	ops: Type.Array(
		Type.Union([
			Type.Object({
				op: Type.Literal("replace"),
				phases: Type.Array(InputPhase),
			}),
			Type.Object({
				op: Type.Literal("add_phase"),
				name: Type.String(),
				tasks: Type.Optional(Type.Array(InputTask)),
			}),
			Type.Object({
				op: Type.Literal("add_task"),
				phase: Type.String({ description: "Phase ID, e.g. phase-1" }),
				content: Type.String(),
				notes: Type.Optional(Type.String()),
				details: Type.Optional(Type.String()),
			}),
			Type.Object({
				op: Type.Literal("update"),
				id: Type.String({ description: "Task ID, e.g. task-3" }),
				status: Type.Optional(StatusEnum),
				content: Type.Optional(Type.String()),
				notes: Type.Optional(Type.String()),
				details: Type.Optional(Type.String()),
			}),
			Type.Object({
				op: Type.Literal("remove_task"),
				id: Type.String({ description: "Task ID, e.g. task-3" }),
			}),
		]),
	),
});

// ─── Extension ───────────────────────────────────────────────────────────────

export default function (pi: ExtensionAPI) {
	let state: TodoState = emptyState();

	const reconstructState = (ctx: ExtensionContext) => {
		state = emptyState();
		for (const entry of ctx.sessionManager.getBranch()) {
			if (entry.type !== "message") continue;
			const msg = entry.message as any;
			if (msg.role !== "toolResult" || msg.toolName !== "todo_write") continue;
			const details = msg.details as TodoDetails | undefined;
			if (details?.phases) {
				state.phases = details.phases.map((p: TodoPhase) => ({
					...p,
					tasks: p.tasks.map((t: TodoItem) => ({ ...t })),
				}));
				// Recompute next IDs
				let maxTask = 0;
				let maxPhase = 0;
				for (const p of state.phases) {
					const pn = parseInt(p.id.replace("phase-", ""), 10);
					if (pn > maxPhase) maxPhase = pn;
					for (const t of p.tasks) {
						const tn = parseInt(t.id.replace("task-", ""), 10);
						if (tn > maxTask) maxTask = tn;
					}
				}
				state.nextTaskId = maxTask + 1;
				state.nextPhaseId = maxPhase + 1;
			}
		}
		updateWidget(ctx);
	};

	const updateWidget = (ctx: ExtensionContext) => {
		if (!ctx.hasUI) return;
		const lines = buildWidgetLines(state.phases, ctx.ui.theme);
		if (lines.length > 0) {
			ctx.ui.setWidget("todo", lines);
		} else {
			ctx.ui.setWidget("todo", undefined);
		}
	};

	// Reconstruct on session events
	pi.on("session_start", async (_e, ctx) => reconstructState(ctx));
	pi.on("session_switch", async (_e, ctx) => reconstructState(ctx));
	pi.on("session_fork", async (_e, ctx) => reconstructState(ctx));
	pi.on("session_tree", async (_e, ctx) => reconstructState(ctx));

	// Remind about incomplete todos on agent_end
	pi.on("agent_end", async (_e, ctx) => {
		const remaining = state.phases
			.flatMap((p) => p.tasks)
			.filter((t) => t.status === "pending" || t.status === "in_progress");
		if (remaining.length > 0) {
			updateWidget(ctx);
		}
	});

	// Register the tool
	pi.registerTool({
		name: "todo_write",
		label: "Todo",
		description: [
			"Manage phased task tracking. Operations: replace (setup all phases/tasks), add_phase, add_task, update (change status/content), remove_task.",
			"Task states: pending, in_progress, completed, abandoned.",
			"Use phases to group related work. Auto-normalizes: exactly one task will be in_progress.",
			"Use this at the start of multi-step work to plan, and update as you progress.",
		].join(" "),
		promptSnippet: "Phased task tracking with progress management",
		promptGuidelines: [
			"Use todo_write to plan and track multi-step work. Create phases with replace, then update task status as you complete each step.",
			"Always mark tasks completed after finishing them. The widget shows progress to the user.",
		],
		parameters: TodoParams,

		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			const errors: string[] = [];

			for (const op of params.ops) {
				switch (op.op) {
					case "replace": {
						state = emptyState();
						for (const inputPhase of op.phases) {
							const phaseId = `phase-${state.nextPhaseId++}`;
							const tasks: TodoItem[] = [];
							for (const t of inputPhase.tasks ?? []) {
								tasks.push({
									id: `task-${state.nextTaskId++}`,
									content: t.content,
									status: t.status ?? "pending",
									notes: t.notes,
									details: t.details,
								});
							}
							state.phases.push({ id: phaseId, name: inputPhase.name, tasks });
						}
						break;
					}

					case "add_phase": {
						const phaseId = `phase-${state.nextPhaseId++}`;
						const tasks: TodoItem[] = [];
						for (const t of op.tasks ?? []) {
							tasks.push({
								id: `task-${state.nextTaskId++}`,
								content: t.content,
								status: t.status ?? "pending",
								notes: t.notes,
								details: t.details,
							});
						}
						state.phases.push({ id: phaseId, name: op.name, tasks });
						break;
					}

					case "add_task": {
						const phase = state.phases.find((p) => p.id === op.phase);
						if (!phase) {
							errors.push(`Phase "${op.phase}" not found`);
							break;
						}
						phase.tasks.push({
							id: `task-${state.nextTaskId++}`,
							content: op.content,
							status: "pending",
							notes: op.notes,
							details: op.details,
						});
						break;
					}

					case "update": {
						const task = findTask(state.phases, op.id);
						if (!task) {
							errors.push(`Task "${op.id}" not found`);
							break;
						}
						if (op.status !== undefined) task.status = op.status;
						if (op.content !== undefined) task.content = op.content;
						if (op.notes !== undefined) task.notes = op.notes;
						if (op.details !== undefined) task.details = op.details;
						break;
					}

					case "remove_task": {
						let removed = false;
						for (const phase of state.phases) {
							const idx = phase.tasks.findIndex((t) => t.id === op.id);
							if (idx !== -1) {
								phase.tasks.splice(idx, 1);
								removed = true;
								break;
							}
						}
						if (!removed) errors.push(`Task "${op.id}" not found`);
						break;
					}
				}
			}

			normalizeInProgress(state.phases);

			if (ctx) updateWidget(ctx);

			return {
				content: [{ type: "text", text: formatSummary(state.phases) }],
				details: { phases: state.phases.map((p) => ({ ...p, tasks: p.tasks.map((t) => ({ ...t })) })) } as TodoDetails,
			};
		},

		renderCall(args: any, theme: Theme) {
			const ops = args.ops ?? [];
			const count = ops.length;
			const label = count === 1 ? (ops[0]?.op ?? "update") : `${count} ops`;
			return new Text(
				theme.fg("toolTitle", theme.bold("todo ")) + theme.fg("muted", label),
				0,
				0,
			);
		},

		renderResult(result: any, { expanded }: { expanded: boolean }, theme: Theme) {
			const details = result.details as TodoDetails | undefined;
			const phases = details?.phases ?? [];
			const all = phases.flatMap((p: TodoPhase) => p.tasks);

			if (all.length === 0) {
				return new Text(theme.fg("dim", "No todos"), 0, 0);
			}

			const completed = all.filter((t: TodoItem) => t.status === "completed").length;
			const total = all.length;
			let text = theme.fg("success", `✓ ${completed}/${total} complete`);

			const toShow = expanded ? phases : phases.filter((p: TodoPhase) =>
				p.tasks.some((t: TodoItem) => t.status === "pending" || t.status === "in_progress"),
			);

			for (const phase of toShow) {
				if (phases.length > 1) {
					text += `\n  ${theme.fg("accent", phase.name)}`;
				}
				for (const task of phase.tasks) {
					const sym =
						task.status === "completed"
							? theme.fg("success", "✓")
							: task.status === "in_progress"
								? theme.fg("warning", "→")
								: task.status === "abandoned"
									? theme.fg("error", "✗")
									: theme.fg("dim", "○");
					const content =
						task.status === "completed"
							? theme.fg("dim", task.content)
							: task.status === "in_progress"
								? theme.fg("accent", task.content)
								: theme.fg("muted", task.content);
					text += `\n    ${sym} ${content}`;
				}
			}

			if (!expanded && phases.length !== toShow.length) {
				const hidden = phases.length - toShow.length;
				text += `\n  ${theme.fg("dim", `+${hidden} completed phase(s)`)}`;
			}

			return new Text(text, 0, 0);
		},
	});

	// /todos command
	pi.registerCommand("todos", {
		description: "Show current todo progress",
		handler: async (_args, ctx) => {
			if (state.phases.length === 0) {
				ctx.ui.notify("No todos in this session", "info");
				return;
			}

			const all = state.phases.flatMap((p) => p.tasks);
			const completed = all.filter((t) => t.status === "completed").length;
			const lines: string[] = [`${completed}/${all.length} complete\n`];

			for (const phase of state.phases) {
				lines.push(`  ${phase.name}:`);
				for (const task of phase.tasks) {
					const sym =
						task.status === "completed" ? "✓" :
						task.status === "in_progress" ? "→" :
						task.status === "abandoned" ? "✗" : "○";
					lines.push(`    ${sym} ${task.id}: ${task.content}`);
				}
			}

			ctx.ui.notify(lines.join("\n"), "info");
		},
	});
}
