// Cloudflare R2 storage utility - drop-in replacement for Cloudinary uploads.
// Fill in R2_* env vars when credentials are available.
//
// Required env vars:
//   R2_ACCOUNT_ID     - Cloudflare account ID
//   R2_ACCESS_KEY_ID  - R2 API token access key
//   R2_SECRET_ACCESS_KEY - R2 API token secret
//   R2_BUCKET_NAME    - bucket name (e.g. "bloop-media")
//   R2_PUBLIC_URL     - public base URL for the bucket (e.g. "https://media.bloop.app")
//                       set this after enabling R2 public access or custom domain

const crypto = require('crypto');
const { S3Client, PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');

function getR2Client() {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = process.env;
  if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) return null;
  return new S3Client({
    region: 'auto',
    endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: R2_ACCESS_KEY_ID,
      secretAccessKey: R2_SECRET_ACCESS_KEY,
    },
  });
}

function isR2Configured() {
  return !!(
    process.env.R2_ACCOUNT_ID &&
    process.env.R2_ACCESS_KEY_ID &&
    process.env.R2_SECRET_ACCESS_KEY &&
    process.env.R2_BUCKET_NAME &&
    process.env.R2_PUBLIC_URL
  );
}

/**
 * Upload a photo buffer to R2.
 * Resizes to 500x500, applies a watermark text, returns { url, key }.
 *
 * @param {Buffer} fileBuffer - image already passed through sanitizeImage
 * @param {string} folder - logical folder prefix (e.g. 'bloop_gallery', 'profile_pictures')
 * @returns {Promise<{ url: string, key: string }>}
 */
async function uploadPhoto(fileBuffer, folder = 'bloop_gallery') {
  const client = getR2Client();
  if (!client) throw new Error('R2 not configured - set R2_* env vars');

  const key = `${folder}/${crypto.randomUUID()}.webp`;

  const sharp = require('sharp');
  const processed = await sharp(fileBuffer)
    .resize(500, 500, { fit: 'cover' })
    .webp({ quality: 80 })
    .composite([
      {
        input: Buffer.from(
          `<svg width="100" height="20">
            <text x="5" y="15" font-size="13" fill="white" opacity="0.35" font-family="Arial">bloop</text>
          </svg>`
        ),
        gravity: 'southeast',
      },
    ])
    .toBuffer();

  await client.send(
    new PutObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: key,
      Body: processed,
      ContentType: 'image/webp',
      CacheControl: 'public, max-age=31536000, immutable',
    })
  );

  const url = `${process.env.R2_PUBLIC_URL}/${key}`;
  return { url, key };
}

/**
 * Upload an audio clip to R2.
 *
 * @param {Buffer} fileBuffer
 * @param {number|string} userId
 * @param {{ folder?: string, ext?: string, contentType?: string, cacheControl?: string }} [opts]
 * @returns {Promise<{ url: string, key: string }>}
 */
async function uploadAudioClip(fileBuffer, userId, {
  folder = 'audio_clips', ext = 'webm', contentType = 'audio/webm', cacheControl = 'private, max-age=86400',
} = {}) {
  const client = getR2Client();
  if (!client) throw new Error('R2 not configured - set R2_* env vars');

  const key = `${folder}/${crypto.randomUUID()}.${ext}`;

  await client.send(
    new PutObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: key,
      Body: fileBuffer,
      ContentType: contentType,
      CacheControl: cacheControl,
      Metadata: { owner: String(userId) },
    })
  );

  const url = `${process.env.R2_PUBLIC_URL}/${key}`;
  return { url, key };
}

/**
 * Delete an object from R2 by its key.
 *
 * @param {string} key - the object key returned by uploadPhoto/uploadAudioClip
 */
async function deleteObject(key) {
  const client = getR2Client();
  if (!client) throw new Error('R2 not configured - set R2_* env vars');

  await client.send(
    new DeleteObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: key,
    })
  );
}

module.exports = { isR2Configured, uploadPhoto, uploadAudioClip, deleteObject };