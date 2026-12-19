import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { expect } from "chai";
import type SplittermondActor from "module/actor/actor";
import type { FoundryChatMessage } from "module/api/ChatMessage";
import { foundryApi } from "module/api/foundryApi";
import { dropCondition } from "./conditionFixtures";
import { withActor, withUnlinkedToken, withWorldTimeClock } from "./fixtures";
import { synchronizeWorldTime, withClockCombat } from "./worldTime.fixtures";
import { pauseWorldTime } from "module/worldTime/settings";
import { passesEventually } from "../util";

declare const game: { messages: Collection<FoundryChatMessage> };
declare const Macro: { create(data: object): Promise<{ uuid: string; delete(): Promise<unknown> }> };

const dazed = { name: "Benommen", id: "UfIqTMgCrPFr116f" };
const blinded = { name: "Geblendet", id: "uyXtwhA8wKPVHsHy" };
const bleeding = { name: "Blutend", id: "JTXYbkUACGEKDGt1", times: 4 };
const burning = { name: "Brennend", id: "3YkS4JJANi0QBMaS", times: 6 };

function messages(actor: Actor) {
    return game.messages.filter(
        (message) => message.speaker.actor === actor.id && message.content.includes("status-effect-message")
    );
}

async function expectMessages(actor: Actor, count: number) {
    // Each occurrence creates a separate chat document via the server.
    await passesEventually(() => expect(messages(actor)).to.have.length(count), 5000);
}

export function statusEventTests(this: Mocha.Suite, { it }: QuenchBatchContext) {
    // One jump can require six flag writes, six chat documents and their notification cleanup.
    this.timeout(15000);

    it(
        "expires the Benommen tick malus after roundEnd and restores it without repeating the message",
        withWorldTimeClock(
            withActor(async (actor) => {
                await foundryApi.time.set(100.5);
                const effect = await dropCondition(actor, dazed);
                expect(await actor.tickMalus.calculate()).to.equal(1);

                await foundryApi.time.advance(30);
                expect(await actor.tickMalus.calculate()).to.equal(1);
                await foundryApi.time.advance(0.5);
                expect(await actor.tickMalus.calculate()).to.equal(0);
                await expectMessages(actor, 1);
                expect(messages(actor)[0].content).to.include(dazed.name);
                await foundryApi.time.advance(-1);
                expect(effect.duration.remaining).to.equal(1);
                expect(await actor.tickMalus.calculate()).to.equal(1);
                await foundryApi.time.advance(1);
                expect(await actor.tickMalus.calculate()).to.equal(0);
                expect(messages(actor)).to.have.length(1);
            })
        )
    );

    for (const condition of [bleeding, burning]) {
        it(
            `delivers all ${condition.times} occurrences of ${condition.name} once across synchronization, rewind and a large jump`,
            withWorldTimeClock(
                withActor(async (actor) => {
                    await foundryApi.time.set(100.5);
                    const effect = await dropCondition(actor, condition);
                    expect(effect.duration.remaining).to.equal(15 * condition.times);
                    await foundryApi.time.advance(7);
                    expect(messages(actor)).to.be.empty;
                    await foundryApi.time.advance(0.5);
                    await expectMessages(actor, 1);
                    await synchronizeWorldTime();
                    await foundryApi.time.advance(-1);
                    await foundryApi.time.advance(3600);
                    await expectMessages(actor, condition.times);
                    expect(effect.duration.expired).to.equal(true);

                    const cards = messages(actor);
                    for (const [i, card] of cards.entries()) {
                        expect(card.content).to.include(condition.name);
                        expect(card.content).to.include(`${(i + 1) * 15}`);
                        expect(card.content.includes("remove-status")).to.equal(i === condition.times - 1);
                    }
                })
            )
        );
    }

    it(
        "expires Geblendet outside combat and lets the final card remove the item without a token",
        withWorldTimeClock(
            withActor(async (actor) => {
                await foundryApi.time.set(0);
                const effect = await dropCondition(actor, blinded);
                const itemId = effect.item!.id;

                await foundryApi.time.advance(30);
                expect(effect.duration.expired).to.equal(false);
                await expectMessages(actor, 1);
                await foundryApi.time.advance(0.5);
                expect(effect.duration.expired).to.equal(true);
                expect(actor.items.has(itemId)).to.equal(true);
                const id = messages(actor)[0].id;
                const selector = `.chat-message[data-message-id="${id}"] .remove-status`;
                await passesEventually(() => expect(document.querySelector(selector)).to.exist, 5000);
                document.querySelector<HTMLButtonElement>(selector)!.click();
                await passesEventually(() => expect(actor.items.has(itemId)).to.equal(false));
                await foundryApi.time.set(0);
                expect(actor.items.has(itemId)).to.equal(false);
            })
        )
    );

    it(
        "keeps the same cadence during combat, a recording pause and after leaving combat",
        withClockCombat(async (combat, actor, id) => {
            await foundryApi.time.set(100.5);
            await combat.startCombat();
            const effect = await dropCondition(actor, bleeding);
            await pauseWorldTime.set(true);
            await combat.setInitiative(id, 50);
            expect(effect.duration.remaining).to.equal(60);
            expect(actor.getVirtualStatusTokens(50)[0]).to.include({ startTick: 65, interval: 15, completed: 0 });
            expect(messages(actor)).to.be.empty;
            await pauseWorldTime.set(false);
            await combat.setInitiative(id, 66);
            await expectMessages(actor, 1);
            expect(effect.duration.remaining).to.equal(44);
            expect(actor.getVirtualStatusTokens(66)[0]).to.include({ startTick: 65, interval: 15, completed: 1 });

            await combat.deleteEmbeddedDocuments("Combatant", [id]);
            await foundryApi.time.advance(7);
            await expectMessages(actor, 2);
            await foundryApi.time.advance(16);
            await expectMessages(actor, 4);
            expect(effect.duration.expired).to.equal(true);
        })
    );

    it(
        "runs a configured macro on the actor without chat output or repeated calls after a rewind",
        withWorldTimeClock(
            withActor(async (actor) => {
                const effect = await dropCondition(actor, bleeding);
                const macro = await Macro.create({
                    name: "Count status events",
                    type: "script",
                    command:
                        'await actor.setFlag("splittermond", "eventCount", (actor.getFlag("splittermond", "eventCount") ?? 0) + 1)',
                });
                try {
                    await effect.item!.update({
                        "system.combatEvent.postDescription": false,
                        "system.combatEvent.macroRef.uuid": macro.uuid,
                    });
                    await foundryApi.time.advance(7.5);
                    await passesEventually(() => expect(actor.getFlag("splittermond", "eventCount")).to.equal(1), 5000);
                    await foundryApi.time.advance(-7.5);
                    await foundryApi.time.advance(15);
                    await passesEventually(() => expect(actor.getFlag("splittermond", "eventCount")).to.equal(2), 5000);
                    expect(messages(actor)).to.be.empty;
                } finally {
                    await macro.delete();
                }
            })
        )
    );

    it(
        "posts each occurrence once for an unlinked token and preserves its speaker",
        withWorldTimeClock(
            withUnlinkedToken(async (token) => {
                const actor = token.actor as SplittermondActor;
                await dropCondition(actor, bleeding);
                await foundryApi.time.advance(31);

                await expectMessages(actor, 4);
                for (const card of messages(actor)) expect(foundryApi.getSpeakerActor(card.speaker)).to.equal(actor);
                expect(foundryApi.collections.actors.get(actor.id)?.items.size).to.equal(0);
            })
        )
    );

    it(
        "skips disabled and level-zero intervals without catching up on reactivation",
        withWorldTimeClock(
            withActor(async (actor) => {
                const effect = await dropCondition(actor, bleeding);
                await effect.update({ disabled: true });
                await foundryApi.time.advance(7.5);
                await effect.update({ disabled: false });
                await effect.item!.update({ "system.level": 0 });
                await foundryApi.time.advance(7.5);
                await effect.item!.update({ "system.level": 2 });
                await foundryApi.time.advance(7.5);

                await expectMessages(actor, 1);
                expect(messages(actor)[0].content).to.include("Blutend 2").and.include("45");
            })
        )
    );
}
