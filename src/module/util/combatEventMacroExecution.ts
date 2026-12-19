import { foundryApi } from "module/api/foundryApi";
import { executeMacroByUuid } from "module/api/Macro";
import type { VirtualToken } from "module/combat/VirtualToken";
import type { FoundryCombatant } from "module/api/foundryTypes";

export interface FiredMacroPair {
    virtualToken: VirtualToken;
    combatant: FoundryCombatant;
}

export function executeFiredMacros(pairs: FiredMacroPair[]): void {
    for (const pair of pairs) {
        const { virtualToken, combatant } = pair;
        void executeStatusMacro(virtualToken, combatant.actor, combatant.token);
    }
}

export async function executeStatusMacro(
    event: VirtualToken,
    actor: Actor,
    token?: TokenDocument | null
): Promise<void> {
    const uuid = event.macroRef?.uuid;
    if (!uuid) return;
    const speaker = foundryApi.getSpeaker({ actor });
    await executeMacroByUuid(uuid, { actor, token: token ?? undefined, speaker }).catch((error) => {
        console.error("Splittermond | Failed to execute combat event macro: " + uuid, error);
    });
}
