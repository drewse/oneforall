import type { DetectedNeed, ProjectContext } from './types.js';
import { COMPOSITES, CONCEPTS } from './taxonomy.js';

/**
 * Task understanding: map free-form task text + project context to capability needs.
 * Pure function, no I/O, ~sub-millisecond. This is the "is discovery worth it?" gate.
 */

const compiled = CONCEPTS.map((c) => ({ c, res: c.patterns.map(([src, w]) => [new RegExp(src, 'i'), w] as const) }));
const compiledComposites = COMPOSITES.map((x) => ({ re: new RegExp(x.pattern, 'i'), adds: x.adds }));

/** Requests that are clearly not about acquiring new capabilities. */
const TRIVIAL = /^\s*(hi|hello|hey|thanks?( you)?|ok(ay)?|yes|no|y|n|continue|go on|proceed|lgtm|sounds good|\/\S+)\s*[.!?]*\s*$/i;

/** Phrases that negate a mention ("without playwright", "don't use stripe"). */
function negated(text: string, index: number): boolean {
  const before = text.slice(Math.max(0, index - 24), index).toLowerCase();
  return /\b(without|no|not|don'?t( use)?|avoid|instead of|remove|uninstall|except)\s+(using\s+|the\s+|any\s+)?$/.test(before);
}

export function detectNeeds(task: string, ctx?: ProjectContext): DetectedNeed[] {
  if (!task || TRIVIAL.test(task)) return [];
  const text = task.length > 4000 ? task.slice(0, 4000) : task; // bound cost
  const acc = new Map<string, { p: number; reasons: string[]; label: string }>();
  const add = (id: string, label: string, w: number, reason: string) => {
    const cur = acc.get(id) ?? { p: 0, reasons: [], label };
    cur.p = 1 - (1 - cur.p) * (1 - w); // noisy-OR
    if (cur.reasons.length < 3) cur.reasons.push(reason);
    acc.set(id, cur);
  };

  for (const { c, res } of compiled) {
    for (const [re, w] of res) {
      const m = re.exec(text);
      if (m && !negated(text, m.index)) add(c.id, c.label, w, `mentions "${m[0].trim().slice(0, 40)}"`);
    }
  }
  for (const { re, adds } of compiledComposites) {
    const m = re.exec(text);
    if (!m) continue;
    for (const [id, w] of adds) {
      const c = CONCEPTS.find((x) => x.id === id);
      if (c) add(id, c.label, w, `implied by "${m[0].trim().slice(0, 40)}"`);
    }
  }
  // The stack only boosts a concept the task already points at; it never triggers one alone.
  if (ctx) {
    for (const id of ctx.stackConcepts) {
      const cur = acc.get(id);
      if (cur) { cur.p = 1 - (1 - cur.p) * 0.75; cur.reasons.push('matches project stack'); }
    }
  }
  return [...acc.entries()]
    .map(([concept, v]) => ({ concept, label: v.label, confidence: Math.round(v.p * 100) / 100, reasons: v.reasons }))
    .sort((a, b) => b.confidence - a.confidence);
}
