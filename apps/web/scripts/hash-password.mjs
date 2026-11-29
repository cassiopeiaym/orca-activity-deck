import { randomBytes, scryptSync } from 'node:crypto';
import { createInterface } from 'node:readline/promises';

const username = process.argv[2] ?? 'owner';
const role = process.argv[3] ?? 'owner';
if (role !== 'owner' && role !== 'viewer') {
  console.error('Role must be "owner" or "viewer".');
  process.exit(1);
}

let password = process.env.ORCA_HASH_INPUT;
if (!password) {
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  password = await rl.question(`Password for ${username} (8-256 chars): `);
  rl.close();
}

if (!password || password.length < 8 || password.length > 256) {
  console.error('Password must be between 8 and 256 characters.');
  process.exit(1);
}

const salt = randomBytes(16).toString('hex');
const derived = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
const entry = { username, passwordHash: `scrypt$${salt}$${derived}`, role };
console.log(JSON.stringify(entry, null, 2));
