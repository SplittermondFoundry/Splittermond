import type SplittermondActor from "module/actor/actor";
import type { FoundryChatMessage } from "module/api/ChatMessage";
import { foundryApi } from "module/api/foundryApi";
import type { Hooks } from "module/api/foundryTypes";
import { withActor } from "../fixtures";

type ActorChatMessage = FoundryChatMessage & { speaker: { actor: string | null } };

interface WorldGame {
    actors: { get(id: string): SplittermondActor | undefined };
    messages: { contents: ActorChatMessage[] };
}

declare const game: WorldGame;

interface DocumentReader<T> {
    implementation: DocumentReader<T>;
    database: {
        get(
            documentClass: DocumentReader<T>,
            operation: { action: "get"; documentName: string; query: Record<string, string> }
        ): Promise<T[]>;
    };
}

declare const Actor: DocumentReader<SplittermondActor>;
declare const ChatMessage: DocumentReader<FoundryChatMessage & { renderHTML(): Promise<HTMLElement> }>;

export interface WorldClient {
    document: Document;
    actor: SplittermondActor;
    hooks: Hooks;
    messages(): FoundryChatMessage[];
}

function worldClient(worldGame: WorldGame, document: Document, actorId: string, hooks: Hooks): WorldClient {
    const actor = worldGame.actors.get(actorId);
    if (!actor) throw new Error(`Actor ${actorId} was not loaded from the world`);
    return {
        document,
        actor,
        hooks,
        messages: () => worldGame.messages.contents.filter((message) => message.speaker.actor === actorId),
    };
}

export function withActorAndChat(test: (client: WorldClient) => Promise<void>) {
    return withActor((actor) => test(worldClient(game, document, actor.id, foundryApi.hooks)));
}

export async function readPersistedDocuments(actorId: string, messageId: string) {
    // Read the database instead of the client's collections or toObject() snapshots.
    // Desktop Foundry opens window.open in an external browser, and disallows embedded game clients.
    const [actor] = await Actor.implementation.database.get(Actor.implementation, {
        action: "get",
        documentName: "Actor",
        query: { _id: actorId },
    });
    const [message] = await ChatMessage.implementation.database.get(ChatMessage.implementation, {
        action: "get",
        documentName: "ChatMessage",
        query: { _id: messageId },
    });
    if (!actor || !message) throw new Error("Persisted actor or chat message is missing from the world database");
    return { actor, message };
}
