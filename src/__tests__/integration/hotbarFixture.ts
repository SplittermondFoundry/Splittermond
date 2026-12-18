import type { Macro as MacroDocument } from "module/api/Macro";
import { foundryApi } from "module/api/foundryApi";

interface HotbarMacro extends MacroDocument {
    id: string;
    command: string;
    img: string;
}

declare const game: {
    user: {
        hotbar: Record<string, string>;
        assignHotbarMacro(macro: HotbarMacro | null, slot: number): Promise<unknown>;
    };
    macros: { get(id: string): HotbarMacro | undefined };
};
declare const ui: { hotbar: object };
declare const Macro: { deleteDocuments(ids: string[]): Promise<unknown> };

export function createHotbarFixture(actorId: string) {
    const originalSlots = new Map<number, HotbarMacro | null>();
    const createdIds: string[] = [];
    const hook = foundryApi.hooks.on("createMacro", (macro: HotbarMacro) => {
        if (macro.command.includes(`"${actorId}"`)) createdIds.push(macro.id);
    });

    function macroAt(slot: number) {
        return game.macros.get(game.user.hotbar[slot] ?? "");
    }

    return {
        macroAt,
        drop(attackId: string, slot: number) {
            if (!originalSlots.has(slot)) originalSlots.set(slot, macroAt(slot) ?? null);
            foundryApi.hooks.callAll("hotbarDrop", ui.hotbar, { type: "attack", actorId, attackId }, slot);
        },
        async [Symbol.asyncDispose]() {
            foundryApi.hooks.off("createMacro", hook);
            try {
                for (const [slot, macro] of originalSlots) await game.user.assignHotbarMacro(macro, slot);
            } finally {
                await Macro.deleteDocuments(createdIds);
            }
            if (createdIds.some((id) => game.macros.get(id))) throw new Error("Test macros were not removed");
            for (const [slot, macro] of originalSlots) {
                if (macroAt(slot)?.id !== macro?.id) throw new Error(`Hotbar slot ${slot} was not restored`);
            }
        },
    };
}
