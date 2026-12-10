import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';
import dotenv from 'dotenv';
import express from 'express';
import multer from 'multer';
import swaggerUi from 'swagger-ui-express';
import YAML from 'yaml';
import db from './db.js';
import { HttpError, methodNotAllowed } from './errors.js';
import { createItemsRouter } from './routes/items.js';
import { createUploadMiddleware } from './upload.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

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
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const openapiPath = path.join(rootDir, 'openapi.yaml');
const openapiDoc = YAML.parse(fs.readFileSync(openapiPath, 'utf8'));
app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapiDoc));
app.all('/docs', methodNotAllowed(['GET']));

app.get('/health', async (req, res) => {
  try {
    await db.one('SELECT 1 AS ok');
    res.status(200).json({ status: 'ok', database: 'connected' });
  } catch {
    res.status(503).json({ status: 'error', database: 'disconnected' });
  }
});
app.all('/health', methodNotAllowed(['GET']));

app.get('/register', (req, res) => {
  res.sendFile(path.join(rootDir, 'public', 'register.html'));
});
app.all('/register', methodNotAllowed(['GET']));

app.get('/search', (req, res) => {
  res.sendFile(path.join(rootDir, 'public', 'search.html'));
});
app.all('/search', methodNotAllowed(['GET']));

const upload = createUploadMiddleware(uploadDir);
app.use('/api/items', createItemsRouter(uploadDir, upload));

app.use((req, res) => {
  res.status(404).json({
    error: 'NOT_FOUND',
    message: `Маршрут ${req.method} ${req.originalUrl} не знайдено`
  });
});

app.use((err, req, res, next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.code, message: err.message });
    return;
  }

  if (err instanceof multer.MulterError) {
    res.status(400).json({ error: 'UPLOAD_ERROR', message: err.message });
    return;
  }

  if (err.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'INVALID_JSON', message: 'Некоректний синтаксис JSON у тілі запиту' });
    return;
  }

  console.error(err);
  res.status(500).json({ error: 'INTERNAL_SERVER_ERROR', message: 'Внутрішня помилка сервера' });
});

app.listen(port, options.host, () => {
  console.log(`Server running at http://${options.host}:${port}`);
  console.log(`Upload directory: ${uploadDir}`);
});