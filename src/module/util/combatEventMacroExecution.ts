import { foundryApi } from "module/api/foundryApi";
import { executeMacroByUuid } from "module/api/Macro";
import type { VirtualToken } from "module/combat/VirtualToken";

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
