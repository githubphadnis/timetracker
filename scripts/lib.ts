import readline from 'node:readline';
import { eq } from 'drizzle-orm';
import { getDb } from '../server/db/client.js';
import { users } from '../server/db/schema.js';

export interface ParsedCliArgs {
  name?: string;
  help: boolean;
}

export interface CliUser {
  id: number;
  name: string;
  label: string | null;
  role: string;
  isActive: boolean;
}

function normalizeCliValue(raw: string): string {
  let value = raw.trim();
  // Tolerate shells that pass surrounding quotes through literally.
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  ) {
    value = value.slice(1, -1).trim();
  }
  return value;
}

/**
 * Parse `--user <name>` / `--name <name>` (also `--user=<name>`), plus `--help`.
 * Unknown flags fail loudly rather than being silently ignored.
 */
export function parseCliArgs(argv: string[]): ParsedCliArgs {
  const result: ParsedCliArgs = { help: false };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    if (arg === '--help' || arg === '-h') {
      result.help = true;
      continue;
    }

    let flag = arg;
    let inlineValue: string | undefined;
    const eqIndex = arg.indexOf('=');
    if (eqIndex > 0) {
      flag = arg.slice(0, eqIndex);
      inlineValue = arg.slice(eqIndex + 1);
    }

    if (flag === '--user' || flag === '--name') {
      const value = normalizeCliValue(inlineValue !== undefined ? inlineValue : argv[++i] ?? '');
      if (value === '') {
        throw new Error(`Missing value for ${flag}`);
      }
      result.name = value;
      continue;
    }

    throw new Error(`Unknown argument: ${arg}`);
  }

  return result;
}

export function findUserByName(name: string): CliUser | null {
  const db = getDb();
  const row = db
    .select({
      id: users.id,
      name: users.name,
      label: users.label,
      role: users.role,
      isActive: users.isActive,
    })
    .from(users)
    .where(eq(users.name, name))
    .get();
  return row ?? null;
}

/** Masked PIN prompt: digits only, never echoed to the terminal. */
export async function promptPin(question: string): Promise<string> {
  const stdin = process.stdin;

  // Non-interactive stdin (pipes/CI): read one line plainly.
  if (!stdin.isTTY) {
    process.stdout.write(question + '\n');
    const rl = readline.createInterface({ input: stdin, terminal: false });
    const answer = await new Promise<string>((resolve) => {
      let settled = false;
      const done = (value: string) => {
        if (settled) return;
        settled = true;
        rl.close();
        resolve(value);
      };
      rl.once('line', (line) => done(line.trim()));
      rl.once('close', () => done(''));
    });
    return answer;
  }

  process.stdout.write(question);
  return new Promise<string>((resolve, reject) => {
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    let value = '';
    const cleanup = () => {
      stdin.removeListener('data', onData);
      stdin.setRawMode(Boolean(wasRaw));
      stdin.pause();
    };

    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          cleanup();
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          cleanup();
          process.stdout.write('\n');
          reject(new Error('Cancelled'));
          return;
        }
        if (ch === '\u007f' || ch === '\b') {
          value = value.slice(0, -1);
          continue;
        }
        if (ch >= '0' && ch <= '9') {
          value += ch;
        }
      }
    };

    stdin.on('data', onData);
  });
}
