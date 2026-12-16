import { useState } from 'preact/hooks';
import { api } from '../lib/api.js';
import { useAction } from '../lib/hooks.js';
import { Icon } from './icons.jsx';
import { ErrorBox, notify } from './ui.jsx';

const LONG_SIDE = 1280;

/** Shrinks a phone photo to a small JPEG, so it uploads quickly on a slow connection. */
async function shrink(file) {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, LONG_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.7).split(',')[1];
}

export function JobPhotos({ job, canManage, onChange }) {
  const [caption, setCaption] = useState('');
  const add = useAction(async (file) => {
    let data;
    try {
      data = await shrink(file);
    } catch {
      throw new Error('That file is not a photo. Choose a picture.');
    }
    await api.post(`/jobs/${job.id}/photos`, { data, caption });
    setCaption('');
    notify('Photo added. The customer sees it with the estimate.');
    onChange();
  });
  const remove = useAction(async (id) => {
    await api.post(`/jobs/${job.id}/photos/${id}/remove`);
    onChange();
  });
  return (
    <section class="card pad">
      <h2>Photos for the customer</h2>
      <p class="sub">Show the worn or damaged part. The photos appear on the estimate link, before the customer approves.</p>
      {job.photos.length > 0 && (
        <ul class="photos">
          {job.photos.map((photo) => (
            <li key={photo.id}>
              <a href={`/api/jobs/${job.id}/photos/${photo.id}`} target="_blank" rel="noopener">
                <img src={`/api/jobs/${job.id}/photos/${photo.id}`} alt={photo.caption || 'Photo of the vehicle'} loading="lazy" />
              </a>
              <span class="sub">{photo.caption}</span>
              {canManage && <button class="danger-text" disabled={remove.busy} onClick={() => window.confirm(t('Remove this photo?')) && remove.run(photo.id)}>Remove</button>}
            </li>
          ))}
        </ul>
      )}
      {job.status !== 'cancelled' && (
        <>
          <input
            aria-label="What the photo shows" placeholder="What it shows, such as “worn brake pad”" maxLength="120"
            value={caption} onInput={(e) => setCaption(e.currentTarget.value)}
          />
          <label class="button wide">
            <Icon name="camera" />{add.busy ? 'Adding…' : 'Take or choose a photo'}
            <input
              type="file" accept="image/*" capture="environment" class="hide" disabled={add.busy}
              onChange={(e) => { const [file] = e.currentTarget.files; e.currentTarget.value = ''; if (file) add.run(file); }}
            />
          </label>
        </>
      )}
      <ErrorBox error={add.error ?? remove.error} />
    </section>
  );
}
