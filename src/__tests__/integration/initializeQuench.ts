import type { Quench } from "@ethaks/fvtt-quench";
import { foundryApi } from "module/api/foundryApi";
import { registerTestKeybinding } from "./api/keybindings.test";

export function initializeQuench(loadTests: () => Promise<typeof import("./quench")>) {
    // Foundry does not wait for async init handlers before Quench fires its setup hook.
    registerTestKeybinding();
    foundryApi.hooks.once("quenchReady", async (quench: Quench) => {
        const { registerQuenchTests } = await loadTests();
        registerQuenchTests(quench);
    });
}
