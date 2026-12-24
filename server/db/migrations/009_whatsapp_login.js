// A WhatsApp number on each person, confirmed with a code, for signing in and resetting a
// password with a code sent on WhatsApp. Stored as 91 and 10 digits.
export async function up(knex) {
  await knex.schema.alterTable('users', (t) => t.string('phone', 12).unique());
}

export async function down(knex) {
  await knex.schema.alterTable('users', (t) => t.dropColumn('phone'));
}
