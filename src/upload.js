import crypto from 'node:crypto';
import path from 'node:path';
import multer from 'multer';
import { ValidationError } from './errors.js';

const ALLOWED_MIME_TYPES = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif']
]);

export function createUploadMiddleware(uploadDir) {
  const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
      const ext = ALLOWED_MIME_TYPES.get(file.mimetype) || path.extname(file.originalname);
      const uniqueName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
      cb(null, uniqueName);
    }
  });

  return multer({
    storage,
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
      if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
        cb(new ValidationError('Дозволені лише зображення у форматах JPEG, PNG, WebP або GIF'));
        return;
      }
      cb(null, true);
    }
  });
}