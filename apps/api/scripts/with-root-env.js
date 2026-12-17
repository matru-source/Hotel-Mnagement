const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const rootEnvPath = path.resolve(__dirname, '..', '..', '..', '.env');

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

loadEnvFile(rootEnvPath);

let [, , command, ...args] = process.argv;
if (!command) {
  console.error('Usage: node scripts/with-root-env.js <command> [...args]');
  process.exit(1);
}

if (command === 'npx' && args.length > 0) {
  command = args[0];
  args = args.slice(1);
}

let executable = command;
let execArgs = args;
let useShell = process.platform === 'win32';

if (command === 'node') {
  executable = process.execPath;
  useShell = false;
} else if (command === 'prisma') {
  executable = process.execPath;
  execArgs = [require.resolve('prisma/build/index.js'), ...args];
  useShell = false;
} else if (command === 'ts-node') {
  executable = process.execPath;
  execArgs = [require.resolve('ts-node/dist/bin.js'), ...args];
  useShell = false;
}

const result = spawnSync(executable, execArgs, {
  stdio: 'inherit',
  shell: useShell,
  env: process.env,
});

process.exit(result.status ?? 1);
