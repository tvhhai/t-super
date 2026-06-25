import { makeTestDb } from "./db";

test("test db connects and truncates", async () => {
	const { db, queryClient } = await makeTestDb();
	expect(db).toBeDefined();
	await queryClient.end();
});
