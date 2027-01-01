import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const storage = path.resolve(process.env.MUSEUM_STORAGE_DIR || path.join(root, 'storage'));
const backupRoot = path.resolve(process.env.MINIWORLD_BACKUP_DIR || path.join(root, 'backups'));
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const destination = path.join(backupRoot, `miniworld-${stamp}`);

await fs.mkdir(backupRoot, { recursive: true });
await fs.cp(storage, destination, { recursive: true, errorOnExist: true });
console.log(`MiniWorld storage backup created: ${destination}`);
