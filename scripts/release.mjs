#!/usr/bin/env node
// One-step release: commit your changes, bump the version, tag it, push to GitHub and publish a release.
// Run it with: npm run release
// It asks for everything it needs and shows a summary before it changes anything.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { stdin, stdout, exit, platform } from 'node:process';

const rl = createInterface({ input: stdin, output: stdout });
// Answers are queued as lines arrive, so nothing typed (or pasted) early gets lost.
const queued = [], waiting = [];
let ended = false;
rl.on('line', (l) => (waiting.length ? waiting.shift()(l) : queued.push(l)));
rl.on('close', () => { ended = true; while (waiting.length) waiting.shift()(''); });
rl.question = (q) => { stdout.write(q); return queued.length ? Promise.resolve(queued.shift()) : ended ? Promise.resolve('') : new Promise((r) => waiting.push(r)); };
const say = (m = '') => console.log(m);
const stop = (m) => { console.error(`\n✖ ${m}`); rl.close(); exit(1); };

/** Runs a command. Returns its output, or stops the script if it fails (unless soft). */
function run(cmd, args, { soft = false, show = false } = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', stdio: show ? 'inherit' : 'pipe', shell: platform === 'win32' && cmd === 'npm' });
  if (r.error || r.status !== 0) {
    if (soft) return null;
    stop(`${cmd} ${args.join(' ')} failed${r.stderr ? `:\n${r.stderr.trim()}` : ''}`);
  }
  return (r.stdout ?? '').trim();
}
const git = (...args) => run('git', args);
async function ask(q, def = '') {
  const a = (await rl.question(def ? `${q} [${def}]: ` : `${q}: `)).trim();
  return a || def;
}
async function yes(q, def = false) {
  const a = (await ask(`${q} (${def ? 'Y/n' : 'y/N'})`)).toLowerCase();
  return a ? a.startsWith('y') : def;
}
function bump(v, kind) {
  const [maj, min, pat] = v.split('.').map((n) => parseInt(n, 10) || 0);
  if (kind === 'major') return `${maj + 1}.0.0`;
  if (kind === 'minor') return `${maj}.${min + 1}.0`;
  return `${maj}.${min}.${pat + 1}`;
}
function openUrl(url) {
  if (platform === 'win32') spawnSync('rundll32', ['url.dll,FileProtocolHandler', url]);
  else spawnSync(platform === 'darwin' ? 'open' : 'xdg-open', [url]);
}

// --- Check where we are ---
if (run('git', ['rev-parse', '--is-inside-work-tree'], { soft: true }) !== 'true') stop('This folder is not a git repository.');
const branch = git('branch', '--show-current');
const remote = git('remote', 'get-url', 'origin');
const repo = remote.replace(/^https?:\/\/[^@/]*@/, 'https://').replace(/^git@github\.com:/, 'https://github.com/').replace(/\.git$/, '');
const pkgText = readFileSync('package.json', 'utf8');
const current = JSON.parse(pkgText).version || '0.0.0';
const changes = git('status', '--porcelain');

say(`\nListSmith release   (branch ${branch}, version ${current})`);
say(changes ? `\nChanged files:\n${changes.split('\n').map((l) => `  ${l}`).join('\n')}` : '\nNo uncommitted changes.');
if (/(^|\s|\/)\.env/m.test(changes)) say('\n⚠  An .env file shows as changed. It holds your keys; check .gitignore before going on.');

// --- Ask for the inputs ---
say('');
const message = changes ? await ask('What changed? (commit message)') : '';
if (changes && !message) stop('A commit message is needed.');
say(`\nVersion: patch = ${bump(current, 'patch')} (fixes), minor = ${bump(current, 'minor')} (new features), major = ${bump(current, 'major')} (big changes), or type a version.`);
const kind = await ask('Version', 'minor');
const version = /^\d+\.\d+\.\d+$/.test(kind) ? kind : ['patch', 'minor', 'major'].includes(kind) ? bump(current, kind) : stop(`"${kind}" isn't patch, minor, major or a version like 1.2.3.`);
const tag = `v${version}`;
if (git('tag', '--list', tag)) stop(`${tag} already exists. Pick another version.`);
const title = await ask('Release title', `ListSmith ${tag}`);
say('Release notes: type them line by line and press Enter on an empty line to finish.');
say(message ? `(Leave it empty to use: "${message}")` : '');
const lines = [];
for (;;) { const l = await rl.question('> '); if (!l.trim()) break; lines.push(l); }
const notes = lines.join('\n') || message || title;
const deploy = await yes('Also deploy the site (npm run deploy)?', false);

// --- Confirm ---
say(`\nAbout to:`);
if (changes) say(`  • commit all changes: "${message}"`);
say(`  • set the version to ${version} and tag it ${tag}`);
say(`  • push ${branch} and ${tag} to ${repo}`);
say(`  • publish the GitHub release "${title}"`);
if (deploy) say('  • deploy the site');
if (!(await yes('\nGo ahead?', true))) stop('Cancelled. Nothing was changed.');

// --- Do it ---
// Bring in anything pushed from elsewhere first (for example files edited on github.com), so the push isn't rejected.
say('\nGetting the latest from GitHub…');
git('fetch', 'origin', branch);
if (git('rev-list', '--count', `HEAD..origin/${branch}`) !== '0') {
  if (changes) git('stash', 'push', '--include-untracked', '-m', 'release: before pull');
  const pulled = run('git', ['merge', '--no-edit', `origin/${branch}`], { soft: true });
  if (changes && run('git', ['stash', 'pop'], { soft: true }) === null) stop('Your changes clash with what is on GitHub. Fix the conflicts shown by "git status", then run this again.');
  if (pulled === null) stop('GitHub has changes that clash with yours. Fix the conflicts shown by "git status", then run this again.');
  say('Merged in the newer changes from GitHub.');
}
writeFileSync('package.json', pkgText.replace(/("version"\s*:\s*")[^"]*(")/, `$1${version}$2`));
git('add', '-A');
git('commit', '-m', message || `Release ${tag}`);
git('tag', '-a', tag, '-m', title);
say('\nPushing to GitHub…');
run('git', ['push', 'origin', branch], { show: true });
run('git', ['push', 'origin', tag], { show: true });

// The GitHub CLI publishes the release directly. Without it, the browser opens a filled-in release form.
const viaCli = run('gh', ['release', 'create', tag, '--repo', repo, '--title', title, '--notes', notes], { soft: true });
if (viaCli !== null) say(`\n✔ Release published: ${viaCli}`);
else {
  const url = `${repo}/releases/new?${new URLSearchParams({ tag, title, body: notes })}`;
  say('\nOpening GitHub in your browser. Check the form and press "Publish release".');
  say(url);
  openUrl(url);
}

if (deploy) { say('\nDeploying…'); run('npm', ['run', 'deploy'], { show: true }); }
say(`\n✔ Done: ${tag}`);
rl.close();
