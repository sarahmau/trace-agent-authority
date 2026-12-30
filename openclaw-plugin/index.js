// OpenClaw native plugin entry. The transport and broker are independent.
import {definePluginEntry} from "openclaw/plugin-sdk/plugin-entry";
import {Type} from "typebox";
import {makeAdapter, operations} from "./adapter.js";

export default definePluginEntry({
  id: "trace-pilot",
  name: "TRACE Pilot",
  description: "Scoped public-file tools with mandatory TRACE receipts",
  register(api) {
    // Fail to register if the trusted operator did not configure the pilot.
    const adapter = makeAdapter(api.pluginConfig);
    for (const [name, [,description]] of Object.entries(operations)) {
      api.registerTool({
        contextVersion:2,
        create(ctx) {
          // Only this dedicated private agent; no inference from user text.
          if (ctx.memoryAudience?.kind !== "owner-private" ||
              ctx.memoryAudience.agentId !== api.pluginConfig.agentId ||
              typeof ctx.assertInvocationCurrent !== "function" ||
              typeof ctx.assertMemoryAudienceCurrent !== "function") return null;
          return {
            name, label:name, description,
            parameters:Type.Object({argument:Type.String({maxLength:1024})},{additionalProperties:false}),
            executionMode:"sequential",
            async execute(toolCallId, params, signal) {
              const result=await adapter.call(name,params,{
                agentId:ctx.memoryAudience.agentId,
                runId:ctx.runId,toolCallId,
                assertCurrent() {
                  ctx.assertInvocationCurrent();
                  ctx.assertMemoryAudienceCurrent();
                }
              },signal);
              return {content:[{type:"text",text:JSON.stringify(result)}],
                details:{ok:result.status==="returned",trace:result}};
            }
          };
        }
      },{name,optional:true,workspaceAccess:false});
    }
  }
});
