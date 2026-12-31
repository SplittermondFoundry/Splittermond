import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import SplittermondCombat from "module/combat/combat";
import { CombatPauseType } from "module/combat";
import TickBarHud from "module/apps/tick-bar-hud/tick-bar-hud";
import type SplittermondActor from "module/actor/actor";
import type { SplittermondActiveEffect } from "module/activeEffect/SplittermondActiveEffect";
import sinon, { type SinonSandbox } from "sinon";
import type { FoundryCombatant, FoundryScene } from "module/api/foundryTypes";
import { foundryApi } from "module/api/foundryApi";
import { FoundryCombat } from "module/api/Combat";
import { deleteActorMessages, deleteTestCombats, useScene, withActor } from "./fixtures";
import { actorCreator } from "module/data/EntityCreator";
import { expect } from "chai";
import { passesEventually } from "../util";
import { createCountingMacro, expectStatusMessages, statusMessages } from "./conditionFixtures";
import { cleanupInOrder, closeSheets } from "./cleanup";
import { synchronizeWorldTime, withWorldTime } from "./worldTime.fixtures";
import { queueWorldTimeChange } from "module/worldTime/service";
import { pauseWorldTime } from "module/worldTime/settings";
import Combatant = foundry.documents.Combatant;

declare const ui: { combat: { viewed: unknown } };
export function combatTest(context: QuenchBatchContext) {
    const { it, describe, before, after, beforeEach, afterEach } = context;
    let combats: SplittermondCombat[] = [];
    let actors: SplittermondActor[] = [];
    let tokens: TokenDocument[] = [];
    let sandbox: SinonSandbox;
    let scene: FoundryScene;
    useScene({ before, after }, (created) => {
        scene = created;
    });
    beforeEach(() => (sandbox = sinon.createSandbox()));

    afterEach(async () => {
        try {
            await cleanupInOrder(
                () => deleteTestCombats(combats.map((c) => c.id)),
                () => deleteActorMessages(actors.map((a) => a.id)),
                () =>
                    closeSheets(
                        ...new Set([...actors, ...tokens.map((token) => token.actor)].map((actor) => actor.sheet))
                    ),
                () =>
                    scene.deleteEmbeddedDocuments(
                        "Token",
                        tokens.map((t) => t.id)
                    ),
                () => Actor.deleteDocuments(actors.map((a) => a.id))
            );
        } finally {
            sandbox.restore();
            combats = [];
            actors = [];
            tokens = [];
        }
    });

    async function createActiveCombat() {
        const combat = (await Combat.create({ scene: scene.id })) as SplittermondCombat;
        combats.push(combat);
        await combat.update({ active: true });
        await combat.startCombat();
        return combat;
    }

    async function createCombatant(name: string, combat: SplittermondCombat, { actorLink = true, npc = false } = {}) {
        const actor = npc
            ? await actorCreator.createNpc({ type: "npc", name, system: {} })
            : await actorCreator.createCharacter({ type: "character", name, system: {} });
        actors.push(actor);
        return addToken(combat, actor, actorLink);
    }

    async function createToken(actor: SplittermondActor, actorLink: boolean) {
        const tokenDocument = (
            await scene.createEmbeddedDocuments("Token", [
                {
                    type: "base",
                    actorId: actor.id,
                    actorLink,
                    x: scene._viewPosition.x,
                    y: scene._viewPosition.y,
                },
            ])
        )[0] as TokenDocument;
        console.debug("Token created");
        tokens.push(tokenDocument);
        return tokenDocument;
    }

    async function addToken(
        combat: SplittermondCombat,
        actor: SplittermondActor,
        actorLink: boolean,
        initiative: number | null = null
    ) {
        const tokenDocument = await createToken(actor, actorLink);
        const combatants = await combat.createEmbeddedDocuments("Combatant", [
            {
                type: "base",
                actorId: actor.id,
                sceneId: scene.id,
                tokenId: tokenDocument.id,
                initiative,
                defeated: false,
                group: null,
            },
        ]);
        const combatant = combatants[0] as FoundryCombatant;
        return { combatant, actor, token: tokenDocument };
    }

    async function createTimedEffect(actor: SplittermondActor, ticks: number) {
        const [effect] = await actor.createEmbeddedDocuments("ActiveEffect", [
            {
                name: "Timed Test",
                type: "base",
                flags: { splittermond: { durationMode: "timed" } },
                duration: { value: ticks, units: "rounds", expiry: "roundEnd" },
            },
        ]);
        return effect as SplittermondActiveEffect;
    }

    describe("foundryApi.getCombatForActor", () => {
        it("returns the combat the actor is a combatant of", async () => {
            const combat = await createActiveCombat();
            const { actor } = await createCombatant("LookupTarget", combat);

            const result = foundryApi.getCombatForActor(actor);
            expect(result, "getCombatForActor returns the combat containing the actor").to.equal(combat);
        });

        it("returns null for an actor that is not in any combat", async () => {
            const actor = await actorCreator.createCharacter({
                type: "character",
                name: "NonCombatant",
                system: {},
            });
            actors.push(actor);

            const result = foundryApi.getCombatForActor(actor);
            expect(result, "getCombatForActor returns null for a non-combatant actor").to.be.null;
        });

        it("returns the correct combat when multiple combats exist", async () => {
            const combatA = await createActiveCombat();
            const combatB = await createActiveCombat();
            const { actor } = await createCombatant("MultiCombatTarget", combatB);

            const result = foundryApi.getCombatForActor(actor);
            expect(result, "getCombatForActor returns the specific combat the actor is in").to.equal(combatB);
            expect(result, "getCombatForActor does not return the wrong combat").to.not.equal(combatA);
        });
    });

    it("keeps both turns on a shared tick and sorts by intuition once the missing actor is available", async () => {
        const combat = await createActiveCombat();
        const { combatant } = await createCombatant("Ready", combat);
        await combat.setInitiative(combatant.id, 7);
        const faster = await actorCreator.createCharacter({ type: "character", name: "Faster", system: {} });
        actors.push(faster);
        await faster.update({ "system.attributes.intuition.initial": 5 });

        const [missing] = await combat.createEmbeddedDocuments("Combatant", [
            { type: "base", name: "Missing actor", initiative: 7 },
        ]);

        expect(combat.currentTick).to.equal(7);
        expect(combat.turns.map((turn) => turn.id)).to.deep.equal([combatant.id, missing.id]);

        await missing.update({ actorId: faster.id });

        expect(combat.turns.map((turn) => turn.id)).to.deep.equal([missing.id, combatant.id]);
        expect(combat.currentTick).to.equal(7);
    });

    describe("Status effect update", () => {
        it("should add a start tick for combat effects", async () => {
            const combat = await createActiveCombat();
            const { combatant, actor } = await createCombatant("StatusEffectTester", combat);
            await combat.setInitiative(combatant.id, 15);

            const statusEffect = await actor.createEmbeddedDocuments("Item", [
                { name: "Brennend", system: { combatEvent: { interval: 5 } }, type: "statuseffect" },
            ]);

            expect(statusEffect[0].system.combatEvent.startTick, "Start tick was set").to.equal(
                (combat.currentTick ?? 0) + 5
            );
        });

        it(
            "should not add a start tick for non-combat effects",
            withActor(async (nonCombatant) => {
                const combat = await createActiveCombat();
                const { combatant } = await createCombatant("StatusEffectTester", combat);
                await combat.setInitiative(combatant.id, 15);

                const statusEffect = await nonCombatant.createEmbeddedDocuments("Item", [
                    { name: "Brennend", system: { combatEvent: { interval: 5 } }, type: "statuseffect" },
                ]);

                expect(statusEffect[0].system.combatEvent.startTick, "Start tick was not set").to.be.null;
            })
        );

        it("should find combat tracker config under combatTrackerConfig", () => {
            const combatConfig = foundryApi.settings.get("core", "combatTrackerConfig");
            expect(typeof combatConfig).to.equal("object");
            expect(combatConfig).to.include.keys("turnMarker");
            expect((combatConfig as any).turnMarker).to.include.keys("src");
        });
    });

    function clickCombatantControl(id: string, action: "toggleDefeated" | "togglePause") {
        const button = document.querySelector<HTMLButtonElement>(
            `#combat .combatant[data-combatant-id="${id}"] [data-action="${action}"]`
        );
        if (!button) throw new Error(`Missing ${action} control for combatant ${id}`);
        button.click();
    }

    const toggleDefeated = (id: string) => clickCombatantControl(id, "toggleDefeated");
    const rejoin = (id: string) => clickCombatantControl(id, "togglePause");

    function trackerOrder() {
        return Array.from(
            document.querySelectorAll<HTMLElement>("#combat .combatant"),
            (row) => row.dataset.combatantId
        );
    }

    function expectTrackerTick(tick: number) {
        const title = document.querySelector("#combat .encounter-title")?.textContent?.trim();
        expect(title).to.equal(foundryApi.format("COMBAT.Round", { round: String(tick) }));
    }

    function tickBar() {
        return Array.from(document.querySelectorAll<HTMLElement>("#tick-bar-hud [data-combatant-id]"), (entry) => [
            entry.dataset.combatantId,
            Number(entry.closest<HTMLElement>("[data-tick]")?.dataset.tick),
        ]);
    }

    function expectHighlighted(combatant: FoundryCombatant) {
        for (const selector of ["#combat .combatant.active", "#tick-bar-hud .active[data-combatant-id]"]) {
            expect(
                Array.from(document.querySelectorAll<HTMLElement>(selector), (e) => e.dataset.combatantId),
                selector
            ).to.deep.equal([combatant.id]);
        }
    }

    async function createTokenlessCombatant(combat: SplittermondCombat) {
        const actor = await actorCreator.createCharacter({ type: "character", name: "No token", system: {} });
        actors.push(actor);
        const [combatant] = await combat.createEmbeddedDocuments("Combatant", [
            { actorId: actor.id, sceneId: scene.id, tokenId: null },
        ]);
        return { actor, combatant: combat.combatants.get(combatant.id)! };
    }

    async function combatAtTicks(firstTick: number, nextTick: number, tokenless = false) {
        const combat = await createActiveCombat();
        const { combatant: first } = tokenless
            ? await createTokenlessCombatant(combat)
            : await createCombatant("First", combat);
        const { combatant: next, actor } = await createCombatant("Next", combat);
        await combat.setInitiative(first.id, firstTick);
        await combat.setInitiative(next.id, nextTick);
        await passesEventually(() => expectHighlighted(first));
        return { combat, first, next, actor, start: foundryApi.time.worldTime };
    }

    async function combatPastDefeatedTurn(tick = 7, steps = 5) {
        const encounter = await combatAtTicks(tick, tick + 1);
        const { combat, first, next, start } = encounter;
        toggleDefeated(next.id);
        await passesEventually(() => expect(tickBar()).to.deep.equal([[first.id, tick]]));
        await combat.nextTurn(steps);
        await passesEventually(() => expect(tickBar()).to.deep.equal([[first.id, tick + steps]]));
        expect(foundryApi.time.worldTime - start).to.equal(steps / 2);
        return encounter;
    }

    // Quench has one client. Receive the player's outgoing round as the GM.
    async function advanceAsPlayer(combat: SplittermondCombat, id: string, beforeWrite?: () => Promise<void>) {
        const update = combat.update.bind(combat);
        const user = sandbox.stub(foundryApi, "currentUser").get(() => ({ isGM: false }));
        let round: object | undefined;
        sandbox.stub(combat, "update").callsFake(async (data, options) => {
            if ("round" in data) {
                round = { ...data };
                user.restore();
            } else if ("flags.splittermond.recordedTicks" in data) {
                await beforeWrite?.();
            }
            return update(data, options);
        });

        try {
            await combat.addTicks(id, 5);
        } finally {
            if (!round) user.restore();
        }
        return round;
    }

    async function expectElapsedSeconds(start: number, seconds: number) {
        // A tracker render can finish before the GM's queued clock correction.
        await queueWorldTimeChange(async () => {
            expect(foundryApi.time.worldTime - start, "local clock").to.equal(seconds);
            await synchronizeWorldTime();
        });
        expect(foundryApi.time.worldTime - start, "synchronized clock").to.equal(seconds);
    }

    describe("Combat tracker and tick bar", () => {
        for (const initiatives of [[10], [10, 11]]) {
            it(`refreshes the tick bar once when adding combatants at ${initiatives.join(" and ")}`, async () => {
                const combat = await createActiveCombat();
                const { combatant: first, actor } = await createCombatant("Scout", combat, {
                    npc: true,
                    actorLink: false,
                });
                await combat.setInitiative(first.id, 7);
                const reinforcements = [];
                for (const initiative of initiatives) {
                    const token = await createToken(actor, false);
                    reinforcements.push({ actorId: actor.id, sceneId: scene.id, tokenId: token.id, initiative });
                }
                await passesEventually(() => expect(tickBar()).to.deep.equal([[first.id, 7]]));
                const render = sandbox.spy(TickBarHud.prototype, "render");

                const added = (await combat.createEmbeddedDocuments("Combatant", reinforcements)) as FoundryCombatant[];

                expect(added).to.have.length(initiatives.length);
                // Foundry can return a batch in a different order than the submitted tokens.
                const byToken = new Map(added.map((c) => [c.tokenId, c.id]));
                const order = [first.id, ...reinforcements.map((c) => byToken.get(c.tokenId))];
                const ticks = [7, ...initiatives];
                await passesEventually(() => {
                    expect(combat.turns.map((c) => c.id)).to.deep.equal(order);
                    expect(trackerOrder()).to.deep.equal(order);
                    expect(tickBar()).to.deep.equal(order.map((id, i) => [id, ticks[i]]));
                    expectHighlighted(first);
                });
                sinon.assert.calledOnce(render);
            });
        }

        it("skips a suppressed creation render and follows the tracker once on encounter activation", async () => {
            const first = await createActiveCombat();
            const { combatant: guard } = await createCombatant("Guard", first);
            await first.setInitiative(guard.id, 12);
            const second = await createActiveCombat();
            const { combatant, actor } = await createCombatant("Scout", second);
            await second.setInitiative(combatant.id, 7);
            const token = await createToken(actor, false);
            await passesEventually(() => expect(tickBar()).to.deep.equal([[combatant.id, 7]]));
            const render = sandbox.spy(TickBarHud.prototype, "render");

            await second.createEmbeddedDocuments(
                "Combatant",
                [{ actorId: actor.id, tokenId: token.id, sceneId: scene.id, initiative: 5 }],
                { render: false }
            );
            expect(second.currentTick).to.equal(5);
            sinon.assert.notCalled(render);

            await first.update({ active: true }, { render: false });
            await passesEventually(() => {
                expect(trackerOrder()).to.deep.equal([guard.id]);
                expect(tickBar()).to.deep.equal([[guard.id, 12]]);
            });
            sinon.assert.calledOnce(render);
        });

        it("switches the tick bar with the encounter controls in both directions", async () => {
            const first = await createActiveCombat();
            const { combatant: a } = await createCombatant("A", first);
            await first.setInitiative(a.id, -5);
            const second = await createActiveCombat();
            const { combatant: b } = await createCombatant("B", second);
            await second.setInitiative(b.id, 14);
            await passesEventually(() => expect(tickBar()).to.deep.equal([[b.id, 14]]));

            for (const [combat, participant, tick] of [
                [first, a, -5],
                [second, b, 14],
            ] as const) {
                const button = document.querySelector<HTMLButtonElement>(
                    `#combat [data-action="cycleCombat"][data-combat-id="${combat.id}"]`
                );
                if (!button) throw new Error(`Missing encounter control for ${combat.id}`);
                button.click();
                await passesEventually(() => {
                    expect(combat.isActive).to.be.true;
                    expect(trackerOrder()).to.deep.equal([participant.id]);
                    expect(tickBar()).to.deep.equal([[participant.id, tick]]);
                    const viewport = document.querySelector("#tick-bar-hud .tick-bar-hud-ticks")!;
                    const bounds = viewport.getBoundingClientRect();
                    const active = viewport.querySelector(".current-tick")!.getBoundingClientRect();
                    expect(active.width).to.be.greaterThan(0);
                    expect(active.left).to.be.at.least(bounds.left);
                    expect(active.right).to.be.at.most(bounds.right);
                });
            }
        });

        for (const [name, options] of [
            ["a linked character", { actorLink: true }],
            ["an unlinked NPC", { actorLink: false, npc: true }],
        ] as const) {
            it(`restores the turns, tracker and tick bar for ${name} before another update`, async () => {
                const combat = await createActiveCombat();
                const { combatant: first, token } = await createCombatant("First", combat, options);
                const { combatant: second } = await createCombatant("Second", combat);
                await first.update({ initiative: 7 });
                await second.update({ initiative: 9 });
                const { round, turn } = combat;
                const time = foundryApi.time.worldTime;
                expect(token.actorLink).to.equal(options.actorLink);
                expect(first.actor).to.equal(token.actor);
                await passesEventually(() => {
                    expect(trackerOrder()).to.deep.equal([first.id, second.id]);
                    expect(tickBar()).to.deep.equal([
                        [first.id, 7],
                        [second.id, 9],
                    ]);
                });

                toggleDefeated(first.id);
                await passesEventually(() => {
                    expect(first.defeated).to.be.true;
                    expect(first.isDefeated).to.be.true;
                    expect(token.actor.effects.size, "defeat effect applied").to.equal(1);
                    expect(trackerOrder()).to.deep.equal([second.id, first.id]);
                    expect(tickBar()).to.deep.equal([[second.id, 9]]);
                    expectHighlighted(second);
                });

                toggleDefeated(first.id);
                await passesEventually(() => {
                    expect(token.actor.effects.size, "defeat effect removed").to.equal(0);
                    expect(first.defeated).to.be.false;
                    expect(first.isDefeated).to.be.false;
                    expect(
                        combat.turns.map((t) => t.id),
                        "prepared turns"
                    ).to.deep.equal([first.id, second.id]);
                    expect(trackerOrder()).to.deep.equal([first.id, second.id]);
                    expect(tickBar()).to.deep.equal([
                        [first.id, 7],
                        [second.id, 9],
                    ]);
                    expect(combat.round).to.equal(round);
                    expect(combat.turn).to.equal(turn);
                    expect(foundryApi.time.worldTime).to.equal(time);
                    expect(combat.combatant).to.equal(first);
                    expectHighlighted(first);
                });
            });
        }

        it("tracks both linked tokens and highlights the next turn when either token is defeated", async () => {
            const combat = await createActiveCombat();
            const { combatant: first, actor } = await createCombatant("Shared", combat, { actorLink: true });
            const { combatant: other } = await createCombatant("Other", combat);
            const { combatant: last } = await addToken(combat, actor, true);
            await combat.setInitiative(first.id, 7);
            await combat.setInitiative(other.id, 8);
            await combat.setInitiative(last.id, 9);
            const order = [first.id, other.id, last.id];
            await passesEventually(() => expect(trackerOrder()).to.deep.equal(order));

            for (const linked of [last, first]) {
                toggleDefeated(linked.id);
                await passesEventually(() => {
                    expect(actor.effects.size).to.equal(1);
                    expect(first.isDefeated && last.isDefeated, "both tokens share the defeat effect").to.be.true;
                    expect(tickBar()).to.deep.equal([[other.id, 8]]);
                    expect(trackerOrder()).to.deep.equal([other.id, first.id, last.id]);
                    expect(combat.combatant).to.equal(other);
                    expectHighlighted(other);
                });

                toggleDefeated(linked.id);
                await passesEventually(() => {
                    expect(actor.effects.size).to.equal(0);
                    expect(trackerOrder()).to.deep.equal(order);
                    expect(tickBar()).to.deep.equal([
                        [first.id, 7],
                        [other.id, 8],
                        [last.id, 9],
                    ]);
                    expect(combat.combatant).to.equal(first);
                    expectHighlighted(first);
                });
            }
        });

        for (const pause of [CombatPauseType.wait, CombatPauseType.keepReady]) {
            it(`hides a defeated combatant and restores the original ${CombatPauseType[pause]} position`, async () => {
                const combat = await createActiveCombat();
                const { combatant: first } = await createCombatant("First", combat);
                const { combatant: paused } = await createCombatant("Paused", combat, { npc: true, actorLink: false });
                await combat.setInitiative(first.id, 7);
                await combat.setInitiative(paused.id, pause);
                const positions = [
                    [first.id, 7],
                    [paused.id, pause],
                ];
                await passesEventually(() => expect(tickBar()).to.deep.equal(positions));

                toggleDefeated(paused.id);
                await passesEventually(() => {
                    expect(paused.isDefeated).to.be.true;
                    expect(tickBar()).to.deep.equal([[first.id, 7]]);
                });
                toggleDefeated(paused.id);

                await passesEventually(() => {
                    expect(paused.isDefeated).to.be.false;
                    expect(paused.initiative).to.equal(pause);
                    expect(tickBar()).to.deep.equal(positions);
                    expectHighlighted(first);
                });
            });
        }

        for (const [pause, tick, visible] of [
            [CombatPauseType.wait, 8, true],
            [CombatPauseType.keepReady, -5, true],
            [CombatPauseType.keepReady, 8, false],
        ] as const) {
            it(
                `rejoins from ${CombatPauseType[pause]} at tick ${tick} with a ${visible ? "visible" : "hidden"} acting combatant`,
                withWorldTime(async () => {
                    const combat = await createActiveCombat();
                    const { combatant: returning, token } = await createCombatant("Returning", combat);
                    const { combatant: paused } = await createCombatant("Paused", combat);
                    const { combatant: other } = await createCombatant("Other", combat);
                    await combat.setInitiative(returning.id, tick);
                    await combat.setInitiative(paused.id, pause);
                    await combat.setInitiative(other.id, 7);
                    await passesEventually(() => expect(trackerOrder()).to.include(returning.id));
                    toggleDefeated(returning.id);
                    await passesEventually(() => expect(token.actor.effects.size).to.equal(1));
                    await combat.nextTurn(5);
                    // Quench runs as GM. Only the viewer's visibility differs on the player client.
                    if (!visible) sandbox.stub(returning, "visible").get(() => false);
                    toggleDefeated(returning.id);
                    await passesEventually(() => {
                        if (visible) expectHighlighted(returning);
                        else expect(document.querySelector("#combat .combatant.active")).to.be.null;
                        expect(combat.combatant).to.equal(returning);
                        expect(combat.round).to.equal(12);
                        expectTrackerTick(tick);
                    });

                    rejoin(paused.id);

                    const order = pause === CombatPauseType.wait ? [returning, paused] : [paused, returning];
                    await passesEventually(() => {
                        expect(combat.turns.map((c) => c.id)).to.deep.equal([order[0].id, order[1].id, other.id]);
                        expect(tickBar()).to.deep.equal([
                            ...order.filter((c) => c.visible).map((c) => [c.id, tick]),
                            [other.id, 12],
                        ]);
                        expectHighlighted(order[0]);
                    });
                })
            );
        }
    });

    // Both suites wait for several document updates and the GM's queued clock changes.
    const combatTimeTimeout = 5000;

    describe("Combat time and initiative", function () {
        this.timeout(combatTimeTimeout);

        it(
            "counts the same ticks only once after unmarking defeated",
            withWorldTime(async () => {
                const combat = await createActiveCombat();
                const { combatant: first, actor } = await createCombatant("Burning", combat);
                const { combatant: returning } = await createCombatant("Returning", combat, {
                    npc: true,
                    actorLink: false,
                });
                await combat.setInitiative(first.id, 7);
                await combat.setInitiative(returning.id, 8);
                await using macro = await createCountingMacro();
                await actor.createEmbeddedDocuments("Item", [
                    {
                        name: "Burning",
                        type: "statuseffect",
                        system: {
                            level: 1,
                            combatEvent: {
                                interval: 2,
                                repeats: 3,
                                postDescription: true,
                                macroRef: { uuid: macro.uuid },
                            },
                        },
                    },
                ]);
                const start = foundryApi.time.worldTime;
                toggleDefeated(returning.id);
                await passesEventually(() => expect(tickBar()).to.deep.equal([[first.id, 7]]));
                await combat.nextTurn(5);
                await expectStatusMessages(actor, 2);
                await passesEventually(() => expect(actor.getFlag("splittermond", "eventCount")).to.equal(2));

                toggleDefeated(returning.id);
                await passesEventually(() => {
                    expectHighlighted(returning);
                    expect(foundryApi.time.worldTime - start, "back at tick 8").to.equal(0.5);
                });
                toggleDefeated(returning.id);
                await passesEventually(() => {
                    expectHighlighted(first);
                    expect(foundryApi.time.worldTime - start, "back at tick 12 on defeat").to.equal(2.5);
                });
                toggleDefeated(returning.id);
                await passesEventually(() => {
                    expectHighlighted(returning);
                    expect(foundryApi.time.worldTime - start, "second return to tick 8").to.equal(0.5);
                });
                await combat.nextTurn(1);
                expect(foundryApi.time.worldTime - start, "tick 9").to.equal(1);
                await combat.nextTurn(4);

                await expectElapsedSeconds(start, 2.5);
                expect(combat.currentTick).to.equal(12);
                expect(statusMessages(actor)).to.have.length(2);
                await combat.nextTurn(5);
                expect(combat.currentTick).to.equal(13);
                await expectStatusMessages(actor, 3);
                await passesEventually(() => expect(actor.getFlag("splittermond", "eventCount")).to.equal(3));
            })
        );

        // Previous Turn delegates to Previous Round in Splittermond.
        for (const action of ["previousTurn", "nextRound"] as const) {
            it(
                `preserves the recovery adjustment after ${action} without a tick change`,
                withWorldTime(async () => {
                    const { combat, next, start } = await combatPastDefeatedTurn();

                    await combat[action]();
                    expect(combat.currentTick).to.equal(12);
                    await expectElapsedSeconds(start, 2.5);
                    toggleDefeated(next.id);

                    await passesEventually(() => expectHighlighted(next));
                    await expectElapsedSeconds(start, 0.5);
                })
            );
        }

        async function combatAfterReturn() {
            const encounter = await combatPastDefeatedTurn();
            toggleDefeated(encounter.next.id);
            await passesEventually(() => expectHighlighted(encounter.next));
            await expectElapsedSeconds(encounter.start, 0.5);
            return encounter;
        }

        for (const [returning, tick, elapsed] of [
            ["first", 12, 2.5],
            ["next", 8, 0.5],
        ] as const) {
            it(
                `keeps time when everyone is defeated until a combatant returns at tick ${tick}`,
                withWorldTime(async () => {
                    const encounter = await combatPastDefeatedTurn();
                    const { first, start } = encounter;

                    toggleDefeated(first.id);
                    await passesEventually(() => {
                        expect(first.actor?.effects.size).to.equal(1);
                        expect(tickBar()).to.be.empty;
                    });
                    await expectElapsedSeconds(start, 2.5);

                    toggleDefeated(encounter[returning].id);
                    await passesEventually(() => expectHighlighted(encounter[returning]));
                    await expectElapsedSeconds(start, elapsed);
                })
            );
        }

        it(
            "restores the stopped tick after a free turn change without recording elapsed time",
            withWorldTime(async () => {
                const { combat, first, next, start } = await combatAtTicks(7, 12);
                toggleDefeated(first.id);
                await passesEventually(() => expectHighlighted(next));

                await combat.setInitiative(next.id, CombatPauseType.wait);

                await expectElapsedSeconds(start, 0);
                expect(combat.round).to.equal(7);
                expect(new SplittermondCombat(combat.toObject()).currentTick).to.equal(12);
                const reset = sandbox.spy(FoundryCombat.prototype, "resetAll");
                const options = { updateTurn: false };
                expect(await combat.resetAll({ ...options })).to.equal(combat);
                sinon.assert.calledOnceWithExactly(reset, options);
                expect(combat.stoppedTick).to.be.undefined;
            })
        );

        it(
            "keeps the last acting tick when the only survivor gets ready and rejoins",
            withWorldTime(async () => {
                const { combat, first, next, start } = await combatPastDefeatedTurn();

                await combat.setInitiative(first.id, CombatPauseType.keepReady);

                await expectElapsedSeconds(start, 2.5);
                expect(combat.round).to.equal(12);
                rejoin(first.id);
                await passesEventually(() => expectHighlighted(first));
                expect(combat.currentTick).to.equal(12);
                await expectElapsedSeconds(start, 2.5);
                toggleDefeated(next.id);
                await passesEventually(() => expectHighlighted(next));
                await expectElapsedSeconds(start, 0.5);
            })
        );

        it(
            "does not charge a waiting combatant for rejoining when all others are defeated",
            withWorldTime(async () => {
                const { combat, first, start } = await combatPastDefeatedTurn();
                const { combatant: waiting } = await createCombatant("Waiting", combat);
                await combat.setInitiative(waiting.id, CombatPauseType.wait);
                toggleDefeated(first.id);
                await passesEventually(() => expect(tickBar()).to.deep.equal([[waiting.id, CombatPauseType.wait]]));

                rejoin(waiting.id);

                await passesEventually(() => expectHighlighted(waiting));
                expect(combat.currentTick).to.equal(12);
                await expectElapsedSeconds(start, 2.5);
            })
        );

        it(
            "rejoins at the recovered tick when the last active combatant waits during a partial return",
            withWorldTime(async () => {
                const { combat, first, next, start } = await combatPastDefeatedTurn();
                await combat.setInitiative(first.id, CombatPauseType.wait);
                toggleDefeated(next.id);
                await passesEventually(() => expectHighlighted(next));
                await expectElapsedSeconds(start, 0.5);

                await combat.setInitiative(next.id, CombatPauseType.keepReady);
                await expectElapsedSeconds(start, 0.5);
                await passesEventually(() => {
                    expect(tickBar()).to.deep.equal([
                        [first.id, CombatPauseType.wait],
                        [next.id, CombatPauseType.keepReady],
                    ]);
                    expectTrackerTick(8);
                    expect(document.querySelector('#tick-bar-hud [data-tick="8"] .current-tick')).to.exist;
                });
                rejoin(first.id);

                await passesEventually(() => expectHighlighted(first));
                expect(combat.currentTick).to.equal(8);
                await expectElapsedSeconds(start, 0.5);
            })
        );

        it(
            "keeps time stopped while correcting a defeated combatant's tick",
            withWorldTime(async () => {
                const { combat, first, next, start } = await combatPastDefeatedTurn();
                toggleDefeated(first.id);
                await passesEventually(() => expect(tickBar()).to.be.empty);

                await combat.setInitiative(next.id, 10);

                await expectElapsedSeconds(start, 2.5);
                toggleDefeated(next.id);
                await passesEventually(() => expectHighlighted(next));
                await expectElapsedSeconds(start, 1.5);
            })
        );

        it(
            "remembers the last acting tick when everyone is defeated during a partial return",
            withWorldTime(async () => {
                const { first, next, start } = await combatAfterReturn();
                toggleDefeated(first.id);
                await passesEventually(() => expect(tickBar()).to.deep.equal([[next.id, 8]]));
                toggleDefeated(next.id);
                await passesEventually(() => expect(tickBar()).to.be.empty);

                toggleDefeated(first.id);

                await passesEventually(() => expectHighlighted(first));
                await expectElapsedSeconds(start, 2.5);
            })
        );

        it(
            "does not charge a second defeat when the preceding recovery occurred with the clock paused",
            withWorldTime(async () => {
                const { first, next, start } = await combatPastDefeatedTurn();
                await pauseWorldTime.set(true);
                toggleDefeated(next.id);
                await passesEventually(() => expectHighlighted(next));
                await expectElapsedSeconds(start, 2.5);

                await pauseWorldTime.set(false);
                toggleDefeated(next.id);
                await passesEventually(() => expectHighlighted(first));
                await expectElapsedSeconds(start, 2.5);
            })
        );

        it(
            "passes initiative options to Foundry and applies the supplied formula from the acting tick",
            withWorldTime(async () => {
                const { combat, first, start } = await combatAtTicks(7, 25);
                const roll = sandbox.spy(FoundryCombat.prototype, "rollInitiative");
                const options = {
                    formula: "1d1 + 10",
                    updateTurn: false,
                    messageMode: "self",
                    messageOptions: { flavor: "Test initiative" },
                };

                expect(await combat.rollInitiative(first.id, structuredClone(options))).to.equal(combat);

                sinon.assert.calledOnceWithExactly(roll, first.id, options);
                expect(first.initiative).to.equal(18);
                expect(
                    foundryApi.messages.some(
                        (m) =>
                            m.speaker.actor === first.actorId &&
                            m.rolls[0]?.total === 11 &&
                            m.whisper.length === 1 &&
                            m.whisper[0] === foundryApi.currentUser.id
                    ),
                    "self-only initiative roll"
                ).to.be.true;
                await expectElapsedSeconds(start, 0);
            })
        );

        it(
            "uses the tick before the roll for both a reinforcement and a reroll in the same batch",
            withWorldTime(async () => {
                const { combat, first, next, start } = await combatAtTicks(45, 53);
                const { combatant: reinforcement, actor } = await createCombatant("Reinforcement", combat, {
                    npc: true,
                });
                await actor.update({ "system.derivedAttributes.initiative.value": 22 });

                await combat.rollInitiative([reinforcement.id, next.id]);

                expect(combat.currentTick).to.equal(45);
                for (const rolled of [reinforcement, next]) {
                    expect(
                        foundryApi.messages.some(
                            (message) =>
                                message.speaker.actor === rolled.actorId &&
                                message.rolls.some((roll) => 45 + roll.total === rolled.initiative)
                        ),
                        `tick 45 plus the initiative roll for ${rolled.name}`
                    ).to.equal(true);
                }
                await passesEventually(() => expectHighlighted(first));
                await expectElapsedSeconds(start, 0);
            })
        );

        it(
            "preserves the recovery adjustment when the acting combatant rerolls to a later tick",
            withWorldTime(async () => {
                const { combat, first, next, start } = await combatPastDefeatedTurn();

                // A default character rolls 8 - 1d6, so the active tick always changes.
                await combat.rollInitiative(first.id);
                expect(combat.currentTick).to.be.greaterThan(12);
                await expectElapsedSeconds(start, 2.5);
                toggleDefeated(next.id);

                await passesEventually(() => expectHighlighted(next));
                await expectElapsedSeconds(start, 0.5);
            })
        );

        async function combatAfterPartialReturn() {
            const combat = await createActiveCombat();
            // A cleared initiative must not leave the first-created participant at the head of the turns.
            const { combatant: third, actor } = await createCombatant("Third", combat);
            const { combatant: next } = await createCombatant("Next", combat);
            const { combatant: first } = await createCombatant("First", combat);
            await combat.setInitiative(first.id, 7);
            await combat.setInitiative(next.id, 8);
            await combat.setInitiative(third.id, 20);
            await passesEventually(() => expectHighlighted(first));
            const start = foundryApi.time.worldTime;
            toggleDefeated(next.id);
            await passesEventually(() => expect(next.isDefeated).to.be.true);
            toggleDefeated(third.id);
            await passesEventually(() => expect(tickBar()).to.deep.equal([[first.id, 7]]));
            await combat.nextTurn(18);
            await expectElapsedSeconds(start, 9);
            toggleDefeated(third.id);
            await passesEventually(() => expectHighlighted(third));
            await expectElapsedSeconds(start, 6.5);
            return { combat, first, next, third, actor, start };
        }

        it(
            "excludes only the final step of a reroll from a negative tick",
            withWorldTime(async () => {
                const { combat, first, next, start } = await combatPastDefeatedTurn(-10, 20);
                toggleDefeated(next.id);
                await passesEventually(() => expectHighlighted(next));
                await expectElapsedSeconds(start, 0.5);

                await combat.rollInitiative(next.id, { formula: "1d1 + 4" });
                expect(combat.currentTick).to.equal(-4);
                await expectElapsedSeconds(start, 0.5);

                toggleDefeated(next.id);

                await passesEventually(() => expectHighlighted(first));
                await expectElapsedSeconds(start, 7.5);
            })
        );

        it(
            "excludes the reroll of the first returning combatant from the second recovery",
            withWorldTime(async () => {
                const { combat, next, third, start } = await combatAfterPartialReturn();

                await combat.rollInitiative(third.id, { formula: "1d1 + 2" });
                expect(combat.currentTick).to.equal(23);
                await expectElapsedSeconds(start, 6.5);
                toggleDefeated(next.id);

                await passesEventually(() => expectHighlighted(next));
                await expectElapsedSeconds(start, 0.5);
            })
        );

        for (const action of ["clears initiative", "leaves combat", "edits initiative directly"] as const) {
            it(
                `does not rewind the same ticks twice when the first returning combatant ${action}`,
                withWorldTime(async () => {
                    const { combat, next, third, start } = await combatAfterPartialReturn();

                    if (action === "leaves combat") await combat.deleteEmbeddedDocuments("Combatant", [third.id]);
                    else await third.update({ initiative: action === "clears initiative" ? null : 27 });
                    expect(combat.currentTick).to.equal(25);
                    await expectElapsedSeconds(start, 6.5);
                    toggleDefeated(next.id);

                    await passesEventually(() => expectHighlighted(next));
                    await expectElapsedSeconds(start, 0.5);
                })
            );
        }

        async function combatAfterFreeRewind() {
            const encounter = await combatPastDefeatedTurn(7, 18);
            const { combat, start } = encounter;
            const { combatant: third } = await createCombatant("Third", combat);
            await third.update({ initiative: 27 });
            await third.update({ initiative: 20 });
            await passesEventually(() => expectHighlighted(third));
            await expectElapsedSeconds(start, 9);
            return { ...encounter, third };
        }

        for (const [tick, elapsed, anotherDefeated] of [
            [9, 1, false],
            [11, 2, false],
            [13, 2.5, false],
            [13, 2.5, true],
        ] as const) {
            it(
                `restores the elapsed time on defeat after correcting a move from tick 8 to ${tick}${anotherDefeated ? " with another defeated combatant" : ""}`,
                withWorldTime(async () => {
                    const { combat, first, next, start } = await combatPastDefeatedTurn();
                    if (anotherDefeated) {
                        const { combatant } = await createCombatant("Third", combat);
                        await combatant.update({ initiative: 20, defeated: true });
                    }
                    toggleDefeated(next.id);
                    await passesEventually(() => expectHighlighted(next));
                    await expectElapsedSeconds(start, 0.5);

                    await combat.setInitiative(next.id, tick);
                    await expectElapsedSeconds(start, elapsed);
                    await combat.setInitiative(next.id, 8);
                    await expectElapsedSeconds(start, 0.5);
                    toggleDefeated(next.id);

                    await passesEventually(() => expectHighlighted(first));
                    await expectElapsedSeconds(start, 2.5);
                })
            );
        }

        for (const [advance, corrected] of [
            [5, 8],
            [5, 10],
            [2, 10],
        ]) {
            it(
                `counts the original ticks after advancing by ${advance} and ending on ${corrected} before the next turn`,
                withWorldTime(async () => {
                    const { combat, first, next, start } = await combatAfterReturn();
                    // A reaction moves the other combatant past the recorded endpoint of 12.
                    await combat.addTicks(first.id, 3);

                    await combat.addTicks(next.id, advance);
                    expect(combat.currentTick).to.equal(8 + advance);
                    if (combat.currentTick !== corrected) await combat.setInitiative(next.id, corrected);
                    await expectElapsedSeconds(start, (corrected - 7) / 2);
                    toggleDefeated(next.id);

                    await passesEventually(() => expectHighlighted(first));
                    expect(combat.currentTick).to.equal(15);
                    await expectElapsedSeconds(start, 2.5);
                })
            );
        }

        for (const advance of [1, 2]) {
            it(
                `counts tick 7 only once after undoing a step from a free rewind to ${7 + advance}`,
                withWorldTime(async () => {
                    const { combat, first, next, start } = await combatAfterReturn();
                    await next.update({ initiative: 7 });
                    await expectElapsedSeconds(start, 0.5);

                    await combat.addTicks(next.id, advance);
                    await expectElapsedSeconds(start, (1 + advance) / 2);
                    await combat.setInitiative(next.id, 7);
                    await expectElapsedSeconds(start, 0.5);
                    toggleDefeated(next.id);

                    await passesEventually(() => expectHighlighted(first));
                    await expectElapsedSeconds(start, 2.5);
                })
            );
        }

        for (const advance of [3, 6]) {
            it(
                `counts only the three played ticks after ${advance === 3 ? "a direct move" : "correcting a move past the next turn"}`,
                withWorldTime(async () => {
                    const { combat, first, next, start } = await combatAtTicks(7, 8);
                    const { combatant: third, actor } = await createCombatant("Third", combat);
                    await third.update({ initiative: 12 });
                    const effect = await createTimedEffect(actor, 6);
                    toggleDefeated(next.id);
                    await passesEventually(() => expect(next.isDefeated).to.be.true);

                    await combat.nextTurn(advance);
                    if (advance === 6) {
                        await expectElapsedSeconds(start, 2.5);
                        await combat.setInitiative(first.id, 10);
                    }
                    await expectElapsedSeconds(start, 1.5);
                    toggleDefeated(first.id);

                    await passesEventually(() => expectHighlighted(third));
                    await expectElapsedSeconds(start, 1.5);
                    await passesEventually(() => expect(effect.duration.remaining).to.equal(3));
                })
            );
        }

        for (const [from, tick] of [
            [8, 7],
            [8, 9],
            [8, 11],
            [7, 11],
        ]) {
            it(
                `restores the elapsed time after undoing a direct initiative edit from ${from} to ${tick}`,
                withWorldTime(async () => {
                    const { first, next, start } = await combatAfterReturn();

                    if (from !== 8) await next.update({ initiative: from });
                    await next.update({ initiative: tick });
                    await next.update({ initiative: from });
                    await expectElapsedSeconds(start, 0.5);
                    toggleDefeated(next.id);

                    await passesEventually(() => expectHighlighted(first));
                    await expectElapsedSeconds(start, 2.5);
                })
            );
        }

        it(
            "refunds the full paid interval after correcting a step during a free rewind",
            withWorldTime(async () => {
                const { combat, next, third, start } = await combatAfterFreeRewind();

                await combat.setInitiative(third.id, 21);
                await expectElapsedSeconds(start, 9.5);
                await combat.setInitiative(third.id, 20);
                await expectElapsedSeconds(start, 9);
                toggleDefeated(next.id);

                await passesEventually(() => expectHighlighted(next));
                await expectElapsedSeconds(start, 0.5);
            })
        );

        it(
            "preserves paid ticks when a direct initiative edit is undone before a recovery",
            withWorldTime(async () => {
                const { combat, next, third, start } = await combatAfterFreeRewind();

                await third.update({ initiative: 27 });
                expect(combat.currentTick).to.equal(25);
                await expectElapsedSeconds(start, 9);
                toggleDefeated(next.id);

                await passesEventually(() => expectHighlighted(next));
                await expectElapsedSeconds(start, 0.5);
            })
        );

        it(
            "does not charge paid ticks again when a defeat undoes a free rewind",
            withWorldTime(async () => {
                const { first, third, start } = await combatAfterFreeRewind();

                toggleDefeated(third.id);

                await passesEventually(() => expectHighlighted(first));
                await expectElapsedSeconds(start, 9);
            })
        );

        it(
            "refunds from the paid tick just once when another combatant returns during a free rewind",
            withWorldTime(async () => {
                const { next, third, start } = await combatAfterFreeRewind();

                toggleDefeated(next.id);
                await passesEventually(() => expectHighlighted(next));
                await expectElapsedSeconds(start, 0.5);
                toggleDefeated(next.id);

                await passesEventually(() => expectHighlighted(third));
                await expectElapsedSeconds(start, 6.5);
            })
        );

        for (const action of ["waiting", "clearing initiative", "adding a reinforcement"] as const) {
            it(
                `excludes the free step when combat resumes at a later tick after ${action}`,
                withWorldTime(async () => {
                    const { combat, first, next, third, actor, start } = await combatAfterPartialReturn();
                    toggleDefeated(first.id);
                    await passesEventually(() => expect(tickBar()).to.deep.equal([[third.id, 20]]));

                    if (action === "clearing initiative") await third.update({ initiative: null });
                    else await combat.setInitiative(third.id, CombatPauseType.wait);

                    if (action === "adding a reinforcement") await addToken(combat, actor, false, 24);
                    else if (action === "waiting") await combat.setInitiative(third.id, 24);
                    else await third.update({ initiative: 24 });
                    expect(combat.currentTick).to.equal(24);
                    await expectElapsedSeconds(start, 6.5);
                    toggleDefeated(next.id);

                    await passesEventually(() => expectHighlighted(next));
                    await expectElapsedSeconds(start, 0.5);
                })
            );
        }

        it(
            "restores the last acting tick after clearing all initiatives individually",
            withWorldTime(async () => {
                const { combat, first, next, start } = await combatAtTicks(7, 12);
                await first.update({ initiative: null });
                expect(combat.currentTick).to.equal(12);

                await next.update({ initiative: null });

                await expectElapsedSeconds(start, 0);
                expect(combat.currentTick).to.equal(12);
                expect(new SplittermondCombat(combat.toObject()).currentTick).to.equal(12);
                await combat.resetAll();
                expect(combat.stoppedTick).to.be.undefined;
            })
        );

        it(
            "keeps the recovered tick when reconstructing the combat after the last active combatant leaves",
            withWorldTime(async () => {
                const { combat, first, next, third, start } = await combatAfterPartialReturn();
                toggleDefeated(first.id);
                await passesEventually(() => expect(tickBar()).to.deep.equal([[third.id, 20]]));

                await combat.deleteEmbeddedDocuments("Combatant", [third.id]);

                await expectElapsedSeconds(start, 6.5);
                expect(combat.currentTick).to.equal(20);
                expect(new SplittermondCombat(combat.toObject()).currentTick).to.equal(20);
                toggleDefeated(next.id);
                await passesEventually(() => expectHighlighted(next));
                await expectElapsedSeconds(start, 0.5);
            })
        );

        it(
            "preserves the recovered tick when the encounter becomes empty until reset",
            withWorldTime(async () => {
                const { combat, first, next, start } = await combatAfterReturn();

                await combat.deleteEmbeddedDocuments("Combatant", [first.id]);
                await combat.deleteEmbeddedDocuments("Combatant", [next.id]);

                await expectElapsedSeconds(start, 0.5);
                expect(combat.currentTick).to.equal(8);
                expect(new SplittermondCombat(combat.toObject()).currentTick).to.equal(8);
                await passesEventually(() => {
                    expectTrackerTick(8);
                    expect(document.querySelector('#tick-bar-hud [data-tick="8"] .current-tick')).to.exist;
                });
                await combat.resetAll();
                expect(combat.stoppedTick).to.be.undefined;
            })
        );

        async function combatBeforeReroll() {
            const encounter = await combatPastDefeatedTurn();
            const { combat, next, start } = encounter;
            const { combatant: other } = await createCombatant("Other", combat);
            await combat.setInitiative(other.id, 24);
            toggleDefeated(next.id);
            await passesEventually(() => expectHighlighted(next));
            await expectElapsedSeconds(start, 0.5);
            return { ...encounter, other };
        }

        it(
            "keeps a reversible edit when a later combatant rerolls before the correction",
            withWorldTime(async () => {
                const { combat, first, next, other, start } = await combatBeforeReroll();
                await next.update({ initiative: 11 });

                await combat.rollInitiative(other.id, { formula: "1d1 + 3" });
                expect(other.initiative).to.equal(15);
                expect(combat.currentTick).to.equal(11);
                await next.update({ initiative: 8 });
                toggleDefeated(next.id);

                await passesEventually(() => expectHighlighted(first));
                await expectElapsedSeconds(start, 2.5);
            })
        );

        it(
            "keeps the paid endpoint when a later combatant rerolls before a step is undone",
            withWorldTime(async () => {
                const { combat, first, next, other, start } = await combatBeforeReroll();
                const { combatant: defeated } = await createCombatant("Defeated", combat);
                await defeated.update({ initiative: 20, defeated: true });
                await combat.addTicks(next.id, 5);

                await combat.rollInitiative(other.id, { formula: "1d1 + 3" });
                expect(other.initiative).to.equal(16);
                expect(combat.currentTick).to.equal(12);
                await combat.setInitiative(next.id, 8);
                toggleDefeated(next.id);

                await passesEventually(() => expectHighlighted(first));
                await expectElapsedSeconds(start, 2.5);
            })
        );

        it(
            "preserves the recovery adjustment when a reinforcement rolls a later initiative",
            withWorldTime(async () => {
                const { combat, next, start } = await combatPastDefeatedTurn();
                const { combatant, actor } = await createCombatant("Reinforcement", combat, { npc: true });
                // Even the highest roll of 1d6 leaves the reinforcement after tick 12.
                await actor.update({ "system.derivedAttributes.initiative.value": 20 });
                await combat.rollInitiative(combatant.id);
                expect(combatant.initiative).to.be.greaterThan(12);
                expect(combat.currentTick).to.equal(12);
                expect(foundryApi.time.worldTime - start).to.equal(2.5);

                toggleDefeated(next.id);
                await passesEventually(() => expectHighlighted(next));
                await expectElapsedSeconds(start, 0.5);
            })
        );

        it(
            "rewinds both counted intervals but skips the free jump between them",
            withWorldTime(async () => {
                const { combat, first, next, start } = await combatPastDefeatedTurn();
                const { combatant: third } = await createCombatant("Third", combat);
                await combat.setInitiative(third.id, 15);
                toggleDefeated(first.id);
                await passesEventually(() => expectHighlighted(third));
                await combat.nextTurn(3);
                expect(combat.currentTick).to.equal(18);
                expect(foundryApi.time.worldTime - start, "ticks 7–12 and 15–18").to.equal(4);

                toggleDefeated(next.id);
                await passesEventually(() => expectHighlighted(next));
                await expectElapsedSeconds(start, 0.5);
            })
        );

        it(
            "keeps flags out of a player's round update and rewinds a recovery during the GM's write",
            withWorldTime(async () => {
                const { combat, first, next, start } = await combatAtTicks(7, 8);
                toggleDefeated(next.id);
                await passesEventually(() => expect(tickBar()).to.deep.equal([[first.id, 7]]));

                const round = await advanceAsPlayer(combat, first.id, async () => {
                    toggleDefeated(next.id);
                    await passesEventually(() => expectHighlighted(next));
                });

                expect(round).to.deep.equal({ round: 12, turn: 0 });
                await passesEventually(() => expect(combat.recordedTicks).to.deep.equal([7, 12]));
                await passesEventually(() => expect(foundryApi.time.worldTime - start).to.equal(0.5));
            })
        );

        it(
            "keeps the player's actual endpoint when the round is clamped to one",
            withWorldTime(async () => {
                const { combat, first, next, start } = await combatAtTicks(-6, -4);
                await next.update({ defeated: true });

                const round = await advanceAsPlayer(combat, first.id);

                expect(round).to.deep.equal({ round: 1, turn: 0 });
                await passesEventually(() => expect(combat.recordedTicks).to.deep.equal([-6, -1]));
                await next.update({ defeated: false });
                await expectElapsedSeconds(start, 1);
            })
        );

        it(
            "never rewinds time skipped when the acting combatant was defeated",
            withWorldTime(async () => {
                const { combat, first, next, start } = await combatAtTicks(7, 8);
                toggleDefeated(first.id);
                await passesEventually(() => expectHighlighted(next));
                await combat.nextTurn(5);
                expect(foundryApi.time.worldTime - start).to.equal(2.5);

                toggleDefeated(first.id);

                await passesEventually(() => {
                    expectHighlighted(first);
                    expect(foundryApi.time.worldTime).to.equal(start);
                });
            })
        );

        it(
            "keeps the clock unchanged when a waiting combatant rejoins before recovery",
            withWorldTime(async () => {
                const combat = await createActiveCombat();
                const { combatant: first } = await createCombatant("First", combat);
                const { combatant: next } = await createCombatant("Next", combat);
                const { combatant: waiting } = await createCombatant("Waiting", combat);
                await combat.setInitiative(first.id, 7);
                await combat.setInitiative(next.id, 8);
                await combat.setInitiative(waiting.id, CombatPauseType.wait);
                await passesEventually(() => expectHighlighted(first));
                const start = foundryApi.time.worldTime;
                toggleDefeated(first.id);
                await passesEventually(() => expectHighlighted(next));

                rejoin(waiting.id);
                await passesEventually(() => expect(Math.round(waiting.initiative!)).to.equal(8));
                toggleDefeated(first.id);

                await passesEventually(() => expectHighlighted(first));
                await expectElapsedSeconds(start, 0);
            })
        );

        it(
            "only rewinds ticks recorded after resuming the clock",
            withWorldTime(async () => {
                const { combat, next: returning, start } = await combatAtTicks(7, 8);
                toggleDefeated(returning.id);
                await passesEventually(() => expect(returning.actor?.effects.size).to.equal(1));
                await pauseWorldTime.set(true);
                await combat.nextTurn(5);
                await pauseWorldTime.set(false);
                await combat.nextTurn(1);
                expect(foundryApi.time.worldTime - start).to.equal(0.5);

                toggleDefeated(returning.id);

                await passesEventually(() => {
                    expectHighlighted(returning);
                    expect(foundryApi.time.worldTime).to.equal(start);
                });
            })
        );
    });

    describe("Defeated status and effects", function () {
        this.timeout(combatTimeTimeout);

        it(
            "keeps the last active turn moving past a defeated combatant by more than 1000 ticks",
            withWorldTime(async () => {
                const { combat, first, next, start } = await combatAtTicks(7, 1006);
                await first.update({ defeated: true });
                await passesEventually(() => expectHighlighted(next));

                await combat.addTicks(next.id, 2);

                expect(combat.currentTick).to.equal(1008);
                await expectElapsedSeconds(start, 1);
                await passesEventually(() => {
                    expectHighlighted(next);
                    expect(tickBar()).to.deep.equal([[next.id, 1008]]);
                });
            })
        );

        it("applies a weapon's existing defeat effect but skips a suppressed unequip render", async () => {
            const { combat, first, next } = await combatAtTicks(7, 8, true);
            const [weapon] = await first.actor!.createEmbeddedDocuments("Item", [
                {
                    type: "weapon",
                    name: "Test weapon",
                    system: { equipped: true },
                    effects: [
                        { name: "Defeated", type: "modifier", transfer: true, statuses: [foundryApi.defeatedStatusId] },
                    ],
                },
            ]);
            await passesEventually(() => {
                expectHighlighted(next);
                expectTrackerTick(8);
                expect(tickBar()).to.deep.equal([[next.id, 8]]);
            });
            const render = sandbox.spy(TickBarHud.prototype, "render");

            await weapon.update({ "system.equipped": false }, { render: false });

            expect(combat.combatant).to.equal(first);
            expect(first.isDefeated).to.be.false;
            sinon.assert.notCalled(render);
        });

        async function timedDefeat(tokenless: boolean) {
            const encounter = await combatAtTicks(7, 8, tokenless);
            const [effect] = await encounter.first.actor!.createEmbeddedDocuments("ActiveEffect", [
                {
                    name: "Timed defeat",
                    type: "modifier",
                    statuses: [foundryApi.defeatedStatusId],
                    flags: { splittermond: { durationMode: "timed" } },
                    duration: { value: 1, units: "seconds" },
                },
            ]);
            await passesEventually(() => expectHighlighted(encounter.next));
            return { ...encounter, effect };
        }

        it(
            "never refunds ticks before a player's step when a timed defeat expires during that step",
            withWorldTime(async () => {
                const { combat, first, next, start } = await timedDefeat(false);
                await first.update({ initiative: 10 });
                await next.update({ initiative: 7 });
                const { combatant: earlier } = await createCombatant("Earlier", combat);
                await earlier.update({ initiative: 6, defeated: true });

                await advanceAsPlayer(combat, next.id);

                await passesEventually(() => expectHighlighted(first));
                await expectElapsedSeconds(start, 2.5);
                await earlier.update({ defeated: false });
                await passesEventually(() => expectHighlighted(earlier));
                await expectElapsedSeconds(start, 1);
                expect(combat.recordedTicks).to.deep.equal([7, 10]);
            })
        );

        for (const tokenless of [false, true]) {
            it(
                `follows timed defeat without changing the clock ${tokenless ? "without" : "with"} a scene token`,
                withWorldTime(async () => {
                    const { combat, first, next, start, effect } = await timedDefeat(tokenless);

                    await combat.addTicks(next.id, 5);

                    const expectRecovered = () => {
                        expect(first.isDefeated).to.be.false;
                        expect(combat.combatant).to.equal(first);
                        expectHighlighted(first);
                        expectTrackerTick(7);
                    };
                    await passesEventually(expectRecovered);
                    await expectElapsedSeconds(start, 2.5);
                    await foundryApi.time.set(start);
                    await passesEventually(() => {
                        expect(first.isDefeated).to.be.true;
                        expectHighlighted(next);
                        expectTrackerTick(13);
                    });
                    await expectElapsedSeconds(start, 0);
                    await foundryApi.time.set(start + 2.5);
                    await passesEventually(expectRecovered);
                    await expectElapsedSeconds(start, 2.5);
                    await first.actor!.deleteEmbeddedDocuments("ActiveEffect", [effect.id]);
                    await expectElapsedSeconds(start, 2.5);
                })
            );

            it(
                `does not charge a second defeat after expiry ${tokenless ? "without" : "with"} a scene token`,
                withWorldTime(async () => {
                    const { combat, first, next, actor, start } = await timedDefeat(tokenless);
                    const [other] = await actor.createEmbeddedDocuments("ActiveEffect", [
                        {
                            name: "Four seconds",
                            type: "modifier",
                            flags: { splittermond: { durationMode: "timed" } },
                            duration: { value: 4, units: "seconds" },
                        },
                    ]);
                    await combat.addTicks(next.id, 5);
                    await passesEventually(() => expectHighlighted(first));
                    await expectElapsedSeconds(start, 2.5);

                    toggleDefeated(first.id);

                    await passesEventually(() => expectHighlighted(next));
                    await expectElapsedSeconds(start, 2.5);
                    expect(actor.effects.get(other.id)?.duration.expired).to.be.false;
                    toggleDefeated(first.id);
                    await passesEventually(() => expectHighlighted(first));
                    await expectElapsedSeconds(start, 2.5);
                })
            );

            it(
                `follows edits to defeat duration ${tokenless ? "without" : "with"} a scene token`,
                withWorldTime(async () => {
                    const { combat, first, next, start, effect } = await timedDefeat(tokenless);
                    await foundryApi.time.set(start + 2);
                    await passesEventually(() => expectHighlighted(first));

                    await effect.update({ "duration.value": 6 });

                    await passesEventually(() => {
                        expect(first.isDefeated).to.be.true;
                        expect(combat.combatant).to.equal(next);
                        expectHighlighted(next);
                        expectTrackerTick(8);
                        expect(tickBar()).to.deep.equal([[next.id, 8]]);
                    });
                    await effect.update({ "duration.value": 1 });
                    await passesEventually(() => {
                        expectHighlighted(first);
                        expectTrackerTick(7);
                    });
                    await expectElapsedSeconds(start, 2);
                })
            );

            it(
                `updates turns and time when a weapon transfers defeat ${tokenless ? "without" : "with"} a scene token`,
                withWorldTime(async () => {
                    const { combat, first, next, start } = await combatAtTicks(7, 8, tokenless);
                    const expectNextTurn = () => {
                        expectHighlighted(next);
                        expectTrackerTick(13);
                    };
                    const [weapon] = await first.actor!.createEmbeddedDocuments("Item", [
                        { type: "weapon", name: "Test weapon", system: { equipped: true } },
                    ]);
                    const [effect] = await weapon.createEmbeddedDocuments("ActiveEffect", [
                        { name: "Defeated", type: "modifier", transfer: true, statuses: [foundryApi.defeatedStatusId] },
                    ]);
                    await passesEventually(() => {
                        expect(first.isDefeated).to.be.true;
                        expectHighlighted(next);
                        expectTrackerTick(8);
                        expect(trackerOrder()).to.deep.equal([next.id, first.id]);
                    });
                    await combat.nextTurn(5);
                    await expectElapsedSeconds(start, 2.5);

                    await effect.update({ disabled: true });

                    await passesEventually(() => {
                        expectHighlighted(first);
                        expectTrackerTick(7);
                        expect(trackerOrder()).to.deep.equal([first.id, next.id]);
                        expect(tickBar()).to.deep.equal([
                            [first.id, 7],
                            [next.id, 13],
                        ]);
                    });
                    await expectElapsedSeconds(start, 0);

                    await effect.update({ disabled: false });
                    await passesEventually(expectNextTurn);
                    await expectElapsedSeconds(start, 2.5);
                    await weapon.update({ "system.equipped": false });
                    await passesEventually(() => {
                        expect(first.isDefeated).to.be.false;
                        expectHighlighted(first);
                        expectTrackerTick(7);
                    });
                    await expectElapsedSeconds(start, 0);

                    await weapon.update({ "system.equipped": true });
                    await passesEventually(expectNextTurn);
                    await expectElapsedSeconds(start, 2.5);

                    await first.actor!.deleteEmbeddedDocuments("Item", [weapon.id]);
                    await passesEventually(() => {
                        expectHighlighted(first);
                        expectTrackerTick(7);
                    });
                    await expectElapsedSeconds(start, 0);
                })
            );
        }

        for (const change of [{ disabled: true }, { statuses: [] }]) {
            it(
                `restores the acting combatant when an existing effect changes ${Object.keys(change)[0]}`,
                withWorldTime(async () => {
                    const { combat, first, next: returning, actor, start } = await combatAtTicks(7, 8);
                    const [effect] = await actor.createEmbeddedDocuments("ActiveEffect", [
                        { name: "Defeated", statuses: [foundryApi.defeatedStatusId] },
                    ]);
                    await combat.nextTurn(5);
                    await passesEventually(() => expect(tickBar()).to.deep.equal([[first.id, 12]]));

                    await effect.update(change);

                    await passesEventually(() => {
                        expect(returning.isDefeated).to.be.false;
                        expect(combat.combatant).to.equal(returning);
                        expect(trackerOrder()).to.deep.equal([returning.id, first.id]);
                        expectHighlighted(returning);
                        expect(foundryApi.time.worldTime - start).to.equal(0.5);
                    });
                })
            );
        }

        async function combatPastFlagDefeat() {
            const encounter = await combatAtTicks(7, 8);
            await encounter.next.update({ defeated: true });
            await encounter.combat.nextTurn(5);
            await expectElapsedSeconds(encounter.start, 2.5);
            return encounter;
        }

        it(
            "clears a reversible edit covering the whole recorded interval on reset",
            withWorldTime(async () => {
                const { combat, next, start } = await combatPastFlagDefeat();
                await next.update({ initiative: 7, defeated: false });
                await expectElapsedSeconds(start, 0);
                await next.update({ initiative: 13 });
                await expectElapsedSeconds(start, 0);
                expect(combat.recordedTicks).to.be.null;
                expect(combat.tickRecord).to.exist;

                await combat.resetAll();

                await expectElapsedSeconds(start, 0);
                expect(combat.tickRecord).to.be.null;
            })
        );

        for (const [action, updates, seconds] of [
            ["only the defeated flag", [{ defeated: false }], 0.5],
            ["initiative and recovery together", [{ initiative: 9, defeated: false }], 1],
            ["initiative and recovery separately", [{ initiative: 9 }, { defeated: false }], 1],
        ] as const) {
            it(
                `corrects time without an actor effect when saving ${action}`,
                withWorldTime(async () => {
                    const { next, start } = await combatPastFlagDefeat();

                    for (const update of updates) await next.update(update);

                    await passesEventually(() => expectHighlighted(next));
                    await expectElapsedSeconds(start, seconds);
                })
            );
        }

        async function recoveredCombat() {
            const encounter = await combatPastFlagDefeat();
            await encounter.next.update({ defeated: false });
            await expectElapsedSeconds(encounter.start, 0.5);
            return encounter;
        }

        async function combatWithInterimTurn(edit: number, interim: number) {
            const encounter = await recoveredCombat();
            const { combatant: third } = await createCombatant("Third", encounter.combat);
            await third.update({ initiative: 20 });
            await encounter.next.update({ initiative: edit });
            await third.update({ initiative: interim });
            await passesEventually(() => expectHighlighted(third));
            return { ...encounter, third };
        }

        for (const [edit, interim, correction, seconds] of [
            [13, 7, 8, 2.5],
            [13, 9, 8, 2.5],
            [13, 7, 10, 1.5],
            [13, 9, 10, 1.5],
            [10, 7, 13, 0.5],
            [10, 9, 13, 0.5],
        ]) {
            it(
                correction === 8
                    ? `undoes an initiative edit while another combatant still leads on tick ${interim}`
                    : `corrects initiative from ${edit} to ${correction} while another combatant leads on tick ${interim}`,
                withWorldTime(async () => {
                    const { first, next, third, start } = await combatWithInterimTurn(edit, interim);

                    await next.update({ initiative: correction });
                    await third.update({ defeated: true });

                    await passesEventually(() => expectHighlighted(correction < 12 ? next : first));
                    await expectElapsedSeconds(start, 0.5);
                    await next.update({ defeated: true });
                    await passesEventually(() => expectHighlighted(first));
                    await expectElapsedSeconds(start, seconds);
                })
            );
        }

        it(
            "refunds the earlier ticks when another combatant recovers after a paused recovery",
            withWorldTime(async () => {
                const { combat, first, next, start } = await combatAtTicks(7, 8);
                const { combatant: third } = await createCombatant("Third", combat);
                await third.update({ initiative: 10 });
                await next.update({ defeated: true });
                await third.update({ defeated: true });
                await combat.addTicks(first.id, 5);
                await pauseWorldTime.set(true);
                await third.update({ defeated: false });
                await passesEventually(() => expectHighlighted(third));
                await expectElapsedSeconds(start, 2.5);

                await pauseWorldTime.set(false);
                await next.update({ defeated: false });

                await passesEventually(() => expectHighlighted(next));
                await expectElapsedSeconds(start, 1.5);
                await next.update({ defeated: true });
                await third.update({ defeated: true });
                await passesEventually(() => expectHighlighted(first));
                await expectElapsedSeconds(start, 2.5);
            })
        );

        async function combatAfterStepBelowPaidTick() {
            const encounter = await recoveredCombat();
            const { combat, next, start } = encounter;
            await next.update({ initiative: 6 });
            await combat.addTicks(next.id, 1);
            await expectElapsedSeconds(start, 1);
            return encounter;
        }

        for (const edit of [false, true]) {
            it(
                `counts the same ticks on defeat ${edit ? "after undoing a free edit" : "without a free edit"} below the paid tick`,
                withWorldTime(async () => {
                    const { first, next, start } = await combatAfterStepBelowPaidTick();
                    if (edit) {
                        await next.update({ initiative: 6 });
                        await next.update({ initiative: 7 });
                        await expectElapsedSeconds(start, 1);
                    }
                    toggleDefeated(next.id);

                    await passesEventually(() => expectHighlighted(first));
                    await expectElapsedSeconds(start, 3);
                })
            );
        }

        for (const save of ["together", "separately"]) {
            async function saveDefeat(combatant: FoundryCombatant, initiative: number) {
                if (save === "together") {
                    await combatant.update({ initiative, defeated: true });
                } else {
                    await combatant.update({ initiative });
                    await combatant.update({ defeated: true });
                }
            }

            for (const edit of [10, 13]) {
                it(
                    `restores the paid ticks after correcting ${edit} to 8 and saving defeat ${save} while paused on 9`,
                    withWorldTime(async () => {
                        const { first, next, third, start } = await combatWithInterimTurn(edit, 9);
                        await pauseWorldTime.set(true);

                        await saveDefeat(next, 8);

                        await expectElapsedSeconds(start, 0.5);
                        await pauseWorldTime.set(false);
                        await third.update({ defeated: true });
                        await passesEventually(() => expectHighlighted(first));
                        await expectElapsedSeconds(start, 2);
                    })
                );
            }

            for (const [edit, interim, paused] of [
                [10, 9, false],
                [10, 9, true],
                [13, 9, false],
                [13, 9, true],
                [10, 7, false],
                [13, 7, true],
            ] as const) {
                it(
                    `can undo the edit to tick ${edit} after saving another combatant's tick ${interim} and defeat ${save} ${paused ? "while paused" : "with the clock running"}`,
                    withWorldTime(async () => {
                        const { combat, first, next, start } = await recoveredCombat();
                        const { combatant: third } = await createCombatant("Third", combat);
                        await combat.setInitiative(third.id, 20);
                        await next.update({ initiative: edit });
                        await expectElapsedSeconds(start, 0.5);

                        if (paused) await pauseWorldTime.set(true);
                        await saveDefeat(edit === 10 ? first : third, interim);
                        if (paused) await pauseWorldTime.set(false);
                        await expectElapsedSeconds(start, 0.5);

                        await next.update({ initiative: 8 });
                        await next.update({ defeated: true });
                        await expectElapsedSeconds(start, 2.5);
                    })
                );
            }

            it(
                `keeps later intervals when saving an earlier tick and defeat ${save} while paused`,
                withWorldTime(async () => {
                    const { combat, first, next, start } = await combatAtTicks(7, 8);
                    const { combatant: third } = await createCombatant("Third", combat);
                    await third.update({ initiative: 9 });
                    await first.update({ defeated: true });
                    await combat.addTicks(next.id, 5);
                    await expectElapsedSeconds(start, 0.5);
                    await first.update({ defeated: false });
                    await expectElapsedSeconds(start, 0);
                    await pauseWorldTime.set(true);

                    await saveDefeat(next, 6);

                    await expectElapsedSeconds(start, 0);
                    await pauseWorldTime.set(false);
                    await first.update({ defeated: true });
                    await passesEventually(() => expectHighlighted(third));
                    await expectElapsedSeconds(start, 0.5);
                })
            );

            it(
                `refunds only paid ticks when undoing an edit and saving defeat ${save} while paused`,
                withWorldTime(async () => {
                    const { first, next, start } = await recoveredCombat();
                    await next.update({ initiative: 13 });
                    await passesEventually(() => expectHighlighted(first));
                    await expectElapsedSeconds(start, 0.5);
                    await pauseWorldTime.set(true);

                    await saveDefeat(next, 7);

                    await expectElapsedSeconds(start, 0.5);
                    await pauseWorldTime.set(false);
                    await next.update({ defeated: false });
                    await passesEventually(() => expectHighlighted(next));
                    await expectElapsedSeconds(start, 0);
                })
            );

            for (const [setup, initiative, elapsed] of [
                [recoveredCombat, 7, 0.5],
                [combatAfterStepBelowPaidTick, 6, 1],
            ] as const) {
                it(
                    `refunds the recorded ticks after saving tick ${initiative} and defeat ${save} while paused`,
                    withWorldTime(async () => {
                        const { first, next, start } = await setup();
                        await pauseWorldTime.set(true);

                        await saveDefeat(first, initiative);

                        await passesEventually(() => expectHighlighted(next));
                        await expectElapsedSeconds(start, elapsed);
                        await pauseWorldTime.set(false);
                        await first.update({ defeated: false });
                        await passesEventually(() => expectHighlighted(first));
                        await expectElapsedSeconds(start, 0);
                    })
                );
            }

            it(
                `keeps the paid tick when initiative and defeat are saved ${save} below it`,
                withWorldTime(async () => {
                    const { first, next, start } = await combatAfterStepBelowPaidTick();

                    await saveDefeat(first, 6);

                    await passesEventually(() => expectHighlighted(next));
                    await expectElapsedSeconds(start, 1);
                    await first.update({ defeated: false });
                    await passesEventually(() => expectHighlighted(first));
                    await expectElapsedSeconds(start, 0);
                })
            );

            it(
                `undoes an edit past the next turn when correction and defeat are saved ${save}`,
                withWorldTime(async () => {
                    const { combat, first, next, start } = await recoveredCombat();
                    await next.update({ initiative: 13 });
                    await passesEventually(() => expectHighlighted(first));
                    await expectElapsedSeconds(start, 0.5);

                    await saveDefeat(next, 8);

                    await expectElapsedSeconds(start, 2.5);
                    expect(combat.tickRecord).to.deep.equal([7, 12]);
                    await passesEventually(() => expectHighlighted(first));
                })
            );

            for (const [from, initiative, seconds] of [
                [8, 7, 2.5],
                [8, 9, 2],
                [11, 8, 2.5],
            ]) {
                it(
                    `accounts for defeat and a change from tick ${from} to ${initiative} saved ${save}`,
                    withWorldTime(async () => {
                        const { combat, first, next, start } = await recoveredCombat();
                        if (from !== 8) await next.update({ initiative: from });
                        await expectElapsedSeconds(start, 0.5);
                        const writes = sandbox.spy(combat, "update");

                        await saveDefeat(next, initiative);

                        await passesEventually(() => expectHighlighted(first));
                        await expectElapsedSeconds(start, seconds);
                        if (save === "together") {
                            const flags = writes
                                .getCalls()
                                .filter(({ args }) => "flags.splittermond.recordedTicks" in args[0]);
                            expect(flags, "at most one write for the combined edit").to.have.lengthOf.at.most(1);
                        }
                    })
                );

                it(
                    `keeps the stopped tick when defeat and a change from ${from} to ${initiative} are saved ${save}`,
                    withWorldTime(async () => {
                        const { combat, first, next, start } = await recoveredCombat();
                        await first.update({ defeated: true });
                        if (from !== 8) await next.update({ initiative: from });
                        await expectElapsedSeconds(start, 0.5);

                        await saveDefeat(next, initiative);

                        await expectElapsedSeconds(start, 0.5);
                        expect(combat.currentTick).to.equal(initiative);
                        expect(new SplittermondCombat(combat.toObject()).currentTick).to.equal(initiative);
                        await passesEventually(() => expectTrackerTick(initiative));
                        await first.update({ defeated: false });
                        await passesEventually(() => expectHighlighted(first));
                        await expectElapsedSeconds(start, seconds);
                    })
                );
            }
        }

        it(
            "restores a negative tick after the clock reached zero",
            withWorldTime(async () => {
                const { combat, next: returning, start } = await combatAtTicks(-6, -5);
                toggleDefeated(returning.id);
                await passesEventually(() => expect(returning.actor?.effects.size).to.equal(1));
                await combat.nextTurn(6);
                expect(combat.currentTick).to.equal(0);
                expect(foundryApi.time.worldTime - start).to.equal(3);

                toggleDefeated(returning.id);

                await passesEventually(() => {
                    expectHighlighted(returning);
                    expect(combat.currentTick).to.equal(-5);
                    expect(combat.round).to.equal(1);
                    expect(foundryApi.time.worldTime - start).to.equal(0.5);
                });
            })
        );

        it(
            "does not rewind ticks skipped while world time was paused",
            withWorldTime(async () => {
                const { combat, next: returning, start } = await combatAtTicks(7, 8);
                toggleDefeated(returning.id);
                await passesEventually(() => expect(returning.actor?.effects.size).to.equal(1));
                await pauseWorldTime.set(true);
                await combat.nextTurn(5);
                await pauseWorldTime.set(false);

                toggleDefeated(returning.id);
                await passesEventually(() => expectHighlighted(returning));
                await combat.nextTurn(1);

                expect(combat.currentTick).to.equal(9);
                expect(foundryApi.time.worldTime - start).to.equal(0.5);
            })
        );

        it(
            "displays the restored earlier tick without rolling back the stored round",
            withWorldTime(async () => {
                const { combat, first, next: returning, actor, start } = await combatPastDefeatedTurn();
                await passesEventually(() => expectTrackerTick(12));

                toggleDefeated(returning.id);
                await passesEventually(() => {
                    expect(actor.effects.size).to.equal(0);
                    expect(combat.currentTick).to.equal(8);
                    expect(combat.round).to.equal(12);
                    expect(tickBar()).to.deep.equal([
                        [returning.id, 8],
                        [first.id, 12],
                    ]);
                    expectTrackerTick(8);
                });
                await expectElapsedSeconds(start, 0.5);
            })
        );

        it("restores a tokenless combatant on a shared tick even when its position does not change", async () => {
            const combat = await createActiveCombat();
            const { combatant: first } = await createCombatant("First", combat);
            await first.update({ initiative: 7 });
            const { actor, combatant: participant } = await createTokenlessCombatant(combat);
            await actor.update({ "system.attributes.intuition.initial": 1 });
            await participant.update({ initiative: 7 });
            const sharedTick = [
                [first.id, 7],
                [participant.id, 7],
            ];
            await passesEventually(() => expect(tickBar(), "initial tick").to.deep.equal(sharedTick));
            toggleDefeated(participant.id);
            await passesEventually(() => {
                expect(actor.effects.size).to.equal(1);
                expect(document.querySelector("#combat .combatant.defeated")).to.exist;
                expect(tickBar()).to.deep.equal([[first.id, 7]]);
            });

            toggleDefeated(participant.id);
            await passesEventually(() => {
                expect(actor.effects.size).to.equal(0);
                expect(document.querySelector("#combat .combatant.defeated")).not.to.exist;
                expect(tickBar(), "restored tick").to.deep.equal(sharedTick);
            });
        });
    });

    describe("Timed ActiveEffect combat lifecycle", () => {
        it(
            "expires a duration-2 effect once all combatants have advanced past its duration",
            withWorldTime(async () => {
                const combat = await createActiveCombat();
                const { combatant, actor } = await createCombatant("ExpiryTester", combat);
                await combat.setInitiative(combatant.id, 10);
                const startTick = combat.currentTick ?? 0;

                const effect = await createTimedEffect(actor, 2);

                expect(effect.start!.round, "start tick set to combat current tick on creation").to.equal(startTick);

                await combat.setInitiative(combatant.id, startTick + 3);
                await expectStatusMessages(actor, 1);

                await passesEventually(
                    () =>
                        expect(
                            actor.effects.get(effect.id)?.duration.expired,
                            "effect expired after advancing past its duration"
                        ).to.be.true
                );
            })
        ).timeout(5000);

        it("sets start tick from the combat's current tick when created mid-combat", async () => {
            const combat = await createActiveCombat();
            const { combatant: c1 } = await createCombatant("LowTick", combat);
            const { combatant: c2, actor } = await createCombatant("HighTick", combat);
            // setInitiative calls nextRound() internally on started combats (re-running setupTurns,
            // which sorts ascending), so currentTick reflects the lowest initiative after each call.
            await combat.setInitiative(c1.id, 2);
            await combat.setInitiative(c2.id, 4);
            expect(combat.currentTick, "precondition: current tick is the lowest initiative").to.equal(2);

            const effect = await createTimedEffect(actor, 3);

            expect(effect.start!.round, "start tick set to combat current tick (2)").to.equal(2);
        }).timeout(5000);

        it("does not start an existing timed effect's duration when its actor is drawn into a newly-started combat (core behavior)", async () => {
            // Leave other scenes' combats intact while creating an effect outside combat.
            ui.combat.viewed = null;
            const actor = await actorCreator.createCharacter({
                type: "character",
                name: "PreloadedEffect",
                system: {},
            });
            actors.push(actor);
            const effect = await createTimedEffect(actor, 2);
            expect(effect.start?.round, "precondition: clock not started outside combat").to.not.be.ok;

            // Now draw the actor into a freshly-started combat.
            const combat = await createActiveCombat();
            const createdTokens = await scene.createEmbeddedDocuments("Token", [
                {
                    type: "base",
                    actorId: actor.id,
                    x: scene._viewPosition.x,
                    y: scene._viewPosition.y,
                },
            ]);
            tokens.push(...(createdTokens as TokenDocument[]));
            const combatants = await combat.createEmbeddedDocuments("Combatant", [
                {
                    type: "base",
                    actorId: actor.id,
                    sceneId: scene.id,
                    tokenId: null,
                    defeated: false,
                    group: null,
                },
            ]);
            const combatant = combatants[0]! as Combatant;
            await combat.rollInitiative(combatant.id);
            await combat.nextRound();

            expect(effect.start?.round, "core does not start a pre-existing effect's clock on combat start").to.not.be
                .ok;
        });

        it("does NOT expire a timed effect before its duration elapses (negative spec)", async () => {
            const combat = await createActiveCombat();
            const { combatant, actor } = await createCombatant("NegativeSpec", combat);
            await combat.setInitiative(combatant.id, 10);
            const startTick = combat.currentTick ?? 0;

            const effect = await createTimedEffect(actor, 5);

            // Advance only 2 ticks of a duration-5 effect. setInitiative fires the
            // round-advance hook internally; no separate nextRound() call needed.
            await combat.setInitiative(combatant.id, startTick + 2);

            // Negative spec — complements the expiry test. A future implementer cannot
            expect(actor.effects.has(effect.id), "effect survives a sub-duration advance").to.be.true;
        });
    });
}
