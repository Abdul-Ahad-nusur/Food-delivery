import mysql from 'mysql2';

const db = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'food_delivery',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

db.getConnection((err, connection) => {
  if (err) {
    const detail = err.code ? `${err.code}: ${err.message}` : err.message;
    console.error(`Failed to connect to MySQL database (${detail})`);
  } else {
    console.log('Connected to MySQL database');
    connection.release();
  }
});
export default db;
