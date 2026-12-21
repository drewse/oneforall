/**
 * The capability concept taxonomy.
 *
 * This is the heart of the local, inexpensive need detection. It is deliberately a
 * plain data structure so contributors can add concepts without touching the engine.
 *
 * Privacy property: when an external registry is queried, ONLY concept `query` terms
 * from this file are sent — never the user's prompt or repository content.
 */

export interface Concept {
  id: string;
  label: string;
  /** [regex source, weight 0..1]. Matched case-insensitively against the task text. */
  patterns: [string, number][];
  /** Dependencies/markers that make this concept more likely (boost only, never a trigger alone). */
  stack?: string[];
  /** Host-native tools that already cover this concept (no discovery needed). */
  native?: string[];
  /** Terms sent to external registries when (and only when) the user has enabled them. */
  query: string[];
  /** Extra words that indicate a capability provides this concept (used to tag registry results). */
  keywords: string[];
}

export const CONCEPTS: Concept[] = [
  {
    id: 'browser-testing', label: 'Browser automation & E2E testing',
    patterns: [['\\b(smoke[- ]test|ui tests?|visual regression|cross[- ]browser|in (a|the) real browser|click[- ]?through)\\b', 0.6], ['\\bclick (through|around)\\b', 0.6], ['\\b(e2e|end[- ]to[- ]end)\\b', 0.7], ['\\bplaywright\\b', 0.8], ['\\bpuppeteer\\b', 0.7], ['\\bcypress\\b', 0.6],
      ['\\b(test|check|verify)\\b.{0,40}\\b(in (the|a) browser|ui|page|site|website|frontend|login flow|form)s?\\b', 0.55],
      ['\\bscreenshot(s)? of\\b', 0.5], ['\\bclick(s|ing)? (through|around)\\b', 0.45], ['\\bheadless\\b', 0.5]],
    stack: ['playwright', '@playwright/test', 'cypress', 'puppeteer', 'playwright.config.ts', 'playwright.config.js'],
    query: ['playwright', 'browser automation'], keywords: ['playwright', 'browser', 'puppeteer', 'selenium', 'e2e', 'web automation', 'headless'],
  },
  {
    id: 'browser-debugging', label: 'Browser DevTools debugging & performance',
    patterns: [['\\bdevtools\\b', 0.7], ['\\b(lighthouse|core web vitals|lcp|cls|inp)\\b', 0.7], ['\\bconsole (error|log)s?\\b', 0.4],
      ['\\b(page|site|website) (is )?(slow|performance)\\b', 0.5], ['\\bnetwork (tab|requests?)\\b', 0.4]],
    query: ['chrome devtools'], keywords: ['devtools', 'chrome', 'lighthouse', 'performance trace', 'web vitals'],
  },
  {
    id: 'accessibility', label: 'Accessibility testing',
    patterns: [['\\b(keyboard[- ](nav(igation)?|accessible|reachable|only|users?)|reachable by keyboard|focus (order|trap|ring|management)|alt[- ]text|tab order|colou?r[- ]blind)\\b', 0.65], ['\\b(accessib(le|ility)|a11y|wcag|aria|screen ?reader)\\b', 0.75], ['\\bcolou?r contrast\\b', 0.6], ['\\baxe(-core)?\\b', 0.6]],
    stack: ['axe-core', '@axe-core/playwright', 'jest-axe', 'pa11y'],
    query: ['accessibility', 'a11y'], keywords: ['accessibility', 'a11y', 'wcag', 'axe', 'aria'],
  },
  {
    id: 'frontend-design', label: 'Frontend & UI design',
    patterns: [['\\b(site|page|app|ui)\\b.{0,50}\\b(looks? (good|great|nice|better|premium|professional)|look and feel|visual polish)\\b', 0.6], ['\\b(landing page|homepage|website|web ?site|web app|webapp|dashboard ui|portfolio site)\\b', 0.5],
      ['\\b(beautiful|polished|modern|stunning|sleek|professional)(-| )?(looking )?(ui|design|interface|page|site|website|landing)\\b', 0.75],
      ['\\b(ui|ux) design\\b', 0.65], ['\\b(redesign|restyle|make it look)\\b', 0.6], ['\\b(css|tailwind|styling|typography|design system)\\b', 0.35]],
    stack: ['react', 'next', 'vue', 'svelte', 'tailwindcss', 'astro', '@angular/core'],
    query: ['frontend design', 'ui design'], keywords: ['frontend', 'ui', 'design', 'css', 'tailwind', 'web design', 'interface', 'landing'],
  },
  {
    id: 'library-docs', label: 'Up-to-date library documentation',
    patterns: [['\\b(new|latest|newest) [a-z][a-z0-9.]* ?v?\\d+(\\.\\d+)*\\b.{0,60}\\b(api|hook|syntax|changed|breaking|deprecat)', 0.6], ['\\b(the )?api (has )?changed\\b|\\bbreaking changes in\\b', 0.5], ['\\b(latest|current|up[- ]to[- ]date|new(est)?) (version|api|docs|documentation)\\b', 0.6],
      ['\\b(docs|documentation) for\\b', 0.5], ['\\b(migrate|upgrade) (to|from) [a-z0-9.@/-]+ ?v?\\d+', 0.6],
      ['\\bhow (do|does|to) .{0,30}\\b(api|sdk|library|framework)\\b', 0.35]],
    native: ['WebFetch', 'WebSearch'],
    query: ['documentation', 'library docs'], keywords: ['documentation', 'docs', 'context7', 'library', 'api reference'],
  },
  {
    id: 'github', label: 'GitHub (issues, PRs, Actions)',
    patterns: [['\\b(my|the|open|pending|these|those|stale|draft) prs\\b|\\bprs? (waiting|assigned|pending)\\b|\\bpr #?\\d+\\b|\\breview (the |this |a )?(pull request|pr)\\b', 0.65], ['\\b(github|gh) (issue|pr|pull request|action|workflow|release)s?\\b', 0.7], ['\\bpull requests?\\b', 0.5],
      ['\\b(open|review|triage|label|close) (the |an? )?(issue|pr)s?\\b', 0.55], ['\\bgithub actions?\\b', 0.6]],
    stack: ['.github/workflows'], native: ['Bash(gh)'],
    query: ['github'], keywords: ['github', 'pull request', 'issues', 'repository'],
  },
  {
    id: 'database-postgres', label: 'PostgreSQL',
    patterns: [['\\bpg\\b(?! ?up| ?down)', 0.55], ['\\bconnection (pool|limit)s?\\b', 0.3], ['\\b(postgres(ql)?|psql|pg_dump)\\b', 0.75], ['\\b(slow|optimi[sz]e) (sql )?quer(y|ies)\\b', 0.45], ['\\b(schema|migration)s? (for|in) (the )?db\\b', 0.4]],
    stack: ['pg', 'postgres', 'psycopg2', 'psycopg', 'asyncpg', 'prisma', 'drizzle-orm', 'sequelize', 'typeorm'],
    query: ['postgres'], keywords: ['postgres', 'postgresql', 'sql', 'database'],
  },
  {
    id: 'database-sqlite', label: 'SQLite',
    patterns: [['\\bsqlite3?\\b', 0.75]], stack: ['sqlite3', 'better-sqlite3'],
    query: ['sqlite'], keywords: ['sqlite'],
  },
  {
    id: 'database-mongodb', label: 'MongoDB',
    patterns: [['\\bmongo(db)?\\b', 0.75]], stack: ['mongodb', 'mongoose', 'pymongo'],
    query: ['mongodb'], keywords: ['mongodb', 'mongo'],
  },
  {
    id: 'supabase', label: 'Supabase',
    patterns: [['\\bsupabase\\b', 0.85]], stack: ['@supabase/supabase-js', 'supabase'],
    query: ['supabase'], keywords: ['supabase'],
  },
  {
    id: 'payments-stripe', label: 'Stripe payments',
    patterns: [['\\b(add|hook up|set up|integrate|accept|take|handle|process)\\b.{0,25}\\bpayments?\\b', 0.6], ['\\b(charge|bill) (the )?(user|customer|card)s?\\b', 0.55], ['\\bstripe\\b', 0.85], ['\\b(checkout|subscription billing|payment (flow|integration))\\b', 0.4]],
    stack: ['stripe', '@stripe/stripe-js'], query: ['stripe'], keywords: ['stripe', 'payments', 'billing'],
  },
  {
    id: 'error-monitoring', label: 'Error monitoring (Sentry)',
    patterns: [['\\bsentry\\b', 0.85], ['\\b(production|prod) (error|exception|crash)e?s?\\b', 0.5], ['\\bstack ?traces? from (prod|production)\\b', 0.5]],
    stack: ['@sentry/node', '@sentry/react', 'sentry-sdk', '@sentry/nextjs'], query: ['sentry'], keywords: ['sentry', 'error monitoring', 'exceptions'],
  },
  {
    id: 'deploy-vercel', label: 'Vercel deployment',
    patterns: [['\\bvercel\\b', 0.85]], stack: ['vercel.json'], query: ['vercel'], keywords: ['vercel', 'deploy'],
  },
  {
    id: 'cloudflare', label: 'Cloudflare (Workers, Pages, D1)',
    patterns: [['\\b(cloudflare|wrangler|workers kv|durable objects?)\\b', 0.85]], stack: ['wrangler', 'wrangler.toml', 'wrangler.jsonc'],
    query: ['cloudflare'], keywords: ['cloudflare', 'workers', 'wrangler'],
  },
  {
    id: 'aws', label: 'AWS',
    patterns: [['\\b(aws|amazon web services|lambda function|s3 bucket|cloudformation|cdk stack|dynamodb)\\b', 0.75]],
    stack: ['aws-cdk-lib', '@aws-sdk/client-s3', 'boto3', 'serverless.yml'], query: ['aws'], keywords: ['aws', 'amazon', 's3', 'lambda'],
  },
  {
    id: 'kubernetes', label: 'Kubernetes',
    patterns: [['\\b(kubernetes|k8s|kubectl|helm chart|pod(s)? (crash|restart))\\b', 0.8]], stack: ['Chart.yaml'],
    query: ['kubernetes'], keywords: ['kubernetes', 'k8s', 'kubectl', 'helm'],
  },
  {
    id: 'docker', label: 'Docker',
    patterns: [['\\b(docker(file)?|docker-compose|container image)\\b', 0.6]], stack: ['Dockerfile', 'docker-compose.yml', 'compose.yaml'], native: ['Bash(docker)'],
    query: ['docker'], keywords: ['docker', 'container'],
  },
  {
    id: 'figma', label: 'Figma designs',
    patterns: [['\\bfigma\\b', 0.9], ['\\b(from|match) the (design|mock ?up)s?\\b', 0.45]], query: ['figma'], keywords: ['figma', 'design file'],
  },
  {
    id: 'docs-pdf', label: 'PDF documents',
    patterns: [['\\bpdfs?\\b', 0.7]], query: ['pdf'], keywords: ['pdf'],
  },
  {
    id: 'docs-office', label: 'Office documents (Word, Excel, PowerPoint)',
    patterns: [['\\b(docx|word document|xlsx|excel (file|sheet|spreadsheet)|spreadsheet|pptx|powerpoint|slide deck)\\b', 0.75]],
    query: ['docx', 'xlsx', 'pptx'], keywords: ['docx', 'word', 'xlsx', 'excel', 'pptx', 'powerpoint', 'spreadsheet'],
  },
  {
    id: 'slack', label: 'Slack',
    patterns: [['\\bslack\\b', 0.8]], query: ['slack'], keywords: ['slack'],
  },
  {
    id: 'issue-tracker', label: 'Issue trackers (Linear, Jira)',
    patterns: [['\\bjira\\b', 0.75], ['\\blinear (ticket|issue|board|project|cycle)s?\\b|\\b(in|on|to|from) linear\\b', 0.75], ['\\bsprint (board|planning)\\b', 0.45]],
    query: ['linear', 'jira'], keywords: ['linear', 'jira', 'tickets', 'issue tracker'],
  },
  {
    id: 'notion', label: 'Notion',
    patterns: [['\\bnotion\\b', 0.8]], query: ['notion'], keywords: ['notion'],
  },
  {
    id: 'web-research', label: 'Web search & fetching',
    patterns: [['\\b(search the web|look (it )?up online|research (online|the web)|find (articles|sources))\\b', 0.6], ['\\bscrape\\b', 0.5]],
    native: ['WebFetch', 'WebSearch'], query: ['web search'], keywords: ['search', 'web', 'fetch', 'scrape', 'crawl'],
  },
  {
    id: 'api-testing', label: 'HTTP API testing',
    patterns: [['\\b(openapi|swagger|postman)\\b', 0.6], ['\\b(test|call|hit) (the|our|an?) (rest |http )?(api|endpoint)s?\\b', 0.4]],
    native: ['Bash(curl)'], query: ['openapi'], keywords: ['openapi', 'swagger', 'http', 'rest api'],
  },
  {
    id: 'mobile-ios', label: 'iOS / mobile development',
    patterns: [['\\b(ios|iphone|swiftui|xcode|simulator)\\b', 0.7], ['\\b(react native|expo|flutter|android)\\b', 0.6]],
    stack: ['Package.swift', 'react-native', 'expo', 'pubspec.yaml'], query: ['ios simulator', 'mobile'], keywords: ['ios', 'xcode', 'simulator', 'mobile', 'android', 'react native'],
  },
  {
    id: 'mcp-development', label: 'Building MCP servers',
    patterns: [['\\b(expose|wrap|turn|ship|offer)\\b.{0,50}\\bas an? mcp( server)?\\b', 0.8], ['\\bmcp server\\b', 0.45], ['\\b(build|create|write|make) (an? |my )?(own )?mcp server\\b', 0.85], ['\\bmodel context protocol\\b', 0.6]],
    stack: ['@modelcontextprotocol/sdk', 'mcp', 'fastmcp'], query: ['mcp builder'], keywords: ['mcp', 'model context protocol', 'mcp server'],
  },
  {
    id: 'skill-authoring', label: 'Authoring agent skills',
    patterns: [['\\b(create|write|build|make) (an? )?(agent |claude )?skills?\\b', 0.6], ['\\bskill\\.md\\b', 0.8]],
    query: ['skill creator'], keywords: ['skill', 'skill creator', 'agent skills'],
  },
  {
    id: 'diagrams', label: 'Diagrams',
    patterns: [['\\b(diagram|flowchart|sequence diagram|architecture diagram|mermaid|excalidraw)s?\\b', 0.6]],
    query: ['diagram'], keywords: ['diagram', 'mermaid', 'excalidraw', 'flowchart'],
  },
  {
    id: 'security-scan', label: 'Security scanning',
    patterns: [['\\bcves?\\b|\\bknown vulnerabilit(y|ies)\\b|\\b(npm|pip|cargo) audit\\b|\\bsnyk\\b|\\bdependabot alerts?\\b', 0.7], ['\\b(security (audit|review|scan)|vulnerabilit(y|ies)|cve-\\d+|owasp|secret(s)? scan(ning)?|sast)\\b', 0.65]],
    query: ['security scanner'], keywords: ['security', 'vulnerability', 'scanner', 'sast', 'semgrep', 'cve'],
  },
  {
    id: 'data-analysis', label: 'Data analysis & notebooks',
    patterns: [['\\b(jupyter|notebook|pandas|dataframe|csv (analysis|data)|analy[sz]e (the |this )?(data|dataset|csv))\\b', 0.55]],
    stack: ['pandas', 'numpy', 'jupyter', 'polars'], query: ['data analysis', 'jupyter'], keywords: ['data', 'pandas', 'jupyter', 'notebook', 'analytics'],
  },
  {
    id: 'memory', label: 'Persistent agent memory',
    patterns: [['\\b(remember (this|that) (for|across)|across sessions|long[- ]term memory|knowledge graph)\\b', 0.55]],
    query: ['memory'], keywords: ['memory', 'knowledge graph', 'remember'],
  },
];

/** Composite intents expand one request into several capability needs. */
export const COMPOSITES: { pattern: string; adds: [string, number][] }[] = [
  {
    // "build me a complete website / landing page / web app"
    pattern: '\\b(build|create|make|ship|design|spin up|put together|whip up|throw together|launch)\\b.{0,40}\\b(complete |full |entire |new |small |simple |production[- ]ready )?(website|web ?site|site|landing page|web app|webapp|marketing site|portfolio)\\b',
    adds: [['frontend-design', 0.8], ['browser-testing', 0.6], ['accessibility', 0.6], ['library-docs', 0.45]],
  },
  {
    pattern: '\\b(build|create|make|launch|spin up)\\b.{0,30}\\b(saas|e-?commerce|online store|web ?shop|shop|marketplace)\\b',
    adds: [['frontend-design', 0.7], ['payments-stripe', 0.6], ['browser-testing', 0.55]],
  },
  {
    pattern: '\\b(ios|iphone) app\\b',
    adds: [['mobile-ios', 0.8]],
  },
];

const byId = new Map(CONCEPTS.map((c) => [c.id, c]));
export function concept(id: string): Concept | undefined {
  return byId.get(id);
}

const compiledKeywords = CONCEPTS.map((c) => ({
  id: c.id,
  res: c.keywords.map((k) => new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i')),
}));

/** Tag arbitrary capability text (name/description/tags) with concept ids. */
export function tagText(text: string): string[] {
  const out: string[] = [];
  for (const c of compiledKeywords) if (c.res.some((r) => r.test(text))) out.push(c.id);
  return out;
}
