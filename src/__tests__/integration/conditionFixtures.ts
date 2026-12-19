import type SplittermondActor from "module/actor/actor";
import SplittermondCharacterSheet from "module/actor/sheets/character-sheet";
import { foundryApi } from "module/api/foundryApi";

export async function dropCondition(actor: SplittermondActor, { name, id }: { name: string; id: string }) {
    const source = await foundryApi.utils.fromUUID(`Compendium.splittermond.statuseffects.Item.${id}`);
    if (!source) throw new Error(`Missing system compendium entry for ${name}`);
    const sheet = new SplittermondCharacterSheet({ document: actor });
    try {
        await sheet._onDropDocument(new DragEvent("drop"), source);
    } finally {
        await sheet.close();
    }
    const effect = Array.from(actor.allApplicableEffects()).find((entry) => entry.item?.name === name);
    if (!effect) throw new Error(`No transferred effect after dropping ${name}`);
    return effect;
}
