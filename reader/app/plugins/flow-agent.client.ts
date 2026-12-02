import { createAgent } from "@ui-sdk/vue/agent";

declare global {
  interface Window { flowReaderAgent: ReturnType<typeof createAgent> }
}

export default defineNuxtPlugin(() => {
  window.flowReaderAgent = createAgent();
});
