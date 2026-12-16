import { useState } from 'preact/hooks';
import { qtyText } from '../../../shared/decimal.js';
import { stateName } from '../../../shared/states.js';
import { CustomerDialog, VehicleDialog } from '../components/customer-form.jsx';
import { FormDialog, Loaded, notify, Page, RegNo, StatusTag } from '../components/ui.jsx';
import { api } from '../lib/api.js';
import { money, showDate, showPhone } from '../lib/format.js';
import { useAction, useLoad, useSession } from '../lib/hooks.js';
import { navigate } from '../lib/router.js';

export function CustomerDetail({ id }) {
  const { canManage } = useSession();
  const [dialog, setDialog] = useState(null); // { kind, vehicle? }
  const state = useLoad(() => api.get(`/customers/${id}`), [id]);
  const customer = state.data?.customer;
  const close = () => setDialog(null);
  const saved = (message) => () => { close(); notify(message); state.reload(); };

  return (
    <Page
      title={customer?.name ?? 'Customer'} back={['/customers', 'Customers']}
      actions={customer && (
        <>
          <a class="button" href={`#/bills/new?customer=${id}`}>New bill</a>
          <a class="button primary" href={`#/jobs/new?customer=${id}`}>New job card</a>
        </>
      )}
    >
      <Loaded state={state}>
        {() => (
          <>
            <section class="card pad">
              <p>{customer.walk_in ? 'Sales to people who do not leave their details.' : `WhatsApp ${showPhone(customer.whatsapp)}`}</p>
              {customer.gstin && <p>GSTIN {customer.gstin}</p>}
              {customer.state_code && <p>{stateName(customer.state_code)}</p>}
              <div class="actions">
                <button onClick={() => setDialog({ kind: 'edit' })}>Edit customer</button>
                {canManage && <button class="danger-text" onClick={() => setDialog({ kind: 'delete' })}>Delete</button>}
              </div>
            </section>
            <div class="section-head">
              <h2>Vehicles</h2>
              <button onClick={() => setDialog({ kind: 'vehicle' })}>Add vehicle</button>
            </div>
            {!customer.vehicles.length && <p class="empty">No vehicles yet.</p>}
            {customer.vehicles.map((vehicle) => (
              <Vehicle
                key={vehicle.id} vehicle={vehicle} canDelete={canManage}
                onEdit={() => setDialog({ kind: 'vehicle', vehicle })}
                onDelete={() => setDialog({ kind: 'delete', vehicle })}
              />
            ))}
            {dialog?.kind === 'edit' && <CustomerDialog customer={customer} onClose={close} onSaved={saved('Customer saved')} />}
            {dialog?.kind === 'vehicle' && (
              <VehicleDialog customerId={id} vehicle={dialog.vehicle} onClose={close} onSaved={saved('Vehicle saved')} />
            )}
            {dialog?.kind === 'delete' && (
              <DeleteDialog
                name={dialog.vehicle?.reg_no ?? customer.name}
                path={dialog.vehicle ? `/vehicles/${dialog.vehicle.id}` : `/customers/${id}`}
                onClose={close}
                onDeleted={dialog.vehicle ? saved('Vehicle deleted') : () => { notify('Customer deleted'); navigate('/customers'); }}
              />
            )}
          </>
        )}
      </Loaded>
    </Page>
  );
}

function Vehicle({ vehicle, canDelete, onEdit, onDelete }) {
  const state = useLoad(() => api.get(`/vehicles/${vehicle.id}/history`), [vehicle.id]);
  return (
    <section class="card pad">
      <div class="section-head">
        <div>
          <h3><RegNo regNo={vehicle.reg_no} /></h3>
          <span class="sub">{[vehicle.make, vehicle.model].filter(Boolean).join(' ')}</span>
        </div>
        <div class="actions">
          <button aria-label={`Edit ${vehicle.reg_no}`} onClick={onEdit}>Edit</button>
          {canDelete && <button class="danger-text" aria-label={`Delete ${vehicle.reg_no}`} onClick={onDelete}>Delete</button>}
        </div>
      </div>
      <h4>Service history</h4>
      <Loaded state={state}>
        {({ history }) => history.length ? (
          <ul class="list">
            {history.map((bill) => (
              <li key={bill.id}>
                <a class="grow" href={`#/bills/${bill.id}`}>
                  <strong>{showDate(bill.bill_date)}</strong> <StatusTag status={bill.status} />
                  <div class="sub">
                    {bill.lines.map((l) => (l.type === 'part' ? `${l.name} × ${qtyText(l.qty)}` : l.name)).join(', ')}
                  </div>
                </a>
                <span class="amount">{money(bill.grand_total)}</span>
              </li>
            ))}
          </ul>
        ) : <p class="sub">No bills yet.</p>}
      </Loaded>
    </section>
  );
}

function DeleteDialog({ name, path, onClose, onDeleted }) {
  const action = useAction(async () => { await api.delete(path); onDeleted(); });
  return (
    <FormDialog title={`Delete ${name}?`} submit="Delete" danger action={action} onClose={onClose}>
      <p>It will no longer appear in lists. Bills already made are kept.</p>
    </FormDialog>
  );
}
