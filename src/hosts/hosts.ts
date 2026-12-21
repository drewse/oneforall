import type { HostCapabilities } from '../core/types.js';

/**
 * What each agent host can do, stated conservatively. "live" is claimed only where the host
 * documents the mechanism AND OneForAll uses it. See docs/compatibility.md for sources and
 * what we have/haven't verified ourselves.
 */
export const HOSTS: Record<string, HostCapabilities> = {
  'claude-code': {
    id: 'claude-code', displayName: 'Claude Code', hooks: true,
    supports: { 'mcp-server': 'live', skill: 'hot-reload', plugin: 'reload-required' },
    notes: [
      'MCP servers activate live through the OneForAll gateway: Claude Code >= 2.1.0 refreshes tools on notifications/tools/list_changed (documented).',
      'Skills are written to ~/.claude/skills; Claude Code watches that directory and picks up changes in-session (documented). If the directory did not exist when the session started, a restart is needed.',
      'Plugins are installed with `claude plugin install` and need /reload-plugins or a restart.',
      'Hooks: SessionStart (warm cache), UserPromptSubmit (need detection), PreToolUse (protects OneForAll approvals from the agent).',
    ],
  },
  codex: {
    id: 'codex', displayName: 'OpenAI Codex CLI', hooks: false,
    supports: { 'mcp-server': 'reload-required', skill: 'reload-required', plugin: 'unsupported' },
    notes: ['Gateway is registered in ~/.codex/config.toml [mcp_servers.oneforall]. Mid-session tools/list_changed handling is not verified; restart Codex after activating.', 'No lifecycle hooks integration yet: the agent discovers via the oneforall_discover tool.'],
  },
  cursor: {
    id: 'cursor', displayName: 'Cursor', hooks: false,
    supports: { 'mcp-server': 'reload-required', skill: 'unsupported', plugin: 'unsupported' },
    notes: ['Gateway is registered in ~/.cursor/mcp.json. Cursor has been reported not to act on tools/list_changed mid-session; toggle the server or reload after activating.'],
  },
  'gemini-cli': {
    id: 'gemini-cli', displayName: 'Gemini CLI', hooks: false,
    supports: { 'mcp-server': 'reload-required', skill: 'unsupported', plugin: 'unsupported' },
    notes: ['Gateway is registered in ~/.gemini/settings.json mcpServers. Restart after activating.'],
  },
  generic: {
    id: 'generic', displayName: 'Any MCP client', hooks: false,
    supports: { 'mcp-server': 'live', skill: 'unsupported', plugin: 'unsupported' },
    notes: ['Live activation works in any client that honours notifications/tools/list_changed.'],
  },
};

export function hostCapabilities(id: string): HostCapabilities {
  return HOSTS[id] ?? HOSTS.generic;
}
