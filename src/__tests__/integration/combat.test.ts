import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import SplittermondCombat from "module/combat/combat";
import type SplittermondActor from "module/actor/actor";
import type { SplittermondActiveEffect } from "module/activeEffect/SplittermondActiveEffect";
import sinon, { type SinonSandbox } from "sinon";
import type { FoundryCombatant, FoundryScene } from "module/api/foundryTypes";
import { foundryApi } from "module/api/foundryApi";
import { FoundryDialog, type FoundryDialogType } from "module/api/Application";
import SplittermondCombatTracker from "module/apps/sidebar/combat-tracker";
import { deleteActorMessages, deleteTestCombats, useScene, withActor } from "./fixtures";
import { actorCreator } from "module/data/EntityCreator";
import { expect } from "chai";
import { passesEventually } from "../util";
import { cleanupInOrder, closeSheets } from "./cleanup";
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

    async function createCombatant(name: string, combat: SplittermondCombat) {
        const actor = await actorCreator.createCharacter({ type: "character", name, system: {} });
        actors.push(actor);
        const tokenDocument = (
            await scene.createEmbeddedDocuments("Token", [
                {
                    type: "base",
                    actorId: actor.id,
                    x: scene._viewPosition.x,
                    y: scene._viewPosition.y,
                },
            ])
        )[0] as TokenDocument;
        console.debug("Token created");
        tokens.push(tokenDocument);
        const combatants = await combat.createEmbeddedDocuments("Combatant", [
            {
                type: "base",
                actorId: actor.id,
                sceneId: scene.id,
                tokenId: tokenDocument.id,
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

    describe("Tick addition", () => {
        async function withTickDialog(
            open: () => Promise<unknown>,
            respond: (dialog: FoundryDialogType, input: HTMLInputElement) => void | Promise<void>
        ) {
            const render = sandbox.spy(FoundryDialog.prototype, "render");
            const booking = open();
            let dialog: FoundryDialogType | undefined;
            try {
                await passesEventually(() => sinon.assert.called(render));
                dialog = await render.firstCall.returnValue;
                const input = dialog.element.querySelector<HTMLInputElement>('input[name="timeInput"]');
                expect(input, "tick input").to.exist;
                await respond(dialog, input!);
                await passesEventually(() => expect(dialog?.rendered, "tick dialog closed").to.be.false);
            } finally {
                render.restore();
                await cleanupInOrder(
                    async () => {
                        if (dialog?.rendered) await closeSheets(dialog);
                    },
                    () => booking
                );
            }
        }

        function confirmTicks(dialog: FoundryDialogType) {
            const ok = dialog.element.querySelector<HTMLButtonElement>('button[data-action="ok"]');
            expect(ok, "tick confirmation button").to.exist;
            ok!.click();
        }

        it("keeps tied combatants in order after a negative tracker entry and books a corrected entry once", async () => {
            const combat = await createActiveCombat();
            const { combatant: bero } = await createCombatant("Bero", combat);
            const { combatant: ayla } = await createCombatant("Ayla", combat);
            await combat.setInitiative(bero.id, 12);
            await combat.setInitiative(ayla.id, 12);
            expect(combat.combatant).to.equal(bero);
            expect(ayla.initiative).to.equal(12.01);
            const advance = sandbox.spy(SplittermondCombatTracker.prototype, "_onAddTicks");
            const setInitiative = sandbox.spy(combat, "setInitiative");
            const warn = sandbox.spy(foundryApi, "warnUser");
            const selector = `[data-combatant-id="${bero.id}"] [data-action="addTicks"]`;
            await passesEventually(() => expect(document.querySelector(selector), "Bero's advance button").to.exist);
            const open = () => {
                document.querySelector<HTMLButtonElement>(selector)!.click();
                return advance.lastCall.returnValue;
            };

            await withTickDialog(open, (dialog, input) => {
                expect(input.valueAsNumber).to.equal(3);
                input.value = "-4";
                confirmTicks(dialog);
            });

            sinon.assert.calledOnceWithExactly(warn, "splittermond.applications.addTickDialogue.noNegativeNumbers");
            sinon.assert.notCalled(setInitiative);
            expect([bero.initiative, ayla.initiative]).to.deep.equal([12, 12.01]);
            expect(combat.combatant).to.equal(bero);

            await withTickDialog(open, (dialog, input) => {
                input.value = "5";
                confirmTicks(dialog);
            });
            sinon.assert.calledOnceWithExactly(setInitiative, bero.id, 17);
            expect(bero.initiative).to.equal(17);
            expect(combat.combatant).to.equal(ayla);
        });

        it("rejects an empty next-turn entry without advancing the combatant", async () => {
            const combat = await createActiveCombat();
            const { combatant } = await createCombatant("Bero", combat);
            await combat.setInitiative(combatant.id, 12);
            const report = sandbox.spy(foundryApi, "reportError");
            const setInitiative = sandbox.spy(combat, "setInitiative");

            await withTickDialog(
                () => combat.nextTurn(),
                (dialog, input) => {
                    input.value = "";
                    confirmTicks(dialog);
                }
            );

            sinon.assert.calledOnceWithExactly(report, "splittermond.applications.addTickDialogue.invalidNumber");
            sinon.assert.notCalled(setInitiative);
            expect(combatant.initiative).to.equal(12);
        });

        it("books the unchanged next-turn suggestion once", async () => {
            const combat = await createActiveCombat();
            const { combatant } = await createCombatant("Bero", combat);
            await combat.setInitiative(combatant.id, 12);
            const setInitiative = sandbox.spy(combat, "setInitiative");

            await withTickDialog(() => combat.nextTurn(), confirmTicks);

            sinon.assert.calledOnceWithExactly(setInitiative, combatant.id, 15);
            expect(combatant.initiative).to.equal(15);
        });

        it("preserves fractional initiative when the actor's dialog is cancelled", async () => {
            const combat = await createActiveCombat();
            const { combatant, token } = await createCombatant("Bero", combat);
            await combatant.update({ initiative: 12.01 });
            const setInitiative = sandbox.spy(combat, "setInitiative");

            await withTickDialog(
                () => (token.actor as SplittermondActor).addTicks(25),
                async (dialog, input) => {
                    expect(input.valueAsNumber).to.equal(25);
                    await dialog.close();
                }
            );

            sinon.assert.notCalled(setInitiative);
            expect(combatant.initiative).to.equal(12.01);
        });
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

    describe("Timed ActiveEffect combat lifecycle", () => {
        it("expires a duration-2 effect once all combatants have advanced past its duration", async () => {
            const combat = await createActiveCombat();
            const { combatant, actor } = await createCombatant("ExpiryTester", combat);
            await combat.setInitiative(combatant.id, 10);
            const startTick = combat.currentTick ?? 0;

            const effect = await createTimedEffect(actor, 2);

            // Pins the intended start-tick assignment: a timed effect created mid-combat
            // should record the combat's current tick as its start.round.
            expect(effect.start!.round, "start tick set to combat current tick on creation").to.equal(startTick);

            // SplittermondCombat.setInitiative calls nextRound() internally when started,
            // which fires the combatRound hook the future expiry hook is expected to listen on.
            // No separate nextRound() call needed.
            await combat.setInitiative(combatant.id, startTick + 3);

            //setting start happens in a fire and forget hook spawned by "update"
            await passesEventually(
                () =>
                    expect(
                        actor.effects.get(effect.id)?.duration.expired,
                        "effect expired after advancing past its duration"
                    ).to.be.true
            );
        });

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
        });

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
