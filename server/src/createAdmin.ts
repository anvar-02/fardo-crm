import "dotenv/config";
import bcrypt from "bcryptjs";
import { pool } from "./db.js";

const [login, fullName, password] = process.argv.slice(2);

async function main() {
  if (!login || !fullName || !password) {
    console.log('Использование: npm run create-admin -- логин "Полное имя" пароль');
    return;
  }
  if (password.length < 8) {
    console.log("Пароль должен быть не короче 8 символов");
    return;
  }

  const hash = await bcrypt.hash(password, 12);

  try {
    const result = await pool.query(
      `INSERT INTO users (login, full_name, password_hash, role)
       VALUES ($1, $2, $3, 'admin') RETURNING id, login`,
      [login.trim().toLowerCase(), fullName.trim(), hash]
    );
    console.log(`Создан администратор: ${result.rows[0].login} (id ${result.rows[0].id})`);
  } catch (error: any) {
    if (error.code === "23505") {
      console.log("Пользователь с таким логином уже существует");
    } else {
      throw error;
    }
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());