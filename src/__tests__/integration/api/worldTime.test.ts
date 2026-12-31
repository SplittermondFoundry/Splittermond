import { expect } from "chai";
import sinon from "sinon";
import type { QuenchBatchContext } from "@ethaks/fvtt-quench";
import { foundryApi } from "module/api/foundryApi";
import type { FoundryScene, WorldTime } from "module/api/foundryTypes";
import { FoundryActiveEffect } from "module/api/ActiveEffect";
import { FoundryCombat } from "module/api/Combat";
import { pauseWorldTime } from "module/worldTime/settings";
import { cleanupInOrder } from "../cleanup";
import {
    deleteTestCombats,
    withActor,
    withPlayer,
    withScene,
    withUnlinkedToken,
    withWorldTimeClock,
} from "../fixtures";
import { renderCombatTracker, withClockCombat, withWorldTime } from "../worldTime.fixtures";

declare const game: {
    time: WorldTime & { sync(): Promise<unknown> };
    settings: { get(namespace: "core", key: "time"): number };
};
declare const ui: {
    players: { element: HTMLElement };
    combat: { viewed: foundry.documents.Combat | null; render(options: { parts: string[] }): Promise<unknown> };
};

export function worldTimeApiTests(this: Mocha.Suite, { it, afterEach }: QuenchBatchContext) {
    // Include the round trips needed to restore the native clock on slower connections.
    this.timeout(10000);
    let updateHook: number | undefined;
    afterEach(() => {
        if (updateHook !== undefined) foundryApi.hooks.off("updateCombat", updateHook);
        updateHook = undefined;
    });

    it(
        "returns a promise that settles after the world setting is available",
        withWorldTime(async () => {
            const write = foundryApi.settings.set("splittermond", pauseWorldTime.key, true);
            await write;

            expect(write).to.be.instanceOf(Promise);
            expect(pauseWorldTime.get()).to.equal(true);
        })
    );

    it(
        "distinguishes unlinked tokens of one actor in separate combats",
        withUnlinkedToken(async (first) => {
            const scene = first.parent;
            const actorId = first.actor.id;
            const [second] = (await scene.createEmbeddedDocuments("Token", [
                { actorId, actorLink: false, hidden: true, x: first.x, y: first.y },
            ])) as TokenDocument[];
            const combats: FoundryDocument[] = [];
            try {
                for (const token of [first, second]) {
                    const combat = await FoundryCombat.create({ active: false, scene: scene.id });
                    combats.push(combat);
                    await combat.createEmbeddedDocuments("Combatant", [
                        { actorId, sceneId: scene.id, tokenId: token.id, hidden: token.hidden },
                    ]);
                }

                expect(first.hidden).to.equal(false);
                expect(second.hidden).to.equal(true);
                const fighter = foundryApi.getCombatantForActor(second.actor);
                expect(fighter?.token).to.equal(second);
                expect(fighter?.hidden).to.equal(true);
                expect(fighter?.combat.scene?.active).to.be.a("boolean");
                expect(foundryApi.getCombatForActor(first.actor)).to.equal(combats[0]);
                expect(foundryApi.getCombatForActor(second.actor)).to.equal(combats[1]);
                expect(foundryApi.getCombatForActor(foundryApi.collections.actors.get(actorId)!)).to.be.null;
            } finally {
                await cleanupInOrder(
                    () => deleteTestCombats(combats.map((combat) => combat.id)),
                    () => scene.deleteEmbeddedDocuments("Token", [second.id])
                );
            }
        })
    );

    it(
        "selects the running combat and its linked token over an earlier prepared encounter",
        withScene(
            withActor(async (actor, scene: FoundryScene) => {
                const token = { actorId: actor.id, actorLink: true };
                const [first, second] = await scene.createEmbeddedDocuments("Token", [token, { ...token }]);
                const combats: FoundryDocument[] = [];
                try {
                    for (const entry of [first, second]) {
                        const combat = await FoundryCombat.create({ active: entry === second, scene: scene.id });
                        combats.push(combat);
                        await combat.createEmbeddedDocuments("Combatant", [
                            { actorId: actor.id, sceneId: scene.id, tokenId: entry.id, initiative: 10 },
                        ]);
                        if (entry === second && combat instanceof FoundryCombat) {
                            ui.combat.viewed = combat;
                            await combat.startCombat();
                        }
                    }
                    expect(foundryApi.getCombatForActor(actor)).to.equal(combats[1]);
                    expect(foundryApi.getCombatantForActor(actor)?.token).to.equal(second);
                } finally {
                    await cleanupInOrder(renderCombatTracker, () =>
                        deleteTestCombats(combats.map((combat) => combat.id))
                    );
                }
            })
        )
    );

    it(
        "blocks clock writes when another GM joins even if a test masks the user list",
        withWorldTimeClock(
            withPlayer(async (other) => {
                const start = foundryApi.time.worldTime;
                const sandbox = sinon.createSandbox();
                try {
                    sandbox.stub(foundryApi, "users").get(() => [foundryApi.currentUser]);
                    sandbox.stub(other, "isGM").get(() => true);
                    sandbox.stub(other, "active").value(true);
                    const error = await foundryApi.time.advance(1).catch((cause: unknown) => cause);
                    expect(foundryApi.time.worldTime).to.equal(start);
                    expect(error).to.be.an("error").with.property("message").that.includes("only active GM");
                } finally {
                    sandbox.restore();
                }
            })
        )
    );

    it(
        "reports elapsed time on the combat update even when the round stays at one",
        withClockCombat(async (combat) => {
            await combat.startCombat();
            const deltas: number[] = [];
            updateHook = foundryApi.hooks.on(
                "updateCombat",
                (changed: foundry.documents.Combat, _changes: object, options: { worldTime?: { delta: number } }) => {
                    if (changed === combat && options.worldTime) deltas.push(options.worldTime.delta);
                }
            );
            await combat.nextTurn(1);
            expect(combat.round).to.equal(1);
            expect(deltas).to.deep.equal([0.5]);
        }, -1)
    );

    it(
        "refreshes only the tracker part when a viewed combatant is affected",
        withClockCombat(async (_combat, actor) => {
            await renderCombatTracker();
            const render = sinon.spy(ui.combat, "render");
            try {
                foundryApi.refreshCombatTracker(new Set());
                sinon.assert.notCalled(render);
                foundryApi.refreshCombatTracker(new Set([actor]));
                sinon.assert.calledOnce(render);
                await render.firstCall.returnValue;
                expect(render.firstCall.args[0].parts).to.deep.equal(["tracker"]);
            } finally {
                render.restore();
            }
        })
    );

    it(
        "prepares the native duration and restores actor data from its source",
        withWorldTimeClock(
            withActor(async (actor) => {
                await foundryApi.time.set(120);
                const start = FoundryActiveEffect.getEffectStart(null);
                expect(start.time).to.equal(120);
                expect(start.combat).to.equal(null);
                await actor.createEmbeddedDocuments("ActiveEffect", [
                    {
                        name: "Native duration",
                        type: "base",
                        start,
                        duration: { value: 2, units: "minutes" },
                    },
                ]);
                const [effect] = actor.allApplicableEffects();
                expect(effect.isExpiryTrackable).to.equal(true);
                const duration = effect.updateDuration();
                expect(duration.seconds).to.equal(120);
                expect(duration.secondsRemaining).to.equal(120);

                const name = actor.name;
                actor.name = "Temporary actor name";
                actor.reset();
                expect(actor.name).to.equal(name);
            })
        )
    );

    it(
        "includes the world actor and its independent token actor once each",
        withUnlinkedToken(async (token) => {
            const actors = foundryApi.getAllActors();
            expect(actors.filter((actor) => actor.id === token.actor.id)).to.have.members([
                foundryApi.collections.actors.get(token.actor.id),
                token.actor,
            ]);
        })
    );

    it(
        "preserves signed half seconds after synchronizing with the server",
        withWorldTimeClock(async () => {
            for (const time of [123.5, -0.5]) {
                await foundryApi.time.set(time);
                await game.time.sync();

                expect(foundryApi.time.worldTime).to.equal(time);
            }
        })
    );

    for (const initial of [123.5, -0.5]) {
        it(
            `advances and rewinds from ${initial} seconds through repeated server synchronization`,
            withWorldTimeClock(async () => {
                await foundryApi.time.set(initial);
                await game.time.sync();
                let expected = initial;

                for (const delta of [0.5, -0.5, 60, -60, -0.5, 0.5]) {
                    expected += delta;
                    const result = await foundryApi.time.advance(delta);
                    // This also leaves the clock synchronized before the next relative change.
                    await game.time.sync();

                    expect(result).to.equal(expected);
                    expect(game.settings.get("core", "time")).to.equal(expected);
                    expect(foundryApi.time.worldTime).to.equal(expected);
                }
            })
        );
    }

    it(
        "reads native time changes without keeping a separate clock",
        withWorldTimeClock(async () => {
            const clock = foundryApi.time;
            for (const time of [123.5, -0.5]) {
                await game.time.set(time);
                await game.time.sync();

                expect(clock.worldTime).to.equal(time);
            }
        })
    );

    it(
        "exposes the exact absolute time during native hooks after server synchronization",
        withWorldTimeClock(async () => {
            const updates: { time: number; readTime: number }[] = [];
            const hook = foundryApi.hooks.on("updateWorldTime", (time: number) => {
                updates.push({ time, readTime: foundryApi.time.worldTime });
            });
            try {
                for (const delta of [0.5, -0.5]) {
                    await foundryApi.time.set(123.5);
                    await game.time.sync();
                    updates.length = 0;

                    await foundryApi.time.advance(delta);

                    const expected = 123.5 + delta;
                    expect(updates).to.deep.equal([{ time: expected, readTime: expected }]);
                }
            } finally {
                foundryApi.hooks.off("updateWorldTime", hook);
            }
        })
    );

    it(
        "sets and advances the native world time with signed half seconds and emits its hook",
        withWorldTimeClock(async () => {
            const updates: { time: number; delta: number }[] = [];
            const hook = foundryApi.hooks.on("updateWorldTime", (time: number, delta: number) => {
                updates.push({ time, delta });
            });
            try {
                await foundryApi.time.set(100);

                await foundryApi.time.advance(0.5);
                await foundryApi.time.advance(-1);

                expect(game.time.worldTime).to.equal(99.5);
                expect(foundryApi.time.worldTime).to.equal(game.time.worldTime);
                expect(updates).to.deep.include({ time: 100.5, delta: 0.5 });
                expect(updates).to.deep.include({ time: 99.5, delta: -1 });
            } finally {
                foundryApi.hooks.off("updateWorldTime", hook);
            }
        })
    );

    it("places a HUD inside the active player box without replacing its contents", async () => {
        const element = document.createElement("aside");
        const players = ui.players.element;
        const list = players.querySelector("#players-active .players-list");
        try {
            foundryApi.placeWorldTimeHud(element);

            expect(element.parentElement).to.equal(players.querySelector("#players-active"));
            expect(list?.isConnected, "the original active player list remains in the box").to.equal(true);
            expect(players.querySelector("#performance-stats")?.isConnected).to.equal(true);
            expect(players.isConnected).to.equal(true);
        } finally {
            element.remove();
        }
    });

    it("configures half-second rounds without per-combatant turn time", () => {
        expect(CONFIG.time.roundTime).to.equal(0.5);
        expect(CONFIG.time.turnTime).to.equal(0);
    });
}
