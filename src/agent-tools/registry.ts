import { AgentTool } from "./types.ts";
import { profileTool } from "./profileTool.ts";
import { jobRetrievalTool } from "./jobRetrievalTool.ts";

export const agentToolRegistry: Record<string, AgentTool<any, any>> = {
  profile_tool: profileTool,
  job_retrieval_tool: jobRetrievalTool,
};

export function registerAgentTool(tool: AgentTool<any, any>): void {
  agentToolRegistry[tool.name] = tool;
}

export function getAgentTool(name: string): AgentTool<any, any> | undefined {
  return agentToolRegistry[name];
}
