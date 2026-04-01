/**
 * Subagent Extension
 * Spawns isolated pi processes for delegated tasks.
 *
 * Modes:
 *   - Single: { agent: "name", task: "..." }
 *   - Parallel: { tasks: [{ agent: "name", task: "..." }, ...] }
 *   - Chain: { chain: [{ agent: "name", task: "... {previous} ..." }, ...] }
 *
 * Inspired by oh-my-pi's task tool + pi's subagent example.
 */

import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { Message } from "@mariozechner/pi-ai";
import { StringEnum } from "@mariozechner/pi-ai";
import type { ExtensionAPI, Theme } from "@mariozechner/pi-coding-agent";
import { Text } from "@mariozechner/pi-tui";
import { Type } from "@sinclair/typebox";
import { type AgentConfig, type AgentScope, discoverAgents } from "./agents.js";

// ─── Types ───────────────────────────────────────────────────────────────────

interface UsageStats {
	input: number;
	output: number;
	cost: number;
	turns: number;
}

interface AgentProgress {
	agent: string;
	status: "pending" | "running" | "tool" | "done" | "error";
	currentTool?: string;
	currentToolArgs?: string;
	turnCount: number;
	lastText: string;
}

interface SingleResult {
	agent: string;
	task: string;
	exitCode: number;
	output: string;
	stderr: string;
	usage: UsageStats;
	model?: string;
	step?: number;
}

interface SubagentDetails {
	mode: "single" | "parallel" | "chain";
	results: SingleResult[];
	progress?: AgentProgress[];
}

const MAX_PARALLEL = 6;
const MAX_CONCURRENCY = 3;

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatToolArgs(toolName: string, args: any): string {
	if (!args) return "";
	switch (toolName) {
		case "Read":
			return args.path || "";
		case "Bash":
			return (args.command || "").slice(0, 60);
		case "Edit":
			return args.path || "";
		case "Write":
			return args.path || "";
		case "web_search":
			return args.query || "";
		case "firecrawl_scrape":
			return args.url || "";
		default:
			return "";
	}
}

function getFinalOutput(messages: Message[]): string {
	for (let i = messages.length - 1; i >= 0; i--) {
		if (messages[i].role === "assistant") {
			for (const part of messages[i].content) {
				if (part.type === "text") return part.text;
			}
		}
	}
	return "";
}

function writePrompt(agentName: string, prompt: string): { dir: string; path: string } {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-subagent-"));
	const filePath = path.join(dir, `${agentName.replace(/[^\w.-]/g, "_")}.md`);
	fs.writeFileSync(filePath, prompt, { encoding: "utf-8", mode: 0o600 });
	return { dir, path: filePath };
}

async function mapConcurrent<T, R>(
	items: T[],
	limit: number,
	fn: (item: T, idx: number) => Promise<R>,
): Promise<R[]> {
	const results: R[] = new Array(items.length);
	let next = 0;
	await Promise.all(
		Array.from({ length: Math.min(limit, items.length) }, async () => {
			while (next < items.length) {
				const i = next++;
				results[i] = await fn(items[i], i);
			}
		}),
	);
	return results;
}

// ─── Core execution ──────────────────────────────────────────────────────────

async function runAgent(
	cwd: string,
	agents: AgentConfig[],
	agentName: string,
	task: string,
	signal?: AbortSignal,
	step?: number,
	onProgress?: (event: any) => void,
): Promise<SingleResult> {
	const agent = agents.find((a) => a.name === agentName);

	if (!agent) {
		const available = agents.map((a) => a.name).join(", ") || "none";
		return {
			agent: agentName,
			task,
			exitCode: 1,
			output: `Unknown agent "${agentName}". Available: ${available}`,
			stderr: "",
			usage: { input: 0, output: 0, cost: 0, turns: 0 },
			step,
		};
	}

	const args: string[] = ["--mode", "json", "-p", "--no-session"];
	if (agent.model && agent.model !== "default") args.push("--model", agent.model);
	if (agent.tools?.length) args.push("--tools", agent.tools.join(","));

	let tmpDir: string | null = null;

	const result: SingleResult = {
		agent: agentName,
		task,
		exitCode: 0,
		output: "",
		stderr: "",
		usage: { input: 0, output: 0, cost: 0, turns: 0 },
		model: agent.model,
		step,
	};

	try {
		if (agent.systemPrompt.trim()) {
			const tmp = writePrompt(agent.name, agent.systemPrompt);
			tmpDir = tmp.dir;
			args.push("--append-system-prompt", tmp.path);
		}

		args.push(`Task: ${task}`);
		const messages: Message[] = [];

		const exitCode = await new Promise<number>((resolve) => {
			const proc = spawn("pi", args, {
				cwd,
				shell: false,
				stdio: ["ignore", "pipe", "pipe"],
			});

			let buffer = "";

			proc.stdout.on("data", (data: Buffer) => {
				buffer += data.toString();
				const lines = buffer.split("\n");
				buffer = lines.pop() || "";

				for (const line of lines) {
					if (!line.trim()) continue;
					try {
						const event = JSON.parse(line);
						onProgress?.(event);
						if (event.type === "message_end" && event.message) {
							const msg = event.message as Message;
							messages.push(msg);
							if (msg.role === "assistant") {
								result.usage.turns++;
								const u = msg.usage;
								if (u) {
									result.usage.input += u.input || 0;
									result.usage.output += u.output || 0;
									result.usage.cost += u.cost?.total || 0;
								}
							}
						}
						if (event.type === "tool_result_end" && event.message) {
							messages.push(event.message as Message);
						}
					} catch {}
				}
			});

			proc.stderr.on("data", (data: Buffer) => {
				result.stderr += data.toString();
			});

			proc.on("close", (code) => {
				if (buffer.trim()) {
					try {
						const event = JSON.parse(buffer);
						if (event.type === "message_end" && event.message) messages.push(event.message);
					} catch {}
				}
				resolve(code ?? 0);
			});

			proc.on("error", () => resolve(1));

			if (signal) {
				const kill = () => {
					proc.kill("SIGTERM");
					setTimeout(() => !proc.killed && proc.kill("SIGKILL"), 5000);
				};
				if (signal.aborted) kill();
				else signal.addEventListener("abort", kill, { once: true });
			}
		});

		result.exitCode = exitCode;
		result.output = getFinalOutput(messages) || result.stderr || "(no output)";
		return result;
	} finally {
		if (tmpDir) {
			try {
				fs.rmSync(tmpDir, { recursive: true });
			} catch {}
		}
	}
}

// ─── Schema ──────────────────────────────────────────────────────────────────

const TaskItem = Type.Object({
	agent: Type.String({ description: "Agent name" }),
	task: Type.String({ description: "Task to delegate" }),
});

const ChainItem = Type.Object({
	agent: Type.String({ description: "Agent name" }),
	task: Type.String({ description: "Task with optional {previous} placeholder" }),
});

const SubagentParams = Type.Object({
	agent: Type.Optional(Type.String({ description: "Agent name (single mode)" })),
	task: Type.Optional(Type.String({ description: "Task (single mode)" })),
	tasks: Type.Optional(Type.Array(TaskItem, { description: "Parallel tasks" })),
	chain: Type.Optional(Type.Array(ChainItem, { description: "Sequential chain" })),
	agentScope: Type.Optional(
		StringEnum(["user", "project", "both"] as const, { default: "user" }),
	),
});

// ─── Extension ───────────────────────────────────────────────────────────────

export default function (pi: ExtensionAPI) {
	pi.registerTool({
		name: "subagent",
		label: "Subagent",
		description: [
			"Delegate tasks to specialized subagents with isolated context.",
			"Modes: single (agent + task), parallel (tasks array), chain (sequential with {previous} placeholder).",
			"Available agents are discovered from ~/.pi/agent/agents/ (user) and .pi/agents/ (project).",
		].join(" "),
		promptSnippet: "Delegate tasks to specialized subagents with isolated context",
		promptGuidelines: [
			"Use subagent for tasks that benefit from fresh context: exploration, code review, isolated implementation.",
			"Use parallel mode when tasks are independent. Use chain when output feeds into next step.",
			"Available agents: explore (read-only investigation), reviewer (code review), task (general implementation), quick_task (mechanical changes).",
		],
		parameters: SubagentParams,

		async execute(_toolCallId, params, signal, onUpdate, ctx) {
			const scope: AgentScope = params.agentScope ?? "user";
			const { agents, projectAgentsDir } = discoverAgents(ctx.cwd, scope);

			const hasChain = (params.chain?.length ?? 0) > 0;
			const hasTasks = (params.tasks?.length ?? 0) > 0;
			const hasSingle = Boolean(params.agent && params.task);
			const modeCount = Number(hasChain) + Number(hasTasks) + Number(hasSingle);

			if (modeCount !== 1) {
				const available = agents.map((a) => `${a.name}: ${a.description}`).join("\n");
				return {
					content: [
						{
							type: "text",
							text: `Provide exactly one mode (single, parallel, or chain).\n\nAvailable agents:\n${available || "none"}`,
						},
					],
					details: { mode: "single", results: [] } as SubagentDetails,
				};
			}

			// Helper: create progress tracker for a set of agents
			const createProgress = (items: { agent: string }[]): AgentProgress[] =>
				items.map((t) => ({
					agent: t.agent,
					status: "pending",
					turnCount: 0,
					lastText: "",
				}));

			const emitProgress = (mode: "single" | "parallel" | "chain", progress: AgentProgress[]) => {
				onUpdate?.({
					content: [{ type: "text", text: "Running..." }],
					details: { mode, results: [], progress } as SubagentDetails,
				});
			};

			const makeEventHandler = (progress: AgentProgress[], idx: number, mode: "single" | "parallel" | "chain") => {
				return (event: any) => {
					const p = progress[idx];
					switch (event.type) {
						case "agent_start":
							p.status = "running";
							p.lastText = "Starting...";
							break;
						case "tool_execution_start":
							p.status = "tool";
							p.currentTool = event.toolName;
							p.currentToolArgs = formatToolArgs(event.toolName, event.args);
							break;
						case "tool_execution_end":
							p.status = "running";
							p.currentTool = undefined;
							p.currentToolArgs = undefined;
							break;
						case "message_end":
							if (event.message?.role === "assistant") {
								p.turnCount++;
								// Extract last text from message
								for (const part of event.message.content || []) {
									if (part.type === "text" && part.text) {
										p.lastText = part.text.slice(0, 120);
									}
								}
							}
							break;
						case "message_update":
							p.status = "running";
							// Grab streaming text delta
							if (event.delta?.type === "text" && event.delta?.text) {
								p.lastText = (p.lastText + event.delta.text).slice(-120);
							}
							break;
						case "agent_end":
							p.status = "done";
							break;
					}
					emitProgress(mode, progress);
				};
			};

			// ── Single ──
			if (hasSingle) {
				const progress = createProgress([{ agent: params.agent! }]);
				const handler = makeEventHandler(progress, 0, "single");
				const result = await runAgent(ctx.cwd, agents, params.agent!, params.task!, signal, undefined, handler);
				return {
					content: [{ type: "text", text: result.output }],
					details: { mode: "single", results: [result] } as SubagentDetails,
					isError: result.exitCode !== 0,
				};
			}

			// ── Chain ──
			if (hasChain) {
				const progress = createProgress(params.chain!);
				const results: SingleResult[] = [];
				let previous = "";

				for (let i = 0; i < params.chain!.length; i++) {
					const step = params.chain![i];
					const taskText = step.task.replace(/\{previous\}/g, previous);
					const handler = makeEventHandler(progress, i, "chain");
					const result = await runAgent(ctx.cwd, agents, step.agent, taskText, signal, i + 1, handler);
					results.push(result);

					progress[i].status = result.exitCode === 0 ? "done" : "error";
					emitProgress("chain", progress);

					if (result.exitCode !== 0) {
						return {
							content: [
								{
									type: "text",
									text: `Chain stopped at step ${i + 1} (${step.agent}): ${result.output}`,
								},
							],
							details: { mode: "chain", results } as SubagentDetails,
							isError: true,
						};
					}
					previous = result.output;
				}

				return {
					content: [{ type: "text", text: results[results.length - 1].output }],
					details: { mode: "chain", results } as SubagentDetails,
				};
			}

			// ── Parallel ──
			if (hasTasks) {
				if (params.tasks!.length > MAX_PARALLEL) {
					return {
						content: [
							{ type: "text", text: `Too many tasks (${params.tasks!.length}). Max: ${MAX_PARALLEL}.` },
						],
						details: { mode: "parallel", results: [] } as SubagentDetails,
					};
				}

				const progress = createProgress(params.tasks!);
				emitProgress("parallel", progress);

				const results = await mapConcurrent(params.tasks!, MAX_CONCURRENCY, async (t, idx) => {
					const handler = makeEventHandler(progress, idx, "parallel");
					const result = await runAgent(ctx.cwd, agents, t.agent, t.task, signal, undefined, handler);
					progress[idx].status = result.exitCode === 0 ? "done" : "error";
					emitProgress("parallel", progress);
					return result;
				});

				const success = results.filter((r) => r.exitCode === 0).length;
				const summaries = results.map((r) => {
					const preview = r.output.slice(0, 200) + (r.output.length > 200 ? "..." : "");
					return `[${r.agent}] ${r.exitCode === 0 ? "✓" : "✗"}: ${preview}`;
				});

				return {
					content: [
						{
							type: "text",
							text: `${success}/${results.length} succeeded\n\n${summaries.join("\n\n")}`,
						},
					],
					details: { mode: "parallel", results } as SubagentDetails,
				};
			}

			return {
				content: [{ type: "text", text: "No valid mode specified." }],
				details: { mode: "single", results: [] } as SubagentDetails,
			};
		},

		renderCall(args: any, theme: Theme) {
			if (args.chain?.length) {
				const steps = args.chain
					.slice(0, 3)
					.map((s: any, i: number) => `${i + 1}. ${s.agent}`)
					.join(", ");
				return new Text(
					theme.fg("toolTitle", theme.bold("subagent ")) +
						theme.fg("accent", `chain (${args.chain.length} steps)`) +
						theme.fg("dim", ` ${steps}`),
					0, 0,
				);
			}
			if (args.tasks?.length) {
				return new Text(
					theme.fg("toolTitle", theme.bold("subagent ")) +
						theme.fg("accent", `parallel (${args.tasks.length} tasks)`),
					0, 0,
				);
			}
			const preview = args.task
				? args.task.length > 60 ? args.task.slice(0, 60) + "..." : args.task
				: "...";
			return new Text(
				theme.fg("toolTitle", theme.bold("subagent ")) +
					theme.fg("accent", args.agent || "...") +
					"\n  " + theme.fg("dim", preview),
				0, 0,
			);
		},

		renderResult(result: any, { expanded, isPartial }: { expanded: boolean; isPartial: boolean }, theme: Theme) {
			const details = result.details as SubagentDetails | undefined;

			// ── Live progress while running ──
			if (isPartial && details?.progress?.length) {
				const lines: string[] = [];
				for (const p of details.progress) {
					const icon =
						p.status === "done" ? theme.fg("success", "✓") :
						p.status === "error" ? theme.fg("error", "✗") :
						p.status === "tool" ? theme.fg("warning", "⚙") :
						p.status === "running" ? theme.fg("accent", "◌") :
						theme.fg("dim", "○");

					let line = `${icon} ${theme.fg("accent", p.agent)}`;
					if (p.turnCount > 0) line += theme.fg("dim", ` t${p.turnCount}`);

					if (p.status === "tool" && p.currentTool) {
						line += theme.fg("warning", ` → ${p.currentTool}`);
						if (p.currentToolArgs) {
							const truncated = p.currentToolArgs.length > 50
								? p.currentToolArgs.slice(0, 50) + "…"
								: p.currentToolArgs;
							line += theme.fg("dim", ` ${truncated}`);
						}
					} else if (p.status === "running" && p.lastText) {
						const preview = p.lastText.replace(/\n/g, " ").slice(0, 60);
						line += theme.fg("muted", ` ${preview}`);
					}

					lines.push(line);
				}
				return new Text(lines.join("\n"), 0, 0);
			}

			if (!details?.results.length) {
				const text = result.content?.[0];
				return new Text(text?.type === "text" ? text.text : "(no output)", 0, 0);
			}

			if (details.mode === "single") {
				const r = details.results[0];
				const icon = r.exitCode === 0 ? theme.fg("success", "✓") : theme.fg("error", "✗");
				const usage = r.usage.turns ? theme.fg("dim", ` (${r.usage.turns} turns, $${r.usage.cost.toFixed(4)})`) : "";
				let text = `${icon} ${theme.fg("accent", r.agent)}${usage}`;

				const output = expanded ? r.output : r.output.split("\n").slice(0, 10).join("\n");
				text += `\n${theme.fg("muted", output)}`;
				if (!expanded && r.output.split("\n").length > 10) {
					text += `\n${theme.fg("dim", "... (Ctrl+O to expand)")}`;
				}
				return new Text(text, 0, 0);
			}

			if (details.mode === "chain") {
				const success = details.results.filter((r) => r.exitCode === 0).length;
				const icon = success === details.results.length ? theme.fg("success", "✓") : theme.fg("error", "✗");
				let text = `${icon} ${theme.fg("accent", `chain ${success}/${details.results.length}`)}`;

				for (const r of details.results) {
					const rIcon = r.exitCode === 0 ? theme.fg("success", "✓") : theme.fg("error", "✗");
					const preview = expanded
						? r.output
						: r.output.split("\n").slice(0, 3).join("\n");
					text += `\n\n${theme.fg("muted", `── Step ${r.step}: `)}${theme.fg("accent", r.agent)} ${rIcon}`;
					text += `\n${theme.fg("muted", preview)}`;
				}
				return new Text(text, 0, 0);
			}

			// parallel
			const success = details.results.filter((r) => r.exitCode === 0).length;
			const icon = success === details.results.length ? theme.fg("success", "✓") : theme.fg("warning", "◐");
			let text = `${icon} ${theme.fg("accent", `parallel ${success}/${details.results.length}`)}`;

			for (const r of details.results) {
				const rIcon = r.exitCode === 0 ? theme.fg("success", "✓") : theme.fg("error", "✗");
				const preview = expanded
					? r.output
					: r.output.split("\n").slice(0, 3).join("\n");
				text += `\n\n${theme.fg("muted", "── ")}${theme.fg("accent", r.agent)} ${rIcon}`;
				text += `\n${theme.fg("muted", preview)}`;
			}
			return new Text(text, 0, 0);
		},
	});

	// /agents command to list available agents
	pi.registerCommand("agents", {
		description: "List available subagents",
		handler: async (_args, ctx) => {
			const { agents } = discoverAgents(ctx.cwd, "both");
			if (agents.length === 0) {
				ctx.ui.notify("No agents found. Add .md files to ~/.pi/agent/agents/", "info");
				return;
			}
			const list = agents
				.map((a) => `• ${a.name} (${a.source}): ${a.description}`)
				.join("\n");
			ctx.ui.notify(list, "info");
		},
	});
}
