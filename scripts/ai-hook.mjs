#!/usr/bin/env node
// A passive command hook: never write stdout, stderr, or a permission decision
// while observing a tool. --config only prints a snippet for manual review.
import { createHmac } from 'node:crypto';
import { createSocket } from 'node:dgram';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const events = {
  UserPromptSubmit: 'start',
  SubagentStart: 'join',
  SubagentStop: 'leave',
  PermissionRequest: 'attention',
  PostToolUse: 'resume',
  Stop: 'end',
  Interrupt: 'cancel',
  SessionEnd: 'cancel',
};
const config = process.argv[2] === '--config';
const tool = process.argv[config ? 3 : 2];
if (tool === 'claude') {
  events.PostToolUseFailure = 'resume';
  events.PermissionDenied = 'resume';
  events.StopFailure = 'failed';
}

function quote(path) {
  if (process.platform === 'win32') {
    if (/[%!"\r\n$`]/.test(path)) throw new Error('Choose a path without shell expansion characters.');
    return '"' + path + '"';
  }
  return "'" + path.replaceAll("'", "'\\''") + "'";
}

function snippet() {
  const command = [quote(process.execPath), quote(fileURLToPath(import.meta.url)), tool].join(' ');
  const group = [{ hooks: [{ type: 'command', command, timeout: 2 }] }];
  return { hooks: Object.fromEntries(Object.keys(events).map(name => [name, group])) };
}

async function observe() {
  const at = Date.now();
  const channel = JSON.parse(readFileSync(join(homedir(), '.yierbubu', 'ai-v1.json'), 'utf8'));
  if (channel[tool] !== true) return;
  const { port, token } = channel;
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !/^[0-9a-f]{32}$/.test(token)) return;
  const chunks = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes <= 1024 * 1024) chunks.push(chunk);
  }
  if (!bytes || bytes > 1024 * 1024) return;
  const input = JSON.parse(Buffer.concat(chunks).toString());
  const event = input.hook_event_name;
  if (!Object.hasOwn(events, event)) return;
  const worker = event === 'SubagentStart' || event === 'SubagentStop';
  if (worker ? !channel.team || !input.agent_id : Boolean(input.agent_id)) return;
  const opaque = value => typeof value === 'string' && value.length > 0 && value.length <= 512
    ? createHmac('sha256', token).update(value).digest('hex').slice(0, 32) : null;
  const session = opaque(input.session_id);
  if (!session) return;
  const request = opaque(worker ? input.agent_id : input.tool_use_id);
  const kind = event === 'PostToolUse' && ['apply_patch', 'Edit', 'MultiEdit', 'Write'].includes(input.tool_name)
    ? 'typing' : events[event];
  if (kind === 'resume' && !request) return;
  const packet = JSON.stringify({ token, tool, session, request, turn: opaque(input.turn_id), kind, at });
  const socket = createSocket('udp4');
  socket.on('error', () => socket.close());
  socket.send(packet, port, '127.0.0.1', () => socket.close());
}

if (tool === 'claude' || tool === 'codex') {
  if (config) console.log(JSON.stringify(snippet(), null, 2));
  else await observe().catch(() => {}); // Missing/closed desktop must never block the tool.
} else if (config) {
  console.error('Usage: node scripts/ai-hook.mjs --config codex|claude');
  process.exitCode = 1;
}
