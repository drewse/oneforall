# 90-second demo video: storyboard

Record only real behaviour. Use a scratch HOME (`OFA_HOME=/tmp/demo-ofa`) so no personal paths
appear on screen. Every scene below is something the current build does.

| t | Scene | What's on screen |
|---|---|---|
| 0–8s | Problem | Text: "Your agent needs the right tools. Finding and trusting them is on you." |
| 8–18s | Install | `npm i -g @drewse/oneforall && oneforall setup` → the generated plugin; `oneforall doctor` all green |
| 18–35s | Discovery | In Claude Code: "Build a marketing site for my bakery and make sure it's accessible" → the `[OneForAll]` note appears |
| 35–50s | Request | Claude calls `activate` → the approval code is shown |
| 50–65s | Approval | Split screen: own terminal `oneforall approve CODE` → permission summary (sandbox, network, integrity, scripts disabled) → `y` |
| 65–75s | Live | Back in Claude Code: Playwright tools appear without a restart; Claude opens the site and runs an a11y snapshot |
| 75–85s | Safety | `oneforall scan` on a malicious skill → BLOCK; Claude tries `oneforall approve` itself → denied by the hook |
| 85–90s | Honesty | Text: "Recall ~62% on held-out prompts. Benchmarks and limitations in the repo." + URL |

Scenes 18–75 need Claude Code installed on the recording machine. They could not be recorded in
the environment where OneForAll was built, because Claude Code's CLI isn't installed there.
