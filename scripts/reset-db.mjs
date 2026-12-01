#!/usr/bin/env node
// Drops and recreates the public schema of the database in DATABASE_URL. Test use only.
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url || !/test/.test(url)) {
  console.error('refusing to reset: DATABASE_URL must point at a database whose name contains "test"');
  process.exit(1);
}
const c = new pg.Client({ connectionString: url });
await c.connect();
await c.query('drop schema public cascade; create schema public;');
await c.end();
console.log('test database reset');
