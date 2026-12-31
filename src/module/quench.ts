import type { Quench } from "@ethaks/fvtt-quench";
import { foundryApi } from "module/api/foundryApi";

interface QuenchTests {
    registerQuenchTests(quench: Quench): void;
    onTestKeyDown(): void;
}

export function initializeQuench(loadTests: () => Promise<QuenchTests>) {
    let tests: QuenchTests | undefined;
    foundryApi.keybindings.register("splittermond", "test-keybinding", {
        name: "Test Keybinding",
        hint: "This is a test keybinding",
        // Use an unreachable key so the test binding never intercepts normal input.
        editable: [{ key: "Key9", modifiers: ["Shift"] }],
        onDown: () => tests?.onTestKeyDown(),
    });

    // Foundry does not wait for async init handlers before Quench fires its setup hook.
    foundryApi.hooks.once("quenchReady", async (quench: Quench) => {
        tests = await loadTests();
        tests.registerQuenchTests(quench);
    });
}
