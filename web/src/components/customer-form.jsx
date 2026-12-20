import { useState } from 'preact/hooks';
import { STATES } from '../../../shared/states.js';
import { api } from '../lib/api.js';
import { showPhone } from '../lib/format.js';
import { useAction } from '../lib/hooks.js';
import { bind, Field, FormDialog } from './ui.jsx';

export function StateSelect({ blank, ...props }) {
  return (
    <select {...props}>
      <option value="">{blank}</option>
      {STATES.filter(([code, name]) => !name.includes('old code') || code === props.value).map(
        ([code, name]) => <option key={code} value={code}>{name} ({code})</option>
      )}
    </select>
  );
}

const VehicleFields = ({ form, setForm, error, prefix = '', optional }) => (
  <>
    <Field
      label={optional ? 'Vehicle number (optional)' : 'Vehicle number'}
      name={`${prefix}reg_no`} error={error}
    >
      <input {...bind(form, setForm, 'reg_no')} placeholder="MH12AB1234" autocapitalize="characters" />
    </Field>
    <div class="row">
      <Field label="Company" name={`${prefix}make`} error={error}>
        <input {...bind(form, setForm, 'make')} placeholder="Maruti Suzuki" />
      </Field>
      <Field label="Model" name={`${prefix}model`} error={error}>
        <input {...bind(form, setForm, 'model')} placeholder="Swift" />
      </Field>
    </div>
  </>
);

/** Adds a customer (with a first vehicle) or edits an existing one. */
export function CustomerDialog({ customer, name = '', onSaved, onClose }) {
  const [form, setForm] = useState(
    customer
      ? { ...customer, whatsapp: showPhone(customer.whatsapp) }
      : { name, reg_no: '', make: '', model: '' }
  );
  const action = useAction(async () => {
    const body = {
      name: form.name ?? '', whatsapp: form.whatsapp ?? '',
      gstin: form.gstin ?? '', state_code: form.state_code ?? '',
    };
    if (customer) return onSaved((await api.patch(`/customers/${customer.id}`, body)).customer);
    const { reg_no, make, model } = form;
    const vehicles = reg_no.trim() || make || model ? [{ reg_no, make, model }] : [];
    return onSaved((await api.post('/customers', { ...body, vehicles })).customer);
  });
  const { error } = action;
  return (
    <FormDialog
      title={customer ? 'Edit customer' : 'New customer'} submit="Save customer"
      action={action} onClose={onClose}
    >
      <Field label="Name" name="name" error={error}><input {...bind(form, setForm, 'name')} /></Field>
      <Field label="WhatsApp number" name="whatsapp" error={error}>
        <input {...bind(form, setForm, 'whatsapp')} type="tel" placeholder="98765 43210" />
      </Field>
      {!customer && (
        <VehicleFields form={form} setForm={setForm} error={error} prefix="vehicles.0." optional />
      )}
      <details open={Boolean(customer?.gstin || customer?.state_code || error?.fields.gstin || error?.fields.state_code)}>
        <summary>Business or out-of-state customer</summary>
        <Field label="Customer GSTIN" name="gstin" error={error}>
          <input {...bind(form, setForm, 'gstin')} autocapitalize="characters" />
        </Field>
        <Field label="State" name="state_code" error={error} hint="A different state from yours means IGST.">
          <StateSelect blank="Same as the garage" {...bind(form, setForm, 'state_code')} />
        </Field>
      </details>
    </FormDialog>
  );
}

export function VehicleDialog({ customerId, vehicle, onSaved, onClose }) {
  const [form, setForm] = useState(vehicle ?? { reg_no: '', make: '', model: '' });
  const action = useAction(async () => {
    const body = { reg_no: form.reg_no, make: form.make, model: form.model };
    const res = vehicle
      ? await api.patch(`/vehicles/${vehicle.id}`, body)
      : await api.post(`/customers/${customerId}/vehicles`, body);
    onSaved(res.vehicle);
  });
  return (
    <FormDialog
      title={vehicle ? 'Edit vehicle' : 'Add vehicle'} submit="Save vehicle"
      action={action} onClose={onClose}
    >
      <VehicleFields form={form} setForm={setForm} error={action.error} />
    </FormDialog>
  );
}
