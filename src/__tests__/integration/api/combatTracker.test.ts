import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { FoundryCombatTracker } from "module/api/CombatTracker";
import type { FoundryCombat } from "module/api/foundryTypes";
import { deleteTestCombats, withScene } from "../fixtures";

declare const ui: { combat: FoundryCombatTracker };

export function combatTrackerApiTest({ describe, it, expect }: QuenchBatchContext) {
    describe("Combat tracker update rendering", function () {
        // Drawing and restoring real canvases can exceed Mocha's two-second default.
        this.timeout(10000);

        for (const [selection, selectedIndex] of [
            ["no combat", null],
            ["another combat", 1],
            ["the updated combat", 0],
        ] as const) {
            it(
                `renders an update with ${selection} selected without changing the selection`,
                withScene(
                    withScene(async (emptyScene, scene) => {
                        const combats: FoundryCombat[] = [];
                        try {
                            for (const name of ["Updated combat", "Other combat"]) {
                                combats.push((await Combat.create({ name, scene: scene.id })) as FoundryCombat);
                            }
                            await (selectedIndex === null ? emptyScene : scene).view();
                            const selected = selectedIndex === null ? null : combats[selectedIndex];
                            ui.combat.viewed = selected;
                            await ui.combat.render({ force: true });
                            expect(ui.combat.viewed).to.equal(selected);

                            await ui.combat.render({
                                renderContext: "updateCombat",
                                renderData: [{ _id: combats[0].id, turn: 0 }],
                            });

                            expect(ui.combat.rendered).to.be.true;
                            expect(ui.combat.viewed).to.equal(selected);
                        } finally {
                            await deleteTestCombats(combats.map((combat) => combat.id));
                        }
                    })
                )
            );
        }
    });
}
