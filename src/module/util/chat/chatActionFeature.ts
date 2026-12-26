import { canUseChatAction, handleChatAction, handleLocalChatAction } from "./SplittermondChatCard";
import { foundryApi } from "../../api/foundryApi";
import { FoundryChatMessage } from "../../api/ChatMessage";
import type { Speaker } from "module/api/foundryTypes";
import { ChatMessageModel, SimpleMessage, SplittermondChatMessage } from "../../data/SplittermondChatMessage";
import { SpellRollMessage } from "./rollMessages/spellChatMessage/SpellRollMessage";
import { DamageMessage } from "./damageChatMessage/DamageMessage";
import { AttackRollMessage } from "module/util/chat/rollMessages/attackChatMessage/AttackRollMessage";
import { isFirstActiveGM } from "module/util/foundryUserUtils";

const chatActionQuery = "splittermond.chatAction";

interface ChatMessageConfig {
    dataModels: Record<string, new (...args: any[]) => ChatMessageModel>;
    documentClass: new (...args: any[]) => SplittermondChatMessage;
}

/**
 * This function needs to be called during the initialization of the system. Foundry's 'init' hooks needs to have fired.
 * @param config the chat message property of the global CONFIG variable
 */
export function chatActionFeature(config: ChatMessageConfig) {
    console.log("Splittermond | Initializing Chat action feature");
    foundryApi.hooks.on("renderChatLog", (_app: unknown, html: HTMLElement, _data: unknown) => chatListeners(html));
    foundryApi.hooks.on("renderChatPopout", (_app: unknown, html: HTMLElement, _data: unknown) => chatListeners(html));
    foundryApi.hooks.on("renderChatMessageHTML", (message: FoundryChatMessage, html: HTMLElement) => {
        chatListeners(html);
        prohibitActionOnChatCard(message, html);
        bindStatusRemoval(message, html);
    });
    foundryApi.hooks.on("deleteItem", (item: Item) => {
        if (item.type !== "statuseffect") return;
        document
            .querySelectorAll<HTMLButtonElement>(`.remove-status[data-status-uuid="${item.uuid}"]`)
            .forEach((button) => {
                button.disabled = true;
            });
    });

    foundryApi.queries[chatActionQuery] = async (data, { user }) => {
        if (!user || !isFirstActiveGM(foundryApi.currentUser, foundryApi.users)) return;
        if (!data || typeof data !== "object" || !("messageId" in data) || typeof data.messageId !== "string") return;
        await handleChatAction(data, data.messageId, user);
    };

    config.documentClass = SplittermondChatMessage;
    config.dataModels.simple = SimpleMessage;
    config.dataModels.spellRollMessage = SpellRollMessage;
    config.dataModels.attackRollMessage = AttackRollMessage;
    config.dataModels.damageMessage = DamageMessage;
}

export function getOwnedChatActor(speaker: Speaker) {
    // Legacy cards have no actor reference to distinguish a deleted synthetic token from its base actor.
    if (speaker.token && !foundryApi.getToken(speaker.scene, speaker.token)) return null;
    const actor = foundryApi.getSpeakerActor(speaker);
    return actor?.isOwner ? actor : null;
}

function bindStatusRemoval(message: FoundryChatMessage, html: HTMLElement) {
    const button = html.querySelector<HTMLButtonElement>(".remove-status");
    if (!button?.dataset.statusId) return;
    const actor = getOwnedChatActor(message.speaker);
    const status = actor?.items.get(button.dataset.statusId);
    if (!actor || status?.type !== "statuseffect") {
        button.disabled = true;
        return;
    }

    button.dataset.statusUuid = status.uuid;
    button.addEventListener("click", async () => {
        if (getOwnedChatActor(message.speaker)?.items.get(status.id) === status)
            await actor.deleteEmbeddedDocuments("Item", [status.id]);
    });
}

function chatListeners(html: HTMLElement) {
    html.querySelectorAll(".splittermond-chat-action[data-action]").forEach((el) => {
        el.addEventListener("click", onChatCardAction);
    });
    html.querySelectorAll(".splittermond-chat-action[data-localAction]").forEach((el) => {
        el.addEventListener("click", onLocalChatCardAction);
    });
}

async function onChatCardAction(event: Event) {
    event.preventDefault();

    const button =
        event.currentTarget as HTMLElement; /*We're working in an HTML Context here. that the target is an HTMLElement is a given*/
    const dataAttributes = button.dataset;
    const messageElement = button.closest(
        ".message"
    ) as HTMLElement; /*We're working in an HTML Context here. that the target is an HTMLElement is a given*/
    const messageId = messageElement.dataset.messageId;

    if (messageId === undefined) {
        return foundryApi.warnUser("splittermond.chatCard.messageIdNotFound");
    }
    if (foundryApi.currentUser.isGM) return handleChatAction(dataAttributes, messageId);

    const users = foundryApi.users;
    const gm = users.find((user) => isFirstActiveGM(user, users));
    if (!gm) return foundryApi.warnUser("splittermond.chatCard.noGMConnected");

    await gm.query(chatActionQuery, { ...dataAttributes, messageId });
}

async function onLocalChatCardAction(event: Event) {
    const button =
        event.currentTarget as HTMLElement; /*We're working in an HTML Context here. that the target is an HTMLElement is a given*/
    const messageElement = button.closest(
        ".message"
    ) as HTMLElement; /*We're working in an HTML Context here. that the target is an HTMLElement is a given*/
    const messageId = messageElement.dataset.messageId;
    if (messageId === undefined) {
        return foundryApi.warnUser("splittermond.chatCard.messageIdNotFound");
    }
    return await handleLocalChatAction(button.dataset, messageId);
}

function prohibitActionOnChatCard(message: FoundryChatMessage, html: HTMLElement) {
    html.querySelectorAll<HTMLElement>(".splittermond-chat-action").forEach((el) => {
        const { action, localaction } = el.dataset;
        const name = action ?? localaction;
        if (name && !canUseChatAction(message, foundryApi.currentUser, name, localaction !== undefined)) el.remove();
    });

    html.querySelectorAll(".splittermond-chat-action-container:not(:has(.splittermond-chat-action))").forEach((el) =>
        el.remove()
    );
}
