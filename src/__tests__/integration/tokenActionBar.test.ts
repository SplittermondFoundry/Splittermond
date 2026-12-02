import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import type { TokenActionBarTemplateData } from "module/apps/token-action-bar/templateInterface";
import { withTokenActionBar } from "./fixtures/tokenActionBar";

function actionBarContext() {
    const spell = {
        id: "test-spell",
        name: "Test spell",
        img: "icons/svg/book.svg",
        skill: { label: "Light magic", value: "12" },
        spellTypeList: [],
        description: "Test description",
        enhancementCosts: "1V1",
        enhancementDescription: "Test enhancement",
        difficulty: "15",
        castDuration: "3 T",
        range: "5 m",
        costs: "1V1",
        effectDuration: "1 min",
        enoughFocus: true,
    };
    return {
        name: "Pointer target test",
        img: "icons/svg/mystery-man.svg",
        skills: { general: [{ id: "athletics", value: "12", label: "splittermond.skillLabel.athletics" }], magic: [] },
        attacks: ["first", "second"].map((id) => ({
            id,
            name: id,
            img: "icons/svg/sword.svg",
            isPrepared: true,
            skill: { label: "Blades", value: "12" },
            weaponSpeed: "6",
            damage: "1W6",
            range: "0",
            featureList: [],
        })),
        spells: { lightmagic: { label: "splittermond.skillLabel.lightmagic", skillValue: 12, spells: [spell] } },
        preparedSpell: spell,
        derivedValues: {
            defense: { value: { display: "20" } },
            bodyresist: { value: { display: "18" } },
            mindresist: { value: { display: "16" } },
        },
    } satisfies TokenActionBarTemplateData;
}

export function tokenActionBarTests({ describe, it, expect }: QuenchBatchContext) {
    describe("Canvas hit testing", () => {
        it(
            "lets the canvas receive pointer input through padding, column space and gaps between controls",
            withTokenActionBar(async (bar, sandbox) => {
                sandbox.stub(bar, "_prepareContext").resolves(actionBarContext());
                await bar.render(true);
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
            })
        );

        it(
            "keeps the portrait, prepared actions, defenses and menu headings reachable",
            withTokenActionBar(async (bar, sandbox) => {
                sandbox.stub(bar, "_prepareContext").resolves(actionBarContext());
                await bar.render(true);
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
            })
        );

        it(
            "does not block the canvas when no actor is displayed",
            withTokenActionBar(async (bar, sandbox) => {
                sandbox.stub(bar, "_prepareContext").resolves({});
                await bar.render(true);
                const bounds = bar.element.querySelector(".token-action-bar")!.getBoundingClientRect();
                const board = document.querySelector("#board");
                expect(board, "Foundry canvas").not.to.equal(null);

                expect(
                    document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2)
                ).to.equal(board);
            })
        );
    });
}
