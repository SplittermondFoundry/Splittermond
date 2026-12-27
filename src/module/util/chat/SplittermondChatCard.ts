import { foundryApi } from "../../api/foundryApi";
import SplittermondActor from "../../actor/actor";
import { Roll } from "module/api/Roll";
import { ChatMessageModel, SplittermondChatMessage } from "../../data/SplittermondChatMessage";
import { FoundryChatMessage } from "../../api/ChatMessage";
import { DataModelSchemaType, fields, SplittermondDataModel } from "../../data/SplittermondDataModel";

interface ChatMessageConfig {
    style: number;
    type: string;
    mode?: string;
    whisper: string[];
    blind: boolean;
    rolls: Roll[];
}

function SplittermondChatCardModelSchema() {
    return {
        chatOptions: new fields.SchemaField(
            {
                type: new fields.StringField({ required: true, nullable: false }),
                style: new fields.NumberField({ required: true, nullable: false }),
                mode: new fields.StringField({ required: false, blank: false, nullable: true }),
                rolls: new fields.ArrayField(new fields.StringField({}), {
                    required: true,
                    nullable: false,
                    initial: [],
                }),
                blind: new fields.BooleanField({ required: true, nullable: false }),
                whisper: new fields.ArrayField(new fields.StringField({}), {
                    required: true,
                    nullable: false,
                    initial: [],
                }),
            },
            { required: true, blank: false, nullable: false }
        ),
        messageId: new fields.StringField({ required: true, blank: false, nullable: true, initial: null }),
        speaker: new fields.ObjectField({ required: true, blank: false }),
    };
}
type SplittermondChatCardType = DataModelSchemaType<typeof SplittermondChatCardModelSchema>;
export class SplittermondChatCard extends SplittermondDataModel<SplittermondChatCardType> {
    static defineSchema() {
        return SplittermondChatCardModelSchema();
    }

    setMessageId(messageId: string) {
        this.updateSource({ messageId: messageId });
    }

    /**
     * @param actor The message inducing actor. Will take a user as speaker if null
     * @param message The message content object
     * @param chatOptions
     */
    static create(
        actor: SplittermondActor | null,
        message: ChatMessageModel,
        chatOptions: ChatMessageConfig
    ): SplittermondChatCard {
        const speaker = foundryApi.getSpeaker({ actor });
        const normalizedChatOptions = {
            ...chatOptions,
            rolls: chatOptions.rolls.map((r) => JSON.stringify(r)),
        };

        return new SplittermondChatCard(
            {
                speaker,
                chatOptions: normalizedChatOptions,
                messageId: null /*We set the ID internally*/,
            },
            message,
            foundryApi
        );
    }

    constructor(
        model: SplittermondChatCardType,
        public readonly system: ChatMessageModel,
        private foundryApiWrapper: typeof foundryApi
    ) {
        super(model);
    }

    async sendToChat() {
        const content = await render(this.system);

        const chatData = {
            blind: this.chatOptions.blind,
            user: this.foundryApiWrapper.currentUser.id,
            speaker: this.speaker,
            rolls: this.chatOptions.rolls,
            whisper: this.chatOptions.whisper,
            type: this.chatOptions.type,
            style: this.chatOptions.style,
            content,
            system: this.system,
            flags: {
                splittermond: {
                    chatCard: this.toObject(false),
                },
            },
        };

        const message = await this.foundryApiWrapper.createChatMessage(chatData);

        this.updateSource({ messageId: message.id });
    }
}

const pendingTickUpdates = new WeakMap<SplittermondChatMessage, { charging: boolean; done: Promise<void> }>();

/**
 * @param data the dataset that was on the invoked element. Should contain an action to execute.
 * @param messageId the chat card message id
 */
export async function handleChatAction(data: unknown, messageId: string): Promise<void> {
    const chatCard = getChatCard(messageId);
    const isObjectWithAction = data && typeof data === "object" && "action" in data;

    if (!isObjectWithAction || !canBeKey(data.action)) {
        return throwNoActionError(chatCard, data, messageId);
    }

    const action = { ...data, action: data.action };
    const save = () =>
        chatCard.system
            .handleGenericAction(action)
            .catch((e) => throwNoActionError(chatCard, data, messageId, e))
            .then(() => updateMessage(chatCard));

    // Finish saving a reduction before charging. Once charging starts, neither a second click
    // nor a late reduction may overwrite the card with its unpaid state.
    const charging = data.action === "advanceToken";
    if (!charging && data.action !== "castDurationUpdate") return save();
    const pending = pendingTickUpdates.get(chatCard);
    if (pending?.charging) return pending.done;
    const done = pending ? pending.done.then(save) : save();
    pendingTickUpdates.set(chatCard, { charging, done });
    try {
        await done;
    } finally {
        if (pendingTickUpdates.get(chatCard)?.done === done) pendingTickUpdates.delete(chatCard);
    }
}

async function updateMessage(chatMessage: SplittermondChatMessage) {
    const content = await render(chatMessage.system);
    await chatMessage.update({ content, system: chatMessage.system.toObject() }, { diff: false });
}

async function render(messageModel: ChatMessageModel) {
    return await foundryApi.renderer(messageModel.template, messageModel.getData());
}

export async function handleLocalChatAction(data: unknown, messageId: string) {
    const chatCard = getChatCard(messageId);
    const isObjectWithAction = data && typeof data === "object" && "localaction" in data;
    if (isObjectWithAction && canBeKey(data.localaction)) {
        return chatCard.system
            .handleGenericAction({ ...data, action: data.localaction })
            .catch((e) => throwNoActionError(chatCard, data, messageId, e));
    } else {
        throwNoActionError(chatCard, data, messageId);
    }
}

function canBeKey(input: unknown): input is string {
    return typeof input === "string";
}

function getChatCard(messageId: string): SplittermondChatMessage {
    const chatMessage = foundryApi.messages.get(messageId);
    if (!chatMessage) {
        foundryApi.warnUser("splittermond.chatCard.messageNotFound");
        throw new Error("Could not find message with id " + messageId);
    }
    if (!isSplittermondChatMessage(chatMessage)) {
        throw new Error(`Message ${messageId} is has the wrong chat Message type`);
    }
    return chatMessage;
}

function isSplittermondChatMessage(chatMessage: FoundryChatMessage): chatMessage is SplittermondChatMessage {
    return (
        chatMessage instanceof SplittermondChatMessage &&
        "getData" in chatMessage.system &&
        "template" in chatMessage.system &&
        "handleGenericAction" in chatMessage.system
    );
}

function throwNoActionError(chatCard: SplittermondChatMessage, data: any, messageId: string, cause?: Error) {
    foundryApi.warnUser("splittermond.chatCard.actionNotFound");
    if (cause) {
        console.error(`Action ${data.action} failed on chat card for message ${chatCard.type}. Cause:${cause.message}`);
    }
    throw new Error(`Action ${data.action} not found on chat card for message ${chatCard.type} with id ${messageId}`);
}
