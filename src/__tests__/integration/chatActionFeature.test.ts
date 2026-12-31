import { deleteTestMessages, withActor, withPlayer, withScene, withSocket } from "./fixtures.js";
import { passesEventually } from "../util";
import { ChatMessage, type FoundryChatMessage } from "../../module/api/ChatMessage";
import { handleChatAction, SplittermondChatCard } from "module/util/chat/SplittermondChatCard";
import { foundryApi } from "module/api/foundryApi";
import { SimpleMessage, SplittermondChatMessage } from "module/data/SplittermondChatMessage";
import type { Hooks, Speaker, User } from "module/api/foundryTypes";
import sinon from "sinon";
import SplittermondActor from "../../module/actor/actor";
import SplittermondSpellItem from "module/item/spell";
import { CheckReport } from "module/check";
import { SpellRollMessage } from "module/util/chat/rollMessages/spellChatMessage/SpellRollMessage";
import { TEMPLATE_BASE_PATH } from "module/data/SplittermondApplication";
import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import type SplittermondWeaponItem from "module/item/weapon";
import { AttackRollMessage } from "module/util/chat/rollMessages/attackChatMessage/AttackRollMessage";
import type { AttackCheckReport } from "module/util/chat/rollMessages/attackChatMessage/interfaces";
import type { DamageMessage } from "module/util/chat/damageChatMessage/DamageMessage";

declare const game: any;
declare const Hooks: Hooks;
declare class Scene extends FoundryDocument {}

type ChatMessageConfig = Parameters<(typeof SplittermondChatCard)["create"]>[2];
export function chatActionFeatureTest(context: QuenchBatchContext) {
    const { describe, it, expect, afterEach } = context;
    function getMessageConfig(input: Partial<ChatMessageConfig> = {}): ChatMessageConfig {
        return {
            blind: false,
            rolls: [],
            whisper: [],
            type: "simple",
            style: 0,
            mode: "CHAT.RollPublic",
            ...input,
        };
    }

    describe("SplittermondChatCard", () => {
        let messagesToDelete: string[] = [];
        afterEach(async () => {
            await deleteTestMessages(messagesToDelete);
            messagesToDelete = [];
        });
        it(
            "should post a message in the chat",
            withActor(async (actor) => {
                const message = new SimpleMessage({ title: "title", body: "I am a test message, I do nothing" });
                const chatCard = SplittermondChatCard.create(actor, message, getMessageConfig());

                await chatCard.sendToChat();
                const messageId = chatCard.messageId;
                messagesToDelete.push(messageId as string);

                expect(messageId, "messageId is null").not.to.be.null;
                expect(game.messages.get(messageId), `Did not find message with id ${messageId}`).to.not.be.undefined;
            })
        );

        it(
            "should rerender the same chat card on update",
            withActor(async (actor) => {
                const message = new SimpleMessage({ title: "title", body: "I am a test message, I do nothing" });
                const chatCard = SplittermondChatCard.create(actor, message, getMessageConfig());

                await chatCard.sendToChat();
                const messagesBeforeUpdate = getCollectionLength(game.messages);
                const messageId = chatCard.messageId;
                messagesToDelete.push(messageId as string);
                await handleChatAction({ action: "alterTitle", title: "Manchete" }, messageId!);

                expect(game.messages.get(messageId), `Did not find message with id ${messageId}`).to.not.be.null;
                expect(game.messages.get(messageId).content, `Did not find message with id ${messageId}`).to.contain(
                    "Manchete"
                );
                expect(getCollectionLength(game.messages), "Message count before and after update").to.equal(
                    messagesBeforeUpdate
                );
            })
        );

        it(
            "should be able to reproduce a message from handled chat action",
            withActor(async (actor) => {
                const message = new SimpleMessage({ title: "title", body: "I am a test message, I do nothing" });
                const chatCard = SplittermondChatCard.create(actor, message, getMessageConfig());
                await chatCard.sendToChat();

                const messageId = chatCard.messageId ?? "This should not happen";
                messagesToDelete.push(messageId as string);
                await handleChatAction({ action: "alterBody", body: "I have done something" }, messageId);
                expect(foundryApi.messages.get(messageId).content, "body was not updated").to.contain(
                    "I have done something"
                );
            })
        );

        it(
            "should be able to reproduce a message from local handled chat action",
            withActor(async (actor) => {
                const message = new SimpleMessage({ title: "title", body: "I am a test message, I do nothing" });
                const chatCard = SplittermondChatCard.create(actor, message, getMessageConfig());
                await chatCard.sendToChat();

                const messageId = chatCard.messageId ?? "This should not happen";
                messagesToDelete.push(messageId as string);
                await handleChatAction({ action: "alterBody", body: "I have done something" }, messageId);
                expect(foundryApi.messages.get(messageId).content, "body was updated").to.contain(
                    "I have done something"
                );
            })
        );

        function getCollectionLength<T>(collection: T[]) {
            return collection.map(() => 1).reduce((a, b) => a + b, 0);
        }
    });

    describe("RollMessages", () => {
        let messagesToDelete: string[] = [];
        afterEach(async () => {
            await deleteTestMessages(messagesToDelete);
            messagesToDelete = [];
        });
        it(
            "actor should consume enhanced spell",
            withActor(async (actor) => {
                await actor.update({
                    system: {
                        focus: {
                            channeled: { entries: [] },
                            exhausted: { value: 0 },
                            consumed: { value: 0 },
                        },
                    },
                });
                const spell: SplittermondSpellItem = (
                    await actor.createEmbeddedDocuments("Item", [{ type: "spell", name: "Test Spell" }])
                )[0] as SplittermondSpellItem;
                await spell.update({ system: { costs: "4V1", skill: "lightmagic", enhancementCosts: "1EG/+1V1" } });
                const chatMessage = createSpellChatMessage(actor, spell);

                await chatMessage.sendToChat();
                const messageId = chatMessage.messageId ?? "This is not a chat message";
                messagesToDelete.push(messageId);
                await handleChatAction({ action: "spellEnhancementUpdate", multiplicity: 1 }, messageId);
                await handleChatAction({ action: "consumeCosts", multiplicity: 1 }, messageId);

                expect(actor.system.focus.exhausted.value).to.equal(3);
                expect(actor.system.focus.consumed.value).to.equal(1);
            })
        ).timeout(5000);

        it(
            "should await delayed focus persistence for successive enhanced spell casts",
            withActor(async (actor) => {
                await actor.update({
                    system: {
                        focus: {
                            channeled: { entries: [] },
                            exhausted: { value: 0 },
                            consumed: { value: 0 },
                        },
                    },
                });
                const spell = (
                    await actor.createEmbeddedDocuments("Item", [{ type: "spell", name: "Test Spell" }])
                )[0] as SplittermondSpellItem;
                await spell.update({ system: { costs: "4V1", skill: "lightmagic", enhancementCosts: "1EG/+1V1" } });
                const originalUpdate = actor.update;
                const pendingUpdates: ReturnType<SplittermondActor["update"]>[] = [];
                actor.update = (...args: Parameters<SplittermondActor["update"]>) => {
                    // Delay the real write, not the assertion: awaiting the chat action must still be sufficient.
                    const update = new Promise<void>((resolve) => setTimeout(resolve, 100)).then(() =>
                        originalUpdate.apply(actor, args)
                    );
                    pendingUpdates.push(update);
                    return update;
                };
                try {
                    for (const cast of [1, 2]) {
                        const chatMessage = createSpellChatMessage(actor, spell);
                        await chatMessage.sendToChat();
                        const messageId = chatMessage.messageId!;
                        messagesToDelete.push(messageId);
                        await handleChatAction({ action: "spellEnhancementUpdate", multiplicity: 1 }, messageId);

                        await handleChatAction({ action: "consumeCosts", multiplicity: 1 }, messageId);

                        expect(actor.system.focus.exhausted.value, `exhausted focus after cast ${cast}`).to.equal(
                            3 * cast
                        );
                        expect(actor.system.focus.consumed.value, `consumed focus after cast ${cast}`).to.equal(cast);
                        expect(actor.system.focus.channeled.entries, `channeled focus after cast ${cast}`).to.be.empty;
                    }
                } finally {
                    try {
                        // Even a regression must finish its outstanding writes before withActor deletes the fixture.
                        await Promise.all(pendingUpdates);
                    } finally {
                        actor.update = originalUpdate;
                    }
                }
            })
        ).timeout(5000);

        it(
            "keeps active defense but hides attack actions from an observer with a different speaker",
            withPlayer(
                withActor(
                    withActor(async (actor, other: SplittermondActor, player: User) => {
                        await actor.update({ [`ownership.${player.id}`]: 2 });
                        await other.update({ [`ownership.${player.id}`]: 3 });
                        const [weapon] = await actor.createEmbeddedDocuments("Item", [
                            {
                                type: "weapon",
                                name: "Bow",
                                system: {
                                    skill: "longrange",
                                    attribute1: "agility",
                                    attribute2: "strength",
                                    damage: "1W6",
                                    equipped: true,
                                },
                            },
                        ]);
                        const card = createAttackChatMessage(actor, weapon as SplittermondWeaponItem);
                        await card.sendToChat();
                        messagesToDelete.push(card.messageId!);
                        const message = foundryApi.messages.get(card.messageId!);
                        const otherSpeaker = foundryApi.getSpeaker({ actor: other });

                        const html = await renderForPlayer(message, player, otherSpeaker);

                        expect(html.querySelector('[data-localaction="activeDefense"]')).to.exist;
                        expect(html.querySelector('[data-action="applyDamage"]')).not.to.exist;
                    })
                )
            )
        );

        async function renderForPlayer(message: FoundryChatMessage, player: User, speaker: Speaker) {
            const viewer = sinon.createSandbox();
            try {
                viewer.stub(foundryApi, "currentUser").get(() => player);
                viewer.stub(foundryApi, "getSpeaker").returns(speaker);
                // Wait for this render, not the GM's initial copy of the message.
                await message.update({ content: message.content + "<span class='rerendered'></span>" });
                const selector = `.chat-message[data-message-id="${message.id}"]:has(.rerendered)`;
                await passesEventually(() => expect(document.querySelector(selector)).to.exist);
                return document.querySelector(selector)!;
            } finally {
                viewer.restore();
            }
        }

        async function postSpell(actor: SplittermondActor) {
            const [spell] = await actor.createEmbeddedDocuments("Item", [
                { type: "spell", name: "Light", system: { costs: "2V1", skill: "lightmagic", difficulty: "15" } },
            ]);
            const card = createSpellChatMessage(actor, spell as SplittermondSpellItem);
            await card.sendToChat();
            messagesToDelete.push(card.messageId!);
            return foundryApi.messages.get(card.messageId!);
        }

        it(
            "lets the owner without an assigned character pay focus for a GM roll",
            withPlayer(
                withActor(async (actor, player: User) => {
                    await actor.update({ [`ownership.${player.id}`]: 3 });
                    const message = await postSpell(actor);
                    const html = await renderForPlayer(message, player, {
                        scene: "",
                        actor: null,
                        token: null,
                        alias: player.name,
                    });
                    expect(html.querySelector('[data-action="consumeCosts"]')).to.exist;

                    await handleChatAction({ action: "consumeCosts" }, message.id, player);

                    expect(actor.system.focus.exhausted.value).to.equal(1);
                    expect(actor.system.focus.consumed.value, "critical success saves the consumed point").to.equal(0);
                })
            )
        );

        it(
            "leaves focus and the GM's card unchanged when the requester lost ownership after the roll",
            withPlayer(
                withActor(async (actor, player: User) => {
                    await actor.update({ [`ownership.${player.id}`]: 3 });
                    const message = await postSpell(actor);
                    const before = message.toObject();
                    await actor.update({ [`ownership.${player.id}`]: 2 });

                    await foundryApi.queries["splittermond.chatAction"](
                        { action: "consumeCosts", messageId: message.id, userId: foundryApi.currentUser.id },
                        { user: player }
                    );

                    expect(actor.system.focus.exhausted.value).to.equal(0);
                    expect(actor.system.focus.consumed.value).to.equal(0);
                    expect(message.toObject()).to.deep.equal(before);
                })
            )
        );

        it(
            "does not redirect a deleted synthetic caster's action to its world actor",
            withScene(
                withActor(async (actor, scene) => {
                    const [token] = await scene.createEmbeddedDocuments("Token", [
                        { type: "base", actorId: actor.id, actorLink: false, x: 0, y: 0 },
                    ]);
                    if (!(token.actor instanceof SplittermondActor)) throw new Error("Missing synthetic actor");
                    const message = await postSpell(token.actor);
                    const before = message.toObject();
                    await scene.deleteEmbeddedDocuments("Token", [token.id]);
                    const fallback = foundryApi.getSpeakerActor(message.speaker);
                    expect(fallback).to.equal(actor);

                    await handleChatAction({ action: "consumeCosts" }, message.id);

                    expect(message.toObject()).to.deep.equal(before);
                })
            )
        );

        function createSpellChatMessage(actor: SplittermondActor, spell: SplittermondSpellItem): SplittermondChatCard {
            const checkReport: CheckReport = {
                roll: {
                    total: 35,
                    dice: [{ total: 18 }],
                    tooltip: "",
                },
                skill: {
                    id: spell.skill.id,
                    points: 6,
                    attributes: {
                        [spell.skill.attribute1.id]: spell.skill.attribute1.value,
                        [spell.skill.attribute2.id]: spell.skill.attribute2.value,
                    },
                },
                modifierElements: [{ isMalus: false, value: "0", description: "4" }],
                hideDifficulty: false,
                rollType: "standard",
                succeeded: true,
                degreeOfSuccess: { fromRoll: 5, modification: 0, limitedTo: 999 },
                difficulty: 20,
                defenseType: null,
                isFumble: false,
                isCrit: true,
                degreeOfSuccessMessage: "mega success",
                maneuvers: [],
            };
            return SplittermondChatCard.create(
                actor,
                SpellRollMessage.initialize(spell, checkReport, 3),
                getMessageConfig({ type: "spellRollMessage" })
            );
        }

        it(
            "should not fail for operating an attack chat message",
            withActor(async (actor) => {
                const weapon: SplittermondWeaponItem = (
                    await actor.createEmbeddedDocuments("Item", [{ type: "weapon", name: "Test weapon" }])
                )[0] as SplittermondWeaponItem;
                await weapon.update({
                    system: { skill: "longrange", attribute1: "agility", attribute2: "strength", equipped: true },
                });
                actor.prepareBaseData();
                actor.prepareEmbeddedDocuments();
                actor.prepareDerivedData();

                const chatMessage = createAttackChatMessage(actor, weapon);

                await chatMessage.sendToChat();
                const messageId = chatMessage.messageId ?? "This is not a chat message";
                messagesToDelete.push(messageId);
                await handleChatAction({ action: "damageUpdate", multiplicity: 2 }, messageId);
                await handleChatAction({ action: "rangeUpdate", multiplicity: 1 }, messageId);
            })
        );

        it(
            "should account for modifiers on attack rolls",
            withActor(async (actor) => {
                const weapon: SplittermondWeaponItem = (
                    await actor.createEmbeddedDocuments("Item", [{ type: "weapon", name: "The Grindstone" }])
                )[0] as SplittermondWeaponItem;
                await weapon.update({
                    system: {
                        skill: "longrange",
                        attribute1: "agility",
                        attribute2: "strength",
                        damage: "1W1",
                        equipped: true,
                        modifier: "item.addFeature feature='Kritisch' 3",
                    },
                });
                actor.prepareBaseData();
                actor.prepareEmbeddedDocuments();
                actor.prepareDerivedData();

                const chatMessage = createAttackChatMessage(actor, weapon);
                await chatMessage.sendToChat();
                const messageId = chatMessage.messageId ?? "This is not a chat message";
                messagesToDelete.push(messageId);
                await handleChatAction({ action: "applyDamage", multiplicity: 1 }, messageId);

                const damageMessage = game.messages
                    .filter((m: SplittermondChatMessage) => m.timestamp > foundryApi.messages.get(messageId).timestamp)
                    .filter((m: SplittermondChatMessage) => m.type === "damageMessage")
                    .map((m: SplittermondChatMessage) => m.system as DamageMessage)
                    .find((m: DamageMessage) => m.getData().source === "The Grindstone");
                expect(damageMessage.getData().total).to.equal(4);
                expect(damageMessage.getData().features).to.deep.contain({
                    active: true,
                    name: "Kritisch",
                    value: 3,
                });
            })
        ).timeout(5000);

        function createAttackChatMessage(
            actor: SplittermondActor,
            weapon: SplittermondWeaponItem
        ): SplittermondChatCard {
            const checkReport: AttackCheckReport = {
                roll: {
                    total: 35,
                    dice: [{ total: 18 }],
                    tooltip: "",
                },
                skill: {
                    id: weapon.skill,
                    points: 6,
                    attributes: {
                        [weapon.system.attribute1]: actor.attributes[weapon.system.attribute1].value,
                        [weapon.system.attribute2]: actor.attributes[weapon.system.attribute2].value,
                    },
                },
                modifierElements: [{ isMalus: false, value: "0", description: "4" }],
                hideDifficulty: false,
                rollType: "standard",
                succeeded: true,
                degreeOfSuccess: { fromRoll: 5, modification: 0, limitedTo: 999 },
                difficulty: 20,
                defenseType: null,
                isFumble: false,
                isCrit: true,
                degreeOfSuccessMessage: "mega success",
                maneuvers: [],
                grazingHitPenalty: 0,
            };
            return SplittermondChatCard.create(
                actor,
                AttackRollMessage.initialize(
                    actor.attacks.find((a) => a.id === weapon.id)!,
                    checkReport,
                    3
                ),
                getMessageConfig({ type: "attackRollMessage" })
            );
        }
    });
    describe("chat feature API tests", () => {
        let renderCallbackId: number | undefined;
        afterEach(() => {
            // A failed message creation may never trigger the one-shot render callback.
            if (renderCallbackId !== undefined) Hooks.off("renderChatMessageHTML", renderCallbackId);
            renderCallbackId = undefined;
        });
        it("should deliver the current user", () => {
            const currentUser = foundryApi.currentUser;
            expect(isUser(currentUser), "current User adheres to our interface").to.be.true;
        });

        it("should deliver all users", () => {
            const users = foundryApi.users;
            expect(isUser(users.find(() => true)), "users adhere to our interface").to.be.true;
        });

        it(
            "should produce a speaker from actor",
            withScene(
                withActor(async (actor, scene) => {
                    if (!foundryApi.currentScene) {
                        await scene.activate();
                    }
                    const speaker = foundryApi.getSpeaker({ actor });

                    expect(speaker, "speaker is an object").to.be.an("object");
                    expect(speaker.scene, "speaker has a scene").to.equal(foundryApi.currentScene?.id);
                    expect(speaker.token, "speaker declares a token").to.not.be.undefined;
                    expect(speaker.actor, "speaker declares an actor").to.equal(actor.id);
                })
            )
        );

        it(
            "should return a message id when creating a chat message",
            withActor(async (actor) => {
                const speaker = foundryApi.getSpeaker({ actor });
                const sampleMessageContent = {
                    user: foundryApi.currentUser.id,
                    speaker,
                    rolls: [JSON.stringify(await foundryApi.roll("1d6").evaluate())],
                    content: "Random text content",
                    flags: {
                        splittermond: {
                            chatCard: { somthing: "else" },
                        },
                    },
                };
                const message = await foundryApi.createChatMessage(sampleMessageContent);

                expect(message.id, "messageId is a string").to.be.a("string");
                return deleteTestMessages([message.id]);
            })
        );

        it(
            "should post a message in the chat",
            withActor(async (actor) => {
                const speaker = foundryApi.getSpeaker({ actor });
                const sampleMessageContent = {
                    user: foundryApi.currentUser.id,
                    speaker,
                    rolls: [await foundryApi.roll("1d6").evaluate()],
                    content: "Random text content",
                    flags: {
                        splittermond: {
                            chatCard: { somthing: "else" },
                        },
                    },
                };
                const message = await foundryApi.createChatMessage(sampleMessageContent);

                const retrievedMessage = foundryApi.messages.get(message.id);
                expect(retrievedMessage, "message was found").to.not.be.undefined;
                expect(retrievedMessage.getFlag("splittermond", "chatCard")).to.deep.equal(
                    sampleMessageContent.flags.splittermond.chatCard
                );
                return deleteTestMessages([message.id]);
            })
        );

        it(
            "should accept a roll as string",
            withActor(async (actor) => {
                const speaker = foundryApi.getSpeaker({ actor });
                const roll = JSON.stringify(await foundryApi.roll("1d6").evaluate());
                const sampleMessageContent = {
                    user: foundryApi.currentUser.id,
                    speaker,
                    rolls: [roll],
                    content: "Random text content",
                };
                const message = await foundryApi.createChatMessage(sampleMessageContent);
                expect(message.rolls[0]).to.be.instanceOf(foundryApi.roll("1d6").constructor);
                return deleteTestMessages([message.id]);
            })
        );

        it(
            "should accept a roll as object ",
            withActor(async (actor) => {
                const speaker = foundryApi.getSpeaker({ actor });
                const roll = await foundryApi.roll("1d12").evaluate();
                const sampleMessageContent = {
                    user: foundryApi.currentUser.id,
                    speaker,
                    rolls: [roll],
                    content: "Random text content",
                };
                const message = await foundryApi.createChatMessage(sampleMessageContent);
                expect(message.rolls[0].dice[0].faces).to.equal(12);
                return deleteTestMessages([message.id]);
            })
        );

        it(
            "should accept a whisper property",
            withActor(async (actor) => {
                const speaker = foundryApi.getSpeaker({ actor });
                const roll = JSON.stringify(await foundryApi.roll("1d19").evaluate());
                const sampleMessageContent = {
                    user: foundryApi.currentUser.id,
                    speaker,
                    rolls: [roll],
                    messageMode: "whisper", //Don't ask me why this is necessary, but it is
                    whisper: [foundryApi.currentUser],
                    content: "Random text content",
                };
                const message = await foundryApi.createChatMessage(sampleMessageContent);
                expect(message.whisper).to.deep.equal([foundryApi.currentUser.id]);
                return deleteTestMessages([message.id]);
            })
        );

        it("should delete documents", async () => {
            const message = await foundryApi.createChatMessage({ content: "Random text content" });
            await deleteTestMessages([message.id]);

            expect(foundryApi.messages.get(message.id), "message was not deleted").to.be.undefined;
        });

        it("should deliver a template renderer", async () => {
            const content = "Rhaaaaagaahh";
            const renderedHtml = await foundryApi.renderer(`${TEMPLATE_BASE_PATH}/chat/simpleTemplate.hbs`, {
                title: content,
                body: "",
            });
            expect(renderedHtml, "renderedHtml is a string").to.be.a("string");
            expect(renderedHtml, "renderedHtml contains the content").to.contain(content);
        });

        it("transfers events through the server to another socket connection", async () => {
            await withSocket(async (receiver) => {
                const channel = "system.splittermond";
                const payload = { type: "quench-test", id: crypto.randomUUID(), test: "test" };
                let received: unknown;
                const listener = (data: unknown) => {
                    if (data && typeof data === "object" && "id" in data && data.id === payload.id) received = data;
                };
                receiver.on(channel, listener);
                try {
                    foundryApi.socket.emit(channel, payload);
                    await passesEventually(() => expect(received).to.deep.equal(payload));
                } finally {
                    receiver.off(channel, listener);
                }
            });
        });

        it(
            "passes application, html, and data to callback",
            withActor(async (actor) => {
                const callbackPromise = new Promise<[unknown, unknown, unknown]>((resolve) => {
                    renderCallbackId = Hooks.once(
                        "renderChatMessageHTML",
                        (app: unknown, html: unknown, data: unknown) => resolve([app, html, data])
                    );
                });
                const sampleMessageContent = {
                    user: foundryApi.currentUser.id,
                    speaker: foundryApi.getSpeaker({ actor }),
                    content: "Random text content",
                };
                const message = await foundryApi.createChatMessage(sampleMessageContent);
                const [storedApp, storedHtml, storedData] = await callbackPromise;
                expect(storedApp, "app is a chat message app").to.be.instanceOf(ChatMessage);
                expect(storedHtml, "html is an HTMLElement ").to.be.instanceOf(HTMLElement);
                expect(storedData, "data is the data of the chat message app").is.not.undefined;
                await deleteTestMessages([message.id]);
            })
        );

        function isUser(object: unknown) {
            return typeof object === "object" && object && "isGM" in object && "id" in object && "active" in object;
        }
    });
}
