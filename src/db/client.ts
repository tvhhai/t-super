import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export function makeDb(url = process.env.DATABASE_URL!) {
	const queryClient = postgres(url, { max: 5 });
	return { db: drizzle(queryClient, { schema }), queryClient };
}
