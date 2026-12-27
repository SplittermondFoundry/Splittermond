import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { expect } from "chai";
import type SplittermondActor from "module/actor/actor";
import { foundryApi } from "module/api/foundryApi";
import { actorCreator } from "module/data/EntityCreator";
import { SplittermondChatMessage } from "module/data/SplittermondChatMessage";
import { DamageMessage } from "module/util/chat/damageChatMessage/DamageMessage";
import { handleLocalChatAction } from "module/util/chat/SplittermondChatCard";
import StatusEffectItemSheet from "module/item/sheets/StatusEffectItemSheet";
import { collectStatusEvents, type PendingEvent } from "module/combat/worldTimeEvents";
import sinon from "sinon";
import {
    createCountingMacro,
    createStatusMacro,
    damageMessages,
    dropCondition,
    dropStatusItem,
    expectStatusMessages as expectMessages,
    statusMessages as messages,
} from "./conditionFixtures";
import {
    createUnlinkedToken,
    withActor,
    withPlayer,
    withScene,
    withUnlinkedToken,
    withWorldTimeClock,
} from "./fixtures";
import { closeSheetsAfterTest } from "./cleanup";
import { synchronizeWorldTime, withClockCombat } from "./worldTime.fixtures";
import { pauseWorldTime } from "module/worldTime/settings";
import { passesEventually } from "../util";

const dazed = { name: "Benommen", id: "UfIqTMgCrPFr116f" };
const frightened = { name: "Angsterfüllt", id: "gzmLLIA2iubCUVUD" };
const blinded = { name: "Geblendet", id: "uyXtwhA8wKPVHsHy" };
const bleeding = { name: "Blutend", id: "JTXYbkUACGEKDGt1", times: 4 };
const burning = { name: "Brennend", id: "3YkS4JJANi0QBMaS", times: 6 };

function damageCard(actor: Actor, index = 0) {
    const message = damageMessages(actor)[index];
    if (!(message instanceof SplittermondChatMessage) || !(message.system instanceof DamageMessage)) {
        throw new Error(`Missing damage card ${index + 1} for ${actor.name}`);
    }
    return message.system;
}

async function applyWithoutDialog(messageId: string) {
    const setting = "displayDamageDialog";
    const previous = foundryApi.settings.get("splittermond", setting);
    try {
        await foundryApi.settings.set("splittermond", setting, "never");
        await handleLocalChatAction({ localaction: "applyConditionDamage" }, messageId);
    } finally {
        await foundryApi.settings.set("splittermond", setting, previous);
    }
}

function timedBonus(name: string, value: number) {
    return {
        name,
        type: "modifier",
        transfer: true,
        flags: { splittermond: { durationMode: "timed" } },
        duration: { units: "seconds", value },
        system: { modifiers: [], costModifiers: [] },
    };
}

async function addPulseAndBeacon(actor: Actor, uuid: string) {
    await actor.createEmbeddedDocuments("Item", [
        {
            type: "statuseffect",
            name: "Pulse",
            system: { combatEvent: { interval: 4, repeats: 3, macroRef: { uuid } } },
        },
    ]);
    await actor.createEmbeddedDocuments("ActiveEffect", [timedBonus("Beacon", 7)]);
}

async function expectSinglePulse(actor: Actor) {
    // The beacon is due after all three original occurrences.
    await passesEventually(() => expect(messages(actor).some((m) => m.content.includes("Beacon"))).to.be.true, 5000);
    expect(actor.getFlag("splittermond", "eventCount")).to.equal(1);
    expect(messages(actor)).to.have.length(2);
    expect(messages(actor)[0].content).to.include("Pulse");
}

async function addSilentTrigger(actor: Actor, name: string, uuid: string | null, repeats = 1) {
    const combatEvent = { interval: 2, repeats, postDescription: false, macroRef: { uuid } };
    const [item] = await actor.createEmbeddedDocuments("Item", [
        { type: "statuseffect", name, system: { combatEvent } },
    ]);
    return item;
}

function withWardExtension(test: (actor: SplittermondActor) => Promise<void>) {
    return withWorldTimeClock(
        withActor(async (actor) => {
            await using macro = await createStatusMacro(
                'await actor.effects.getName("Ward").update({"duration.value": 4})'
            );
            await actor.createEmbeddedDocuments("ActiveEffect", [timedBonus("Ward", 2), timedBonus("Beacon", 3)]);
            await addSilentTrigger(actor, "Extend ward", macro.uuid);
            await test(actor);
        })
    );
}

export function statusEventTests(this: Mocha.Suite, { it }: QuenchBatchContext) {
    // One jump can require six flag writes, six chat documents and their notification cleanup.
    this.timeout(15000);

    it(
        "uses whole condition levels and a minimum interval of one tick on legacy items",
        withWorldTimeClock(
            withActor(async (actor) => {
                const [pulse] = await actor.createEmbeddedDocuments("Item", [
                    {
                        type: "statuseffect",
                        name: "Pulse",
                        system: { level: 2.5, combatEvent: { interval: 0.25, repeats: -1 } },
                    },
                ]);
                expect(actor.getVirtualStatusTokens()[0]).to.include({ level: 2, interval: 1 });
                await pulse.update({ "system.combatEvent.repeats": 1 });
                await foundryApi.time.advance(0.5);
                await expectMessages(actor, 1);
                expect(messages(actor)[0].content).to.include("Pulse 2");
            })
        )
    );

    it(
        "keeps the original fractional deadline and fires twice by the third tick",
        withClockCombat(async (combat, actor) => {
            await combat.startCombat();
            await actor.createEmbeddedDocuments("Item", [
                { type: "statuseffect", name: "Pulse", system: { combatEvent: { interval: 1.5, repeats: 3 } } },
            ]);

            expect(actor.getVirtualStatusTokens(10)[0]).to.include({ startTick: 11.5, interval: 1.5 });
            await foundryApi.time.advance(1.5);
            await expectMessages(actor, 2);
        })
    );

    it(
        "shows elapsed decimal ticks without floating-point artefacts in chat",
        withWorldTimeClock(
            withActor(async (actor) => {
                await actor.createEmbeddedDocuments("Item", [
                    { type: "statuseffect", name: "Pulse", system: { combatEvent: { interval: 1.4, repeats: 3 } } },
                ]);
                await foundryApi.time.advance(2.5);
                await expectMessages(actor, 3);
                expect(messages(actor)[2].content).to.include(
                    foundryApi.format("splittermond.combatEffect.statusEffectActivated.elapsed", {
                        onTick: "4.2",
                        activationNo: "3",
                        maxActivation: "3",
                    })
                );
            })
        )
    );

    it(
        "delivers the last decimal interval as a single status card and macro at expiry",
        withWorldTimeClock(
            withActor(async (actor) => {
                await foundryApi.time.set(116);
                await using macro = await createCountingMacro();
                await actor.createEmbeddedDocuments("Item", [
                    {
                        type: "statuseffect",
                        name: "Pulse",
                        system: { combatEvent: { interval: 2.2, repeats: 15, macroRef: { uuid: macro.uuid } } },
                        effects: [
                            {
                                ...timedBonus("Pulse", 33),
                                start: { time: 100 },
                                duration: { units: "rounds", value: 33, expiry: "roundEnd" },
                            },
                        ],
                    },
                ]);
                const markers = actor.getVirtualStatusTokens(10);
                expect(markers).to.have.length(1);
                expect(markers[0]).to.include({ times: 15, completed: 14 });
                await foundryApi.time.advance(1);
                await passesEventually(() => expect(actor.getFlag("splittermond", "eventCount")).to.equal(1), 5000);
                const cards = messages(actor);
                expect(cards).to.have.length(1);
                expect(cards[0].content).to.include("remove-status");
            })
        )
    );

    it(
        "limits hidden event and expiry cards to GMs and owners while still running macros",
        withPlayer(async (player) => {
            await withClockCombat(async (combat, actor, id) => {
                await combat.startCombat();
                const fighter = combat.combatants.get(id)!;
                await fighter.update({ hidden: true });
                await using macro = await createCountingMacro();
                const gms = foundryApi.users.filter((user) => user.isGM).map((user) => user.id);
                await actor.createEmbeddedDocuments("Item", [
                    {
                        type: "statuseffect",
                        name: "Hidden pulse",
                        system: { combatEvent: { interval: 2, repeats: 1, macroRef: { uuid: macro.uuid } } },
                    },
                ]);
                await foundryApi.time.advance(1);
                await expectMessages(actor, 1);
                await passesEventually(() => expect(actor.getFlag("splittermond", "eventCount")).to.equal(1), 5000);
                expect(messages(actor)[0].whisper).to.have.members(gms);

                await actor.update({ ownership: { [player.id]: 3 } });
                await actor.createEmbeddedDocuments("ActiveEffect", [timedBonus("Private", 1)]);
                await foundryApi.time.advance(1);
                await expectMessages(actor, 2);
                expect(messages(actor)[1].whisper).to.have.members([...gms, player.id]);

                await fighter.update({ hidden: false });
                await actor.createEmbeddedDocuments("ActiveEffect", [timedBonus("Public", 1)]);
                await foundryApi.time.advance(1);
                await expectMessages(actor, 3);
                expect(messages(actor)[2].whisper).to.be.empty;
            })();
        })
    );

    it(
        "keeps expiry cards of hidden unlinked tokens private outside combat",
        withWorldTimeClock(
            withUnlinkedToken(async (token) => {
                await token.update({ hidden: true });
                await token.actor.createEmbeddedDocuments("ActiveEffect", [timedBonus("Hidden", 1)]);

                await foundryApi.time.advance(1);
                await expectMessages(token.actor, 1);

                expect(messages(token.actor)[0].whisper).to.have.members(
                    foundryApi.users.filter((user) => user.isGM).map((user) => user.id)
                );
            })
        )
    );

    it(
        "runs a custom status without any ActiveEffect on the same clock before, during and after combat",
        withClockCombat(async (combat, actor, id) => {
            await foundryApi.time.set(100.5);
            const [item] = await actor.createEmbeddedDocuments("Item", [
                {
                    type: "statuseffect",
                    name: "Custom timer",
                    system: { combatEvent: { interval: 4, repeats: 3 } },
                },
            ]);
            expect(item.effects.size).to.equal(0);
            await foundryApi.time.advance(2);
            await expectMessages(actor, 1);
            await combat.startCombat();
            expect(actor.getVirtualStatusTokens(10)[0]).to.include({
                startTick: 10,
                interval: 4,
                completed: 1,
                times: 3,
            });
            await combat.setInitiative(id, 14);
            await expectMessages(actor, 2);
            await combat.deleteEmbeddedDocuments("Combatant", [id]);
            await foundryApi.time.advance(30);
            await expectMessages(actor, 3);
            expect(messages(actor)[2].content).to.include("Custom timer").and.include("remove-status");
            await foundryApi.time.set(100.5);
            const pending: PendingEvent[] = [];
            collectStatusEvents(pending, actor, 100.5, 160.5);
            expect(pending, "already delivered occurrences stay out of the queue").to.be.empty;
            await foundryApi.time.advance(60);
            await synchronizeWorldTime();
            expect(messages(actor)).to.have.length(3);
        })
    );

    it(
        "respects a custom first tick and skips occurrences while level zero",
        withWorldTimeClock(
            withActor(async (actor) => {
                await foundryApi.time.set(0);
                const [item] = await actor.createEmbeddedDocuments("Item", [
                    {
                        name: "Delayed",
                        type: "statuseffect",
                        system: { combatEvent: { startTick: 10, interval: 4, repeats: 2 } },
                    },
                ]);
                await foundryApi.time.advance(4.5);
                expect(messages(actor)).to.be.empty;
                expect(actor.getVirtualStatusTokens(20)[0]).to.include({ startTick: 21 });
                await item.update({ "system.level": 0 });
                await foundryApi.time.advance(0.5);
                await item.update({ "system.level": 1 });
                await foundryApi.time.advance(2);
                await expectMessages(actor, 1);
                expect(messages(actor)[0].content).to.include("remove-status");
            })
        )
    );

    it(
        "reschedules a status from an edited first tick and keeps that date across other edits",
        withClockCombat(async (combat, actor) => {
            await foundryApi.time.set(100.5);
            await combat.startCombat();
            const [item] = await actor.createEmbeddedDocuments("Item", [
                { type: "statuseffect", name: "Edited", system: { combatEvent: { interval: 8, repeats: 1 } } },
            ]);
            expect(actor.getVirtualStatusTokens(10)[0]).to.include({ startTick: 18 });
            await item.update({ "system.combatEvent.startTick": 16 });
            await foundryApi.time.advance(2.5);
            await item.update({ name: "Renamed" });
            expect(actor.getVirtualStatusTokens(10)[0]).to.include({ startTick: 11 });
            expect(messages(actor)).to.be.empty;
            await foundryApi.time.advance(0.5);
            await expectMessages(actor, 1);
            expect(messages(actor)[0].content).to.include("Renamed");
            expect(messages(actor)[0].content).to.include(
                foundryApi.format("splittermond.combatEffect.statusEffectActivated.occurrence", {
                    activationNo: "1",
                    maxActivation: "1",
                })
            );
        })
    );

    it(
        "starts an event configured later on an owned status and runs only the requested macro",
        withWorldTimeClock(
            withActor(async (actor) => {
                const [item] = await actor.createEmbeddedDocuments("Item", [
                    { type: "statuseffect", name: "Custom macro" },
                ]);
                await using macro = await createCountingMacro();
                await foundryApi.time.advance(30);
                await item.update({
                    "system.combatEvent": {
                        interval: 3,
                        repeats: 2,
                        postDescription: false,
                        macroRef: { uuid: macro.uuid },
                    },
                });
                expect(actor.getVirtualStatusTokens(10)[0]).to.include({ startTick: 13, times: 2 });
                await foundryApi.time.advance(3);
                await passesEventually(() => expect(actor.getFlag("splittermond", "eventCount")).to.equal(2), 5000);
                expect(messages(actor)).to.be.empty;
            })
        )
    );

    it(
        "delivers chat and macro together only on the first active GM",
        withWorldTimeClock(
            withActor(async (actor) => {
                await using macro = await createCountingMacro();
                const effect = await dropCondition(actor, bleeding);
                await effect.item!.update({ "system.combatEvent.macroRef.uuid": macro.uuid });
                const sandbox = sinon.createSandbox();
                try {
                    sandbox.stub(foundryApi, "users").get(() => [{ id: "", isGM: true, active: true }]);
                    await foundryApi.time.advance(7.5);
                } finally {
                    sandbox.restore();
                }
                await foundryApi.time.advance(7.5);
                await passesEventually(() => expect(actor.getFlag("splittermond", "eventCount")).to.equal(1), 5000);
                expect(messages(actor)).to.have.length(1);
                expect(messages(actor)[0].content).to.include("30");
            })
        )
    );

    it(
        "runs the status macro once even when creating its chat card fails",
        withWorldTimeClock(
            withActor(async (actor) => {
                await using macro = await createCountingMacro();
                const effect = await dropCondition(actor, bleeding);
                await effect.item!.update({ "system.combatEvent.macroRef.uuid": macro.uuid });
                const sandbox = sinon.createSandbox();
                try {
                    const error = new Error("Chat unavailable");
                    const chat = sandbox.stub(foundryApi, "createChatMessage").rejects(error);
                    const log = sandbox.stub(console, "error").callThrough().withArgs(sinon.match.string, error);
                    log.returns();

                    await foundryApi.time.advance(7.5);
                    await passesEventually(() => expect(actor.getFlag("splittermond", "eventCount")).to.equal(1), 5000);
                    sinon.assert.calledOnce(chat);
                    sinon.assert.calledOnce(log);
                } finally {
                    sandbox.restore();
                }
            })
        )
    );

    it(
        "keeps the original status cadence when its first bonus is disabled, then restored after a rewind",
        withWorldTimeClock(
            withActor(async (actor) => {
                await foundryApi.time.set(100);
                await using macro = await createCountingMacro();
                const [status] = await actor.createEmbeddedDocuments("Item", [
                    {
                        type: "statuseffect",
                        name: "Custom condition",
                        system: { combatEvent: { interval: 4, repeats: 3, macroRef: { uuid: macro.uuid } } },
                        effects: [timedBonus("First", 8), { ...timedBonus("Later", 9), start: { time: 101 } }],
                    },
                ]);
                const first = status.effects.find((effect) => effect.name === "First")!;
                await foundryApi.time.advance(2);
                await passesEventually(() => expect(actor.getFlag("splittermond", "eventCount")).to.equal(1), 5000);

                await first.update({ disabled: true });
                await foundryApi.time.advance(2);
                await passesEventually(() => expect(actor.getFlag("splittermond", "eventCount")).to.equal(2), 5000);
                const marker = actor.getVirtualStatusTokens(10).find((token) => token.statusId === status.id);
                expect(marker, "next occurrence in four ticks").to.include({ completed: 2, startTick: 6 });
                await foundryApi.time.set(100);
                await first.update({ disabled: false });
                await foundryApi.time.advance(6);
                await expectMessages(actor, 3);
                expect(messages(actor)[2].content).not.to.include("remove-status");
                await passesEventually(() => expect(actor.getFlag("splittermond", "eventCount")).to.equal(3), 5000);

                await foundryApi.time.advance(4);
                await expectMessages(actor, 5);
                expect(messages(actor)[3].content).to.include("First").and.not.include("remove-status");
                expect(messages(actor)[4].content).to.include("remove-status").and.include(status.id);
            })
        )
    );

    it(
        "keeps the original cadence when a second bonus is added to an owned status",
        withWorldTimeClock(
            withActor(async (actor) => {
                await foundryApi.time.set(100);
                await using macro = await createCountingMacro();
                const [status] = await actor.createEmbeddedDocuments("Item", [
                    {
                        type: "statuseffect",
                        name: "Growing condition",
                        system: { combatEvent: { interval: 4, repeats: 3, macroRef: { uuid: macro.uuid } } },
                        effects: [timedBonus("First", 8)],
                    },
                ]);
                const [first] = status.effects;
                await foundryApi.time.advance(1);
                await status.createEmbeddedDocuments("ActiveEffect", [timedBonus("Later", 9)]);
                await foundryApi.time.advance(1);
                await passesEventually(() => expect(actor.getFlag("splittermond", "eventCount")).to.equal(1), 5000);

                await first.update({ disabled: true });
                await foundryApi.time.advance(1);
                const marker = actor.getVirtualStatusTokens(10).find((token) => token.statusId === status.id);
                expect(marker, "second occurrence remains due at 104 seconds").to.include({
                    completed: 1,
                    startTick: 8,
                });
                await foundryApi.time.advance(1);
                await passesEventually(() => expect(actor.getFlag("splittermond", "eventCount")).to.equal(2), 5000);
                expect(messages(actor)).to.have.length(2);
                expect(messages(actor)[1].content).to.include(
                    foundryApi.format("splittermond.combatEffect.statusEffectActivated.elapsed", {
                        onTick: "8",
                        activationNo: "2",
                        maxActivation: "3",
                    })
                );
            })
        )
    );

    it(
        "keeps the first event due when enabling transfer of a backdated bonus",
        withWorldTimeClock(
            withActor(async (actor) => {
                await foundryApi.time.set(100);
                const [status] = await actor.createEmbeddedDocuments("Item", [
                    {
                        type: "statuseffect",
                        name: "Changing transfer",
                        system: { combatEvent: { interval: 4, repeats: 2 } },
                        effects: [timedBonus("First", 8), { ...timedBonus("Pending", 9), transfer: false }],
                    },
                ]);
                const [first, pending] = status.effects;
                await foundryApi.time.advance(1);
                await pending.update({ transfer: true, start: { time: 99 } });
                await first.update({ disabled: true });

                const marker = actor.getVirtualStatusTokens(10).find((token) => token.statusId === status.id);
                expect(marker, "first occurrence remains due at 102 seconds").to.include({
                    startTick: 12,
                    completed: 0,
                });
                await foundryApi.time.advance(1);
                await expectMessages(actor, 1);
            })
        )
    );

    for (const shortFirst of [true, false]) {
        it(
            shortFirst
                ? "keeps the status schedule when the short bonus is listed first"
                : "keeps the first interval when a later-starting bonus lasts longer",
            withWorldTimeClock(
                withActor(async (actor) => {
                    const short = timedBonus("Short bonus", 1);
                    const long = shortFirst
                        ? timedBonus("Condition modifier", 4)
                        : {
                              ...timedBonus("Condition modifier", 3),
                              start: { time: foundryApi.time.worldTime + 1 },
                          };
                    const disabled = { ...timedBonus("Disabled", 20), disabled: true };
                    await actor.createEmbeddedDocuments("Item", [
                        {
                            type: "statuseffect",
                            name: "Custom condition",
                            system: { combatEvent: { interval: 4, repeats: 2 } },
                            effects: shortFirst ? [short, long, disabled] : [disabled, long, short],
                        },
                    ]);
                    expect(
                        actor
                            .getVirtualStatusTokens(10)
                            .map((t) => t.startTick)
                            .sort()
                    ).to.deep.equal([12, 14]);
                    await foundryApi.time.advance(4);
                    await expectMessages(actor, 3);
                    const cards = messages(actor);
                    expect(cards[0].content).to.include("Short bonus").and.not.include("remove-status");
                    expect(cards[1].content).to.include("Custom condition").and.not.include("remove-status");
                    expect(cards[2].content).to.include("Custom condition").and.include("remove-status");

                    await foundryApi.time.advance(-4);
                    const restored = actor
                        .getVirtualStatusTokens(10)
                        .find((token) => token.name === "Custom condition");
                    expect(restored, "only the final expiry is shown again").to.include({ completed: 1, times: 2 });
                    await foundryApi.time.advance(4);
                    await synchronizeWorldTime();
                    expect(messages(actor)).to.have.length(3);
                })
            )
        );
    }

    it(
        "offers to end Angsterfüllt exactly once after one hour outside combat",
        withWorldTimeClock(
            withActor(async (actor) => {
                await foundryApi.time.set(100.5);
                const effect = await dropCondition(actor, frightened);
                await foundryApi.time.advance(3599.5);
                expect(messages(actor)).to.be.empty;
                expect(effect.duration.expired).to.equal(false);

                await foundryApi.time.advance(0.5);
                await expectMessages(actor, 1);
                expect(effect.duration.expired).to.equal(true);
                expect(messages(actor)[0].content).to.include(frightened.name).and.include("remove-status");
                expect(messages(actor)[0].content).to.include(
                    foundryApi.localize("splittermond.combatEffect.statusEffectActivated.expired")
                );

                await foundryApi.time.advance(-1);
                expect(effect.duration.expired).to.equal(false);
                expect(actor.getVirtualStatusTokens(10)[0]).to.include({ startTick: 12, times: 1 });
                await foundryApi.time.advance(3600);
                await synchronizeWorldTime();
                expect(messages(actor)).to.have.length(1);
            })
        )
    );

    it(
        "announces expiry after removing the interval of a condition that has already fired",
        withWorldTimeClock(
            withActor(async (actor) => {
                const effect = await dropCondition(actor, bleeding);
                await foundryApi.time.advance(7.5);
                await expectMessages(actor, 1);

                await effect.item!.update({ "system.combatEvent.interval": null });
                expect(actor.getVirtualStatusTokens(10)[0]).to.include({ startTick: 56, expiryOnly: true });
                await foundryApi.time.advance(23);
                await expectMessages(actor, 2);
                expect(messages(actor)[1].content).to.include("remove-status");
                expect(damageMessages(actor)).to.have.length(1);
            })
        )
    );

    it(
        "stops queued chat cards and macros when the first occurrence reduces the repeat count",
        withWorldTimeClock(
            withActor(async (actor) => {
                await using macro = await createStatusMacro(`
                    await actor.items.getName("Pulse").update({"system.combatEvent.repeats": 1});
                    await actor.setFlag("splittermond", "eventCount", (actor.getFlag("splittermond", "eventCount") ?? 0) + 1);
                `);
                await addPulseAndBeacon(actor, macro.uuid);

                await foundryApi.time.advance(7);

                await expectSinglePulse(actor);
            })
        )
    );

    it(
        "waits for the first macro to finish before planning an overlapping clock advance",
        withWorldTimeClock(
            withActor(async (actor) => {
                await using macro = await createStatusMacro(`
                    const pulse = actor.items.getName("Pulse");
                    if (pulse.system.combatEvent.repeats > 1) {
                        await game.time.set(game.settings.get("core", "time") + 5);
                        await pulse.update({"system.combatEvent.repeats": 1});
                    }
                    await actor.setFlag("splittermond", "eventCount", (actor.getFlag("splittermond", "eventCount") ?? 0) + 1);
                `);
                await addPulseAndBeacon(actor, macro.uuid);

                await foundryApi.time.advance(2);

                await expectSinglePulse(actor);
            })
        )
    );

    it(
        "announces a shortened effect on another actor even when it originally fell outside the jump",
        withWorldTimeClock(
            withActor(
                withActor(async (actor, target: SplittermondActor) => {
                    await target.createEmbeddedDocuments("ActiveEffect", [timedBonus("Ward", 10)]);
                    await using macro = await createStatusMacro(
                        `await game.actors.get("${target.id}").effects.getName("Ward").update({"duration.value": 4})`
                    );
                    await addSilentTrigger(actor, "Shorten ward", macro.uuid);

                    await foundryApi.time.advance(5);

                    await expectMessages(target, 1);
                    expect(messages(target)[0].content).to.include("Ward");
                    expect(messages(actor)).to.be.empty;
                })
            )
        )
    );

    it(
        "keeps the original schedule when a macro only counts occurrences on the status",
        withWorldTimeClock(
            withActor(async (actor) => {
                await using macro = await createStatusMacro(`
                    const pulse = actor.items.getName("Pulse");
                    await pulse.setFlag("splittermond", "eventCount", (pulse.getFlag("splittermond", "eventCount") ?? 0) + 1);
                `);
                const pulse = await addSilentTrigger(actor, "Pulse", macro.uuid, 4);
                const read = sinon.spy(pulse, "getFlag");
                try {
                    await foundryApi.time.advance(5);
                    await passesEventually(() => expect(pulse.getFlag("splittermond", "eventCount")).to.equal(4), 5000);
                    // One initial plan and one delivery check per occurrence.
                    expect(read.withArgs("splittermond", "lastStatusEvent").callCount).to.equal(5);
                } finally {
                    read.restore();
                }
            })
        )
    );

    it(
        "defers an extended expiry until a later jump reaches the new deadline",
        withWardExtension(async (actor) => {
            await foundryApi.time.advance(3);
            await passesEventually(
                () => expect(messages(actor).some((m) => m.content.includes("Beacon"))).to.be.true,
                5000
            );
            expect(messages(actor)).to.have.length(1);

            await foundryApi.time.advance(1);
            await expectMessages(actor, 2);
            expect(messages(actor)[1].content).to.include("Ward");
        })
    );

    it(
        "delivers an extended expiry in chronological order within the same time jump",
        withWardExtension(async (actor) => {
            await foundryApi.time.advance(5);

            await expectMessages(actor, 2);
            expect(messages(actor)[0].content).to.include("Beacon");
            expect(messages(actor)[1].content).to.include("Ward");
        })
    );

    it(
        "offers to end a condition again at its extended deadline",
        withWorldTimeClock(
            withActor(async (actor) => {
                const effect = await dropCondition(actor, frightened);
                await foundryApi.time.advance(3600);
                await expectMessages(actor, 1);
                await effect.update({ duration: { value: 3601, units: "seconds" } });
                await foundryApi.time.advance(1);
                await expectMessages(actor, 2);
                expect(messages(actor)[1].content).to.include("remove-status");
            })
        )
    );

    it(
        "uses the edited effect duration for the expiry marker and respects disabled and suppressed states",
        withWorldTimeClock(
            withActor(async (actor) => {
                await foundryApi.time.set(100.5);
                const effect = await dropCondition(actor, frightened);
                await effect.update({ duration: { value: 2, units: "seconds" } });
                expect(actor.getVirtualStatusTokens(10)[0]).to.include({ startTick: 14, times: 1 });

                await effect.update({ disabled: true });
                expect(actor.getVirtualStatusTokens(10)).to.be.empty;
                await foundryApi.time.advance(2);
                await foundryApi.time.advance(-1);
                await effect.item!.update({ "system.level": 0 });
                await effect.update({ disabled: false });
                expect(actor.getVirtualStatusTokens(10)).to.be.empty;
                await foundryApi.time.advance(1);
                await synchronizeWorldTime();
                expect(messages(actor)).to.be.empty;
                expect(effect.item!.getFlag("splittermond", "lastStatusEvent")).not.to.exist;

                await foundryApi.time.advance(-0.5);
                await effect.item!.update({ "system.level": 1 });
                expect(actor.getVirtualStatusTokens(10)[0]).to.include({ startTick: 11 });
                await foundryApi.time.advance(0.5);
                await expectMessages(actor, 1);
            })
        )
    );

    it(
        "projects the remaining hour onto combat ticks without changing shorter schedules",
        withClockCombat(async (combat, actor, id) => {
            await foundryApi.time.set(100.5);
            const effect = await dropCondition(actor, frightened);
            await foundryApi.time.advance(3590);
            await combat.startCombat();
            await dropCondition(actor, bleeding);

            const tokens = actor.getVirtualStatusTokens(10);
            expect(tokens.find((token) => token.name === frightened.name)).to.include({ startTick: 30, times: 1 });
            expect(tokens.find((token) => token.name === bleeding.name)).to.include({ startTick: 25, times: 4 });

            await combat.setInitiative(id, 29);
            await expectMessages(actor, 1);
            expect(messages(actor)[0].content).to.include(bleeding.name);
            await combat.setInitiative(id, 30);
            await expectMessages(actor, 2);
            expect(effect.duration.expired).to.equal(true);
            expect(messages(actor)[1].content).to.include(frightened.name).and.include("remove-status");
        })
    );

    it(
        "offers to end Benommen when its duration ends before the first event without firing the macro",
        withWorldTimeClock(
            withActor(async (actor) => {
                const effect = await dropCondition(actor, dazed);
                await using macro = await createCountingMacro();
                await effect.item!.update({ "system.combatEvent.macroRef.uuid": macro.uuid });
                await effect.update({ "duration.value": 30 });
                // A later expiry lets us observe the queue after the original 60-tick deadline.
                await actor.createEmbeddedDocuments("ActiveEffect", [timedBonus("Beacon", 31)]);

                await foundryApi.time.advance(15);
                expect(effect.duration.expired).to.equal(false);
                expect(messages(actor)).to.be.empty;
                await foundryApi.time.advance(0.5);
                await expectMessages(actor, 1);
                expect(effect.duration.expired).to.equal(true);
                expect(messages(actor)[0].content).to.include("remove-status").and.include(effect.item!.id);

                await foundryApi.time.advance(15.5);
                await expectMessages(actor, 2);
                expect(messages(actor)[1].content).to.include("Beacon").and.not.include("remove-status");
                expect(actor.getFlag("splittermond", "eventCount")).not.to.exist;
            })
        )
    );

    it(
        "offers removal only at expiry when Benommen outlasts its final event",
        withWorldTimeClock(
            withActor(async (actor) => {
                const effect = await dropCondition(actor, dazed);
                await using macro = await createCountingMacro();
                await effect.item!.update({ "system.combatEvent.macroRef.uuid": macro.uuid });
                await effect.update({ "duration.value": 90 });

                await foundryApi.time.advance(30);
                await expectMessages(actor, 1);
                expect(messages(actor)[0].content).to.include(dazed.name).and.not.include("remove-status");
                await passesEventually(() => expect(actor.getFlag("splittermond", "eventCount")).to.equal(1), 5000);

                await foundryApi.time.advance(15);
                expect(await actor.tickMalus.calculate()).to.equal(1);
                expect(messages(actor)).to.have.length(1);
                await foundryApi.time.advance(0.5);
                await expectMessages(actor, 2);
                expect(await actor.tickMalus.calculate()).to.equal(0);
                expect(messages(actor)[1].content).to.include("remove-status").and.include(effect.item!.id);

                // Crossing both deadlines again must not replay the macro or either card.
                await foundryApi.time.advance(-45.5);
                await actor.createEmbeddedDocuments("ActiveEffect", [timedBonus("Beacon", 46)]);
                await foundryApi.time.advance(46);
                await expectMessages(actor, 3);
                expect(messages(actor)[2].content).to.include("Beacon");
                expect(actor.getFlag("splittermond", "eventCount")).to.equal(1);
            })
        )
    );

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

    it(
        "persists the damage fields from the properties tab and rolls without posting the description",
        withWorldTimeClock(
            withActor(async (actor) => {
                const [item] = await actor.createEmbeddedDocuments("Item", [
                    {
                        type: "statuseffect",
                        name: "Pulse",
                        system: { combatEvent: { interval: 2, repeats: 1, postDescription: false } },
                    },
                ]);
                await foundryApi.time.advance(0.5);
                const sheet = new StatusEffectItemSheet({ document: item });
                await using _close = closeSheetsAfterTest(sheet);
                await sheet.render(true);
                const form = sheet.element;
                const input = form.querySelector<HTMLInputElement>('[name="system.damage.stringInput"]')!;
                input.value = "1HL+1W1";
                form.querySelector<HTMLInputElement>('[name="system.level"]')!.value = "2";
                form.querySelector<HTMLInputElement>('[name="system.damagePerLevel"]')!.checked = true;
                form.querySelector<HTMLSelectElement>('[name="system.damageType"]')!.value = "fire";
                form.querySelector<HTMLSelectElement>('[name="system.costType"]')!.value = "E";
                form.querySelector<HTMLInputElement>('[name="system.ignoreDamageReduction"]')!.checked = true;
                form.querySelector<HTMLInputElement>('[name="system.features.innateFeatures"]')!.value =
                    "Durchdringung 2";
                input.dispatchEvent(new Event("change", { bubbles: true }));
                await passesEventually(() => expect(item.toObject().system.damage.stringInput).to.equal("1HL+1W1"));

                expect(item.toObject().system.combatEvent.postDescription).to.be.false;
                await foundryApi.time.advance(0.5);
                await passesEventually(() => expect(damageMessages(actor)).to.have.length(1), 5000);
                expect(messages(actor)).to.be.empty;
                const event = damageCard(actor).damageEvent;
                expect(event.costBase.costType).to.equal("E");
                expect(event.ignoreDamageReduction).to.be.true;
                expect(event.implements[0]).to.include({ damageType: "fire", ignoredReduction: 2 });
                expect(event.formulaToDisplay).to.include("2HL+2W1");
                expect(event.totalDamage()).to.equal(2 * (actor.healthPointsPerLevel.calculateSync() + 1));
            })
        )
    );

    it(
        "applies a private bleeding card only to its unlinked token after the item is removed",
        withWorldTimeClock(
            withUnlinkedToken(async (token) => {
                await token.update({ hidden: true });
                const actor = token.actor as SplittermondActor;
                const effect = await dropCondition(actor, bleeding);
                await effect.item!.update({ "system.level": 2 });
                await foundryApi.time.advance(7.5);
                await expectMessages(actor, 1);
                const [card] = damageMessages(actor);
                expect(card.whisper).to.have.members(
                    foundryApi.users.filter((user) => user.isGM).map((user) => user.id)
                );
                expect(actor.system.health.consumed.value).to.equal(0);
                expect(damageCard(actor).damageEvent.ignoreDamageReduction).to.be.true;
                await actor.deleteEmbeddedDocuments("Item", [effect.item!.id]);

                await applyWithoutDialog(card.id);

                expect(actor.system.health.consumed.value).to.equal(6);
                expect(foundryApi.collections.actors.get(actor.id)!.system.health.consumed.value).to.equal(0);
            })
        )
    );

    it(
        "tracks damage intervals independently for two unlinked tokens of the same NPC",
        withWorldTimeClock(
            withActor(
                withScene(async (scene, npc: SplittermondActor) => {
                    const first = await createUnlinkedToken(npc, scene);
                    const second = await createUnlinkedToken(npc, scene);
                    for (const [token, interval] of [
                        [first, 2],
                        [second, 3],
                    ] as const) {
                        await token.actor.createEmbeddedDocuments("Item", [
                            {
                                type: "statuseffect",
                                name: "Pulse",
                                system: { combatEvent: { interval, repeats: 2 }, damage: { stringInput: "3" } },
                            },
                        ]);
                    }

                    await foundryApi.time.advance(2);
                    await expectMessages(npc, 3);
                    const cards = damageMessages(npc);
                    expect(cards.map((card) => card.speaker.token)).to.deep.equal([first.id, second.id, first.id]);
                    await applyWithoutDialog(cards[1].id);

                    expect(second.actor.system.health.consumed.value).to.equal(3);
                    expect(first.actor.system.health.consumed.value).to.equal(0);
                    expect(npc.system.health.consumed.value).to.equal(0);
                }),
                () => actorCreator.createNpc({ type: "npc", name: "Shared NPC", system: {} })
            )
        )
    );

    for (const [level, id, seconds] of [
        [1, "06CK7vOEpuVuUyI5", 86400],
        [2, "x8n4QviYsEFbZ3hg", 3600],
        [3, "Ft7TgYfKjMb8xWVe", 7.5],
    ] as const) {
        it(
            `charges one full health level per ${seconds} seconds for Sterbend ${level}`,
            withWorldTimeClock(
                withActor(async (actor) => {
                    const name = `Sterbend ${level}`;
                    await dropStatusItem(actor, { name, id });
                    await foundryApi.time.advance(seconds - 0.5);
                    expect(damageMessages(actor)).to.be.empty;
                    await foundryApi.time.advance(0.5);
                    await expectMessages(actor, 1);

                    const event = damageCard(actor).damageEvent;
                    expect(event.totalDamage()).to.equal(actor.healthPointsPerLevel.calculateSync());
                    expect(event.ignoreDamageReduction).to.be.true;
                    expect(messages(actor)[0].content)
                        .to.include(name)
                        .and.not.include(name + " " + level);
                    expect(actor.getVirtualStatusTokens()[0]).to.include({
                        interval: 2 * seconds,
                        completed: 1,
                        times: Infinity,
                    });
                })
            )
        );
    }

    it(
        "records silent intervals once per jump and skips them after a rewind",
        withWorldTimeClock(
            withActor(async (actor) => {
                const pulse = await addSilentTrigger(actor, "Silent pulse", null, -1);
                const write = sinon.spy(pulse, "setFlag");
                try {
                    await foundryApi.time.advance(12);
                    await passesEventually(() =>
                        expect(pulse.getFlag("splittermond", "lastStatusEvent")).to.include({ number: 12 })
                    );
                    await foundryApi.time.advance(-2);
                    await foundryApi.time.advance(3);
                    await passesEventually(() =>
                        expect(pulse.getFlag("splittermond", "lastStatusEvent")).to.include({ number: 13 })
                    );
                    expect(write.withArgs("splittermond", "lastStatusEvent").callCount).to.equal(2);
                    expect(messages(actor)).to.be.empty;
                    expect(damageMessages(actor)).to.be.empty;
                } finally {
                    write.restore();
                }
            })
        )
    );

    it(
        "groups a full hour of unlimited health loss and resumes after the last delivered interval",
        withWorldTimeClock(
            withActor(async (actor) => {
                await dropStatusItem(actor, { name: "Sterbend 3", id: "Ft7TgYfKjMb8xWVe" });
                await foundryApi.time.advance(3600);
                await expectMessages(actor, 1);
                const summary = damageCard(actor).getData();
                expect(summary.formulaToDisplay).to.include("480 × 1GS");
                expect(summary.total).to.equal(480 * actor.healthPointsPerLevel.calculateSync());
                expect(summary.actions.map((a) => a.data.localAction)).to.deep.equal([
                    "applyConditionDamage",
                    "applyAllConditionDamage",
                ]);

                await foundryApi.time.advance(-15);
                await foundryApi.time.advance(22.5);
                await expectMessages(actor, 2);
                expect(damageCard(actor, 1).condition?.occurrences).to.equal(1);
                expect(actor.getVirtualStatusTokens()[0].completed).to.equal(481);
            })
        )
    );

    it(
        "starts a new group when a macro changes the damage during a time jump",
        withWorldTimeClock(
            withActor(async (actor) => {
                await using macro = await createStatusMacro(
                    'await actor.items.getName("Pulse").update({"system.damage.stringInput": "5"})'
                );
                await actor.createEmbeddedDocuments("Item", [
                    {
                        type: "statuseffect",
                        name: "Pulse",
                        system: { damage: { stringInput: "3" }, combatEvent: { interval: 2, repeats: -1 } },
                    },
                ]);
                const trigger = await addSilentTrigger(actor, "Increase damage", macro.uuid);
                await trigger.update({ "system.combatEvent.interval": 5 });

                await foundryApi.time.advance(4);
                await expectMessages(actor, 2);

                expect(damageCard(actor).getData()).to.include({ total: 6, formulaToDisplay: "2 × 3" });
                expect(damageCard(actor, 1).getData()).to.include({ total: 10, formulaToDisplay: "2 × 5" });
            })
        )
    );

    it(
        "keeps separate dice rolls per interval and per level for burning",
        withWorldTimeClock(
            withActor(async (actor) => {
                const effect = await dropCondition(actor, burning);
                await effect.item!.update({ "system.level": 2, "system.combatEvent.repeats": -1 });
                await foundryApi.time.advance(15);
                await expectMessages(actor, 2);
                for (const index of [0, 1]) {
                    const event = damageCard(actor, index).damageEvent;
                    expect(event.formulaToDisplay).to.equal("2W6");
                    expect(event.implements[0].damageType).to.equal("fire");
                    expect(event.ignoreDamageReduction).to.be.false;
                }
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
                    expect(damageMessages(actor)).to.have.length(condition.times);
                    for (const [i, card] of cards.entries()) {
                        expect(card.type).to.equal("damageMessage");
                        expect(card.content).to.include("applyConditionDamage");
                        expect(card.content).to.include(condition.name);
                        expect(card.content).to.include(`${(i + 1) * 15}`);
                        expect(card.content.includes("remove-status")).to.equal(i === condition.times - 1);
                    }
                    const last = `.chat-message[data-message-id="${cards[condition.times - 1].id}"]`;
                    await passesEventually(() => {
                        const message = document.querySelector(last);
                        expect(message?.querySelectorAll(".actions")).to.have.length(1);
                        expect(
                            message?.querySelector('[data-localaction="applyConditionDamage"] + .remove-status'),
                            "Remove condition follows Apply damage"
                        ).to.exist;
                    }, 5000);
                })
            )
        );
    }

    it(
        "keeps the final Geblendet action enabled after expiry until it removes the item without a token",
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
                await passesEventually(() => expect(document.querySelector(`${selector}:enabled`)).to.exist, 5000);
                document.querySelector<HTMLButtonElement>(selector)!.click();
                await passesEventually(() => expect(actor.items.has(itemId)).to.equal(false));
                await passesEventually(() => expect(document.querySelector(`${selector}:disabled`)).to.exist);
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
                await using macro = await createCountingMacro();
                await effect.item!.update({
                    "system.combatEvent.postDescription": false,
                    "system.damage.stringInput": "",
                    "system.combatEvent.macroRef.uuid": macro.uuid,
                });
                await foundryApi.time.advance(7.5);
                await passesEventually(() => expect(actor.getFlag("splittermond", "eventCount")).to.equal(1), 5000);
                await foundryApi.time.advance(-7.5);
                await foundryApi.time.advance(15);
                await passesEventually(() => expect(actor.getFlag("splittermond", "eventCount")).to.equal(2), 5000);
                expect(messages(actor)).to.be.empty;
                expect(damageMessages(actor)).to.be.empty;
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
