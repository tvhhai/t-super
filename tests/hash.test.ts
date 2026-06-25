import { contentHash } from "../src/core/hash";

test("contentHash ignores case and whitespace differences", () => {
	const a = contentHash("Refund   policy IS 30 days", "t1", {
		projectId: "p1",
	});
	const b = contentHash("refund policy is 30 days", "t1", { projectId: "p1" });
	expect(a).toBe(b);
});

test("contentHash is scope-local: same text, different scope -> different hash", () => {
	const a = contentHash("same text", "t1", { projectId: "p1" });
	const b = contentHash("same text", "t1", { projectId: "p2" });
	expect(a).not.toBe(b);
});

test("contentHash is tenant-isolated", () => {
	const a = contentHash("same text", "t1", { projectId: "p1" });
	const b = contentHash("same text", "t2", { projectId: "p1" });
	expect(a).not.toBe(b);
});
