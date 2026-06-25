import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { EmbeddingAdapter } from "../adapters/embedding";
import type { LLMAdapter } from "../adapters/llm";
import { buildTools } from "./tools";

export function createMcpServer(
	db: PostgresJsDatabase<any>,
	embed: EmbeddingAdapter,
	llm?: LLMAdapter,
): McpServer {
	const server = new McpServer({
		name: "t-super",
		version: "0.1.0",
	});

	const tools = buildTools(db, embed, llm);

	for (const tool of Object.values(tools)) {
		server.registerTool(
			tool.name,
			{
				description: tool.description,
				inputSchema: tool.inputSchema as any,
			},
			async (input: unknown) => {
				const result = await tool.execute(input);
				return {
					content: [
						{ type: "text" as const, text: JSON.stringify(result, null, 2) },
					],
				};
			},
		);
	}

	return server;
}
