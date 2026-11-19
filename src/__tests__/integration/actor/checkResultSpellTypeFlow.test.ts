import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import type { SplittermondActiveEffect } from "module/activeEffect";
import type SplittermondSpellItem from "module/item/spell";
import type { FoundryChatMessage } from "module/api/ChatMessage";
import type CheckDialog from "module/apps/dialog/check-dialog";
import type { FoundryApplication } from "module/api/Application";
import { foundryApi } from "module/api/foundryApi";
import type { SpellRollMessage } from "module/util/chat/rollMessages/spellChatMessage/SpellRollMessage";
import { passesEventually } from "../../util";
import { withActorAndChat, withReloadedWorld, type WorldClient } from "../fixtures/worldClient";

const modifierInput = 'check.result Kategorie=Gelungen Fertigkeit=Heilungsmagie Typus=Zauber spellType=" Schaden " +1';

export function checkResultSpellTypeFlowTest(context: QuenchBatchContext) {
    const { describe, it, expect } = context;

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

    async function expectChatCard(client: WorldClient, message: FoundryChatMessage, bonus: number) {
        expect(message.type).to.equal("spellRollMessage");
        const system = message.system as SpellRollMessage;
        expect(system.checkReport.succeeded).to.be.true;
        expect(system.checkReport.degreeOfSuccess.modification).to.equal(bonus);
        const total = system.checkReport.degreeOfSuccess.fromRoll + bonus;
        expect(system.openDegreesOfSuccess).to.equal(total);
        await passesEventually(() => {
            const card = client.document.querySelector(`[data-message-id='${message.id}'] .degree-of-success`);
            expect(card, "actual chat log card").not.to.be.null;
            expect(card!.querySelector("strong")?.textContent?.replace(/\s+/g, " ").trim()).to.equal(
                `${total} ${foundryApi.localize("splittermond.degreeOfSuccessAbbrev")}`
            );
            expect(card!.querySelectorAll(".bonus-star-wrapper")).to.have.length(bonus);
            expect(card!.querySelectorAll(".fa-star")).to.have.length(total);
        });
    }

    describe("Spell type filter from form to chat", function () {
        // The reload scenario boots a second complete Foundry client.
        this.timeout(45000);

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
            "reloads the saved filter, form value and chat card in a fresh world client and applies the bonus again",
            withActorAndChat(async (client) => {
                const { spell, effect } = await prepareDocuments(client);
                await enterModifier(effect);
                const message = await rollInDialog(client, spell);
                await expectChatCard(client, message, 1);

                await withReloadedWorld(client.actor.id, async (reloaded) => {
                    expect(reloaded.actor, "newly loaded actor instance").not.to.equal(client.actor);
                    const loadedEffect = reloaded.actor.effects.get(effect.id) as SplittermondActiveEffect;
                    expect(loadedEffect.getFlag("splittermond", "rawInput")).to.equal(modifierInput);
                    if (!("modifiers" in loadedEffect.system))
                        throw new Error("Reloaded modifier effect has no modifier data");
                    expect(loadedEffect.system.modifiers[0].attributes.spellType).to.equal("schaden");
                    try {
                        await loadedEffect.sheet.render(true);
                        expect(
                            loadedEffect.sheet.element.querySelector<HTMLInputElement>(
                                "input[name='splittermondRawInput']"
                            )?.value
                        ).to.equal(modifierInput);
                    } finally {
                        await loadedEffect.sheet.close();
                    }
                    const loadedMessage = reloaded.messages().find((entry) => entry.id === message.id);
                    expect(loadedMessage, "saved chat message loaded from the world").not.to.be.undefined;
                    await expectChatCard(reloaded, loadedMessage!, 1);
                    const loadedSpell = reloaded.actor.items.get(spell.id) as SplittermondSpellItem;
                    const newMessage = await rollInDialog(reloaded, loadedSpell);
                    await expectChatCard(reloaded, newMessage, 1);
                });
            })
        );
    });
}
