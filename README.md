<<<<<<< HEAD
# Food Delivery Project

Node.js, Express, MySQL, HTML, CSS, and browser JavaScript based food delivery app.

## Main Features

- Customer registration and login
- Menu item browsing
- Admin registration, login, logout, and protected dashboard
- Restaurant, category, and menu item management
- Order confirmation
- Delivery partner assignment
- Fraud flag review
- Payment summary
- Contact form

## Project Structure

```text
food-delivery/
  index.js
  package.json
  backend/sql/schema.sql
  scripts/setup-db.js
  src/config/db.js
  src/handler/
  src/styles/
  src/templates/
```

## Setup

Install dependencies:

```bash
npm install
```

Import or update the MySQL schema:

```bash
npm run db:setup
```

Run the project:

```bash
npm run dev
```

Open:

```text
http://127.0.0.1:4000
```

## Database Settings

Default database settings are in `src/config/db.js`.

```text
DB_HOST=localhost
DB_USER=root
DB_PASSWORD=
DB_NAME=food_delivery
```

If your MySQL user has a password, run commands like this:

```bash
DB_PASSWORD=your_password npm run db:setup
DB_PASSWORD=your_password npm run dev
```

## Useful Commands

```bash
npm run test
npm run db:setup
npm run dev
npm start
```
=======
# Food-delivery
>>>>>>> d913b140ccf5fb4b6c9a169969317776a41be120
