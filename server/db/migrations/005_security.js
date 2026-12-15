// Sign-in tracking: a short lock after repeated wrong passwords, and a record of sign-ins.
export async function up(knex) {
  // When a customer link was made, so links can expire and be replaced.
  for (const table of ['bills', 'jobs']) {
    await knex.schema.alterTable(table, (t) => t.string('public_token_at'));
  }
  await knex.schema.alterTable('users', (t) => {
    t.integer('failed_logins').notNullable().defaultTo(0);
    t.string('locked_until');
  });
  await knex.schema.createTable('auth_log', (t) => {
    t.increments('id');
    t.integer('user_id').references('id').inTable('users').index();
    t.string('email'); // as typed, so a failed attempt on a real account can be recognised
    t.string('event').notNullable(); // login_ok, login_failed, locked, password_reset
    t.string('ip');
    t.string('created_at').notNullable().index();
  });
}

export async function down(knex) {
  for (const table of ['bills', 'jobs']) {
    await knex.schema.alterTable(table, (t) => t.dropColumn('public_token_at'));
  }
  await knex.schema.dropTable('auth_log');
  await knex.schema.alterTable('users', (t) => t.dropColumns('failed_logins', 'locked_until'));
}
