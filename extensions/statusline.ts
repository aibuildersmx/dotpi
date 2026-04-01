/**
 * Custom Footer Extension - robbyrussell style with full stats
 * Shows: folder | git branch | context bar | model
 */

import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
// Inline helpers to avoid resolution issues with @mariozechner/pi-tui
function visibleWidth(str: string): number {
  // Strip ANSI escape sequences
  return str.replace(/\x1b\[[0-9;]*m/g, "").length;
}
function truncateToWidth(str: string, width: number): string {
  let visible = 0;
  let result = "";
  let i = 0;
  while (i < str.length && visible < width) {
    if (str[i] === "\x1b" && str[i + 1] === "[") {
      const end = str.indexOf("m", i);
      if (end !== -1) {
        result += str.slice(i, end + 1);
        i = end + 1;
        continue;
      }
    }
    result += str[i];
    visible++;
    i++;
  }
  return result;
}
import { basename } from "node:path";

export default function (pi: ExtensionAPI) {
	pi.on("session_start", async (_event, ctx) => {
		ctx.ui.setFooter((tui, theme, footerData) => {
			const unsub = footerData.onBranchChange(() => tui.requestRender());

			return {
				dispose: unsub,
				invalidate() {},
				render(width: number): string[] {
					const fmt = (n: number) => n >= 1000000 ? `${(n / 1000000).toFixed(0)}M` : n < 1000 ? `${n}` : `${(n / 1000).toFixed(1)}k`;

					// === LEFT SIDE ===
					// Folder name (cyan)
					const folderName = basename(ctx.cwd);
					let left = theme.fg("accent", theme.bold(folderName));

					// Git branch (orange)
					const branch = footerData.getGitBranch();
					if (branch) {
						left += theme.fg("dim", " • ");
						left += theme.fg("warning", branch);
					}

					// === CENTER: Context progress bar ===
					let center = "";

					const usage = ctx.getContextUsage?.();
					if (usage && usage.tokens !== null) {
						const BAR_WIDTH = 14;
						const pct = Math.min(usage.tokens / usage.contextWindow, 1);
						const filled = Math.round(pct * BAR_WIDTH);
						const empty = BAR_WIDTH - filled;

						// Color shifts warm as context fills up
						const barColor = pct < 0.5 ? "success" : pct < 0.75 ? "warning" : "error";

						const usedTok = fmt(usage.tokens);
						const totalTok = fmt(usage.contextWindow);

						const bar =
							theme.fg("dim", "[") +
							theme.fg(barColor, "=".repeat(filled)) +
							theme.fg("dim", "·".repeat(empty)) +
							theme.fg("dim", "]");

						center = theme.fg(barColor, usedTok) + " " + bar + " " + theme.fg("dim", totalTok);
					}

					// === RIGHT SIDE ===
					// Model name (short + colored)
					let modelName = ctx.model?.name || ctx.model?.id || "";
					modelName = modelName.replace(/\s*\(latest\)/gi, "").trim();
					
					// Shorten and color by model family
					let modelColor = "mdLink";
					if (/opus/i.test(modelName)) {
						modelName = "Opus";
						modelColor = "warning"; // amber/orange
					} else if (/sonnet/i.test(modelName)) {
						modelName = "Sonnet";
						modelColor = "mdLink"; // blue
					} else if (/haiku/i.test(modelName)) {
						modelName = "Haiku";
						modelColor = "success"; // green
					} else if (/codex/i.test(modelName)) {
						modelName = "Codex";
						modelColor = "text"; // white
					}
					let right = theme.fg(modelColor as any, modelName);

					// Provider suffix
					if (ctx.model?.provider === "github-copilot") {
						right += " " + theme.fg("dim", "(Copilot)");
					}

					// Combine with spacing
					const leftWidth = visibleWidth(left);
					const centerWidth = visibleWidth(center);
					const rightWidth = visibleWidth(right);
					
					const totalContent = leftWidth + centerWidth + rightWidth;
					const availableSpace = width - totalContent;
					
					let line: string;
					if (availableSpace >= 4) {
						// Enough space: left | center | right
						const leftPad = Math.floor(availableSpace / 2);
						const rightPad = availableSpace - leftPad;
						line = left + " ".repeat(leftPad) + center + " ".repeat(rightPad) + right;
					} else {
						// Tight: just left and right
						const pad = Math.max(1, width - leftWidth - rightWidth);
						line = left + " ".repeat(pad) + right;
					}

					return [truncateToWidth(line, width)];
				},
			};
		});
	});
}
