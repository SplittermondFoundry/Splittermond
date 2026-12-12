import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import sinon from "sinon";
import type { SplittermondActiveEffect } from "module/activeEffect";
import type SplittermondSpellItem from "module/item/spell";
import type { FoundryChatMessage } from "module/api/ChatMessage";
import type CheckDialog from "module/apps/dialog/check-dialog";
import type { FoundryApplication } from "module/api/Application";
import { foundryApi } from "module/api/foundryApi";
import type { SpellRollMessage } from "module/util/chat/rollMessages/spellChatMessage/SpellRollMessage";
import { passesEventually } from "../../util";
import { withActorAndChat, readPersistedDocuments, type WorldClient } from "../fixtures/worldClient";

const modifierInput = 'check.result Kategorie=Gelungen Fertigkeit=Heilungsmagie Typus=Zauber spellType=" Schaden " +1';

export function checkResultSpellTypeFlowTest(context: QuenchBatchContext) {
    const { describe, it, expect, afterEach } = context;
    const sandbox = sinon.createSandbox();
    afterEach(() => sandbox.restore());

    async function prepareDocuments(client: WorldClient) {
        await client.actor.update({
            system: {
                attributes: { mind: { initial: 4 }, mystic: { initial: 4 } },
                skills: { healmagic: { points: 6 } },
            },
        });
        const [spell] = await client.actor.createEmbeddedDocuments("Item", [
            {
                type: "spell",
                name: "Spell type form check",
                system: { skill: "healmagic", spellType: "Licht, ScHaDeN", difficulty: "0", costs: "1" },
            },
        ]);
        const [effect] = await client.actor.createEmbeddedDocuments("ActiveEffect", [
            {
                type: "modifier",
                name: "Damage spell success",
                system: { modifiers: [], costModifiers: [] },
            },
        ]);
        return { spell: spell as SplittermondSpellItem, effect: effect as SplittermondActiveEffect };
    }

    async function enterInForm(document: FoundryDocument, name: string, value: string, saved: () => void) {
        const sheet = document.sheet;
        try {
            await sheet.render(true);
            const input = sheet.element.querySelector<HTMLInputElement>(`input[name='${name}']`);
            expect(input, `form field ${name}`).not.to.be.null;
            input!.value = value;
            input!.dispatchEvent(new Event("input", { bubbles: true }));
            input!.dispatchEvent(new Event("change", { bubbles: true }));
            await passesEventually(saved);
        } finally {
            await sheet.close();
        }
    }

    async function enterModifier(effect: SplittermondActiveEffect) {
        await enterInForm(effect, "splittermondRawInput", modifierInput, () => {
            expect(effect.getFlag("splittermond", "rawInput")).to.equal(modifierInput);
            if (!("modifiers" in effect.system)) throw new Error("Modifier effect has no modifier data");
            expect(effect.system.modifiers).to.have.length(1);
            expect(effect.system.modifiers[0].attributes).to.include({
                spellType: "schaden",
                skill: "healmagic",
                checkType: "spell",
                category: "success",
            });
        });
    }

    async function rollInDialog(client: WorldClient, spell: SplittermondSpellItem) {
        const previousMessages = new Set(client.messages().map((message) => message.id));
        let dialog: CheckDialog | undefined;
        // The base hook is stable even when the build minifies CheckDialog's class name.
        const renderHook = client.hooks.on("renderApplicationV2", (app: InstanceType<typeof FoundryApplication>) => {
            if (!app.element.classList.contains("dialog-check")) return;
            const checkDialog = app as CheckDialog;
            if (checkDialog.checkData.skill.actor.id === client.actor.id) dialog = checkDialog;
        });
        try {
            const roll = spell.roll({ askUser: true });
            await passesEventually(() => {
                expect(dialog, "the spell's real roll dialog").not.to.be.undefined;
            }, 1500);
            const button = dialog!.element.querySelector<HTMLButtonElement>("button[data-action='safety']");
            expect(button, "safety roll button").not.to.be.null;
            button!.dispatchEvent(new PointerEvent("click", { bubbles: true }));
            await roll;
            const messages = client.messages().filter((message) => !previousMessages.has(message.id));
            expect(messages, "one persisted spell chat message").to.have.length(1);
            return messages[0];
        } finally {
            client.hooks.off("renderApplicationV2", renderHook);
            await dialog?.close();
        }
    }

    async function expectChatCard(
        client: WorldClient,
        message: FoundryChatMessage,
        bonus: number,
        root: ParentNode = client.document
    ) {
        expect(message.type).to.equal("spellRollMessage");
        const system = message.system as SpellRollMessage;
        expect(system.checkReport.succeeded).to.be.true;
        expect(system.checkReport.degreeOfSuccess.modification).to.equal(bonus);
        const total = system.checkReport.degreeOfSuccess.fromRoll + bonus;
        expect(system.openDegreesOfSuccess).to.equal(total);
        await passesEventually(() => {
            const card = root.querySelector(`[data-message-id='${message.id}'] .degree-of-success`);
            expect(card, "actual chat log card").not.to.be.null;
            expect(card!.querySelector("strong")?.textContent?.replace(/\s+/g, " ").trim()).to.equal(
                `${total} ${foundryApi.localize("splittermond.degreeOfSuccessAbbrev")}`
            );
            expect(card!.querySelectorAll(".bonus-star-wrapper")).to.have.length(bonus);
            expect(card!.querySelectorAll(".fa-star")).to.have.length(total);
        });
    }

    describe("Spell type filter from form to chat", function () {
        this.timeout(45000);

        it(
            "adds and restores the spell-type filter in the helper and applies it only to matching spell rolls",
            withActorAndChat(async (client) => {
                const { spell, effect } = await prepareDocuments(client);
                const unfiltered = 'check.result category="success" skill="healmagic" type="spell" +1';
                await enterInForm(effect, "splittermondRawInput", unfiltered, () => {
                    expect(effect.getFlag("splittermond", "rawInput")).to.equal(unfiltered);
                });
                const sheet = effect.sheet;
                try {
                    await sheet.render(true);
                    sheet.element.querySelector<HTMLButtonElement>("[data-action=modifier-helper]")!.click();
                    await passesEventually(() => {
                        expect(client.document.querySelector(".modifier-helper [data-attribute=spellType]")).not.to.be
                            .null;
                    }, 2000);
                    const helper = client.document.querySelector<HTMLElement>(".modifier-helper")!;
                    const field = helper.querySelector<HTMLInputElement>("[data-attribute=spellType]")!;
                    expect(field.value).to.equal("");
                    expect(field.closest(".modifier-helper-control")!.textContent).to.include(
                        foundryApi.localize("splittermond.modifierHelper.attributes.checkResultSpellType")
                    );

                    field.value = " ScHaDeN ";
                    field.dispatchEvent(new Event("input", { bubbles: true }));
                    field.dispatchEvent(new Event("change", { bubbles: true }));
                    helper.querySelector<HTMLButtonElement>("[data-action=applyModifier]")!.click();

                    await passesEventually(() => {
                        expect(effect.getFlag("splittermond", "rawInput")).to.include('spellType="ScHaDeN"');
                        if (!("modifiers" in effect.system)) throw new Error("Modifier effect has no modifier data");
                        expect(effect.system.modifiers[0].attributes.spellType).to.equal("schaden");
                        expect(client.document.querySelector(".modifier-helper")).to.be.null;
                    }, 2000);
                    sheet.element.querySelector<HTMLButtonElement>("[data-action=modifier-helper]")!.click();
                    await passesEventually(() => {
                        expect(
                            client.document.querySelector<HTMLInputElement>(
                                ".modifier-helper [data-attribute=spellType]"
                            )?.value
                        ).to.equal("ScHaDeN");
                    }, 2000);
                } finally {
                    client.document.querySelector<HTMLButtonElement>(".modifier-helper [data-action=cancel]")?.click();
                    try {
                        // Match the helper suite: its close animation exceeds 500 ms on the software-rendered client.
                        await passesEventually(
                            () => expect(client.document.querySelector(".modifier-helper")).to.be.null,
                            2000
                        );
                    } finally {
                        await sheet.close();
                    }
                }

                const matching = await rollInDialog(client, spell);
                await expectChatCard(client, matching, 1);
                await spell.update({ "system.spellType": "Heilung" });
                const other = await rollInDialog(client, spell);
                await expectChatCard(client, other, 0);
            })
        );

        it(
            "shows the entered bonus on the chat card and removes it after changing the spell type in its form",
            withActorAndChat(async (client) => {
                const { spell, effect } = await prepareDocuments(client);
                await enterModifier(effect);

                const matchingMessage = await rollInDialog(client, spell);
                await expectChatCard(client, matchingMessage, 1);

                await enterInForm(spell, "system.spellType", "Heilung", () => {
                    expect(spell.spellTypeList).to.deep.equal(["Heilung"]);
                });
                const otherMessage = await rollInDialog(client, spell);
                await expectChatCard(client, otherMessage, 0);
            })
        );

        it(
            "reads the saved filter, form and chat from the database and applies the bonus again without a popup",
            withActorAndChat(async (client) => {
                const { spell, effect } = await prepareDocuments(client);
                await enterModifier(effect);
                const message = await rollInDialog(client, spell);
                await expectChatCard(client, message, 1);

                // Desktop Foundry sends new windows to an external browser without returning a controllable client.
                sandbox.stub(window, "open").throws(new Error("World reload must not open another browser window"));
                const persisted = await readPersistedDocuments(client.actor.id, message.id);
                const reloaded = { ...client, actor: persisted.actor };
                expect(reloaded.actor, "newly loaded actor instance").not.to.equal(client.actor);
                const loadedEffect = reloaded.actor.effects.get(effect.id) as SplittermondActiveEffect;
                expect(loadedEffect.getFlag("splittermond", "rawInput")).to.equal(modifierInput);
                if (!("modifiers" in loadedEffect.system))
                    throw new Error("Reloaded modifier effect has no modifier data");
                expect(loadedEffect.system.modifiers[0].attributes.spellType).to.equal("schaden");
                try {
                    await loadedEffect.sheet.render(true);
                    expect(
                        loadedEffect.sheet.element.querySelector<HTMLInputElement>("input[name='splittermondRawInput']")
                            ?.value
                    ).to.equal(modifierInput);
                } finally {
                    await loadedEffect.sheet.close();
                }
                const loadedMessage = persisted.message;
                expect(loadedMessage, "newly loaded chat message instance").not.to.equal(message);
                const chat = document.createDocumentFragment();
                chat.append(await loadedMessage.renderHTML());
                await expectChatCard(reloaded, loadedMessage, 1, chat);
                const loadedSpell = reloaded.actor.items.get(spell.id) as SplittermondSpellItem;
                const newMessage = await rollInDialog(reloaded, loadedSpell);
                await expectChatCard(reloaded, newMessage, 1);
            })
        );
    });
}
