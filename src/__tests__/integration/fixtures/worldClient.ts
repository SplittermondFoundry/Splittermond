import type SplittermondActor from "module/actor/actor";
import { ChatMessage, type FoundryChatMessage } from "module/api/ChatMessage";
import { foundryApi } from "module/api/foundryApi";
import type { Hooks } from "module/api/foundryTypes";
import { withActor } from "../fixtures";
import { passesEventually } from "../../util";

type ActorChatMessage = FoundryChatMessage & { speaker: { actor: string | null } };

interface WorldGame {
    ready: boolean;
    actors: { get(id: string): SplittermondActor | undefined };
    messages: { contents: ActorChatMessage[] };
}

declare const game: WorldGame;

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
    return withActor(async (actor) => {
        const client = worldClient(game, document, actor.id, foundryApi.hooks);
        try {
            await test(client);
        } finally {
            // withActor owns the actor; this fixture also owns messages produced by its rolls.
            await ChatMessage.deleteDocuments(client.messages().map((message) => message.id));
        }
    });
}

export async function withReloadedWorld(actorId: string, test: (client: WorldClient) => Promise<void>) {
    // A fresh same-origin client loads saved world data without restarting the Quench runner itself.
    const clientWindow = window.open(window.location.href, "_blank", "width=1280,height=900") as
        (Window & { game?: WorldGame; Hooks: Hooks }) | null;
    if (!clientWindow) throw new Error("Allow popups for the world reload integration test");
    try {
        // This includes an entire Foundry client boot, rather than a single document render.
        await passesEventually(
            () => {
                if (!clientWindow.game?.ready) throw new Error("Reloaded Foundry client is not ready");
            },
            30000,
            100
        );
        if (!clientWindow.game) throw new Error("Reloaded world is unavailable");
        await test(worldClient(clientWindow.game, clientWindow.document, actorId, clientWindow.Hooks));
    } finally {
        // Unload the second client (including its socket and applications) even after a failed assertion.
        clientWindow.close();
        await passesEventually(() => {
            if (!clientWindow.closed) throw new Error("Reloaded Foundry client did not close");
        });
    }
}
