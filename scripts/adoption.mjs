// AI BVF package download snapshot: live npm, PyPI and GitHub observations.
// Registry downloads include dependencies, repeat installs and automation.
// Usage: node scripts/adoption.mjs   (or: npm run adoption)
// Requires Node 18+ (native fetch).
// Behind an HTTPS proxy, run with NODE_USE_ENV_PROXY=1 (Node >= 22.21).
// native fetch ignores HTTPS_PROXY otherwise.

const JS_PKG    = '@aibvf/core';
const MCP_PKG   = 'aibvf-mcp';
const CHECK_PKG = 'aibvf-check';
const PY_PKG    = 'aibvf';
const GH_REPO   = 'Craig-Horton/ai-bvf';

const unavailable = new Map();
const requestedAt = new Date().toISOString();

async function json(url) {
  const headers = {};
  if (process.env.GITHUB_TOKEN && new URL(url).hostname === 'api.github.com') {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  try {
    const r = await fetch(url, { headers });
    if (!r.ok) {
      unavailable.set(url, `HTTP ${r.status}`);
      return null;
    }
    return await r.json();
  } catch {
    unavailable.set(url, 'network or JSON response error');
    return null;
  }
}

async function npmDownloads(pkg, period) {
  const d = await json(`https://api.npmjs.org/downloads/point/${period}/${encodeURIComponent(pkg)}`);
  if (!Number.isSafeInteger(d?.downloads) || d.downloads < 0
      || !/^\d{4}-\d{2}-\d{2}$/.test(d?.start ?? '')
      || !/^\d{4}-\d{2}-\d{2}$/.test(d?.end ?? '')) {
    if (d) unavailable.set(`npm:${pkg}:${period}`, 'invalid count or reporting dates');
    return null;
  }
  return { downloads: d.downloads, start: d.start, end: d.end };
}

// Compare the dates npm reported, even when today's data is delayed.
async function precedingWeek(pkg, week) {
  if (!week) return null;
  const day = 86_400_000;
  const first = Date.parse(week.start);
  if (Date.parse(week.end) - first !== 6 * day) {
    unavailable.set(`npm:${pkg}:comparison`, 'expected a seven-day reporting window');
    return null;
  }
  const start = new Date(first - 7 * day).toISOString().slice(0, 10);
  const end = new Date(first - day).toISOString().slice(0, 10);
  const previous = await npmDownloads(pkg, `${start}:${end}`);
  if (previous && (previous.start !== start || previous.end !== end)) {
    unavailable.set(`npm:${pkg}:comparison`, 'previous reporting dates did not match');
    return null;
  }
  return previous;
}

async function githubStats(repo) {
  const d = await json(`https://api.github.com/repos/${repo}`);
  if (!d) return null;
  return {
    stars: d.stargazers_count,
    forks: d.forks_count,
    watchers: d.subscribers_count,
    openIssues: d.open_issues_count,
    updatedAt: d.updated_at?.slice(0, 10),
  };
}

// The agent skill is downloaded from GitHub releases. Each release holds its own count, so they are added up.
async function skillDownloads(repo) {
  const releases = await json(`https://api.github.com/repos/${repo}/releases?per_page=100`);
  if (!Array.isArray(releases)) return null;
  let total = 0;
  let latest = null;
  for (const release of releases) {
    const asset = (release.assets ?? []).find((item) => item.name === 'aibvf-agent.zip');
    if (!asset) continue;
    total += asset.download_count;
    if (latest === null) latest = { tag: release.tag_name, downloads: asset.download_count };
  }
  return { total, latest };
}

async function pypiStats(pkg) {
  // pypistats.org (public, no auth). Returns 404 until the package is published.
  const d = await json(`https://pypistats.org/api/packages/${pkg}/recent`);
  return d ? { ...d.data, fetchedAt: new Date().toISOString() } : null;
}

function pad(n, w = 7) { return n == null ? ('n/a'.padStart(w, ' ')) : String(n).padStart(w, ' '); }
const downloads = (point) => point?.downloads ?? null;

const [jsD, jsW, jsM, mcpD, mcpW, mcpM, ckD, ckW, ckM, py, gh, skill] = await Promise.all([
  npmDownloads(JS_PKG, 'last-day'),
  npmDownloads(JS_PKG, 'last-week'),
  npmDownloads(JS_PKG, 'last-month'),
  npmDownloads(MCP_PKG, 'last-day'),
  npmDownloads(MCP_PKG, 'last-week'),
  npmDownloads(MCP_PKG, 'last-month'),
  npmDownloads(CHECK_PKG, 'last-day'),
  npmDownloads(CHECK_PKG, 'last-week'),
  npmDownloads(CHECK_PKG, 'last-month'),
  pypiStats(PY_PKG),
  githubStats(GH_REPO),
  skillDownloads(GH_REPO),
]);

// Raw package-download sums can count dependencies from the same install twice.
// Suppress incomplete sums when any package count is unavailable.
const sum = (...points) => points.every((p) => p && p.start === points[0].start && p.end === points[0].end)
  ? points.reduce((total, point) => total + point.downloads, 0) : null;
const [npmD, npmW, npmM] = [sum(jsD, mcpD, ckD), sum(jsW, mcpW, ckW), sum(jsM, mcpM, ckM)];
const weekly = [[JS_PKG, jsW], [MCP_PKG, mcpW], [CHECK_PKG, ckW]];
const previous = await Promise.all(weekly.map(([pkg, week]) => precedingWeek(pkg, week)));

const line = '─'.repeat(56);
console.log('\nAI BVF · package download snapshot · ' + requestedAt);
console.log(line);
console.log('npm downloads           day     week    month');
console.log(line);
console.log(`  @aibvf/core       ${pad(downloads(jsD))}  ${pad(downloads(jsW))}  ${pad(downloads(jsM))}`);
console.log(`  aibvf-mcp         ${pad(downloads(mcpD))}  ${pad(downloads(mcpW))}  ${pad(downloads(mcpM))}`);
console.log(`  aibvf-check       ${pad(downloads(ckD))}  ${pad(downloads(ckW))}  ${pad(downloads(ckM))}`);
console.log(`  raw download sum  ${pad(npmD)}  ${pad(npmW)}  ${pad(npmM)}`);
console.log(line);
console.log('Counts include repeat installs, dependencies and automation.');
console.log('Counts measure package retrievals; one installation can retrieve several packages.');
console.log('Raw sums require all package counts and matching reporting dates.');
console.log('npm reporting dates (inclusive, returned by the registry):');
for (const [label, points] of [
  ['day', [jsD, mcpD, ckD]], ['week', [jsW, mcpW, ckW]], ['month', [jsM, mcpM, ckM]],
]) {
  const windows = [...new Set(points.filter(Boolean).map((p) => `${p.start} to ${p.end}`))];
  console.log(`  ${label}: ${windows.join('; ') || 'unavailable'}${points.some((p) => !p) ? ' (incomplete)' : ''}`);
}
console.log(line);
console.log('npm change from the preceding seven days');
for (const [index, [pkg, week]] of weekly.entries()) {
  const prior = previous[index];
  if (!prior) {
    console.log(`  ${pkg}: n/a`);
    continue;
  }
  const delta = week.downloads - prior.downloads;
  const percent = prior.downloads ? ` (${(100 * delta / prior.downloads).toFixed(1)}%)` : '';
  console.log(`  ${pkg}: ${prior.downloads} (${prior.start} to ${prior.end}) to ${week.downloads} (${week.start} to ${week.end})${percent}`);
}
console.log(line);
console.log('PyPI downloads          day     week    month');
console.log(`  aibvf             ${pad(py?.last_day)}  ${pad(py?.last_week)}  ${pad(py?.last_month)}`);
console.log('PyPI periods are provider-defined recent windows; exact dates are not supplied.');
console.log(`PyPI fetched: ${py?.fetchedAt ?? 'unavailable'}`);
console.log(line);
if (gh) {
  console.log(`GitHub · ${GH_REPO}`);
  console.log(`  stars:     ${gh.stars}`);
  console.log(`  forks:     ${gh.forks}`);
  console.log(`  watchers:  ${gh.watchers}`);
  console.log(`  open issues/PRs: ${gh.openIssues}`);
  console.log(`  updated: ${gh.updatedAt}`);
} else {
  console.log('GitHub: rate limited or unreachable.');
}
console.log(line);
if (skill) {
  console.log('Agent skill (aibvf-agent.zip from GitHub releases)');
  console.log(`  cumulative across returned releases: ${skill.total}`);
  console.log(`  latest:       ${skill.latest ? `${skill.latest.downloads} (${skill.latest.tag})` : 'not attached yet'}`);
  console.log('  Raw downloads from the repository itself are not counted.');
} else {
  console.log('Agent skill downloads: unavailable.');
}
if (unavailable.size) {
  console.log();
  console.log('Unavailable sources (n/a indicates missing data):');
  for (const [source, reason] of unavailable) console.log(`  ${source}: ${reason}`);
}
console.log();
console.log('Usage and return-use report: run supabase/queries/measurement-integrity.sql.');
console.log('That report separates connection-only IDs, tool-using IDs and repeat tool use.');
console.log('Browser saves are local to a device; portfolio handoffs and imports are separate.');
console.log('Telemetry covers observed IDs and can include internal or automated activity.');
console.log('Definitions and limits: docs/adoption-metrics.md');
console.log(`Snapshot completed: ${new Date().toISOString()}`);
console.log();
console.log('Dashboards:');
console.log(`  npm (core):   https://www.npmjs.com/package/${JS_PKG}`);
console.log(`  npm (mcp):    https://www.npmjs.com/package/${MCP_PKG}`);
console.log(`  npm (check):  https://www.npmjs.com/package/${CHECK_PKG}`);
console.log(`  pypi:         https://pypi.org/project/${PY_PKG}/`);
console.log(`  github:       https://github.com/${GH_REPO}`);
console.log(`  npm-stat:     https://npm-stat.com/charts.html?package=${encodeURIComponent(JS_PKG)}&from=2026-04-19`);
console.log();
