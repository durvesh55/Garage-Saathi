import { conflict, invalidField, notFound } from '../../lib/errors.js';
import { now } from '../../lib/query.js';

export const MAX_PHOTOS = 8;
export const MAX_BYTES = 600_000;

const live = (db, jobId) => db('job_photos').where({ job_id: jobId, deleted_at: null });

export const listPhotos = (db, jobId) => live(db, jobId).orderBy('id').select('id', 'caption', 'created_at');

/** `job` must already be checked to belong to the garage. */
export async function addPhoto(trx, ctx, job, { data, caption }) {
  if (job.status === 'cancelled') throw conflict('This job is cancelled');
  const image = Buffer.from(data, 'base64');
  // Only a real JPEG is kept: the type is read from the file itself, not from what the sender says.
  if (image.length < 4 || image[0] !== 0xff || image[1] !== 0xd8 || image[2] !== 0xff) {
    throw invalidField('data', 'must be a JPEG photo');
  }
  if (image.length > MAX_BYTES) throw invalidField('data', 'is too large. Take the photo again.');
  if ((await listPhotos(trx, job.id)).length >= MAX_PHOTOS) {
    throw conflict(`A job can have ${MAX_PHOTOS} photos. Remove one first.`);
  }
  await trx('job_photos').insert({
    garage_id: ctx.garageId, job_id: job.id, image, caption, created_by: ctx.userId, created_at: now(),
  });
}

export async function removePhoto(trx, ctx, jobId, photoId) {
  const changed = await trx('job_photos')
    .where({ id: photoId, garage_id: ctx.garageId, job_id: jobId, deleted_at: null })
    .update({ deleted_at: now() });
  if (!changed) throw notFound('Photo');
}

export async function sendPhoto(res, db, jobId, photoId) {
  const row = await live(db, jobId).where({ id: photoId }).first('image');
  if (!row) throw notFound('Photo');
  res.type('image/jpeg').set({ 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' }).send(Buffer.from(row.image));
}
