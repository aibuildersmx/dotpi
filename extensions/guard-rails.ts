/**
 * Guard Rails Extension
 * Inspired by oh-my-pi hooks + superpowers verification philosophy
 *
 * - Blocks dangerous bash commands without confirmation
 * - Warns on writes to sensitive paths
 * - Reminds about verification before completion claims
 */
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";

export default function (pi: ExtensionAPI) {
  // Block dangerous bash commands
  pi.on("tool_call", async (event, ctx) => {
    if (event.toolName !== "bash") return;
    const cmd = String(event.input?.command ?? "");

    const dangerous = [
      /rm\s+(-rf?|--recursive)\s+[\/~]/,
      /mkfs\./,
      /dd\s+if=.*of=\/dev/,
      />\s*\/dev\/sd/,
      /chmod\s+-R\s+777\s+\//,
    ];

    for (const pattern of dangerous) {
      if (pattern.test(cmd)) {
        if (!ctx.hasUI) return { block: true, reason: `Dangerous command blocked: ${cmd}` };
        const ok = await ctx.ui.confirm(
          "⚠️ Dangerous command detected",
          `Allow: ${cmd}`
        );
        if (!ok) return { block: true, reason: "Blocked by user" };
      }
    }
  });

  // Warn on writes to sensitive paths
  pi.on("tool_call", async (event, ctx) => {
    if (event.toolName !== "write" && event.toolName !== "edit") return;
    const path = String(event.input?.path ?? "");

    const sensitive = [
      /\.env$/,
      /\.env\.\w+$/,
      /id_rsa/,
      /\.ssh\/config/,
      /auth\.json/,
      /credentials/,
    ];

    for (const pattern of sensitive) {
      if (pattern.test(path)) {
        if (!ctx.hasUI) return;
        const ok = await ctx.ui.confirm(
          "🔐 Sensitive file",
          `About to modify: ${path}. Continue?`
        );
        if (!ok) return { block: true, reason: "User blocked sensitive file edit" };
      }
    }
  });
}
