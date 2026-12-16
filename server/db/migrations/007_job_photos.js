// Photos of worn or damaged parts, shown to the customer with the estimate.
export async function up(knex) {
  await knex.schema.createTable('job_photos', (t) => {
    t.increments('id');
    t.integer('garage_id').notNullable().references('id').inTable('garages');
    t.integer('job_id').notNullable().references('id').inTable('jobs').index();
    t.binary('image').notNullable(); // a small JPEG, shrunk in the browser before upload
    t.string('caption').notNullable().defaultTo('');
    t.integer('created_by').notNullable().references('id').inTable('users');
    t.string('created_at').notNullable();
    t.string('deleted_at');
  });
}

export async function down(knex) {
  await knex.schema.dropTable('job_photos');
}
