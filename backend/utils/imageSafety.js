// Upload intake for every user photo: type sniffing by content, size limits, EXIF stripping and
// bounded image processing concurrency. Never trust the client-declared mimetype.
const multer = require('multer');

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_INPUT_PIXELS = 40_000_000;
const MAX_EDGE_PX = 8000;
const ALLOWED_FORMATS = new Set(['jpeg', 'png', 'webp', 'heif']);
const MAX_CONCURRENT_JOBS = 4;

class ImageRejectedError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ImageRejectedError';
  }
}

let active = 0;
const waiters = [];

// Cap simultaneous sharp jobs so a burst of uploads can't exhaust CPU/RAM; a finishing job hands its slot on.
async function withSlot(fn) {
  if (active >= MAX_CONCURRENT_JOBS) await new Promise(resolve => waiters.push(resolve));
  else active++;
  try {
    return await fn();
  } finally {
    const next = waiters.shift();
    if (next) next();
    else active--;
  }
}

const uploaders = new Map();

function uploaderFor(field) {
  if (!uploaders.has(field)) {
    uploaders.set(field, multer({
      storage: multer.memoryStorage(),
      limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
      fileFilter: (_req, file, cb) => {
        if (!file.mimetype.startsWith('image/')) return cb(new ImageRejectedError('Only image files are allowed'));
        cb(null, true);
      },
    }).single(field));
  }
  return uploaders.get(field);
}

function receiveImage(req, res, field = 'photo') {
  return new Promise((resolve, reject) => {
    uploaderFor(field)(req, res, (err) => (err ? reject(err) : resolve(req.file || null)));
  });
}

// Decodes the bytes (so a renamed .exe or a decompression bomb fails here), then re-encodes to a
// plain JPEG: EXIF/GPS dropped, orientation applied, alpha flattened, longest edge capped.
async function sanitizeImage(buffer, { maxEdge = 2048 } = {}) {
  const sharp = require('sharp'); // loaded on first upload so a missing native binary can't stop the API booting
  return withSlot(async () => {
    const opts = { limitInputPixels: MAX_INPUT_PIXELS };
    let meta;
    try {
      meta = await sharp(buffer, opts).metadata();
    } catch {
      throw new ImageRejectedError('That file is not a valid image');
    }
    if (!ALLOWED_FORMATS.has(meta.format)) throw new ImageRejectedError('Only JPEG, PNG, WebP or HEIC photos are allowed');
    if (!meta.width || !meta.height || meta.width > MAX_EDGE_PX || meta.height > MAX_EDGE_PX) {
      throw new ImageRejectedError('Photo dimensions are too large');
    }
    try {
      return await sharp(buffer, opts)
        .rotate()
        .flatten({ background: '#ffffff' })
        .resize({ width: maxEdge, height: maxEdge, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 85 })
        .toBuffer();
    } catch {
      throw new ImageRejectedError('That file is not a valid image');
    }
  });
}

// Maps intake errors to a client error; null means "not ours" (let the caller treat it as a 500).
function uploadErrorToHttp(err) {
  if (err instanceof ImageRejectedError) return { status: 400, error: err.message };
  if (err?.name === 'MulterError') {
    return { status: 400, error: err.code === 'LIMIT_FILE_SIZE' ? 'Photo must be 5 MB or smaller' : err.message };
  }
  return null;
}

// New photos start 'approved' unless PHOTO_MODERATION=queue holds them for admin review.
// A moderation API plugs in here later (return 'rejected' to refuse the upload).
function screenImage() {
  return process.env.PHOTO_MODERATION === 'queue' ? 'pending' : 'approved';
}

module.exports = { ImageRejectedError, receiveImage, sanitizeImage, uploadErrorToHttp, screenImage };
