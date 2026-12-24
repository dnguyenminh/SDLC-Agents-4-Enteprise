// SA4E-459 Wave D: counts leftover isolated test schemas on sa4e_db_uat (read-only, prints no credentials).
import pg from 'pg';
import { readUatConnection } from '../../../backend/scripts/db/uat-db-lib.mjs';
const c = readUatConnection();
const cl = new pg.Client({ host: c.host, port: c.port, user: c.username, password: c.password, database: 'sa4e_db_uat' });
await cl.connect();
const r = await cl.query("SELECT current_database() AS db, COUNT(*)::int AS n FROM pg_namespace WHERE nspname ~ '^(sa4e_pg_rt_|sa4e_467_it_|sa4e_459_gate_)'");
console.log(`db=${r.rows[0].db} leftover_isolated_schemas=${r.rows[0].n}`);
await cl.end();
