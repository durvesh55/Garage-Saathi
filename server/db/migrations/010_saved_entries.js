// Entries made on a phone can be sent twice when a reply is lost on a weak connection. Each one
// carries its own key, and this remembers which record that key made.
export async function up(knex) {
  await knex.schema.createTable('saved_entries', (t) => {
    t.integer('garage_id').notNullable().references('id').inTable('garages');
    t.string('entry_key', 64).notNullable();
    t.string('kind', 20).notNullable();
    t.integer('record_id');
    t.string('created_at').notNullable();
    t.primary(['garage_id', 'entry_key']);
  });
}

export async function down(knex) {
  await knex.schema.dropTable('saved_entries');
}
