import { expect } from "chai";
import { afterEach, beforeEach, describe, it } from "mocha";
import sinon from "sinon";
import Handlebars from "handlebars";
import { createHtml } from "__tests__/handlebarHarness";
import { DisposableJSDOM } from "__tests__/unit/DisposableJSDOM";
import { stubRollApi } from "__tests__/unit/RollMock";
import SplittermondActor from "module/actor/actor";
import Attack from "module/actor/attack";
import ModifierManager from "module/actor/modifiers/modifier-manager";
import { PreparedAction } from "module/actor/PreparedAction";
import SplittermondCharacterSheet from "module/actor/sheets/character-sheet";
import SplittermondNPCSheet from "module/actor/sheets/npc-sheet";
import { TooltipConfigurer } from "module/actor/sheets/TooltipConfigurer";
import { FoundryDialog } from "module/api/Application";
import { foundryApi } from "module/api/foundryApi";
import { of } from "module/modifiers/expressions/scalar";
import { fromExpression } from "module/util/util";
import { splittermond } from "module/config";

describe("Combat attack item actions", () => {
    const sandbox = sinon.createSandbox();
    const navigation = "templates/generic/tab-navigation.hbs";

    beforeEach(() => {
        sandbox.stub(foundryApi.utils, "mergeObject").callsFake((a, b) => ({ ...a, ...b }));
        sandbox.stub(foundryApi.utils, "enrichHtml").resolves("");
        sandbox.stub(foundryApi, "localize").callsFake((key) => key);
        sandbox.stub(foundryApi, "format").callsFake((key) => key);
        sandbox.stub(TooltipConfigurer.prototype, "removeTooltips");
        stubRollApi(sandbox);
        Handlebars.registerPartial(navigation, "");
    });

    afterEach(() => {
        Handlebars.unregisterPartial(navigation);
        sandbox.restore();
    });

    async function prepareSheet(Sheet: typeof SplittermondCharacterSheet | typeof SplittermondNPCSheet) {
        const actor = sandbox.createStubInstance(SplittermondActor);
        const items = ["weapon", "shield", "npcattack"].map((type) => ({
            id: type,
            type,
            name: type,
            img: "icons/svg/sword.svg",
            system: { skill: "blades", attribute1: "agility", attribute2: "strength", skillValue: 12 } as const,
            sheet: { render: sandbox.stub() },
            toObject() {
                return { _id: this.id, type: this.type };
            },
        }));
        Object.defineProperties(actor, {
            id: { value: "actor" },
            system: {
                value: {
                    skills: Object.fromEntries(splittermond.skillGroups.all.map((skill) => [skill, { points: 0 }])),
                    biography: "",
                    toObject: () => ({ experience: { heroLevel: 1 } }),
                },
            },
            attributes: { value: {} },
            skills: { value: {} },
            modifier: { value: new ModifierManager() },
            bonusCap: { value: fromExpression(() => of(3)) },
            tickMalus: { value: fromExpression(() => of(0)) },
            preparedAttacks: { value: sandbox.createStubInstance(PreparedAction) },
            items: { value: Object.assign(items, { get: (id: string) => items.find((item) => item.id === id) }) },
            activeDefense: { value: { defense: [], mindresist: [], bodyresist: [] } },
            allApplicableEffects: { value: function* () {} },
            deleteEmbeddedDocuments: { value: sandbox.stub().resolves([]) },
        });
        actor.findItem.callThrough();
        const attacks = items.map((item) => Attack.initialize(actor, item));
        attacks.push(Attack.initialize(actor, items[0], true));
        attacks.push(Attack.initialize(actor, { ...items[0], id: "weaponless", type: "not-an-item" }));
        Object.defineProperty(actor, "attacks", { value: attacks });
        const sheet = new Sheet({ document: actor });
        sandbox.stub(sheet, "shouldDisplaySkill").returns(false);
        // Inventory and spell grouping do not participate in combat action dispatch.
        sandbox.stub(sheet, "_prepareItems").callsFake((context) => {
            context.spellsBySkill = {};
        });
        const context = await sheet._prepareContext();
        const html = createHtml("templates/sheets/actor/parts/combat-actions.hbs", context);
        return { actor, items, sheet, html };
    }

    function rowFor(dom: DisposableJSDOM, attackId: string) {
        const row = dom.window.document.querySelector<HTMLElement>(`[data-attack-id="${attackId}"]`);
        if (!row) throw new Error(`Missing attack row: ${attackId}`);
        return row;
    }

    function invoke(
        dom: DisposableJSDOM,
        sheet: SplittermondCharacterSheet | SplittermondNPCSheet,
        row: HTMLElement,
        name: string
    ) {
        const target = row.querySelector<HTMLElement>(`[data-action="${name}"]`);
        const action = sheet.options.actions[name];
        if (!target || typeof action !== "function") throw new Error(`Missing action: ${name}`);
        return action.call(sheet, new dom.window.PointerEvent("click"), target);
    }

    for (const Sheet of [SplittermondCharacterSheet, SplittermondNPCSheet]) {
        describe(Sheet.name, () => {
            for (const [attackId, itemId] of [
                ["weapon", "weapon"],
                ["weapon_secondary", "weapon"],
                ["shield", "shield"],
                ["npcattack", "npcattack"],
            ]) {
                it(`opens the embedded ${itemId} from the rendered ${attackId} edit button`, async () => {
                    const { html, sheet, items } = await prepareSheet(Sheet);
                    using dom = new DisposableJSDOM(html);

                    await invoke(dom, sheet, rowFor(dom, attackId), "edit-item");

                    expect(items.find((item) => item.id === itemId)!.sheet.render.calledOnceWithExactly(true)).to.be
                        .true;
                    expect(items.filter((item) => item.sheet.render.called)).to.have.length(1);
                });
            }

            for (const attackId of ["weapon", "weapon_secondary"]) {
                it(`keeps ${attackId} distinct when rolling and dragging the rendered attack`, async () => {
                    const { html, sheet, actor } = await prepareSheet(Sheet);
                    using dom = new DisposableJSDOM(html);
                    const row = rowFor(dom, attackId);
                    const setData = sandbox.stub();

                    await invoke(dom, sheet, row, "roll-attack");
                    sheet["_onDragStart"]({
                        currentTarget: row,
                        dataTransfer: { setData },
                        stopPropagation: sandbox.stub(),
                    } as unknown as DragEvent);

                    expect(actor.rollAttack.calledOnceWithExactly(attackId)).to.be.true;
                    expect(setData.calledOnce).to.be.true;
                    expect(setData.firstCall.args[0]).to.equal("text/plain");
                    expect(JSON.parse(setData.firstCall.args[1])).to.deep.equal({
                        type: "attack",
                        attackId,
                        actorId: "actor",
                    });
                });
            }

            it("deletes the embedded NPC attack after confirmation", async () => {
                const { html, sheet, actor } = await prepareSheet(Sheet);
                using dom = new DisposableJSDOM(html);
                sandbox.stub(FoundryDialog.prototype, "render").callsFake(function (
                    this: InstanceType<typeof FoundryDialog>
                ) {
                    this.options.submit?.("delete", this);
                    return Promise.resolve(this);
                });

                await invoke(dom, sheet, rowFor(dom, "npcattack"), "delete-item");

                expect(actor.deleteEmbeddedDocuments.calledOnceWithExactly("Item", ["npcattack"])).to.be.true;
            });

            it("keeps weapon and shield deletion hidden and weaponless attacks without item actions", async () => {
                const { html } = await prepareSheet(Sheet);
                using dom = new DisposableJSDOM(html);

                for (const attackId of ["weapon", "weapon_secondary", "shield"]) {
                    expect(rowFor(dom, attackId).querySelector('[data-action="delete-item"]'), attackId).to.be.null;
                }
                expect(rowFor(dom, "weaponless").querySelector(".list-actions button")).to.be.null;
            });
        });
    }
});
