import { afterEach, beforeEach, describe, it } from "mocha";
import { expect } from "chai";
import sinon, { type SinonSandbox, type SinonStub } from "sinon";
import { foundryApi } from "module/api/foundryApi";
import { executeStatusMacro } from "module/util/combatEventMacroExecution";
import type { VirtualToken } from "module/combat/VirtualToken";

function createVirtualToken(macroUuid: string | null): VirtualToken {
    return {
        name: "Poison",
        startTick: 10,
        interval: 5,
        times: 2,
        description: "Poisoned",
        img: "status-icon.png",
        level: 1,
        statusId: "x64isg0",
        macroRef: { name: "Apply Poison", uuid: macroUuid },
    };
}

function createCombatant(tokenPresent: boolean) {
    const actor = { id: "actorId", name: "Fighter" } as Actor;
    const token = tokenPresent ? ({ id: "tokenId" } as TokenDocument) : null;
    return { actor, token };
}

describe("executeStatusMacro", () => {
    let sandbox: SinonSandbox;
    let getSpeakerStub: SinonStub;
    let fromUuidStub: SinonStub;

    beforeEach(() => {
        sandbox = sinon.createSandbox();
        getSpeakerStub = sandbox.stub(foundryApi, "getSpeaker").returns({
            scene: "sceneId",
            actor: "actorId",
            token: "tokenId",
            alias: "Fighter",
        });
        fromUuidStub = sandbox.stub(foundryApi.utils, "fromUUID");
    });

    afterEach(() => sandbox.restore());

    for (const macroRef of [undefined, { name: "Poison", uuid: null }]) {
        it(`skips an event with ${macroRef ? "a null UUID" : "no macro reference"}`, async () => {
            await executeStatusMacro({ ...createVirtualToken(null), macroRef }, createCombatant(true).actor);
            expect(getSpeakerStub.called).to.be.false;
            expect(fromUuidStub.called).to.be.false;
        });
    }

    it("resolves and executes the macro with actor, token, and speaker in scope", async () => {
        const executeStub = sandbox.stub().resolves();
        fromUuidStub.resolves({
            canExecute: true,
            execute: executeStub,
        });

        const combatant = createCombatant(true);
        await executeStatusMacro(createVirtualToken("macro.uuid.1"), combatant.actor, combatant.token);

        expect(fromUuidStub.calledOnce).to.be.true;
        expect(fromUuidStub.firstCall.args[0]).to.equal("macro.uuid.1");
        expect(getSpeakerStub.calledOnceWith({ actor: combatant.actor })).to.be.true;
        expect(executeStub.calledOnce).to.be.true;
        const scope = executeStub.firstCall.args[0] as {
            actor: unknown;
            token: unknown;
            speaker: unknown;
        };
        expect(scope.actor).to.equal(combatant.actor);
        expect(scope.token).to.deep.equal({ id: "tokenId" });
        expect(scope.speaker).to.deep.equal({
            scene: "sceneId",
            actor: "actorId",
            token: "tokenId",
            alias: "Fighter",
        });
    });

    it("passes token as undefined when combatant has no token", async () => {
        const executeStub = sandbox.stub().resolves();
        fromUuidStub.resolves({
            canExecute: true,
            execute: executeStub,
        });

        const combatant = createCombatant(false);
        await executeStatusMacro(createVirtualToken("macro.uuid.2"), combatant.actor, combatant.token);

        expect(executeStub.calledOnce).to.be.true;
        const scope = executeStub.firstCall.args[0] as { token: unknown };
        expect(scope.token).to.be.undefined;
    });

    it("does not throw when macro execution rejects", async () => {
        fromUuidStub.resolves({
            canExecute: true,
            execute: sandbox.stub().rejects(new Error("macro blew up")),
        });
        const errorStub = sandbox.stub(console, "error");

        await executeStatusMacro(createVirtualToken("macro.uuid.3"), createCombatant(true).actor);

        expect(errorStub.called).to.be.true;
    });

    it("skips macros that resolve to null", async () => {
        fromUuidStub.resolves(null);

        await executeStatusMacro(createVirtualToken("missing.uuid"), createCombatant(true).actor);

        expect(fromUuidStub.calledOnce).to.be.true;
        expect(getSpeakerStub.called).to.be.true;
    });
});
