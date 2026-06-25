import { scopeTuple } from "../src/core/scope";

test("scopeTuple is stable and order-independent in input", () => {
	const a = scopeTuple({ projectId: "p1", orgId: "o1" });
	const b = scopeTuple({ orgId: "o1", projectId: "p1" });
	expect(a).toBe(b);
});

test("scopeTuple distinguishes absent from empty", () => {
	expect(scopeTuple({ orgId: "o1" })).toBe(
		"org=o1|team=∅|project=∅|workflow=∅|user=∅",
	);
});
