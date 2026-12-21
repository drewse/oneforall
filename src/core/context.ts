import fs from 'node:fs';
import path from 'node:path';
import type { ProjectContext } from './types.js';
import { CONCEPTS } from './taxonomy.js';

/**
 * Cheap, local, read-only project stack detection. Reads only manifest files at the
 * project root (never source code), and never sends anything anywhere.
 */

const MARKERS = [
  'Dockerfile', 'docker-compose.yml', 'compose.yaml', 'vercel.json', 'wrangler.toml', 'wrangler.jsonc', 'Chart.yaml',
  'playwright.config.ts', 'playwright.config.js', 'cypress.config.ts', 'serverless.yml', 'Package.swift', 'pubspec.yaml',
  '.github/workflows', 'tailwind.config.js', 'tailwind.config.ts', 'next.config.js', 'next.config.mjs', 'next.config.ts',
];

const FRAMEWORKS: Record<string, string> = {
  next: 'nextjs', react: 'react', vue: 'vue', svelte: 'svelte', '@angular/core': 'angular', astro: 'astro', express: 'express',
  fastify: 'fastify', django: 'django', flask: 'flask', fastapi: 'fastapi', rails: 'rails', 'react-native': 'react-native', expo: 'expo',
  tailwindcss: 'tailwind',
};

function safeRead(file: string, max = 256 * 1024): string | undefined {
  try {
    const st = fs.statSync(file);
    if (!st.isFile() || st.size > max) return undefined;
    return fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
}

export function detectProject(cwd: string): ProjectContext {
  const deps = new Set<string>();
  const languages = new Set<string>();
  const markers: string[] = [];

  const pkg = safeRead(path.join(cwd, 'package.json'));
  if (pkg) {
    languages.add('javascript');
    try {
      const j = JSON.parse(pkg);
      for (const k of ['dependencies', 'devDependencies', 'peerDependencies']) for (const d of Object.keys(j[k] ?? {})) deps.add(d.toLowerCase());
    } catch { /* malformed manifest: ignore */ }
  }
  if (fs.existsSync(path.join(cwd, 'tsconfig.json'))) languages.add('typescript');

  const pyFiles = ['requirements.txt', 'pyproject.toml', 'Pipfile'];
  for (const f of pyFiles) {
    const t = safeRead(path.join(cwd, f));
    if (!t) continue;
    languages.add('python');
    for (const m of t.matchAll(/^\s*["']?([A-Za-z0-9_.-]+)\s*(?:[<>=~!;\[]|["',]|$)/gm)) {
      const name = m[1].toLowerCase();
      if (!['python', 'name', 'version', 'description', 'requires', 'dependencies', 'build-system', 'project', 'tool'].includes(name)) deps.add(name);
    }
  }
  const gomod = safeRead(path.join(cwd, 'go.mod'));
  if (gomod) {
    languages.add('go');
    for (const m of gomod.matchAll(/^\s*([a-z0-9.-]+\/[^\s]+)\s+v/gm)) deps.add(m[1].toLowerCase());
  }
  const cargo = safeRead(path.join(cwd, 'Cargo.toml'));
  if (cargo) {
    languages.add('rust');
    const sec = cargo.split(/^\[dependencies\]/m)[1]?.split(/^\[/m)[0] ?? '';
    for (const m of sec.matchAll(/^\s*([A-Za-z0-9_-]+)\s*=/gm)) deps.add(m[1].toLowerCase());
  }
  if (fs.existsSync(path.join(cwd, 'Gemfile'))) languages.add('ruby');

  for (const m of MARKERS) if (fs.existsSync(path.join(cwd, m))) markers.push(m);
  if (markers.includes('Package.swift')) languages.add('swift');

  const frameworks = new Set<string>();
  for (const d of deps) if (FRAMEWORKS[d]) frameworks.add(FRAMEWORKS[d]);

  const signals = new Set([...deps, ...markers]);
  const stackConcepts = CONCEPTS.filter((c) => c.stack?.some((s) => signals.has(s.toLowerCase()) || signals.has(s))).map((c) => c.id);

  return { cwd, languages: [...languages], frameworks: [...frameworks], dependencies: [...deps], markers, stackConcepts };
}
