// Builds an animated "GitHub Pulse" stats card from the GitHub GraphQL API.
// usage: GITHUB_TOKEN=... GITHUB_USER=AkashVishnu-P node generate-stats.mjs dist/stats.svg
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const token = process.env.GITHUB_TOKEN;
const login = process.env.GITHUB_USER || 'AkashVishnu-P';
const out = process.argv[2] || 'dist/stats.svg';
if (!token) {
  console.error('GITHUB_TOKEN is required');
  process.exit(1);
}

// Native-runner languages that Flutter scaffolds add; they would drown out the code actually written.
const IGNORED_LANGS = new Set(['CMake', 'C++', 'C', 'Swift', 'Objective-C', 'Ruby', 'Kotlin', 'Makefile', 'Dockerfile', 'Shell', 'Batchfile', 'PowerShell']);

async function gql(query, variables = {}) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'profile-pulse' },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(`GraphQL error: ${JSON.stringify(json.errors || json)}`);
  return json.data;
}

const { user } = await gql(
  `query($login: String!) {
    user(login: $login) {
      createdAt
      repositories(ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC, first: 100) {
        totalCount
        nodes { stargazerCount languages(first: 15, orderBy: {field: SIZE, direction: DESC}) { edges { size node { name color } } } }
      }
    }
  }`,
  { login },
);

const now = new Date();
const firstYear = new Date(user.createdAt).getUTCFullYear();
const years = [];
for (let y = firstYear; y <= now.getUTCFullYear(); y++) years.push(y);
const fields = years
  .map((y) => {
    const to = y === now.getUTCFullYear() ? now.toISOString() : `${y}-12-31T23:59:59Z`;
    return `y${y}: contributionsCollection(from: "${y}-01-01T00:00:00Z", to: "${to}") {
      totalCommitContributions totalPullRequestContributions
      contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } }
    }`;
  })
  .join('\n');
const contrib = (await gql(`query($login: String!) { user(login: $login) { ${fields} } }`, { login })).user;

let contributions = 0, commits = 0, prs = 0;
const days = [];
for (const y of years) {
  const c = contrib[`y${y}`];
  contributions += c.contributionCalendar.totalContributions;
  commits += c.totalCommitContributions;
  prs += c.totalPullRequestContributions;
  for (const w of c.contributionCalendar.weeks) days.push(...w.contributionDays);
}
const today = now.toISOString().slice(0, 10);
const seen = new Set();
const cal = days
  .filter((d) => d.date <= today && !seen.has(d.date) && seen.add(d.date))
  .sort((a, b) => a.date.localeCompare(b.date));

let longest = 0, run = 0;
for (const d of cal) {
  run = d.contributionCount > 0 ? run + 1 : 0;
  longest = Math.max(longest, run);
}
let current = 0;
let i = cal.length - 1;
if (i >= 0 && cal[i].contributionCount === 0) i--; // today may simply not have started yet
for (; i >= 0 && cal[i].contributionCount > 0; i--) current++;

const recent = cal.slice(-182);
const weeks = [];
for (let k = 0; k < recent.length; k += 7) weeks.push(recent.slice(k, k + 7).reduce((s, d) => s + d.contributionCount, 0));

const langTotals = new Map();
for (const repo of user.repositories.nodes) {
  for (const { size, node } of repo.languages.edges) {
    if (IGNORED_LANGS.has(node.name)) continue;
    const prev = langTotals.get(node.name) || { size: 0, color: node.color || '#8B949E' };
    prev.size += size;
    langTotals.set(node.name, prev);
  }
}
const langSum = [...langTotals.values()].reduce((s, l) => s + l.size, 0) || 1;
let langs = [...langTotals.entries()].map(([name, l]) => ({ name, color: l.color, pct: (l.size / langSum) * 100 })).sort((a, b) => b.pct - a.pct);
if (langs.length > 6) {
  const rest = langs.slice(5).reduce((s, l) => s + l.pct, 0);
  langs = [...langs.slice(0, 5), { name: 'Other', color: '#6E7681', pct: rest }];
}

writeCard({
  contributions, commits, prs, current, longest, weeks, langs,
  repos: user.repositories.totalCount,
  since: new Date(user.createdAt).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }),
  updated: now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }),
});

function writeCard(s) {
  const SANS = "'Segoe UI',-apple-system,BlinkMacSystemFont,'Helvetica Neue',Helvetica,Arial,sans-serif";
  const MONO = "'JetBrains Mono','Fira Code',SFMono-Regular,Menlo,Consolas,'Liberation Mono',monospace";
  const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const r2 = (n) => +n.toFixed(2);
  const fmt = (n) => n.toLocaleString('en-US');
  const W = 1000, H = 330;

  const tiles = [
    ['CONTRIBUTIONS', fmt(s.contributions), `since ${s.since}`, '#22D3EE'],
    ['COMMITS', fmt(s.commits), 'all time', '#A78BFA'],
    ['PULL REQUESTS', fmt(s.prs), 'opened', '#F472B6'],
    ['PUBLIC REPOS', fmt(s.repos), 'original work', '#34D399'],
    ['CURRENT STREAK', `${s.current}d`, s.current ? 'keep it going' : 'starts today', '#FBBF24'],
    ['LONGEST STREAK', `${s.longest}d`, 'personal best', '#60A5FA'],
  ]
    .map(([label, value, sub, c], k) => {
      const x = 28 + (k % 3) * 184, y = 62 + Math.floor(k / 3) * 128;
      const d = r2(0.2 + k * 0.12);
      return `<g class="up" style="animation-delay:${d}s">
<rect x="${x}" y="${y}" width="172" height="116" rx="14" fill="#161B22" stroke="#30363D"/>
<rect x="${x}" y="${y + 20}" width="3" height="28" rx="1.5" fill="${c}"/>
<text x="${x + 18}" y="${y + 30}" class="mono" font-size="10.5" letter-spacing="1.5" fill="#8B949E">${label}</text>
<g clip-path="url(#t${k})"><text class="roll sans" style="animation-delay:${r2(+d + 0.25)}s" x="${x + 18}" y="${y + 78}" font-size="36" font-weight="800" fill="${c}">${esc(value)}</text></g>
<text x="${x + 18}" y="${y + 100}" class="mono" font-size="11" fill="#6E7681">${esc(sub)}</text>
</g>`;
    })
    .join('\n');
  const tileClips = [0, 1, 2, 3, 4, 5]
    .map((k) => `<clipPath id="t${k}"><rect x="${28 + (k % 3) * 184}" y="${62 + Math.floor(k / 3) * 128 + 40}" width="172" height="46"/></clipPath>`)
    .join('');

  // language bar + legend
  const bx = 600, bw = 372;
  let acc = 0;
  const segs = s.langs
    .map((l) => {
      const w = (l.pct / 100) * bw;
      const seg = `<rect x="${r2(bx + acc)}" y="92" width="${r2(Math.max(w, 0))}" height="12" fill="${l.color}"/>`;
      acc += w;
      return seg;
    })
    .join('');
  const legend = s.langs
    .map((l, k) => {
      const x = bx + (k % 2) * 192, y = 134 + Math.floor(k / 2) * 26;
      return `<g class="up" style="animation-delay:${r2(0.6 + k * 0.08)}s"><circle cx="${x + 6}" cy="${y - 4.5}" r="5" fill="${l.color}"/><text x="${x + 20}" y="${y}" class="sans" font-size="14" fill="#E6EDF3">${esc(l.name)}</text><text x="${x + 176}" y="${y}" text-anchor="end" class="mono" font-size="12" fill="#8B949E">${l.pct.toFixed(1)}%</text></g>`;
    })
    .join('');

  // 26-week activity sparkline
  const sx = 600, sw = 372, sy = 300, sh = 70;
  const max = Math.max(1, ...s.weeks);
  const pts = s.weeks.map((v, k) => [sx + (s.weeks.length > 1 ? (k / (s.weeks.length - 1)) * sw : 0), sy - (v / max) * sh]);
  const line = pts.map(([x, y], k) => `${k ? 'L' : 'M'}${r2(x)} ${r2(y)}`).join(' ');
  const area = `${line} L${sx + sw} ${sy} L${sx} ${sy} Z`;
  const [lx, ly] = pts[pts.length - 1] || [sx + sw, sy];

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none" role="img" aria-label="GitHub stats for ${esc(login)}: ${fmt(s.contributions)} contributions, ${fmt(s.commits)} commits, ${fmt(s.prs)} pull requests, ${s.repos} public repos, current streak ${s.current} days, longest streak ${s.longest} days">
<title>GitHub Pulse: ${fmt(s.contributions)} contributions, ${fmt(s.commits)} commits, ${s.repos} public repos</title>
<defs>
<linearGradient id="sp" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#22D3EE"/><stop offset=".5" stop-color="#A78BFA"/><stop offset="1" stop-color="#F472B6"/></linearGradient>
<linearGradient id="ar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#A78BFA" stop-opacity=".35"/><stop offset="1" stop-color="#A78BFA" stop-opacity="0"/></linearGradient>
<radialGradient id="gl" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(980 0) scale(420 300)"><stop offset="0" stop-color="#8B5CF6" stop-opacity=".18"/><stop offset="1" stop-color="#8B5CF6" stop-opacity="0"/></radialGradient>
<clipPath id="card"><rect width="${W}" height="${H}" rx="18"/></clipPath>
<clipPath id="bar"><rect x="${bx}" y="92" height="12" rx="6" width="${bw}"><animate attributeName="width" values="0;${bw}" dur="1.4s" begin=".4s" fill="freeze" calcMode="spline" keyTimes="0;1" keySplines=".2 .8 .2 1"/></rect></clipPath>
${tileClips}
</defs>
<style>
.sans{font-family:${SANS}}.mono{font-family:${MONO}}
.up{animation:up .6s cubic-bezier(.2,.8,.2,1) both}@keyframes up{from{opacity:0;transform:translateY(8px)}}
.roll{animation:roll .8s cubic-bezier(.2,.8,.2,1) both}@keyframes roll{from{transform:translateY(46px)}}
.draw{stroke-dasharray:1;animation:draw 2s ease-out .6s both}@keyframes draw{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}
.area{animation:fade 1s ease-out 1.6s both}@keyframes fade{from{opacity:0}}
</style>
<g clip-path="url(#card)"><rect width="${W}" height="${H}" fill="#0D1117"/><rect width="${W}" height="${H}" fill="url(#gl)"/></g>
<rect x=".75" y=".75" width="${W - 1.5}" height="${H - 1.5}" rx="17.5" stroke="#30363D" stroke-width="1.5"/>
<circle cx="34" cy="33" r="4.5" fill="#34D399"/>
<circle cx="34" cy="33" r="4.5" stroke="#34D399" stroke-width="1.5"><animate attributeName="r" values="4.5;11" dur="1.8s" repeatCount="indefinite"/><animate attributeName="opacity" values=".9;0" dur="1.8s" repeatCount="indefinite"/></circle>
<text x="48" y="37.5" class="mono" font-size="13" fill="#8B949E"><tspan fill="#E6EDF3">~/github-pulse</tspan>  ·  @${esc(login)}</text>
<text x="${W - 28}" y="37.5" text-anchor="end" class="mono" font-size="11.5" fill="#6E7681">synced ${esc(s.updated)}</text>
${tiles}
<text x="${bx}" y="76" class="mono" font-size="10.5" letter-spacing="1.5" fill="#8B949E">TOP LANGUAGES</text>
<rect x="${bx}" y="92" width="${bw}" height="12" rx="6" fill="#21262D"/>
<g clip-path="url(#bar)">${segs}</g>
${legend}
<text x="${bx}" y="${sy - sh - 14}" class="mono" font-size="10.5" letter-spacing="1.5" fill="#8B949E">LAST 26 WEEKS</text>
<path d="M${sx} ${sy}H${sx + sw}" stroke="#30363D"/>
<path class="area" d="${area}" fill="url(#ar)"/>
<path class="draw" d="${line}" pathLength="1" stroke="url(#sp)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
<circle cx="${r2(lx)}" cy="${r2(ly)}" r="4" fill="#F472B6"/>
<circle cx="${r2(lx)}" cy="${r2(ly)}" r="4" stroke="#F472B6" stroke-width="1.5"><animate attributeName="r" values="4;10" dur="1.6s" repeatCount="indefinite"/><animate attributeName="opacity" values=".9;0" dur="1.6s" repeatCount="indefinite"/></circle>
</svg>
`;
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, svg);
  console.log(`wrote ${out}: ${s.contributions} contributions, ${s.commits} commits, ${s.prs} PRs, ${s.repos} repos, streak ${s.current}/${s.longest}, langs ${s.langs.map((l) => `${l.name} ${l.pct.toFixed(1)}%`).join(', ')}`);
}
