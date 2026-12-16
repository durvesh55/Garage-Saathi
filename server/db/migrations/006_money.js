// Cash book entries, suppliers and purchases, and money taken in advance on a job card.
export async function up(knex) {
  const owned = (t) => {
    t.increments('id');
    t.integer('garage_id').notNullable().references('id').inTable('garages').index();
  };
  const made = (t) => {
    t.integer('created_by').notNullable().references('id').inTable('users');
    t.string('created_at').notNullable();
    t.string('voided_at'); // money records are never deleted, only voided
  };

  await knex.schema.createTable('suppliers', (t) => {
    owned(t);
    t.string('name').notNullable();
    t.string('phone').notNullable().defaultTo('');
    t.string('created_at').notNullable();
  });
  await knex.schema.createTable('purchases', (t) => {
    owned(t);
    t.integer('supplier_id').references('id').inTable('suppliers').index();
    t.string('purchase_date', 10).notNullable().index();
    t.integer('total').notNullable();
    t.text('lines').notNullable(); // JSON: item_id, name, unit, qty, cost
    t.string('note').notNullable().defaultTo('');
    made(t);
  });
  await knex.schema.createTable('cash_entries', (t) => {
    owned(t);
    t.string('entry_date', 10).notNullable().index();
    t.string('direction').notNullable(); // in or out
    t.integer('amount').notNullable();
    t.string('method').notNullable();
    t.string('category').notNullable();
    t.string('note').notNullable().defaultTo('');
    t.integer('supplier_id').references('id').inTable('suppliers').index();
    t.integer('purchase_id').references('id').inTable('purchases').index();
    made(t);
  });
  await knex.schema.createTable('job_advances', (t) => {
    owned(t);
    t.integer('job_id').notNullable().references('id').inTable('jobs').index();
    t.integer('amount').notNullable();
    t.string('method').notNullable();
    t.string('paid_date', 10).notNullable().index();
    t.integer('payment_id').references('id').inTable('payments'); // set once put against a bill
    made(t);
  });
  await knex.schema.alterTable('payments', (t) => t.integer('advance_id'));
  await knex.schema.alterTable('stock_movements', (t) => t.integer('purchase_id'));
}

export async function down(knex) {
  await knex.schema.alterTable('stock_movements', (t) => t.dropColumn('purchase_id'));
  await knex.schema.alterTable('payments', (t) => t.dropColumn('advance_id'));
  for (const table of ['job_advances', 'cash_entries', 'purchases', 'suppliers']) {
    await knex.schema.dropTable(table);
  }
}
