// Counter sales, staff salary, purchase orders, appointments and customer feedback.
export async function up(knex) {
  const owned = (t) => {
    t.increments('id');
    t.integer('garage_id').notNullable().references('id').inTable('garages').index();
  };

  await knex.schema.alterTable('users', (t) => t.integer('salary').notNullable().defaultTo(0));
  await knex.schema.alterTable('cash_entries', (t) => t.integer('staff_id'));
  await knex.schema.alterTable('customers', (t) => t.boolean('walk_in').notNullable().defaultTo(false));
  await knex.schema.alterTable('garages', (t) => t.string('booking_token'));

  await knex.schema.createTable('purchase_orders', (t) => {
    owned(t);
    t.integer('supplier_id').notNullable().references('id').inTable('suppliers').index();
    t.text('lines').notNullable(); // JSON: item_id, name, unit, qty, cost
    t.string('note').notNullable().defaultTo('');
    t.string('status').notNullable().defaultTo('open'); // open, received or cancelled
    t.integer('purchase_id').references('id').inTable('purchases');
    t.integer('created_by').notNullable().references('id').inTable('users');
    t.string('created_at').notNullable();
  });
  await knex.schema.createTable('appointments', (t) => {
    owned(t);
    t.string('name').notNullable();
    t.string('phone').notNullable();
    t.string('vehicle').notNullable().defaultTo('');
    t.string('visit_date', 10).notNullable().index();
    t.string('visit_time', 5).notNullable().defaultTo('');
    t.string('note').notNullable().defaultTo('');
    t.string('status').notNullable().defaultTo('booked'); // requested, booked, done or cancelled
    t.string('created_at').notNullable();
  });
  await knex.schema.createTable('feedback', (t) => {
    owned(t);
    t.integer('bill_id').notNullable().unique().references('id').inTable('bills');
    t.integer('rating').notNullable();
    t.string('comment').notNullable().defaultTo('');
    t.string('created_at').notNullable();
  });
}

export async function down(knex) {
  for (const table of ['feedback', 'appointments', 'purchase_orders']) await knex.schema.dropTable(table);
  await knex.schema.alterTable('garages', (t) => t.dropColumn('booking_token'));
  await knex.schema.alterTable('customers', (t) => t.dropColumn('walk_in'));
  await knex.schema.alterTable('cash_entries', (t) => t.dropColumn('staff_id'));
  await knex.schema.alterTable('users', (t) => t.dropColumn('salary'));
}
