import { QuenchBatchContext } from "@ethaks/fvtt-quench";
import SplittermondCharacterSheet from "module/actor/sheets/character-sheet";
import SplittermondNPCSheet from "module/actor/sheets/npc-sheet";
import { actorCreator } from "module/data/EntityCreator";
import { passesEventually } from "../../util";
import { closeSheetsAfterTest } from "../cleanup";
import { withActor } from "../fixtures";

export function healthFocusTest(context: QuenchBatchContext) {
    const { describe, it, expect } = context;

    describe("Health and focus sliders", () => {
        it(
            "previews remaining health and applies only normal damage on release",
            withActor(async (actor) => {
                await actor.update({ "system.health.exhausted.value": 2 });
                const sheet = new SplittermondCharacterSheet({ document: actor });
                await using _sheet = closeSheetsAfterTest(sheet);
                await sheet.render({ force: true });
                const bar = sheet.element.querySelector<HTMLElement>(".bar-health")!;
                const slider = bar.querySelector<HTMLInputElement>("input[type=range]")!;
                expect(slider, "editable health bar").to.exist;
                slider.value = "6";
                slider.dispatchEvent(new Event("input", { bubbles: true }));
                expect(bar.querySelector(".value")?.textContent?.trim()).to.equal("6");
                expect(actor.system.health.consumed.value).to.equal(0);

                slider.dispatchEvent(new Event("change", { bubbles: true }));

                await passesEventually(() => {
                    expect(actor.system.health.total.value).to.equal(6);
                    const input = sheet.element.querySelector<HTMLInputElement>(
                        "[name='system.health.consumed.value']"
                    );
                    expect(input?.value).to.equal("29");
                });
                expect(actor.system.health.exhausted.value).to.equal(2);
                expect(actor.system.health.woundMalus.value).to.equal(-8);
            })
        );

        it(
            "adds an NPC's mixed focus cost once, keeping earlier costs and channels",
            withActor(
                async (actor) => {
                    await actor.update({
                        "system.derivedAttributes.focuspoints.value": 24,
                        "system.focus.consumed.value": 1,
                        "system.focus.exhausted.value": 1,
                        "system.focus.channeled.entries": [{ description: "Light", costs: 2 }],
                    });
                    const sheet = new SplittermondNPCSheet({ document: actor });
                    await using _sheet = closeSheetsAfterTest(sheet);
                    await sheet.render({ force: true });
                    const selector = ".bar-focus input[type=range]";
                    const focusDialogs = () =>
                        Array.from(document.querySelectorAll<HTMLDialogElement>("dialog.focus-allocation"));
                    const existing = new Set(focusDialogs());
                    const slider = sheet.element.querySelector<HTMLInputElement>(selector)!;
                    expect(slider.value).to.equal("20");
                    slider.value = "15";
                    slider.dispatchEvent(new Event("input", { bubbles: true }));
                    slider.dispatchEvent(new Event("change", { bubbles: true }));

                    let dialog!: HTMLDialogElement;
                    try {
                        await passesEventually(() => {
                            const opened = focusDialogs().filter((element) => !existing.has(element));
                            expect(opened, "new focus dialog").to.have.lengthOf(1);
                            [dialog] = opened;
                            expect(dialog.querySelector("input[name=consumed]")).to.exist;
                        });
                        const consumed = dialog.querySelector<HTMLInputElement>("input[name=consumed]")!;
                        const exhausted = dialog.querySelector<HTMLOutputElement>("output")!;
                        const decrease = dialog.querySelector<HTMLButtonElement>("[data-action=dec-value]")!;
                        const increase = dialog.querySelector<HTMLButtonElement>("[data-action=inc-value]")!;
                        const confirm = dialog.querySelector<HTMLButtonElement>("[data-action=allocate]")!;
                        expect(decrease.disabled, "cannot consume less than zero").to.be.true;
                        consumed.value = "6";
                        consumed.dispatchEvent(new Event("input", { bubbles: true }));
                        expect(confirm.disabled, "cannot consume more than the total cost").to.be.true;

                        consumed.value = "2";
                        consumed.dispatchEvent(new Event("input", { bubbles: true }));
                        expect(exhausted.value).to.equal("3");
                        increase.click();
                        expect(consumed.value).to.equal("3");
                        expect(exhausted.value).to.equal("2");
                        decrease.click();
                        expect(consumed.value).to.equal("2");
                        expect(actor.system.focus.available.value).to.equal(20);
                        confirm.click();

                        // The modal can still be closing after the actor update has rendered the new sheet.
                        await passesEventually(() => {
                            expect(dialog.isConnected, "focus dialog closed").to.be.false;
                            expect(actor.system.focus.available.value).to.equal(15);
                            const updated = sheet.element.querySelector<HTMLInputElement>(selector);
                            expect(updated).not.to.equal(slider);
                            expect(updated?.value).to.equal("15");
                        }, 2000);
                        expect(actor.system.focus.exhausted.value).to.equal(4);
                        expect(actor.system.focus.consumed.value).to.equal(3);
                        expect(actor.system.focus.channeled.entries).to.deep.equal([
                            { description: "Light", costs: 2 },
                        ]);
                    } finally {
                        if (dialog?.isConnected) {
                            dialog.querySelector<HTMLButtonElement>("button[data-action=cancel]")?.click();
                            await passesEventually(
                                () => expect(dialog.isConnected, "focus dialog closed").to.be.false,
                                2000
                            );
                        }
                    }
                },
                () => actorCreator.createNpc({ type: "npc", name: "Focus slider", system: {} })
            )
        ).timeout(5000); // Rendering the NPC, the modal and the updated sheet can exceed two seconds under load.
    });

    describe("Health and focus track preparation", () => {
        it(
            "should derive health.max as the total points across all wound malus levels",
            withActor(async (actor) => {
                await actor.update({
                    system: {
                        species: { size: 5 },
                        attributes: { constitution: { initial: 2, advances: 0 } },
                    },
                });

                await actor.prepareData();

                const healthpointsPerLevel = await actor.derivedValues.healthpoints.value.calculate();
                expect(healthpointsPerLevel).to.equal(7);
                expect(actor.system.health.max).to.equal(35);
                expect(actor.system.health.max).to.equal(
                    healthpointsPerLevel * actor.system.health.woundMalus.nbrLevels
                );
            })
        );

        it(
            "should zero percentages and max of a focus track without stat points",
            withActor(async (actor) => {
                await actor.update({
                    system: {
                        attributes: {
                            mystic: { initial: 0, advances: 0 },
                            willpower: { initial: 0, advances: 0 },
                        },
                    },
                });

                await actor.prepareData();

                expect(await actor.derivedValues.focuspoints.value.calculate()).to.equal(0);
                expect(actor.system.focus.available.percentage).to.equal(0);
                expect(actor.system.focus.total.percentage).to.equal(0);
                expect(actor.system.focus.exhausted).to.include({ value: 0, percentage: 0 });
                expect(actor.system.focus.channeled).to.include({ value: 0, percentage: 0 });
                expect(actor.system.focus.channeled.entries).to.be.empty;
                expect(actor.system.focus.max).to.equal(0);
            })
        );
    });
}
