// Where user photos live. storageId is stored in user_photos.cloudinary_id:
//   "r2:<object key>"  -> Cloudflare R2 (PHOTO_STORAGE=r2 and R2_* configured)
//   "<public_id>"     -> Cloudinary (default, and every row created before R2)
// PRIVATE_PHOTO_AUTHENTICATED=true moves Cloudinary photos marked private to the 'authenticated'
// delivery type, so their URL stops working without a signature.
const crypto = require('crypto');
const r2 = require('./r2Storage');

function getCloudinary() {
  if (!process.env.CLOUDINARY_URL) return null;
  return require('cloudinary').v2;
}

const isR2Id = id => typeof id === 'string' && id.startsWith('r2:');
const isAuthenticatedUrl = url => /\/image\/authenticated\//.test(url || '');
const useR2ForGallery = () => process.env.PHOTO_STORAGE === 'r2' && r2.isR2Configured();

function isPhotoStorageConfigured() {
  return useR2ForGallery() || !!getCloudinary();
}

const TRANSFORMS = {
  gallery: [
    { width: 500, height: 500, crop: 'fill', quality: 'auto' },
    {
      overlay: { font_family: 'Arial', font_size: 14, text: 'bloop' },
      gravity: 'south_east', x: 8, y: 8, opacity: 35, color: 'white',
    },
  ],
  profile: [{ width: 500, height: 500, crop: 'fill', gravity: 'face', quality: 'auto' }],
};

// Unguessable public_id, transformation baked in at upload (the unwatermarked original is never stored).
function uploadToCloudinary(buffer, { folder, kind }) {
  const cloudinary = getCloudinary();
  if (!cloudinary) throw new Error('Cloudinary not configured');
  return new Promise((resolve, reject) => {
    cloudinary.uploader.upload_stream(
      { folder, public_id: crypto.randomUUID(), overwrite: false, transformation: TRANSFORMS[kind] },
      (error, result) => (error ? reject(error) : resolve(result))
    ).end(buffer);
  });
}

function deliveryUrl(result) {
  return getCloudinary().url(result.public_id, {
    secure: true, version: result.version, fetch_format: 'auto', quality: 'auto',
  });
}

async function storeGalleryPhoto(buffer) {
  if (useR2ForGallery()) {
    const { url, key } = await r2.uploadPhoto(buffer, 'bloop_gallery');
    return { url, storageId: `r2:${key}` };
  }
  const result = await uploadToCloudinary(buffer, { folder: 'bloop_gallery', kind: 'gallery' });
  return { url: deliveryUrl(result), storageId: result.public_id };
}

// Public id of one of our Cloudinary delivery URLs (any transformation/version/signature prefix).
function cloudinaryIdFromUrl(url) {
  const m = /^https?:\/\/[^/]+\/[^/]+\/image\/(?:upload|authenticated)\/(.+)$/.exec(url || '');
  if (!m) return null;
  const parts = m[1].split('/');
  while (parts.length > 1 && (/^v\d+$/.test(parts[0]) || /^[a-z]{1,3}_[^/]+$/i.test(parts[0]))) parts.shift();
  return parts.join('/').replace(/\.\w{2,4}$/, '') || null;
}

async function destroyOnce(storageId) {
  if (isR2Id(storageId)) return r2.deleteObject(storageId.slice(3));
  const cloudinary = getCloudinary();
  if (!cloudinary) return;
  const res = await cloudinary.uploader.destroy(storageId, { invalidate: true });
  if (res.result === 'not found') await cloudinary.uploader.destroy(storageId, { invalidate: true, type: 'authenticated' });
}

// Best-effort and never throws; one retry after 5s so a transient provider error doesn't leave an orphan.
async function destroyPhoto(storageId) {
  if (!storageId) return;
  try {
    await destroyOnce(storageId);
  } catch (err) {
    console.error('[photo-storage] destroy failed, retrying once', storageId, err.message);
    setTimeout(() => {
      destroyOnce(storageId).catch(e => console.error('[photo-storage] destroy retry failed', storageId, e.message));
    }, 5000).unref();
  }
}

// URL a viewer should use: signed for 'authenticated' photos, the stored URL otherwise.
function viewUrl(storageId, url) {
  const cloudinary = getCloudinary();
  if (!cloudinary || !storageId || isR2Id(storageId) || !isAuthenticatedUrl(url)) return url;
  return cloudinary.url(storageId, { secure: true, type: 'authenticated', sign_url: true, fetch_format: 'auto', quality: 'auto' });
}

// Small card/list rendition; R2 objects have no resizer yet, so they fall back to the stored image.
function thumbUrl(storageId, url) {
  const cloudinary = getCloudinary();
  if (!cloudinary || !storageId || isR2Id(storageId)) return url;
  const authenticated = isAuthenticatedUrl(url);
  return cloudinary.url(storageId, {
    secure: true, width: 200, height: 200, crop: 'fill', fetch_format: 'auto', quality: 'auto',
    ...(authenticated ? { type: 'authenticated', sign_url: true } : {}),
  });
}

// Flips a Cloudinary photo between public and authenticated delivery. Returns the new stored URL,
// or null when nothing needs to (or can) change. Throws if Cloudinary refuses.
async function setPrivateDelivery(storageId, url, makePrivate) {
  if (process.env.PRIVATE_PHOTO_AUTHENTICATED !== 'true') return null;
  const cloudinary = getCloudinary();
  if (!cloudinary || !storageId || isR2Id(storageId)) return null;
  const from = isAuthenticatedUrl(url) ? 'authenticated' : 'upload';
  const to = makePrivate ? 'authenticated' : 'upload';
  if (from === to) return null;
  await cloudinary.uploader.rename(storageId, storageId, { type: from, to_type: to, overwrite: true, invalidate: true });
  return cloudinary.url(storageId, { secure: true, type: to, ...(to === 'upload' ? { fetch_format: 'auto', quality: 'auto' } : {}) });
}

module.exports = {
  getCloudinary, isR2Id, isAuthenticatedUrl, isPhotoStorageConfigured,
  uploadToCloudinary, deliveryUrl, storeGalleryPhoto, cloudinaryIdFromUrl,
  destroyPhoto, viewUrl, thumbUrl, setPrivateDelivery,
};