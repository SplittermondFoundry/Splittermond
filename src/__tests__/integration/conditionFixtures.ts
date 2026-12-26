import { expect } from "chai";
import type SplittermondActor from "module/actor/actor";
import type { FoundryChatMessage } from "module/api/ChatMessage";
import SplittermondCharacterSheet from "module/actor/sheets/character-sheet";
import { foundryApi } from "module/api/foundryApi";
import { passesEventually } from "../util";

declare const game: { messages: Collection<FoundryChatMessage> };

declare const Macro: { create(data: object): Promise<{ uuid: string; delete(): Promise<unknown> }> };

export function createCountingMacro() {
    return createStatusMacro(
        'await actor.setFlag("splittermond", "eventCount", (actor.getFlag("splittermond", "eventCount") ?? 0) + 1)'
    );
}

export async function createStatusMacro(command: string) {
    const macro = await Macro.create({ name: "Test status event", type: "script", command });
    return {
        uuid: macro.uuid,
        async [Symbol.asyncDispose]() {
            await macro.delete();
        },
    };
}

export function statusMessages(actor: Actor) {
    return game.messages.filter(
        (message) => message.speaker.actor === actor.id && message.content.includes("status-effect-message")
    );
}

export function damageMessages(actor: Actor) {
    return game.messages.filter((message) => message.speaker.actor === actor.id && message.type === "damageMessage");
}

export async function expectStatusMessages(actor: Actor, count: number) {
    // Delivery includes a flag update and a chat document. Wait for both before actor cleanup.
    await passesEventually(() => expect(statusMessages(actor)).to.have.length(count), 5000);
}

export async function dropStatusItem(actor: SplittermondActor, { name, id }: { name: string; id: string }) {
    const source = await foundryApi.utils.fromUUID(`Compendium.splittermond.statuseffects.Item.${id}`);
    if (!source) throw new Error(`Missing system compendium entry for ${name}`);
    const sheet = new SplittermondCharacterSheet({ document: actor });
    try {
        await sheet._onDropDocument(new DragEvent("drop"), source);
    } finally {
        await sheet.close();
    }
}

export async function dropCondition(actor: SplittermondActor, { name, id }: { name: string; id: string }) {
    await dropStatusItem(actor, { name, id });
    const effect = Array.from(actor.allApplicableEffects()).find((entry) => entry.item?.name === name);
    if (!effect) throw new Error(`No transferred effect after dropping ${name}`);
    return effect;
}
