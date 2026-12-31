import { afterEach, describe, it } from "mocha";
import sinon from "sinon";
import { foundryApi } from "module/api/foundryApi";
import { initializeQuench } from "module/quench";

describe("Quench registration", () => {
    const sandbox = sinon.createSandbox();
    afterEach(() => sandbox.restore());

    it("registers the keybinding during init and connects it to the tests once they load", async () => {
        const keybindings = foundryApi.keybindings;
        const registerKeybinding = sandbox.stub(keybindings, "register");
        sandbox.stub(foundryApi, "keybindings").get(() => keybindings);
        const once = sandbox.stub(foundryApi.hooks, "once");
        const quench = { registerBatch: sinon.spy() };
        const registerQuenchTests = sinon.spy();
        const onTestKeyDown = sinon.spy();
        const tests = sinon.promise<typeof import("../integration/quench")>();
        const loadTests = sinon.spy(() => tests);

        initializeQuench(loadTests);
        sinon.assert.calledOnceWithMatch(registerKeybinding, "splittermond", "test-keybinding");
        sinon.assert.notCalled(loadTests);
        sinon.assert.calledOnceWithMatch(once, "quenchReady");

        const onReady = once.firstCall.args[1];
        const registration = onReady(quench);
        sinon.assert.calledOnce(loadTests);
        sinon.assert.notCalled(registerQuenchTests);
        const { onDown } = registerKeybinding.firstCall.args[2];
        onDown?.();
        tests.resolve({ registerQuenchTests, onTestKeyDown });
        await registration;

        sinon.assert.calledOnceWithExactly(registerQuenchTests, sinon.match.same(quench));
        sinon.assert.calledOnce(registerKeybinding);
        sinon.assert.notCalled(onTestKeyDown);
        onDown?.();
        sinon.assert.calledOnce(onTestKeyDown);
    });
});
