import fs from 'fs';
import path from 'path';
import mysql from 'mysql2/promise';

const schemaPath = path.resolve(process.cwd(), 'backend', 'sql', 'schema.sql');
const schema = fs.readFileSync(schemaPath, 'utf8');

const connection = await mysql.createConnection({
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  multipleStatements: true
});

try {
  await connection.query(schema);
  console.log('Database schema imported successfully.');
} finally {
  await connection.end();
}
