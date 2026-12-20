// src/server/mcp/server.ts — MCP server ühe päringu jaoks: ainult sellele kasutajale lubatud tööriistad.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerTools, type McpContext, type ToolDef } from './context.ts';
import { accountTools } from './tools/account.ts';
import { fieldTools } from './tools/fields.ts';
import { workTools } from './tools/works.ts';
import { fieldWorkEditTools } from './tools/fieldWorkEdit.ts';
import { stockTools } from './tools/stock.ts';
import { fleetTools } from './tools/fleet.ts';
import { weatherTools } from './tools/weather.ts';
import { satelliteTools } from './tools/satellite.ts';
import { reportTools } from './tools/reports.ts';
import { harvestTools, harvestWriteTools } from './tools/harvest.ts';
import { salesInvoiceTools } from './tools/salesInvoices.ts';
import { registryTools } from './tools/registers.ts';
import { attachmentTools } from './tools/attachments.ts';
import { plantProtectionTools } from './tools/plantProtection.ts';
import { dailyTools } from './tools/daily.ts';

export const ALL_TOOLS: ToolDef[] = [...accountTools, ...fieldTools, ...workTools, ...fieldWorkEditTools, ...stockTools, ...fleetTools, ...weatherTools, ...satelliteTools, ...reportTools, ...harvestTools, ...harvestWriteTools, ...salesInvoiceTools, ...registryTools, ...attachmentTools, ...plantProtectionTools, ...dailyTools];

export function createMcpServer(ctx: McpContext, instructions: string): McpServer {
  const server = new McpServer({ name: 'teris', title: 'Teris', version: '1.0.0' }, { instructions });
  registerTools(server, ctx, ALL_TOOLS);
  return server;
}
