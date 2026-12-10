import fs from 'node:fs';
import path from 'node:path';
import { Command } from 'commander';
import dotenv from 'dotenv';
import express from 'express';
import db from './db.js';

dotenv.config();

const program = new Command();
program
  .helpOption('--help', 'Показати довідку')
  .requiredOption('-h, --host <address>', 'Адреса сервера')
  .requiredOption('-p, --port <number>', 'Порт сервера')
  .requiredOption('-c, --cache <path>', 'Шлях до директорії для фото');

program.parse(process.argv);
const options = program.opts();

const port = Number(options.port);
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  console.error('Помилка: параметр --port має бути цілим числом від 1 до 65535.');
  process.exit(1);
}

const uploadDir = path.resolve(options.cache);
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const app = express();

app.get('/health', async (req, res) => {
  try {
    await db.one('SELECT 1 AS ok');
    res.status(200).json({ status: 'ok', database: 'connected' });
  } catch (err) {
    res.status(503).json({ status: 'error', database: 'disconnected' });
  }
});

app.listen(port, options.host, () => {
  console.log(`Server running at http://${options.host}:${port}`);
  console.log(`Upload directory: ${uploadDir}`);
});