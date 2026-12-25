import { useEffect, useState } from 'preact/hooks';
import { CustomerDialog, VehicleDialog } from '../components/customer-form.jsx';
import { Empty, ErrorBox, FormDialog, Loaded, notify, Page } from '../components/ui.jsx';
import { offline } from '../lib/api.js';
import { showTime } from '../lib/format.js';
import { useAction, useLoad, useOffline } from '../lib/hooks.js';
import { navigate } from '../lib/router.js';

const KINDS = {
  customer: 'New customer', 'walk-in': 'Counter sale', vehicle: 'New vehicle', job: 'Job card', bill: 'Draft bill',
};

/**
 * What was added without internet and has not uploaded yet. With a section and ID it stands in for
 * that record's own page, and moves on to the real page once the record has uploaded.
 */
export function Waiting({ section, id }) {
  const status = useOffline();
  const [dialog, setDialog] = useState(null);
  const state = useLoad(async () => ({ entries: await offline.listEntries() }), [status]);
  const close = () => setDialog(null);
  const saved = () => { close(); state.reload(); };

  useEffect(() => {
    if (!id) return undefined;
    let current = true;
    offline.realId(id).then((real) => {
      if (current && real !== id) navigate(`/${section}/${real}`, { replace: true });
    });
    return () => { current = false; };
  }, [id, state.data]);

  const retry = useAction(async (entry) => { await offline.retryEntry(entry.id); state.reload(); });

  return (
    <Page title="Waiting to upload" back={section ? [`/${section}`, 'Back'] : undefined}>
      <p class="sub">
        These are saved on this phone only. They upload by themselves when the internet is back and the app is open. Job card numbers are given then.
      </p>
      <ErrorBox error={retry.error} />
      <Loaded state={state}>
        {({ entries }) => entries.length ? (
          <div class="stack">
            {entries.map((entry) => (
              <section key={entry.id} class="card pad">
                <div>
                  <strong>{KINDS[entry.kind]}</strong>
                  {entry.label && entry.kind !== 'walk-in' && <div translate="no">{entry.label}</div>}
                  <div class="sub">{showTime(entry.at)}</div>
                </div>
                {entry.error && <ErrorBox error={{ message: entry.error }} />}
                <div class="actions">
                  {entry.error && <button disabled={retry.busy} onClick={() => retry.run(entry)}>Try again</button>}
                  {entry.kind === 'job' && <a class="button" href={`#/jobs/${entry.id}/edit`}>Edit</a>}
                  {entry.kind === 'bill' && <a class="button" href={`#/bills/${entry.id}/edit`}>Edit</a>}
                  {entry.kind === 'customer' && <button onClick={() => setDialog({ kind: 'customer', entry })}>Edit</button>}
                  {(entry.kind === 'vehicle' ? [{ ...entry.body, id: entry.id }] : entry.body.vehicles ?? []).map((vehicle) => (
                    <button key={vehicle.id} onClick={() => setDialog({ kind: 'vehicle', vehicle })}>Edit vehicle</button>
                  ))}
                  <button class="danger-text" onClick={() => setDialog({ kind: 'delete', entry })}>Delete</button>
                </div>
              </section>
            ))}
          </div>
        ) : <Empty>Everything has been uploaded.</Empty>}
      </Loaded>
      {dialog?.kind === 'customer' && (
        <CustomerDialog customer={{ ...dialog.entry.body, id: dialog.entry.id }} onClose={close} onSaved={saved} />
      )}
      {dialog?.kind === 'vehicle' && <VehicleDialog vehicle={dialog.vehicle} onClose={close} onSaved={saved} />}
      {dialog?.kind === 'delete' && (
        <DeleteEntry entry={dialog.entry} onClose={close} onDone={() => { saved(); notify('Deleted from this phone'); }} />
      )}
    </Page>
  );
}

function DeleteEntry({ entry, onClose, onDone }) {
  const action = useAction(async () => { await offline.removeEntry(entry.id); onDone(); });
  return (
    <FormDialog title="Delete this entry?" submit="Delete" danger action={action} onClose={onClose}>
      <p>It has not been uploaded, so it cannot be brought back.</p>
    </FormDialog>
  );
}
