import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import db from '../db.js';
import { NotFoundError, ValidationError, methodNotAllowed } from '../errors.js';

function parseItemId(rawId) {
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new ValidationError('Ідентифікатор речі має бути додатним цілим числом');
  }
  return id;
}

function formatItem(row, req, includePhoto = true) {
  const baseUrl = `${req.protocol}://${req.get('host')}`;
  const item = {
    id: row.id,
    name: row.name,
    description: row.description,
    createdAt: row.created_at
  };

  if (includePhoto) {
    item.photoUrl = row.photo_filename ? `${baseUrl}/api/items/${row.id}/photo` : null;
  }

  return item;
}

async function removeFileIfExists(uploadDir, filename) {
  if (!filename) {
    return;
  }
  try {
    await fs.unlink(path.join(uploadDir, filename));
  } catch (err) {
    if (err.code !== 'ENOENT') {
      throw err;
    }
  }
}

export function createItemsRouter(uploadDir, upload) {
  const router = Router();

  router.get('/', async (req, res) => {
    const rows = await db.any('SELECT * FROM items ORDER BY id ASC');
    res.status(200).json(rows.map((row) => formatItem(row, req, true)));
  });

  router.post('/', upload.single('photo'), async (req, res, next) => {
    try {
      const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      if (!rawName) {
        throw new ValidationError("Поле 'name' є обов'язковим і не може бути порожнім");
      }

      const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      const photoFilename = req.file ? req.file.filename : null;
      const photoMimetype = req.file ? req.file.mimetype : null;

      const created = await db.one(
        `INSERT INTO items (name, description, photo_filename, photo_mimetype)
         VALUES ($1, $2, $3, $4)
         RETURNING *`,
        [rawName, description, photoFilename, photoMimetype]
      );

      res.set('Location', `/api/items/${created.id}`);
      res.status(201).json(formatItem(created, req, true));
    } catch (err) {
      if (req.file) {
        await removeFileIfExists(uploadDir, req.file.filename);
      }
      next(err);
    }
  });

  router.all('/', methodNotAllowed(['GET', 'POST']));

  router.post('/search', async (req, res) => {
    const id = parseItemId(req.body?.id);
    const flag = req.body?.includePhoto;
    const includePhoto = flag === 'on' || flag === 'true' || flag === '1' || flag === true;

    const item = await db.oneOrNone('SELECT * FROM items WHERE id = $1', [id]);
    if (!item) {
      throw new NotFoundError(`Річ з ID ${id} не знайдено`);
    }

    res.status(200).json(formatItem(item, req, includePhoto));
  });

  router.all('/search', methodNotAllowed(['POST']));

  router.get('/:id', async (req, res) => {
    const id = parseItemId(req.params.id);
    const item = await db.oneOrNone('SELECT * FROM items WHERE id = $1', [id]);
    if (!item) {
      throw new NotFoundError(`Річ з ID ${id} не знайдено`);
    }

    res.status(200).json(formatItem(item, req, true));
  });

  router.patch('/:id', async (req, res) => {
    const id = parseItemId(req.params.id);

    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      throw new ValidationError('Тіло запиту має бути JSON-об\'єктом');
    }

    const hasName = Object.prototype.hasOwnProperty.call(req.body, 'name');
    const hasDescription = Object.prototype.hasOwnProperty.call(req.body, 'description');

    if (!hasName && !hasDescription) {
      throw new ValidationError("Необхідно передати хоча б одне поле: 'name' або 'description'");
    }

    const existing = await db.oneOrNone('SELECT * FROM items WHERE id = $1', [id]);
    if (!existing) {
      throw new NotFoundError(`Річ з ID ${id} не знайдено`);
    }

    let nextName = existing.name;
    if (hasName) {
      if (typeof req.body.name !== 'string' || req.body.name.trim().length === 0) {
        throw new ValidationError("Поле 'name' не може бути порожнім");
      }
      nextName = req.body.name.trim();
    }

    let nextDescription = existing.description;
    if (hasDescription) {
      if (typeof req.body.description !== 'string') {
        throw new ValidationError("Поле 'description' має бути рядком");
      }
      nextDescription = req.body.description.trim();
    }

    const updated = await db.one(
      `UPDATE items
       SET name = $1, description = $2
       WHERE id = $3
       RETURNING *`,
      [nextName, nextDescription, id]
    );

    res.status(200).json(formatItem(updated, req, true));
  });

  router.delete('/:id', async (req, res) => {
    const id = parseItemId(req.params.id);
    const deleted = await db.oneOrNone('DELETE FROM items WHERE id = $1 RETURNING *', [id]);
    if (!deleted) {
      throw new NotFoundError(`Річ з ID ${id} не знайдено`);
    }

    await removeFileIfExists(uploadDir, deleted.photo_filename);
    res.status(204).send();
  });

  router.all('/:id', methodNotAllowed(['GET', 'PATCH', 'DELETE']));

  router.get('/:id/photo', async (req, res) => {
    const id = parseItemId(req.params.id);
    const item = await db.oneOrNone('SELECT * FROM items WHERE id = $1', [id]);
    if (!item || !item.photo_filename) {
      throw new NotFoundError(`Фото для речі з ID ${id} не знайдено`);
    }

    const fullPath = path.join(uploadDir, item.photo_filename);
    try {
      await fs.access(fullPath);
    } catch {
      throw new NotFoundError(`Файл фото для речі з ID ${id} відсутній на диску`);
    }

    res.set('Content-Type', item.photo_mimetype || 'application/octet-stream');
    res.set('Content-Disposition', 'inline');
    res.sendFile(fullPath);
  });

  router.put('/:id/photo', upload.single('photo'), async (req, res, next) => {
    try {
      const id = parseItemId(req.params.id);
      if (!req.file) {
        throw new ValidationError("Необхідно завантажити файл у полі 'photo'");
      }

      const existing = await db.oneOrNone('SELECT * FROM items WHERE id = $1', [id]);
      if (!existing) {
        throw new NotFoundError(`Річ з ID ${id} не знайдено`);
      }

      const updated = await db.one(
        `UPDATE items
         SET photo_filename = $1, photo_mimetype = $2
         WHERE id = $3
         RETURNING *`,
        [req.file.filename, req.file.mimetype, id]
      );

      await removeFileIfExists(uploadDir, existing.photo_filename);
      res.status(200).json(formatItem(updated, req, true));
    } catch (err) {
      if (req.file) {
        await removeFileIfExists(uploadDir, req.file.filename);
      }
      next(err);
    }
  });

  router.all('/:id/photo', methodNotAllowed(['GET', 'PUT']));

  return router;
}