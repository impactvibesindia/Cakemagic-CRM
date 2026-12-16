// Starts the API (port 5010) and the React screens (port 5190) together. Ctrl+C stops both.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const children = [];

function run(name, dir, colour) {
  const child = spawn('npm run dev', { cwd: path.join(root, dir), shell: true, env: process.env });
  const tag = `\x1b[${colour}m[${name}]\x1b[0m `;
  const print = (stream) => (chunk) => {
    for (const line of chunk.toString().split(/\r?\n/)) if (line.trim()) stream.write(tag + line + '\n');
  };
  child.stdout.on('data', print(process.stdout));
  child.stderr.on('data', print(process.stderr));
  child.on('exit', (code) => {
    process.stdout.write(`${tag}stopped${code ? ` (code ${code})` : ''}\n`);
    stopAll();
  });
  children.push(child);
}

let stopping = false;
function stopAll() {
  if (stopping) return;
  stopping = true;
  for (const child of children) if (child.exitCode === null) child.kill();
  setTimeout(() => process.exit(0), 300);
}

process.on('SIGINT', stopAll);
process.on('SIGTERM', stopAll);

run('api', 'server', '35');
run('web', 'client', '36');
