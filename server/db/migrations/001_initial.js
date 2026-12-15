// Money columns are integer paise, quantities are thousandths, rates are basis
// points. Timestamps are ISO 8601 UTC text and *_date columns are India dates,
// so they behave the same in SQLite and PostgreSQL.

export async function up(knex) {
  const garageRef = (t) =>
    t.integer('garage_id').notNullable().references('id').inTable('garages').index();
  const money = (t, name) => t.integer(name).notNullable().defaultTo(0);

  await knex.schema.createTable('garages', (t) => {
    t.increments('id');
    t.string('name').notNullable();
    t.text('address').notNullable().defaultTo('');
    t.string('phone').notNullable().defaultTo('');
    t.string('gstin', 15);
    t.string('state_code', 2);
    t.integer('default_gst_rate').notNullable().defaultTo(1800);
    t.integer('low_stock_default').notNullable().defaultTo(5000);
    t.string('bill_prefix', 4).notNullable().defaultTo('GS');
    t.string('created_at').notNullable();
  });

  await knex.schema.createTable('users', (t) => {
    t.increments('id');
    garageRef(t);
    t.string('name').notNullable();
    t.string('email').notNullable().unique();
    t.string('password_hash').notNullable();
    t.string('role').notNullable();
    t.boolean('active').notNullable().defaultTo(true);
    t.string('created_at').notNullable();
  });

  await knex.schema.createTable('sessions', (t) => {
    t.string('token_hash', 64).primary();
    t.integer('user_id').notNullable().references('id').inTable('users').index();
    t.string('expires_at').notNullable();
  });

  await knex.schema.createTable('items', (t) => {
    t.increments('id');
    garageRef(t);
    t.string('type').notNullable();
    t.string('name').notNullable();
    t.string('category').notNullable().defaultTo('');
    t.string('hsn_sac', 8);
    t.string('unit').notNullable().defaultTo('pc');
    money(t, 'unit_price');
    t.integer('gst_rate').notNullable();
    t.boolean('track_stock').notNullable().defaultTo(false);
    t.integer('stock_qty').notNullable().defaultTo(0);
    t.integer('low_stock_threshold'); // null uses the garage default
    t.boolean('active').notNullable().defaultTo(true);
    t.string('created_at').notNullable();
  });

  await knex.schema.createTable('customers', (t) => {
    t.increments('id');
    garageRef(t);
    t.string('name').notNullable();
    t.string('whatsapp', 12).notNullable();
    t.string('gstin', 15);
    t.string('state_code', 2);
    t.string('created_at').notNullable();
    t.string('deleted_at');
  });

  await knex.schema.createTable('vehicles', (t) => {
    t.increments('id');
    garageRef(t);
    t.integer('customer_id').notNullable().references('id').inTable('customers').index();
    t.string('reg_no').notNullable();
    t.string('make').notNullable().defaultTo('');
    t.string('model').notNullable().defaultTo('');
    t.string('created_at').notNullable();
    t.string('deleted_at');
  });
  await knex.raw(
    'CREATE UNIQUE INDEX vehicles_active_reg_no ON vehicles (garage_id, reg_no) WHERE deleted_at IS NULL'
  );

  await knex.schema.createTable('bills', (t) => {
    t.increments('id');
    garageRef(t);
    t.string('bill_no', 16); // null until issued
    t.string('financial_year', 5);
    t.string('status').notNullable().defaultTo('draft');
    t.integer('customer_id').notNullable().references('id').inTable('customers').index();
    t.integer('vehicle_id').references('id').inTable('vehicles').index();
    t.string('customer_name').notNullable();
    t.string('vehicle_reg_no');
    t.text('customer_snapshot').notNullable();
    t.text('vehicle_snapshot');
    t.text('garage_snapshot'); // set on issue
    t.string('place_of_supply', 2);
    t.string('supply_override', 2); // set only when staff choose the state
    t.boolean('gst_applied').notNullable();
    t.boolean('inter_state').notNullable();
    t.string('discount_type').notNullable().defaultTo('none');
    t.integer('discount_value').notNullable().defaultTo(0);
    t.text('notes').notNullable().defaultTo('');
    for (const name of [
      'subtotal', 'discount_amount', 'taxable', 'cgst', 'sgst', 'igst',
      'round_off', 'grand_total', 'paid_total',
    ]) money(t, name);
    t.string('public_token', 64).unique();
    t.integer('created_by').notNullable().references('id').inTable('users');
    t.string('bill_date', 10);
    t.string('created_at').notNullable();
    t.string('updated_at').notNullable();
    t.string('issued_at');
    t.string('cancelled_at');
    t.text('cancel_reason');
    t.string('deleted_at'); // drafts only
    t.unique(['garage_id', 'bill_no']);
    t.index(['garage_id', 'bill_date']);
  });

  await knex.schema.createTable('bill_lines', (t) => {
    t.increments('id');
    garageRef(t);
    t.integer('bill_id').notNullable().references('id').inTable('bills').index();
    t.integer('position').notNullable();
    t.integer('item_id').references('id').inTable('items');
    t.string('type').notNullable();
    t.string('name').notNullable();
    t.string('hsn_sac', 8);
    t.string('unit').notNullable();
    t.integer('qty').notNullable();
    t.integer('gst_rate').notNullable();
    for (const name of [
      'unit_price', 'gross', 'discount', 'taxable', 'cgst', 'sgst', 'igst', 'total',
    ]) money(t, name);
  });

  await knex.schema.createTable('payments', (t) => {
    t.increments('id');
    garageRef(t);
    t.integer('bill_id').notNullable().references('id').inTable('bills').index();
    t.integer('amount').notNullable();
    t.string('method').notNullable();
    t.string('paid_date', 10).notNullable();
    t.integer('recorded_by').notNullable().references('id').inTable('users');
    t.string('created_at').notNullable();
    t.string('voided_at'); // set when the bill is cancelled
  });

  await knex.schema.createTable('bill_counters', (t) => {
    garageRef(t);
    t.string('financial_year', 5).notNullable();
    t.integer('last_number').notNullable().defaultTo(0);
    t.primary(['garage_id', 'financial_year']);
  });

  await knex.schema.createTable('stock_movements', (t) => {
    t.increments('id');
    garageRef(t);
    t.integer('item_id').notNullable().references('id').inTable('items').index();
    t.integer('bill_id').references('id').inTable('bills').index();
    t.integer('qty_change').notNullable();
    t.string('reason').notNullable();
    t.string('note').notNullable().defaultTo('');
    t.integer('user_id').notNullable().references('id').inTable('users');
    t.string('created_at').notNullable();
  });

  await knex.schema.createTable('bill_audit_log', (t) => {
    t.increments('id');
    garageRef(t);
    t.integer('bill_id').notNullable().references('id').inTable('bills').index();
    t.integer('user_id').notNullable().references('id').inTable('users');
    t.string('action').notNullable();
    t.text('changes').notNullable();
    t.string('created_at').notNullable();
  });
}

export async function down(knex) {
  for (const table of [
    'bill_audit_log', 'stock_movements', 'bill_counters', 'payments', 'bill_lines',
    'bills', 'vehicles', 'customers', 'items', 'sessions', 'users', 'garages',
  ]) await knex.schema.dropTable(table);
}
