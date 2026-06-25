import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const url = process.env.DATABASE_URL!;
const migrationClient = postgres(url, { max: 1 });
await migrate(drizzle(migrationClient), {
	migrationsFolder: "./src/db/migrations",
});
await migrationClient.end();
console.log("migrations applied");
