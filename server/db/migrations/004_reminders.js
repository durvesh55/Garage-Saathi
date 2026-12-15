// A date to remind customers about their next service, and a record of reminders sent.
export async function up(knex) {
  await knex.schema.alterTable('bills', (t) => {
    t.string('next_service_date', 10);
  });
  await knex.schema.createTable('reminder_log', (t) => {
    t.increments('id');
    t.integer('garage_id').notNullable().references('id').inTable('garages').index();
    t.string('kind').notNullable(); // service or unpaid
    t.integer('bill_id').notNullable().references('id').inTable('bills').index();
    t.integer('user_id').references('id').inTable('users');
    t.string('action').notNullable(); // opened (WhatsApp link) or sent
    t.string('created_at').notNullable();
  });
}

export async function down(knex) {
  await knex.schema.dropTable('reminder_log');
  await knex.schema.alterTable('bills', (t) => t.dropColumn('next_service_date'));
}
