export async function up(knex) {
  await knex.schema.createTable('password_resets', (t) => {
    t.string('token_hash', 64).primary();
    t.integer('user_id').notNullable().unique().references('id').inTable('users');
    t.string('created_at').notNullable();
    t.string('expires_at').notNullable();
  });
}

export async function down(knex) {
  await knex.schema.dropTable('password_resets');
}
