import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import type SplittermondActor from "module/actor/actor";
import { foundryApi } from "module/api/foundryApi";
import type TokenActionBar from "module/apps/token-action-bar/token-action-bar";
import { withActor } from "./fixtures";

export function tokenActionBarTests({ describe, it, expect }: QuenchBatchContext, bar: TokenActionBar) {
    it(
        "shows the prepared spell's effect duration and clears it when switching to a spell without one",
        withActor(async (actor) => {
            const [light] = await actor.createEmbeddedDocuments("Item", [
                {
                    type: "spell",
                    name: "Light",
                    system: {
                        skill: "lightmagic",
                        difficulty: "23",
                        castDuration: { value: 3, unit: "T" },
                        effectDuration: "5 min",
                    },
                },
            ]);
            const [flash] = await actor.createEmbeddedDocuments("Item", [
                {
                    type: "spell",
                    name: "Flash",
                    system: { skill: "lightmagic", difficulty: "19", castDuration: { value: 2, unit: "T" } },
                },
            ]);
            const difficulty = foundryApi.localize("splittermond.difficultyAbbrev");
            const castDuration = foundryApi.localize("splittermond.castDurationAbbrev");
            const effectDuration = foundryApi.localize("splittermond.effectDurationAbbrev");

            await actor.preparedSpells.set(light.id);
            await withTokenActionBar(bar, actor, async () => {
                expect(preparedSpellStats(bar, light.id)).to.include({
                    [difficulty]: "23",
                    [castDuration]: "3 T",
                    [effectDuration]: "5 min",
                });
            });

            await actor.preparedSpells.set(flash.id);
            await withTokenActionBar(bar, actor, async () => {
                expect(preparedSpellStats(bar, flash.id)).to.include({
                    [difficulty]: "19",
                    [castDuration]: "2 T",
                    [effectDuration]: "",
                });
            });
        })
    );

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

function preparedSpellStats(bar: TokenActionBar, spellId: string) {
    const labels = bar.element.querySelectorAll(
        `[data-action="rollSpell"][data-item-id="${spellId}"] + .tooltip .item-stat label`
    );
    return Object.fromEntries(
        Array.from(labels, (label) => [label.textContent.trim(), label.nextElementSibling!.textContent.trim()] as const)
    );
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
