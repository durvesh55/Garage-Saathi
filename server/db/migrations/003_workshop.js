// Job cards with estimates, UPI payments, and several branches per owner.
export async function up(knex) {
  await knex.schema.alterTable('garages', (t) => {
    t.integer('org_id'); // branches of one business share this
    t.string('upi_id');
  });
  await knex('garages').update({ org_id: knex.ref('id') });

  await knex.schema.alterTable('sessions', (t) => {
    t.integer('garage_id'); // the branch an owner switched to; null means their own
  });

  await knex.schema.createTable('jobs', (t) => {
    t.increments('id');
    t.integer('garage_id').notNullable().references('id').inTable('garages').index();
    t.integer('job_no').notNullable();
    t.string('status').notNullable().defaultTo('open');
    t.integer('customer_id').notNullable().references('id').inTable('customers').index();
    t.integer('vehicle_id').notNullable().references('id').inTable('vehicles').index();
    t.string('customer_name').notNullable();
    t.string('vehicle_reg_no').notNullable();
    t.integer('odometer');
    t.text('complaint').notNullable().defaultTo('');
    t.text('notes').notNullable().defaultTo('');
    t.string('promised_date', 10);
    t.integer('assigned_to').references('id').inTable('users').index();
    t.text('lines').notNullable(); // JSON: the same priced lines a bill has
    t.text('totals').notNullable(); // JSON: what priceBill worked out
    t.integer('grand_total').notNullable().defaultTo(0);
    t.string('estimate_status').notNullable().defaultTo('none');
    t.integer('estimate_version').notNullable().defaultTo(1);
    t.string('public_token', 64).notNullable().unique();
    t.integer('bill_id').references('id').inTable('bills');
    t.integer('created_by').notNullable().references('id').inTable('users');
    t.string('created_at').notNullable();
    t.string('updated_at').notNullable();
    t.unique(['garage_id', 'job_no']);
    t.index(['garage_id', 'status']);
  });

  await knex.schema.createTable('job_events', (t) => {
    t.increments('id');
    t.integer('garage_id').notNullable().references('id').inTable('garages');
    t.integer('job_id').notNullable().references('id').inTable('jobs').index();
    t.integer('user_id').references('id').inTable('users'); // null means the customer
    t.string('action').notNullable();
    t.string('created_at').notNullable();
  });
}

export async function down(knex) {
  await knex.schema.dropTable('job_events');
  await knex.schema.dropTable('jobs');
  await knex.schema.alterTable('sessions', (t) => t.dropColumn('garage_id'));
  await knex.schema.alterTable('garages', (t) => t.dropColumns('org_id', 'upi_id'));
}
