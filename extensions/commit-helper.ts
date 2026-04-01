/**
 * Commit Helper Extension
 * Inspired by oh-my-pi's commit tool
 *
 * /commit command — generates conventional commit messages with AI
 */
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";

export default function (pi: ExtensionAPI) {
  pi.registerCommand("commit", {
    description: "Generate a conventional commit from staged/unstaged changes",
    handler: async (_args, _ctx) => {
      pi.sendUserMessage(`Look at the current git diff (staged first, then unstaged if nothing staged) and generate a conventional commit message.

Rules:
- Use conventional commit format: type(scope): description
- Types: feat, fix, refactor, chore, docs, style, test, perf, ci, build
- Keep subject line under 72 chars
- Be specific about WHAT changed, not HOW
- If changes span multiple concerns, suggest splitting into separate commits
- No filler words: "various", "some", "minor", "update", "improve"
- After generating the message, ask me to confirm before committing
- Use git commit -m with the message (include body as separate -m if needed)`);
    },
  });
}
