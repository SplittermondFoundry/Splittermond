import { afterEach, describe, it } from "mocha";
import sinon from "sinon";
import { foundryApi } from "module/api/foundryApi";
import { initializeQuench } from "../integration/initializeQuench";

describe("Quench registration", () => {
    const sandbox = sinon.createSandbox();
    afterEach(() => sandbox.restore());

    it("registers the keybinding during init and keeps the Quench instance until the tests load", async () => {
        const keybindings = foundryApi.keybindings;
        const registerKeybinding = sandbox.stub(keybindings, "register");
        sandbox.stub(foundryApi, "keybindings").get(() => keybindings);
        const once = sandbox.stub(foundryApi.hooks, "once");
        const quench = { registerBatch: sinon.spy() };
        const registerQuenchTests = sinon.spy();
        const tests = sinon.promise<typeof import("../integration/quench")>();
        const loadTests = sinon.stub().returns(tests);

        initializeQuench(loadTests);
        sinon.assert.calledOnceWithMatch(registerKeybinding, "splittermond", "test-keybinding");
        sinon.assert.notCalled(loadTests);
        sinon.assert.calledOnceWithMatch(once, "quenchReady");

        const onReady = once.firstCall.args[1];
        const registration = onReady(quench);
        sinon.assert.calledOnce(loadTests);
        sinon.assert.notCalled(registerQuenchTests);
        tests.resolve({ registerQuenchTests });
        await registration;

        sinon.assert.calledOnceWithExactly(registerQuenchTests, sinon.match.same(quench));
        sinon.assert.calledOnce(registerKeybinding);
    });
});
