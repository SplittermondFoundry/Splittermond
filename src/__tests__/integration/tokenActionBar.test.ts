import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { Modifier } from "module/activeEffect";
import { isGenerated } from "module/activeEffect/effectBuilder";
import type SplittermondActor from "module/actor/actor";
import SplittermondCharacterSheet from "module/actor/sheets/character-sheet";
import type { FoundryActiveEffect } from "module/api/ActiveEffect";
import { foundryApi } from "module/api/foundryApi";
import type { FoundryScene } from "module/api/foundryTypes";
import type TokenActionBar from "module/apps/token-action-bar/token-action-bar";
import type SplittermondItem from "module/item/item";
import { of } from "module/modifiers/expressions/scalar";
import sinon from "sinon";
import { passesEventually } from "../util";
import { closeSheetsAfterTest } from "./cleanup";
import {
    createActorPackFixture,
    createItemFixture,
    createTokenFixture,
    useScene,
    withActiveEffect,
    withActor,
} from "./fixtures";

export function tokenActionBarTests(context: QuenchBatchContext, bar: TokenActionBar) {
    const { describe, it, expect, afterEach } = context;
    describe("Selected token", () => {
        let scene: FoundryScene;
        useScene(context, (created) => (scene = created));
        const sandbox = sinon.createSandbox();
        afterEach(async () => {
            sandbox.restore();
            await passesEventually(() => expect(bar.currentActor, "Deleted token released").to.be.null);
        });

        function defenseBonus(amount: number, path = "defense") {
            const name = `${path} bonus`;
            return {
                name,
                type: "modifier",
                system: { modifiers: [Modifier.init(path, of(amount), { name, type: "innate" })] },
            };
        }

        function timedDefenseBonus() {
            return {
                ...defenseBonus(3),
                duration: { value: 1, units: "minutes" },
                flags: { splittermond: { durationMode: "timed" } },
            };
        }

        function expectDefense(value: number, path = "defense") {
            return passesEventually(() => {
                const defense = bar.element.querySelector(`[data-defense-type="${path}"] .value`);
                expect(defense?.textContent, `Displayed ${path}`).to.equal(String(value));
            });
        }

        async function select(token: TokenDocument, defense: number) {
            token.object.control();
            await passesEventually(() => expect(bar.currentActor, "Selected actor").to.equal(token.actor));
            await expectDefense(defense);
        }

        function onCompendiumAssignment(actor: SplittermondActor, beforeCreate: () => boolean | void) {
            let called = false;
            const hook = foundryApi.hooks.on("preCreateActiveEffect", (effect: FoundryActiveEffect) => {
                if (effect.actor !== actor || effect.type !== "modifier" || !effect.getFlag("core", "sourceId")) return;
                called = true;
                return beforeCreate();
            });
            return {
                wait: () => passesEventually(() => expect(called, "Compendium effect creation attempted").to.be.true),
                [Symbol.dispose]() {
                    foundryApi.hooks.off("preCreateActiveEffect", hook);
                },
            };
        }

        async function expectNoIntermediateUpdate(
            actor: SplittermondActor,
            update: sinon.SinonSpy,
            action: () => Promise<unknown>
        ) {
            let intermediateUpdates: number | undefined;
            using _hook = onCompendiumAssignment(actor, () => {
                intermediateUpdates = update.callCount;
            });
            await action();
            expect(intermediateUpdates, "Before assigning the effect").to.equal(0);
        }

        function expectSourceBonus(item: SplittermondItem) {
            return passesEventually(() => expect(item.effects.find(isGenerated), "Source bonus").to.exist);
        }

        function expectRebuiltBonus(actor: SplittermondActor, itemName: string) {
            return passesEventually(() => {
                const copy = actor.items.find((item) => item.name === itemName);
                expect(copy?.effects.find(isGenerated)?.origin, "Rebuilt bonus").to.exist.and.equal(copy?.uuid);
            });
        }

        it(
            "refreshes once for simultaneous bonuses and shows the remaining bonus after deletion",
            withActor(async (actor) => {
                await using linked = await createTokenFixture(actor, scene, true);
                await select(linked.token, 16);
                const render = sandbox.spy(bar, "render");

                const guard = { ...defenseBonus(1), name: "Guard" };
                await actor.createEmbeddedDocuments("ActiveEffect", [
                    guard,
                    defenseBonus(2),
                    defenseBonus(2, "bodyresist"),
                    defenseBonus(1, "mindresist"),
                ]);

                await expectDefense(19);
                await expectDefense(18, "bodyresist");
                await expectDefense(17, "mindresist");
                expect(render.callCount).to.equal(1);
                const bonus = actor.effects.find((effect) => effect.name === guard.name);
                if (!bonus) throw new Error("Missing Guard bonus");
                await actor.deleteEmbeddedDocuments("ActiveEffect", [bonus.id]);
                await expectDefense(18);
            })
        );

        it(
            "refreshes once per item bonus change with and without rebuilding the generated effect",
            withActor(async (actor) => {
                await using linked = await createTokenFixture(actor, scene, true);
                await select(linked.token, 16);
                const update = sandbox.spy(bar, "update");

                const [item] = await actor.createEmbeddedDocuments("Item", [
                    { type: "strength", name: "Guard", system: { modifier: "defense +1" } },
                ]);

                const bonus = () => item.effects.find(isGenerated);
                await passesEventually(() => expect(bonus(), "Generated bonus").to.exist);
                await expectDefense(17);
                expect(update.callCount, "Item and generated effect").to.equal(1);

                const original = bonus();
                update.resetHistory();
                await item.update({ "system.modifier": "defense +2" });
                await passesEventually(() => expect(bonus(), "Replacement bonus").to.exist.and.not.equal(original));
                await expectDefense(18);
                expect(update.callCount, "Replacing the bonus").to.equal(1);

                update.resetHistory();
                await item.update({ "system.quantity": 2 });
                await expectDefense(20);
                expect(update.callCount, "Changing the multiplier").to.equal(1);

                update.resetHistory();
                await item.update({ "system.modifier": "" });
                await expectDefense(16);
                expect(update.callCount, "Clearing the bonus").to.equal(1);
            })
        );

        it(
            "refreshes once when a strength gains, replaces or loses its assigned compendium effect",
            withActor(async (actor) => {
                await actor.update({ "system.health.consumed.value": 16 });
                await using linked = await createTokenFixture(actor, scene, true);
                await select(linked.token, 16);
                const update = sandbox.spy(bar, "update");
                const expectWounds = (modifier: number) =>
                    passesEventually(() => {
                        expect(actor.woundMalusMod.calculateSync()).to.equal(modifier);
                        const skill = bar.element.querySelector('[data-skill="acrobatics"] div');
                        expect(skill?.textContent).to.equal(actor.skills.acrobatics.value.display);
                    });

                const [strength] = await actor.createEmbeddedDocuments("Item", [
                    { type: "strength", name: "Schmerzresistenz" },
                ]);
                await expectWounds(-1);
                expect(update.callCount, "Assigning the effect").to.equal(1);

                update.resetHistory();
                await expectNoIntermediateUpdate(actor, update, async () => {
                    await strength.update({ name: "Schmerzimmunität" });
                    await expectWounds(-100);
                });
                expect(update.callCount, "Replacing the effect").to.equal(1);

                update.resetHistory();
                await strength.update({ name: "Guard" });
                await expectWounds(0);
                expect(update.callCount, "Removing the effect").to.equal(1);
            })
        );

        it(
            "shows the final bonus once when a renamed strength also rebuilds its modifier",
            withActor(async (actor) => {
                await actor.update({ "system.health.consumed.value": 16 });
                const [strength] = await actor.createEmbeddedDocuments("Item", [
                    { type: "strength", name: "Schmerzresistenz", system: { modifier: "defense +1" } },
                ]);
                await passesEventually(() => expect(actor.woundMalusMod.calculateSync()).to.equal(-1));
                await using linked = await createTokenFixture(actor, scene, true);
                await select(linked.token, 17);
                const update = sandbox.spy(bar, "update");

                const original = strength.effects.find(isGenerated)?.id;
                expect(original, "Initial bonus").to.exist;
                await strength.update({ name: "Schmerzimmunität", "system.modifier": "defense +2" });

                await passesEventually(() =>
                    expect(strength.effects.find(isGenerated)?.id, "Rebuilt bonus").to.exist.and.not.equal(original)
                );

                await expectDefense(18);
                expect(actor.woundMalusMod.calculateSync()).to.equal(-100);
                expect(bar.element.querySelector('[data-skill="acrobatics"] div')?.textContent).to.equal(
                    actor.skills.acrobatics.value.display
                );
                expect(update.callCount, "Assigned and generated bonuses").to.equal(1);
            })
        );

        it(
            "shows the effective strength bonus when compendium assignment is canceled on creation",
            withActor(async (actor) => {
                await using linked = await createTokenFixture(actor, scene, true);
                await select(linked.token, 16);
                const update = sandbox.spy(bar, "update");
                using veto = onCompendiumAssignment(actor, () => false);

                await actor.createEmbeddedDocuments("Item", [
                    { type: "strength", name: "Schmerzresistenz", system: { modifier: "defense +2" } },
                ]);

                await veto.wait();
                expect(actor.woundMalusMod.calculateSync()).to.equal(0);
                expect(actor.derivedValues.defense.value.display).to.equal("18");
                await expectDefense(18);
                expect(update.callCount).to.equal(1);
            })
        );

        it(
            "shows the effective strength bonus when compendium assignment is canceled on rename",
            withActor(async (actor) => {
                const [strength] = await actor.createEmbeddedDocuments("Item", [
                    { type: "strength", name: "Schmerzresistenz", system: { modifier: "defense +1" } },
                ]);
                await passesEventually(() => expect(actor.woundMalusMod.calculateSync()).to.equal(-1));
                await using linked = await createTokenFixture(actor, scene, true);
                await select(linked.token, 17);
                const update = sandbox.spy(bar, "update");
                using veto = onCompendiumAssignment(actor, () => false);

                await strength.update({ name: "Schmerzimmunität", "system.quantity": 2 });

                await veto.wait();
                expect(actor.woundMalusMod.calculateSync()).to.equal(0);
                expect(actor.derivedValues.defense.value.display).to.equal("18");
                await expectDefense(18);
                expect(update.callCount).to.equal(1);
            })
        );

        it(
            "refreshes once when dropping armor with a generated bonus",
            withActor(async (actor) => {
                await using source = await createItemFixture({
                    type: "armor",
                    name: "Mail",
                    system: { equipped: true, defenseBonus: 2 },
                });
                await expectSourceBonus(source.item);
                const sheet = new SplittermondCharacterSheet({ document: actor });
                await using _sheet = closeSheetsAfterTest(sheet);
                await sheet.render({ force: true });
                await using linked = await createTokenFixture(actor, scene, true);
                await select(linked.token, 16);
                const update = sandbox.spy(bar, "update");

                await sheet._onDropDocument(new DragEvent("drop"), source.item);

                await expectRebuiltBonus(actor, source.item.name);
                await expectDefense(18);
                expect(update.callCount, "Item drop and effect replacement").to.equal(1);
            })
        );

        it(
            "refreshes once when dropping a strength missing its compendium effect",
            withActor(async (actor) => {
                await using source = await createItemFixture({
                    type: "strength",
                    name: "Schmerzresistenz",
                    system: { modifier: "defense +1" },
                });
                await expectSourceBonus(source.item);
                const assigned = () => source.item.effects.find((effect) => effect.type === "modifier");
                await passesEventually(() => expect(assigned(), "Source compendium effect").to.exist);
                await source.item.deleteEmbeddedDocuments("ActiveEffect", [assigned()!.id]);
                const sheet = new SplittermondCharacterSheet({ document: actor });
                await using _sheet = closeSheetsAfterTest(sheet);
                await sheet.render({ force: true });
                await using linked = await createTokenFixture(actor, scene, true);
                await select(linked.token, 16);
                const update = sandbox.spy(bar, "update");

                await sheet._onDropDocument(new DragEvent("drop"), source.item);

                await expectRebuiltBonus(actor, source.item.name);
                await passesEventually(() => expect(actor.woundMalusMod.calculateSync()).to.equal(-1));
                await expectDefense(17);
                expect(update.callCount, "Item drop and effect replacement").to.equal(1);
            })
        );

        it(
            "skips unrelated inventory changes and refreshes a weapon toggle without a defense change",
            withActor(async (actor) => {
                const [weapon] = await actor.createEmbeddedDocuments("Item", [
                    {
                        type: "weapon",
                        name: "Sword",
                        system: { equipped: false, skill: "blades", attribute1: "agility", attribute2: "strength" },
                    },
                ]);
                await using linked = await createTokenFixture(actor, scene, true);
                await select(linked.token, 16);
                const toggle = () => bar.element.querySelector(`.toggle-equipped[data-item-id="${weapon.id}"]`);
                expect(toggle()?.classList.contains("equipped")).to.be.false;
                const update = sandbox.spy(bar, "update");

                await actor.createEmbeddedDocuments("Item", [{ type: "equipment", name: "Rope" }]);
                expect(update.callCount, "Unchanged bar").to.equal(0);
                await weapon.update({ "system.equipped": true });

                await passesEventually(() => expect(toggle()?.classList.contains("equipped")).to.be.true);
                await expectDefense(16);
                expect(update.callCount).to.equal(1);

                update.resetHistory();
                await weapon.update({ "system.damageType": "fire" });
                await weapon.update({ "system.costType": "E" });
                expect(update.callCount, "Unchanged attack display").to.equal(0);
            })
        );

        it(
            "ignores a bonus to a trained magic school without spells",
            withActor(async (actor) => {
                await actor.update({ "system.skills.deathmagic.points": 3 });
                await using linked = await createTokenFixture(actor, scene, true);
                await select(linked.token, 16);
                const update = sandbox.spy(bar, "update");
                const initial = actor.skills.deathmagic.value.display;

                await actor.createEmbeddedDocuments("Item", [
                    { type: "strength", name: "Affinity", system: { modifier: "deathmagic +1" } },
                ]);

                await expectRebuiltBonus(actor, "Affinity");
                expect(actor.skills.deathmagic.value.display).not.to.equal(initial);
                expect(update.callCount, "No spell header to update").to.equal(0);
            })
        );

        it(
            "updates the spell header when an item changes the school bonus",
            withActor(async (actor) => {
                await actor.createEmbeddedDocuments("Item", [
                    { type: "spell", name: "Spell", system: { skill: "deathmagic", level: 1 } },
                ]);
                await using linked = await createTokenFixture(actor, scene, true);
                await select(linked.token, 16);
                const header = () => bar.element.querySelector(".spell-header h3")?.textContent;
                const initial = header();
                expect(initial).to.contain(`(${actor.skills.deathmagic.value.display})`);

                await actor.createEmbeddedDocuments("Item", [
                    { type: "strength", name: "Affinity", system: { modifier: "deathmagic +1" } },
                ]);

                await passesEventually(() => {
                    expect(header()).not.to.equal(initial);
                    expect(header()).to.contain(`(${actor.skills.deathmagic.value.display})`);
                });
            })
        );

        it(
            "does not recalculate spell costs for unrelated inventory changes but shows cost reductions",
            withActor(async (actor) => {
                await actor.createEmbeddedDocuments("Item", [
                    { type: "spell", name: "Spell", system: { skill: "deathmagic", level: 1, costs: "4V2" } },
                ]);
                await using linked = await createTokenFixture(actor, scene, true);
                await select(linked.token, 16);
                const costs = () => bar.element.querySelector(".prepare-spell .costs")?.textContent?.trim();
                expect(costs()).to.match(/^4V2 /);
                const reads = sandbox.spy(actor.spells[0], "costs", ["get"]);

                await actor.createEmbeddedDocuments("Item", [{ type: "equipment", name: "Rope" }]);
                expect(reads.get.callCount, "Unchanged spell costs").to.equal(0);

                const [mastery] = await actor.createEmbeddedDocuments("Item", [
                    {
                        type: "mastery",
                        name: "Sparsamer Zauberer",
                        system: { skill: "deathmagic", level: 1, modifier: "focus.reduction skill=deathmagic 2V1" },
                    },
                ]);
                await passesEventually(() => expect(mastery.effects.find(isGenerated)).to.exist);
                await passesEventually(() => expect(costs()).to.match(/^2V1 /));
                await mastery.delete();
                await passesEventually(() => expect(costs()).to.match(/^4V2 /));
            })
        );

        function createGuardStrength() {
            return createItemFixture({ type: "strength", name: "Guard", system: { modifier: "defense +1" } });
        }

        for (const order of ["before", "after"]) {
            it(
                `refreshes once when a copied bonus comes ${order} plain equipment in one batch`,
                withActor(async (actor) => {
                    await using source = await createGuardStrength();
                    await expectSourceBonus(source.item);
                    const strength: object = source.item.toObject();
                    const equipment = { type: "equipment", name: "Rope" };
                    await using linked = await createTokenFixture(actor, scene, true);
                    await select(linked.token, 16);
                    const update = sandbox.spy(bar, "update");

                    await actor.createEmbeddedDocuments(
                        "Item",
                        order === "before" ? [strength, equipment] : [equipment, strength]
                    );

                    await expectRebuiltBonus(actor, source.item.name);
                    await expectDefense(17);
                    expect(update.callCount, "Mixed item creation and effect replacement").to.equal(1);
                })
            );

            it(
                `refreshes once when a copied bonus comes ${order} an assigned strength in one batch`,
                withActor(async (actor) => {
                    await actor.update({ "system.health.consumed.value": 16 });
                    await using source = await createGuardStrength();
                    await expectSourceBonus(source.item);
                    const strength: object = source.item.toObject();
                    const assigned = { type: "strength", name: "Schmerzresistenz", system: { modifier: "defense +1" } };
                    await using linked = await createTokenFixture(actor, scene, true);
                    await select(linked.token, 16);
                    const update = sandbox.spy(bar, "update");

                    await expectNoIntermediateUpdate(actor, update, async () => {
                        await actor.createEmbeddedDocuments(
                            "Item",
                            order === "before" ? [strength, assigned] : [assigned, strength]
                        );
                        await expectRebuiltBonus(actor, source.item.name);
                        await passesEventually(() => expect(actor.woundMalusMod.calculateSync()).to.equal(-1));
                    });
                    await expectDefense(18);
                    expect(update.callCount, "Mixed item creation and effect replacement").to.equal(1);
                })
            );
        }

        it(
            "follows the selected token's effects when unlinked and returns to the world actor when relinked",
            withActor(async (actor) => {
                await using selected = await createTokenFixture(actor, scene, true);
                await select(selected.token, 16);

                await selected.token.update({ actorLink: false });
                const [effect] = await selected.token.actor.createEmbeddedDocuments("ActiveEffect", [defenseBonus(3)]);

                await expectDefense(19);
                expect(bar.currentActor).to.equal(selected.token.actor);
                await effect.update({ "system.modifiers": defenseBonus(1).system.modifiers });
                await expectDefense(17);
                await selected.token.update({ actorLink: true });
                await expectDefense(16);
                expect(bar.currentActor).to.equal(actor);
            })
        );

        it(
            "follows the selected unlinked token after restoring its actor delta",
            withActor(async (actor) => {
                await using selected = await createTokenFixture(actor, scene);
                await selected.token.actor.createEmbeddedDocuments("ActiveEffect", [defenseBonus(3)]);
                await select(selected.token, 19);

                await selected.token.delta!.restore();

                await expectDefense(16);
                expect(bar.currentActor).to.equal(selected.token.actor);
                await selected.token.actor.createEmbeddedDocuments("ActiveEffect", [defenseBonus(1)]);
                await expectDefense(17);
            })
        );

        it(
            "tracks a different actor assigned to the selected token and ignores reassignment of other tokens",
            withActor(
                withActor(async (actor, other) => {
                    await other.createEmbeddedDocuments("ActiveEffect", [defenseBonus(2)]);
                    await using selected = await createTokenFixture(actor, scene, true);
                    await using sibling = await createTokenFixture(actor, scene, true);
                    await select(selected.token, 16);
                    const update = sandbox.spy(bar, "update");

                    await sibling.token.update({ actorId: other.id });
                    expect(update.callCount, "Unselected token").to.equal(0);
                    await selected.token.update({ actorId: other.id });

                    await expectDefense(18);
                    expect(bar.currentActor).to.equal(other);
                })
            )
        );

        it(
            "ignores effects on a compendium actor with the same ID as the selected token's base actor",
            withActor(async (actor) => {
                await using pack = await createActorPackFixture();
                const other = await pack.createActor(actor.id);
                expect(other.id).to.equal(actor.id);
                expect(other.uuid).not.to.equal(actor.uuid);
                await using selected = await createTokenFixture(actor, scene);
                await select(selected.token, 16);
                const update = sandbox.spy(bar, "update");

                await other.createEmbeddedDocuments("ActiveEffect", [defenseBonus(3)]);

                expect(update.callCount, "Compendium refreshes").to.equal(0);
            })
        );

        it(
            "removes an expired bonus from the bar without expiring another actor's bonus",
            withActiveEffect(
                timedDefenseBonus(),
                withActiveEffect(timedDefenseBonus(), async (effect, actor, otherEffect, other) => {
                    await using linked = await createTokenFixture(actor, scene, true);
                    await select(linked.token, 19);
                    expect(other.derivedValues.defense.value.display).to.equal("19");

                    // Advancing world time would also expire unrelated effects.
                    await effect.update({ "start.time": effect.start!.time - 61, "duration.expired": true });

                    await expectDefense(16);
                    expect(effect.duration.expired, "Selected actor's effect").to.be.true;
                    expect(actor.derivedValues.defense.value.display).to.equal("16");
                    expect(otherEffect.duration.expired, "Other actor's effect").to.be.false;
                    expect(other.derivedValues.defense.value.display).to.equal("19");
                })
            )
        );

        it(
            "tracks an unlinked token and its base actor but ignores a sibling token's effects",
            withActor(async (actor) => {
                await using selected = await createTokenFixture(actor, scene);
                await using sibling = await createTokenFixture(actor, scene);
                await select(selected.token, 16);
                const update = sandbox.spy(bar, "update");

                await sibling.token.actor.createEmbeddedDocuments("ActiveEffect", [defenseBonus(3)]);
                expect(update.callCount, "Sibling refreshes").to.equal(0);

                const [effect] = await selected.token.actor.createEmbeddedDocuments("ActiveEffect", [defenseBonus(2)]);
                await expectDefense(18);
                await effect.update({ disabled: true });
                await expectDefense(16);
                await effect.update({ disabled: false });
                await expectDefense(18);
                await actor.createEmbeddedDocuments("ActiveEffect", [defenseBonus(1)]);
                await expectDefense(19);
            })
        );
    });

    describe("Canvas hit testing", () => {
        it(
            "lets the canvas receive pointer input through padding, column space and gaps between controls",
            withActor(async (actor) => {
                const createdDocuments = await actor.createEmbeddedDocuments("Item", [
                    { type: "spell", name: "Test spell", system: { skill: "lightmagic" } },
                    {
                        type: "weapon",
                        name: "Test weapon",
                        system: { equipped: true, skill: "blades", attribute1: "agility", attribute2: "strength" },
                    },
                ]);
                const spell = createdDocuments.find((item) => item.type === "spell");
                if (!spell) throw new Error("Created items must include the prepared spell");
                await actor.update({ "system.preparedAction.spell": spell.id });

                await withTokenActionBar(bar, actor, async () => {
                    const root = bar.element.querySelector<HTMLElement>(".token-action-bar")!;
                    const bounds = root.getBoundingClientRect();
                    const board = document.querySelector("#board");
                    expect(board, "Foundry canvas").not.to.equal(null);
                    const points: Array<[string, number, number]> = [
                        ["top padding", bounds.left + bounds.width / 2, bounds.top + 2],
                        ["right padding", bounds.right - 2, bounds.top + bounds.height / 2],
                        ["bottom padding", bounds.left + 2, bounds.bottom - 2],
                    ];
                    for (const section of ["spells", "attacks", "defense"]) {
                        const column = root.querySelector(`.token-action-bar-${section}`)!.getBoundingClientRect();
                        points.push([`above ${section}`, column.left + column.width / 2, bounds.top + 20]);
                    }
                    const portrait = root.querySelector(".token-action-bar-char-stats")!.getBoundingClientRect();
                    points.push(["below portrait", portrait.left + portrait.width / 2, portrait.bottom + 1.5]);
                    const columns = [...root.children];
                    for (let index = 1; index < columns.length; index++) {
                        const left = columns[index - 1].getBoundingClientRect();
                        const right = columns[index].getBoundingClientRect();
                        points.push([`between columns ${index}`, (left.right + right.left) / 2, bounds.bottom - 30]);
                    }
                    for (const action of ["rollAttack", "rollDefense"]) {
                        const controls = root.querySelectorAll(`[data-action='${action}']`);
                        const first = controls[0].getBoundingClientRect();
                        const second = controls[1].getBoundingClientRect();
                        points.push([`between ${action} controls`, (first.right + second.left) / 2, first.top + 20]);
                    }

                    for (const [label, x, y] of points) {
                        expect(document.elementFromPoint(x, y), label).to.equal(board);
                    }
                });
            })
        );

        it(
            "keeps the portrait, prepared actions, defenses and menu headings reachable",
            withActor(async (actor) => {
                const createdDocuments = await actor.createEmbeddedDocuments("Item", [
                    { type: "spell", name: "Test spell", system: { skill: "lightmagic" } },
                    {
                        type: "weapon",
                        name: "Test weapon",
                        system: { equipped: true, skill: "blades", attribute1: "agility", attribute2: "strength" },
                    },
                ]);
                const spell = createdDocuments.find((item) => item.type === "spell");
                if (!spell) throw new Error("Created items must include the prepared spell");
                await actor.update({ "system.preparedAction.spell": spell.id });

                await withTokenActionBar(bar, actor, async () => {
                    const controls = bar.element.querySelectorAll(
                        "[data-action='open-sheet'], [data-action='rollAttack'], [data-action='rollSpell'], " +
                            "[data-action='rollDefense'], .token-action-bar-section"
                    );
                    expect(controls.length).to.equal(11);

                    for (const control of controls) {
                        const bounds = control.getBoundingClientRect();
                        const target = document.elementFromPoint(
                            bounds.left + bounds.width / 2,
                            bounds.top + bounds.height / 2
                        );
                        expect(control.contains(target), control.outerHTML).to.equal(true);
                    }
                });
            })
        );

        it("does not block the canvas when no actor is displayed", async () =>
            withTokenActionBar(bar, null, async () => {
                const bounds = bar.element.querySelector(".token-action-bar")!.getBoundingClientRect();
                const board = document.querySelector("#board");
                expect(board, "Foundry canvas").not.to.equal(null);

                expect(
                    document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2)
                ).to.equal(board);
            }));
    });
}

async function withTokenActionBar(bar: TokenActionBar, actor: SplittermondActor | null, test: () => Promise<void>) {
    const previousActor = bar.currentActor;
    const wasRendered = bar.rendered;
    try {
        // Select the test actor without scheduling a speaker-driven update.
        bar["_currentActor"] = actor;
        await bar.render(true);
        await test();
    } finally {
        bar["_currentActor"] = previousActor;
        if (wasRendered) await bar.render(true);
        else await bar.close();
    }
}
